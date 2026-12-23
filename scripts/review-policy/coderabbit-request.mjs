import { setTimeout as delay } from 'node:timers/promises';
import { latestCodeRabbitCheck } from './policy.mjs';
import {
  ciReadyForReview,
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
const CHECK_DELAYS_MS = [2000, 4000, 8000, 12000, 15000];
const MINIMUM_STARS = 10;
const REQUEST_COMMENT = /^<!-- coderabbit-request:([a-f0-9]{40}) -->\n/;
const REQUESTING = {
  state: 'pending',
  description: 'Requesting CodeRabbit review for this pull request.',
};
const REQUESTED = {
  state: 'success',
  description:
    'Review label sent. Check CodeRabbit for scan and approval status.',
};

function hasReviewLabel(pull) {
  return pull.labels.some((label) => label.name === REVIEW_LABEL.name);
}

async function readRequestComment(api, number) {
  const comments = await api.list(`/issues/${number}/comments`);
  const comment = comments.findLast(
    (item) =>
      item.user?.login === 'github-actions[bot]' &&
      item.user.type === 'Bot' &&
      REQUEST_COMMENT.test(item.body),
  );
  if (!comment) return null;
  return { id: comment.id, sha: REQUEST_COMMENT.exec(comment.body)[1] };
}

function readRequestState(statuses, context) {
  return statuses.find((status) => status.context === context)?.state;
}

async function readRuns(api, sha) {
  const runs = await api.list(
    `/commits/${sha}/check-runs?filter=all`,
    'check_runs',
  );
  return runs.filter((run) => run.head_sha === sha);
}

function reviewStarted(check) {
  return (
    check != null &&
    (check.status === 'in_progress' ||
      (check.status === 'completed' && check.conclusion === 'success'))
  );
}

async function waitForReview({ api, path, sha, previousId, isCurrent, wait }) {
  for (const ms of CHECK_DELAYS_MS) {
    await wait(ms);
    if (!isCurrent(await api.get(path))) return 'head-changed';
    const check = latestCodeRabbitCheck(await readRuns(api, sha), sha);
    if (reviewStarted(check) && check.id > previousId) return 'requested';
  }
  return 'start-unconfirmed';
}

export async function requestCoderabbitAfterCi({
  api,
  repository,
  number,
  wait = delay,
}) {
  const pullNumber = parsePullNumber(number);
  const path = `/pulls/${pullNumber}`;
  const pull = await api.get(path);
  if (!isTargetPull(pull, repository)) return 'ineligible';
  const { sha } = pull.head;
  const mergeSha = pull.merge_commit_sha;
  const labelPresent = hasReviewLabel(pull);

  const statusContext = `coderabbit-request/pr-${pullNumber}`;
  const statuses = await api.list(`/commits/${sha}/statuses`);
  let requestState = readRequestState(statuses, statusContext);
  let requestComment;

  if (labelPresent) {
    requestComment = await readRequestComment(api, pullNumber);
    if (requestComment) {
      const labelHead = requestComment.sha;
      const labelStatuses =
        labelHead === sha
          ? statuses
          : await api.list(`/commits/${labelHead}/statuses`);
      if (readRequestState(labelStatuses, statusContext) === 'pending') {
        // A label without its recorded head is insufficient recovery evidence.
        await api.publishStatus(labelHead, statusContext, REQUESTED);
        if (labelHead === sha) requestState = 'success';
      }
    }
    // A previous job may have stopped after dispatching the label event.
    await api.removeLabel(pullNumber, REVIEW_LABEL.name);
  }

  // A status write can fail after the label triggered a real review.
  if (
    requestState === 'pending' &&
    reviewStarted(latestCodeRabbitCheck(await readRuns(api, sha), sha))
  ) {
    await api.publishStatus(sha, statusContext, REQUESTED);
    requestState = 'success';
  }
  if (pull.draft) return 'draft';
  if (requestState === 'success') return 'already-requested';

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
  if (
    !ciReadyForReview(
      requiredCiChecks(rules),
      { runs: headRuns, statuses },
      merge,
    )
  )
    return 'waiting-for-ci';

  const previousCheck = latestCodeRabbitCheck(headRuns, sha);
  if (previousCheck?.status === 'in_progress') return 'already-running';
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
  if (requestState !== 'pending')
    await api.publishStatus(sha, statusContext, REQUESTING);
  if (requestComment === undefined)
    requestComment = await readRequestComment(api, pullNumber);
  if (requestComment?.sha !== sha) {
    const commentBody = [
      `<!-- coderabbit-request:${sha} -->`,
      `Required CI passed for \`${sha.slice(0, 12)}\`. GitHub Actions is tracking the CodeRabbit review request for this commit.`,
    ].join('\n');
    await api.writePullComment(pullNumber, requestComment?.id, commentBody);
  }
  if (!isCurrent(await api.get(path))) return 'head-changed';
  // Labels belong to the PR. Leave the opt-in active only until CodeRabbit
  // picks it up, so a subsequent push normally starts without review-ready.
  try {
    const labels = await api.addLabel(pullNumber, REVIEW_LABEL.name);
    if (!labels.some((label) => label.name === REVIEW_LABEL.name))
      throw new Error('GitHub did not apply the review label.');
    await api.publishStatus(sha, statusContext, REQUESTED);
    if (!isCurrent(await api.get(path))) return 'head-changed';
    return await waitForReview({
      api,
      path,
      sha,
      previousId: previousCheck?.id ?? 0,
      isCurrent,
      wait,
    });
  } finally {
    await api.removeLabel(pullNumber, REVIEW_LABEL.name);
  }
}
