import { CODERABBIT_LOGIN } from './constants.mjs';
import { latestCodeRabbitCheck } from './policy.mjs';
import {
  RATE_LIMIT_CHECK_TITLE,
  rateLimitFeedback,
} from './rate-limit-feedback.mjs';

const POLL_DELAYS_MS = [
  2000, 4000, 8000, 12000, 14000, 20000, 20000, 20000, 20000,
];

function checkOutcome(check) {
  if (!check) return null;
  if (check.output?.title === RATE_LIMIT_CHECK_TITLE) return 'rate-limited';
  switch (check.status) {
    case 'in_progress':
      return 'already-running';
    case 'completed':
      switch (check.conclusion) {
        case 'success':
          return 'already-reviewed';
        case 'skipped':
        case 'neutral':
          // An unlabeled push can produce a skipped check before CI finishes.
          return null;
        default:
          return 'check-failed';
      }
    default:
      return 'queued';
  }
}

export function scanOutcome({ pull, repository, runs, reviews, comments }) {
  const { sha } = pull.head;
  const check = latestCodeRabbitCheck(runs, sha);
  const outcome = checkOutcome(check);
  if (outcome && outcome !== 'queued') return outcome;
  const reviewed = reviews.some(
    (review) =>
      review.user?.login === CODERABBIT_LOGIN &&
      review.user.type === 'Bot' &&
      review.commit_id === sha &&
      ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED'].includes(review.state),
  );
  if (reviewed) return 'already-reviewed';
  if (rateLimitFeedback({ pull, repository, check, comments }))
    return 'rate-limited';
  return outcome;
}

export async function waitForScan({ api, sha, isCurrent, wait }) {
  for (const ms of POLL_DELAYS_MS) {
    await wait(ms);
    if (!(await isCurrent())) return 'head-changed';
    const runs = await api.list(
      `/commits/${sha}/check-runs?check_name=CodeRabbit&filter=all`,
      'check_runs',
    );
    const outcome = checkOutcome(latestCodeRabbitCheck(runs, sha));
    if (outcome && outcome !== 'queued') return outcome;
  }
  return null;
}
