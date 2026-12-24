import { setTimeout as delay } from 'node:timers/promises';
import {
  ciReadyForReview,
  isTargetPull,
  parsePullNumber,
  requiredCiChecks,
} from './coderabbit-readiness.mjs';
import { scanOutcome, waitForScan } from './coderabbit-scan.mjs';
import { SHA_PATTERN, TARGET_BRANCH } from './constants.mjs';

const REVIEW_LABEL = {
  name: 'review-ready',
  color: '0e8a16',
  description: 'Required CI passed and CodeRabbit review was requested.',
};
const RETRY_DELAYS_MS = [0, 15000, 30000];
const MINIMUM_STARS = 10;
const REQUEST_COMMENT = /^<!-- coderabbit-request:([a-f0-9]{40}) -->\n/;
const CONFIRMED = {
  state: 'success',
  description: 'CodeRabbit review observed. Approval is checked separately.',
};
export const REQUEST_FAILURES = {
  'retry-exhausted':
    'A previous request failed. Check the PR before running coderabbit-request manually.',
  'start-unconfirmed':
    'CodeRabbit did not confirm a scan. Check the PR and run coderabbit-request manually.',
  'rate-limited':
    'CodeRabbit review limit reached. Check availability on the PR.',
  'check-failed':
    'CodeRabbit check failed. Inspect the check before requesting another review.',
};

function pending(attempt) {
  return {
    state: 'pending',
    description: `Waiting for CodeRabbit to start (attempt ${attempt} of ${RETRY_DELAYS_MS.length}).`,
  };
}

async function recordRequest(api, number, sha, comments) {
  const comment = comments.findLast(
    (item) =>
      item.user?.login === 'github-actions[bot]' &&
      item.user.type === 'Bot' &&
      REQUEST_COMMENT.test(item.body),
  );
  if (comment && REQUEST_COMMENT.exec(comment.body)[1] === sha) return;
  const body = [
    `<!-- coderabbit-request:${sha} -->`,
    `Required CI passed for \`${sha.slice(0, 12)}\`. GitHub Actions is tracking the CodeRabbit review request for this commit.`,
  ].join('\n');
  await api.writePullComment(number, comment?.id, body);
}

async function readChecks(api, sha) {
  const [runs, statuses] = await Promise.all([
    api.list(`/commits/${sha}/check-runs?filter=all`, 'check_runs'),
    api.list(`/commits/${sha}/statuses`),
  ]);
  return { sha, runs: runs.filter((run) => run.head_sha === sha), statuses };
}

async function readSnapshot(api, pull, repository) {
  const [head, comments, reviews] = await Promise.all([
    readChecks(api, pull.head.sha),
    api.list(`/issues/${pull.number}/comments`),
    api.list(`/pulls/${pull.number}/reviews`),
  ]);
  const outcome = scanOutcome({
    pull,
    repository,
    runs: head.runs,
    reviews,
    comments,
  });
  return { head, comments, outcome };
}

// Each pending status reserves an attempt. A terminal status ends the batch.
function pendingAttempts(history) {
  let count = 0;
  for (const status of history) {
    if (status.state !== 'pending' || count === RETRY_DELAYS_MS.length) break;
    count++;
  }
  return count;
}

async function readyForReview(api, head, mergeSha) {
  const repo = await api.get('');
  if (repo.private !== false || !(repo.stargazers_count >= MINIMUM_STARS))
    return 'manual-review';
  const [rules, merge] = await Promise.all([
    api.get(`/rules/branches/${TARGET_BRANCH}`),
    SHA_PATTERN.test(mergeSha) && mergeSha !== head.sha
      ? readChecks(api, mergeSha)
      : null,
  ]);
  if (!ciReadyForReview(requiredCiChecks(rules), head, merge))
    return 'waiting-for-ci';
  return null;
}

async function dispatch({ api, number, scan }) {
  // Writing the tracking comment and status takes several API calls. A
  // delayed scan can become visible after the initial readiness check.
  const latest = await scan.snapshot();
  if (!(await scan.isCurrent())) return 'head-changed';
  if (latest.outcome === 'queued') return waitForScan(scan);
  if (latest.outcome) return latest.outcome;
  try {
    const labels = await api.addLabel(number, REVIEW_LABEL.name);
    if (!labels.some((label) => label.name === REVIEW_LABEL.name))
      throw new Error('GitHub did not apply the review label.');
    if (!(await scan.isCurrent())) return 'head-changed';
    return await waitForScan(scan);
  } finally {
    await api.removeLabel(number, REVIEW_LABEL.name);
  }
}

export async function requestCoderabbitAfterCi({
  api,
  repository,
  number,
  manual = false,
  wait = delay,
}) {
  const pullNumber = parsePullNumber(number);
  const path = `/pulls/${pullNumber}`;
  const pull = await api.get(path);
  if (!isTargetPull(pull, repository)) return 'ineligible';
  const { sha } = pull.head;
  const mergeSha = pull.merge_commit_sha;
  const context = `coderabbit-request/pr-${pullNumber}`;
  const publish = (decision) => api.publishStatus(sha, context, decision);
  async function isCurrent() {
    const current = await api.get(path);
    return (
      isTargetPull(current, repository) &&
      !current.draft &&
      current.head.sha === sha &&
      current.merge_commit_sha === mergeSha
    );
  }
  const scan = {
    api,
    sha,
    isCurrent,
    wait,
    snapshot: () => readSnapshot(api, pull, repository),
  };

  // Serialized per PR. A leftover label alone cannot prove a scan started.
  if (pull.labels.some((label) => label.name === REVIEW_LABEL.name))
    await api.removeLabel(pullNumber, REVIEW_LABEL.name);

  let snapshot = await scan.snapshot();
  const history = snapshot.head.statuses.filter(
    (status) => status.context === context,
  );
  const previous = history[0]?.state;
  if (pull.draft && previous !== 'pending') return 'draft';
  if (previous === 'success' && !manual) return 'already-requested';

  async function finish(outcome, dispatched) {
    switch (outcome) {
      case 'already-running':
      case 'already-reviewed':
        if (dispatched || previous === 'pending' || previous === 'failure')
          await publish(CONFIRMED);
        if (pull.draft) return 'draft';
        if (dispatched) return 'requested';
        return previous ? 'already-requested' : outcome;
      case 'head-changed':
        return outcome;
      default:
        if (!REQUEST_FAILURES[outcome])
          throw new Error('Unknown scan outcome.');
        if (dispatched || previous !== 'failure')
          await publish({
            state: 'failure',
            description: REQUEST_FAILURES[outcome],
          });
        return outcome;
    }
  }

  if (snapshot.outcome && snapshot.outcome !== 'queued')
    return finish(snapshot.outcome, false);
  if (pull.draft) return 'draft';
  if (previous === 'failure' && !manual) return 'retry-exhausted';

  // A previous job may have stopped between adding the label and recording
  // confirmation. Give that scan a full window before sending another event.
  const reserved = pendingAttempts(history);
  let attempts = reserved;
  let observing = reserved > 0 || snapshot.outcome === 'queued';
  while (observing || attempts < RETRY_DELAYS_MS.length) {
    let observed;
    if (observing) {
      observing = false;
      observed = await waitForScan(scan);
    } else {
      const blocked = await readyForReview(api, snapshot.head, mergeSha);
      if (blocked) return blocked;
      await api.ensureLabel(REVIEW_LABEL);
      if (!(await isCurrent())) return 'head-changed';
      attempts++;
      await publish(pending(attempts));
      await recordRequest(api, pullNumber, sha, snapshot.comments);
      observed = await dispatch({ api, number: pullNumber, scan });
    }
    if (observed) return finish(observed, attempts > reserved);

    // A delayed check, review or quota notice can arrive during backoff.
    const backoff = RETRY_DELAYS_MS[attempts];
    if (backoff) await wait(backoff);
    if (!(await isCurrent())) return 'head-changed';
    snapshot = await scan.snapshot();
    if (snapshot.outcome === 'queued') break;
    if (snapshot.outcome) return finish(snapshot.outcome, attempts > reserved);
  }
  return finish('start-unconfirmed', attempts > reserved);
}
