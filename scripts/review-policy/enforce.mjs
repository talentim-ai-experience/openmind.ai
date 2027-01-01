import { setTimeout as delay } from 'node:timers/promises';
import { SHA_PATTERN, TARGET_BRANCH } from './constants.mjs';
import { evaluateReviewPolicy, latestCodeRabbitCheck } from './policy.mjs';
import { rateLimitFeedback } from './rate-limit-feedback.mjs';

const VERIFYING = {
  state: 'pending',
  description: 'Verifying CodeRabbit review of the latest commit.',
};
const UNAVAILABLE = {
  state: 'error',
  description:
    'Review policy could not be verified. Re-run the policy workflow.',
};
const REVIEW_GRACE_MS = 3 * 60 * 1000;

function reviewFeedback(repository, decision) {
  if (decision.reason !== 'missing-review') return decision;
  const elapsed = Math.max(0, Date.now() - decision.completedAt);
  const targetUrl = `https://github.com/${repository}/blob/${TARGET_BRANCH}/docs/MERGE_PROTECTION.md#coderabbit-scan-passed-without-approval`;
  if (elapsed < REVIEW_GRACE_MS)
    return {
      state: 'pending',
      description: decision.description,
      targetUrl,
      recheckAfterMs: REVIEW_GRACE_MS - elapsed,
    };
  return {
    state: 'failure',
    description:
      'Scan passed. No CodeRabbit review found on GitHub for this scan. See Details for recovery.',
    targetUrl,
  };
}

function isTarget(pull, repository) {
  return (
    pull.state === 'open' &&
    pull.base?.ref === TARGET_BRANCH &&
    pull.base.repo?.full_name === repository
  );
}

export async function enforceReviewPolicy({
  api,
  repository,
  target,
  wait = delay,
}) {
  if (!target) return [];
  let result = await publishPolicy({ api, repository, target });
  // Only a check completion schedules a second read. Review events can still
  // publish approval immediately. Never reuse a snapshot across the wait.
  if (target.kind === 'commit' && result?.recheckAfterMs) {
    await wait(result.recheckAfterMs);
    result = await publishPolicy({ api, repository, target });
  }
  return result?.pullNumbers ?? [];
}

async function publishPolicy({ api, repository, target }) {
  let requested;
  switch (target.kind) {
    case 'pull':
      requested = await api.get(`/pulls/${target.number}`);
      break;
    case 'commit':
      break;
    default:
      throw new Error('Unsupported review target.');
  }
  const sha = requested ? requested.head?.sha : target.sha;
  if (!SHA_PATTERN.test(sha))
    throw new Error('Invalid review commit reference.');
  if (
    requested &&
    (requested.base?.ref !== TARGET_BRANCH ||
      requested.base.repo?.full_name !== repository)
  )
    return;

  try {
    await api.publish(sha, VERIFYING);
    const open = await api.list(`/pulls?state=open&base=${TARGET_BRANCH}`);
    const shared = open.filter(
      (pull) => isTarget(pull, repository) && pull.head?.sha === sha,
    );
    if (requested && isTarget(requested, repository)) {
      const index = shared.findIndex(
        (pull) => pull.number === requested.number,
      );
      if (index >= 0) shared[index] = requested;
      else shared.push(requested);
    }
    if (shared.length === 0) return;
    const checkRuns = await api.list(
      `/commits/${sha}/check-runs?check_name=CodeRabbit&filter=all`,
      'check_runs',
    );
    const check = latestCodeRabbitCheck(checkRuns, sha);
    const decisions = [];
    for (const pull of shared) {
      const reviews = await api.list(`/pulls/${pull.number}/reviews`);
      const decision = evaluateReviewPolicy({
        pullRequest: pull,
        checkRuns,
        reviews,
      });
      if (
        decision.state === 'pending' &&
        !pull.draft &&
        (!check || check.status === 'completed')
      ) {
        const comments = await api.list(`/issues/${pull.number}/comments`);
        decisions.push(
          rateLimitFeedback({ pull, repository, check, comments }) ?? decision,
        );
      } else {
        decisions.push(decision);
      }
    }
    // Commit statuses are shared by PRs with the same SHA: all must qualify.
    const blocked = decisions.find((decision) => decision.state !== 'success');
    const decision = blocked ?? decisions[0];
    for (const pull of shared) {
      const current = await api.get(`/pulls/${pull.number}`);
      if (!isTarget(current, repository) || current.head?.sha !== sha) {
        if (
          isTarget(current, repository) &&
          SHA_PATTERN.test(current.head?.sha)
        )
          await api.publish(current.head.sha, VERIFYING);
        return;
      }
    }
    const { recheckAfterMs, ...status } = reviewFeedback(repository, decision);
    await api.publish(sha, status);
    return { recheckAfterMs, pullNumbers: shared.map((pull) => pull.number) };
  } catch {
    await api.publish(sha, UNAVAILABLE);
    throw new Error('Review policy verification failed.');
  }
}
