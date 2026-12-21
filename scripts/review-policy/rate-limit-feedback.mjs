import { CODERABBIT_LOGIN } from './constants.mjs';

const NOTICE_START =
  '<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->';
const NOTICE_END =
  '<!-- end of auto-generated comment: rate limited by coderabbit.ai -->';
const REVIEW_RANGE =
  /^> Reviewing files that changed from the base of the PR and between [a-f0-9]{40} and ([a-f0-9]{40})\.$/m;
const NEXT_REVIEW =
  /^> \*\*Next included review available in (\d{1,6} (?:seconds?|minutes?|hours?)(?: and \d{1,6} (?:seconds?|minutes?))?)\.\*\*$/m;

export const RATE_LIMIT_CHECK_TITLE = 'Review rate limited';
export const RATE_LIMIT_PENDING = {
  state: 'pending',
  description:
    'CodeRabbit review limit reached. See its PR comment for availability.',
};

export function isCodeRabbitComment(comment) {
  return (
    comment?.user?.type === 'Bot' && comment.user.login === CODERABBIT_LOGIN
  );
}

function noticeBody(body) {
  if (typeof body !== 'string') return null;
  const start = body.indexOf(NOTICE_START);
  if (start === -1) return null;
  const contentStart = start + NOTICE_START.length;
  const end = body.indexOf(NOTICE_END, contentStart);
  return end === -1 ? null : body.slice(contentStart, end);
}

export function hasRateLimitNotice(body) {
  return noticeBody(body) !== null;
}

export function rateLimitFeedback({ pull, repository, check, comments }) {
  const checkedAt = Date.parse(check?.completed_at ?? check?.started_at) || 0;
  let latest;
  for (const comment of comments) {
    if (
      !isCodeRabbitComment(comment) ||
      !Number.isSafeInteger(comment.id) ||
      comment.id < 1
    )
      continue;
    const notice = noticeBody(comment.body);
    if (!notice || REVIEW_RANGE.exec(notice)?.[1] !== pull.head.sha) continue;
    const reportedAt = Date.parse(comment.updated_at ?? comment.created_at);
    if (
      !Number.isFinite(reportedAt) ||
      reportedAt < checkedAt ||
      reportedAt <= (latest?.reportedAt ?? -1)
    )
      continue;
    latest = {
      id: comment.id,
      reportedAt,
      estimate: NEXT_REVIEW.exec(notice)?.[1],
    };
  }
  if (!latest) return null;

  return {
    state: 'pending',
    description: latest.estimate
      ? `CodeRabbit review limit reached. Last reported wait: ${latest.estimate}.`
      : RATE_LIMIT_PENDING.description,
    targetUrl: `https://github.com/${repository}/pull/${pull.number}#issuecomment-${latest.id}`,
  };
}
