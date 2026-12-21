import {
  CODERABBIT_APP_ID,
  RELAY_WORKFLOW_PATH,
  SHA_PATTERN,
} from './constants.mjs';
import {
  hasRateLimitNotice,
  isCodeRabbitComment,
} from './rate-limit-feedback.mjs';

function pullNumber(value) {
  if (!/^[1-9]\d*$/.test(String(value)))
    throw new Error('Invalid pull request reference.');
  const number = Number(value);
  if (!Number.isSafeInteger(number))
    throw new Error('Invalid pull request reference.');
  return number;
}

export async function resolveReviewTarget({
  eventName,
  event,
  api,
  repository,
}) {
  if (event.repository?.full_name !== repository)
    throw new Error('Review event repository does not match.');
  switch (eventName) {
    case 'pull_request_target':
      return { kind: 'pull', number: pullNumber(event.pull_request?.number) };
    case 'workflow_dispatch':
      return { kind: 'pull', number: pullNumber(event.inputs?.pull_request) };
    case 'issue_comment':
      if (
        !event.issue?.pull_request ||
        !isCodeRabbitComment(event.comment) ||
        !(
          hasRateLimitNotice(event.comment.body) ||
          hasRateLimitNotice(event.changes?.body?.from)
        )
      )
        return null;
      return { kind: 'pull', number: pullNumber(event.issue.number) };
    case 'workflow_run': {
      const runId = pullNumber(event.workflow_run?.id);
      const run = await api.get(`/actions/runs/${runId}`);
      if (
        run.repository?.full_name !== repository ||
        run.path !== RELAY_WORKFLOW_PATH ||
        run.event !== 'pull_request_review'
      )
        throw new Error('Review relay could not be verified.');
      // GitHub's repository-scoped run path identifies the trusted workflow.
      // Its display name can be a dynamic PR title and is not an identity.
      const match = /^PR ([1-9]\d*)$/.exec(run.display_title ?? '');
      if (!match) throw new Error('Review relay target is invalid.');
      // Only this numeric hint is used; all decisions come from live GitHub data.
      return { kind: 'pull', number: pullNumber(match[1]) };
    }
    case 'check_run':
      if (
        event.check_run?.app?.id !== CODERABBIT_APP_ID ||
        event.check_run.name !== 'CodeRabbit'
      )
        return null;
      if (!SHA_PATTERN.test(event.check_run.head_sha))
        throw new Error('Invalid review commit reference.');
      return { kind: 'commit', sha: event.check_run.head_sha };
    default:
      throw new Error('Unsupported review event.');
  }
}
