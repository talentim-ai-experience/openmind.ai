import {
  ciPassed,
  isTargetPull,
  parsePullNumber,
  requiredCiChecks,
} from './coderabbit-readiness.mjs';
import { CODERABBIT_LOGIN, SHA_PATTERN, TARGET_BRANCH } from './constants.mjs';

const REVIEW_LABEL = {
  name: 'review-ready',
  color: '0e8a16',
  description: 'Required CI passed and CodeRabbit review was requested.',
};
const MINIMUM_STARS = 10;
const REQUESTING = {
  state: 'pending',
  description: 'Requesting CodeRabbit review for this pull request.',
};
const REQUESTED = {
  state: 'success',
  description: 'CodeRabbit review was requested. Review approval is separate.',
};

function hasReviewLabel(pull) {
  return pull.labels.some((label) => label.name === REVIEW_LABEL.name);
}

async function readRuns(api, sha) {
  const runs = await api.list(
    `/commits/${sha}/check-runs?filter=all`,
    'check_runs',
  );
  return runs.filter((run) => run.head_sha === sha);
}

export async function requestCoderabbitAfterCi({ api, repository, number }) {
  const pullNumber = parsePullNumber(number);
  const path = `/pulls/${pullNumber}`;
  const pull = await api.get(path);
  if (!isTargetPull(pull, repository)) return 'ineligible';
  const { sha } = pull.head;
  const mergeSha = pull.merge_commit_sha;
  const labelPresent = hasReviewLabel(pull);
  if (pull.draft) {
    if (labelPresent) await api.removeLabel(pullNumber, REVIEW_LABEL.name);
    return 'draft';
  }

  const statusContext = `coderabbit-request/pr-${pullNumber}`;
  const statuses = await api.list(`/commits/${sha}/statuses`);
  const request = statuses.find((status) => status.context === statusContext);
  if (request?.state === 'success') return 'already-requested';

  if (labelPresent) {
    if (request?.state === 'pending') {
      // The label write succeeded before a prior run could record completion.
      await api.publishStatus(sha, statusContext, REQUESTED);
      return 'already-requested';
    }
    await api.removeLabel(pullNumber, REVIEW_LABEL.name);
  }

  const repo = await api.get('');
  if (repo.private !== false || !(repo.stargazers_count >= MINIMUM_STARS))
    return 'manual-review';

  const [rules, headRuns, merge] = await Promise.all([
    api.get(`/rules/branches/${TARGET_BRANCH}`),
    readRuns(api, sha),
    SHA_PATTERN.test(mergeSha) && mergeSha !== sha
      ? Promise.all([
          readRuns(api, mergeSha),
          api.list(`/commits/${mergeSha}/statuses`),
        ]).then(([runs, statuses]) => ({ runs, statuses }))
      : null,
  ]);
  if (!ciPassed(requiredCiChecks(rules), { runs: headRuns, statuses }, merge))
    return 'waiting-for-ci';

  const reviews = await api.list(`${path}/reviews`);
  if (
    reviews.some(
      (review) =>
        review.user?.login === CODERABBIT_LOGIN &&
        review.user.type === 'Bot' &&
        review.commit_id === sha &&
        ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED'].includes(review.state),
    )
  )
    return 'already-reviewed';

  function isCurrent(current) {
    return (
      isTargetPull(current, repository) &&
      !current.draft &&
      current.head.sha === sha &&
      current.merge_commit_sha === mergeSha
    );
  }

  await api.ensureLabel(REVIEW_LABEL);
  if (!isCurrent(await api.get(path))) return 'head-changed';
  if (request?.state !== 'pending')
    await api.publishStatus(sha, statusContext, REQUESTING);
  if (!isCurrent(await api.get(path))) return 'head-changed';
  const labels = await api.addLabel(pullNumber, REVIEW_LABEL.name);
  if (!labels.some((label) => label.name === REVIEW_LABEL.name))
    throw new Error('GitHub did not apply the review label.');

  // GitHub labels are PR-scoped. Clean up if the head moves during the write.
  if (!isCurrent(await api.get(path))) {
    await api.removeLabel(pullNumber, REVIEW_LABEL.name);
    return 'head-changed';
  }
  await api.publishStatus(sha, statusContext, REQUESTED);
  return 'requested';
}
