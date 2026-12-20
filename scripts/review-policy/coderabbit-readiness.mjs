import { SHA_PATTERN, STATUS_CONTEXT, TARGET_BRANCH } from './constants.mjs';

const CI_WORKFLOW_PATHS = new Set([
  '.github/workflows/application.yml',
  '.github/workflows/security.yml',
  '.github/workflows/terraform.yml',
]);
const REVIEW_CONTEXTS = new Set(['CodeRabbit', STATUS_CONTEXT]);
const TALENTIM_GATE = 'Talentim Experience gate';
const TALENTIM_APP_ID = 6044586;

export function parsePullNumber(value) {
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(number))
    throw new Error('Invalid pull request reference.');
  return number;
}

export function isTargetPull(pull, repository) {
  return (
    pull.state === 'open' &&
    pull.base?.ref === TARGET_BRANCH &&
    pull.base.repo?.full_name === repository &&
    SHA_PATTERN.test(pull.head?.sha)
  );
}

export async function resolveCoderabbitPulls({
  api,
  event,
  eventName,
  repository,
}) {
  if (event.repository?.full_name !== repository)
    throw new Error('Review request event repository does not match.');

  let sha;
  switch (eventName) {
    case 'pull_request_target':
      return [parsePullNumber(event.pull_request?.number)];
    case 'workflow_dispatch':
      return [parsePullNumber(event.inputs?.pull_request)];
    case 'workflow_run': {
      const run = event.workflow_run;
      if (run?.event !== 'pull_request' || !CI_WORKFLOW_PATHS.has(run.path))
        return [];
      sha = run.head_sha;
      break;
    }
    case 'check_run': {
      const check = event.check_run;
      if (check?.app?.id !== TALENTIM_APP_ID || check.name !== TALENTIM_GATE)
        return [];
      sha = check.head_sha;
      break;
    }
    default:
      throw new Error('Unsupported review request event.');
  }
  if (!SHA_PATTERN.test(sha)) throw new Error('Invalid CI commit reference.');

  // GitHub omits workflow_run.pull_requests on runs from forks.
  const pulls = await api.list(`/pulls?state=open&base=${TARGET_BRANCH}`);
  return pulls
    .filter(
      (pull) =>
        isTargetPull(pull, repository) &&
        (pull.head.sha === sha || pull.merge_commit_sha === sha),
    )
    .map((pull) => parsePullNumber(pull.number));
}

export function requiredCiChecks(rules) {
  const required = rules
    .filter((rule) => rule.type === 'required_status_checks')
    .flatMap((rule) => rule.parameters.required_status_checks)
    .filter((check) => !REVIEW_CONTEXTS.has(check.context));
  if (required.length === 0)
    throw new Error('Required CI checks are unavailable.');
  return required;
}

function checkResult(required, { runs, statuses }) {
  const run = runs.reduce((latest, candidate) => {
    if (candidate.name !== required.context) return latest;
    if (
      required.integration_id != null &&
      candidate.app?.id !== required.integration_id
    )
      return latest;
    return !latest || candidate.id > latest.id ? candidate : latest;
  }, null);
  const status = statuses.find(
    (candidate) => candidate.context === required.context,
  );
  const runPassed = run?.status === 'completed' && run.conclusion === 'success';
  // Talentim still has to pass before merging. Its review phase depends on
  // CodeRabbit, so it cannot be a prerequisite for requesting that review.
  const waitingForCodeRabbit =
    required.context === TALENTIM_GATE &&
    required.integration_id === TALENTIM_APP_ID &&
    run?.status === 'in_progress' &&
    run.conclusion === null &&
    run.output?.title === 'Waiting for CodeRabbit';
  return {
    present: Boolean(run || status),
    readyForReview:
      (run
        ? runPassed || waitingForCodeRabbit
        : required.integration_id == null && status?.state === 'success') &&
      (!status || status.state === 'success'),
  };
}

export function ciReadyForReview(required, head, merge) {
  return required.every((check) => {
    const mergeResult = merge && checkResult(check, merge);
    return mergeResult?.present
      ? mergeResult.readyForReview
      : checkResult(check, head).readyForReview;
  });
}
