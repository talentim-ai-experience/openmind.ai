export function requiredStatusChecks(rules) {
  return rules
    .filter((rule) => rule.type === 'required_status_checks')
    .flatMap((rule) => rule.parameters.required_status_checks);
}

export async function readChecks(api, sha) {
  const [runs, statuses] = await Promise.all([
    api.list(`/commits/${sha}/check-runs?filter=all`, 'check_runs'),
    api.list(`/commits/${sha}/statuses`),
  ]);
  return { sha, runs: runs.filter((run) => run.head_sha === sha), statuses };
}

export function latestResults(required, { runs, statuses }) {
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
  return { run, status };
}

function passed(required, { run, status }) {
  if (status && status.state !== 'success') return false;
  if (run) return run.status === 'completed' && run.conclusion === 'success';
  if (!status) return false;
  // The review policy publishes a commit status using the Actions token.
  // Legacy status records expose the creator, but no integration ID.
  return (
    required.integration_id == null ||
    (required.integration_id === 15368 &&
      status.creator?.login === 'github-actions[bot]' &&
      status.creator.type === 'Bot')
  );
}

export function allRequiredChecksPassed(rules, head, merge) {
  const required = requiredStatusChecks(rules);
  return (
    required.length > 0 &&
    required.every((check) => {
      const merged = merge && latestResults(check, merge);
      const results =
        merged?.run || merged?.status ? merged : latestResults(check, head);
      return passed(check, results);
    })
  );
}
