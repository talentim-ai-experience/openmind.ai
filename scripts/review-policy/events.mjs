import {
  CODERABBIT_APP_ID,
  RELAY_WORKFLOW_NAME,
  RELAY_WORKFLOW_PATH,
  SHA_PATTERN,
} from './constants.mjs';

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
    case 'workflow_run': {
      const runId = pullNumber(event.workflow_run?.id);
      const run = await api.get(`/actions/runs/${runId}`);
      if (
        run.repository?.full_name !== repository ||
        run.path !== RELAY_WORKFLOW_PATH ||
        run.event !== 'pull_request_review' ||
        !Number.isSafeInteger(run.workflow_id) ||
        run.workflow_id <= 0
      )
        throw new Error('Review relay could not be verified.');
      // Run names can be dynamic PR titles; verify the canonical workflow.
      const workflow = await api.get(`/actions/workflows/${run.workflow_id}`);
      if (
        workflow?.id !== run.workflow_id ||
        workflow.name !== RELAY_WORKFLOW_NAME ||
        workflow.path !== RELAY_WORKFLOW_PATH
      )
        throw new Error('Review relay could not be verified.');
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
