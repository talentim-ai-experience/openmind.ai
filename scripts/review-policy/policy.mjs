import { CODERABBIT_APP_ID, CODERABBIT_LOGIN } from './constants.mjs';
import {
  RATE_LIMIT_CHECK_TITLE,
  RATE_LIMIT_PENDING,
} from './rate-limit-feedback.mjs';

const PENDING_REVIEW = {
  state: 'pending',
  description: 'Waiting for a completed CodeRabbit review of this commit.',
};

function latest(items) {
  return items.reduce((result, item) => {
    if (!result || item.id > result.id) return item;
    return result;
  }, null);
}

function isCodeRabbit(review) {
  return review.user?.type === 'Bot' && review.user.login === CODERABBIT_LOGIN;
}

export function latestCodeRabbitCheck(checkRuns, sha) {
  return latest(
    checkRuns.filter(
      (item) =>
        item.name === 'CodeRabbit' &&
        item.app?.id === CODERABBIT_APP_ID &&
        item.head_sha === sha,
    ),
  );
}

export function evaluateReviewPolicy({ pullRequest, checkRuns, reviews }) {
  if (pullRequest.draft) return PENDING_REVIEW;
  const sha = pullRequest.head.sha;
  const check = latestCodeRabbitCheck(checkRuns, sha);
  if (!check || check.status !== 'completed') return PENDING_REVIEW;
  if (check.output?.title === RATE_LIMIT_CHECK_TITLE) return RATE_LIMIT_PENDING;
  switch (check.conclusion) {
    case 'success':
      break;
    case 'skipped':
    case 'neutral':
      if (
        check.output?.title ===
        'Review skipped: incremental reviews are disabled'
      )
        return {
          state: 'pending',
          description: 'CodeRabbit skipped incremental review of this commit.',
        };
      return PENDING_REVIEW;
    default:
      return {
        state: 'failure',
        description: 'CodeRabbit review did not complete successfully.',
      };
  }

  const botReviews = reviews.filter(isCodeRabbit);
  const approval = latest(botReviews);
  if (!approval || approval.state !== 'APPROVED' || approval.commit_id !== sha)
    return {
      state: 'pending',
      description: 'CodeRabbit must approve the latest commit.',
    };

  const started = Date.parse(check.started_at);
  const completed = Date.parse(check.completed_at);
  const approved = Date.parse(approval.submitted_at);
  if (
    !Number.isFinite(started) ||
    !Number.isFinite(completed) ||
    !Number.isFinite(approved) ||
    completed < started ||
    approved < started
  )
    return PENDING_REVIEW;

  // Resolving findings without a new scan must not clear an earlier request.
  const rejected = botReviews.some(
    (review) =>
      review.commit_id === sha &&
      ['CHANGES_REQUESTED', 'DISMISSED'].includes(review.state) &&
      Date.parse(review.submitted_at) >= started,
  );
  if (rejected)
    return {
      state: 'pending',
      description: 'Re-run CodeRabbit after addressing its requested changes.',
    };

  return {
    state: 'success',
    description: 'CodeRabbit approved the latest reviewed commit.',
  };
}
