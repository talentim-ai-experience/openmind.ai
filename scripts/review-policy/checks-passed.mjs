import { isTargetPull, parsePullNumber } from './coderabbit-readiness.mjs';
import { SHA_PATTERN, TARGET_BRANCH } from './constants.mjs';
import { allRequiredChecksPassed, readChecks } from './required-checks.mjs';

const LABEL = {
  name: 'Checks passed',
  color: '0e8a16',
  description:
    'All required checks passed for the current pull request commit.',
};
const COMMENT_MARKER = '<!-- openmind-checks-passed -->';
const SPRINTS_URL = 'https://app.talentim.ai/en/experience/sprints';

function eligible(pull, repository) {
  return isTargetPull(pull, repository) && pull.draft === false;
}

function hasLabel(pull) {
  return pull.labels.some((label) => label.name === LABEL.name);
}

export async function reconcileChecksPassed({ api, repository, number }) {
  const pr = parsePullNumber(number);
  const path = `/pulls/${pr}`;
  const pull = await api.get(path);
  async function clearLabel() {
    await api.removeLabel(pr, LABEL.name);
  }
  if (!eligible(pull, repository)) {
    if (hasLabel(pull)) await clearLabel();
    return;
  }
  const sha = pull.head.sha;
  const mergeSha = pull.merge_commit_sha;
  async function current() {
    const live = await api.get(path);
    return (
      eligible(live, repository) &&
      live.head.sha === sha &&
      live.merge_commit_sha === mergeSha
    );
  }
  try {
    const [rules, head, merge] = await Promise.all([
      api.list(`/rules/branches/${TARGET_BRANCH}`),
      readChecks(api, sha),
      SHA_PATTERN.test(mergeSha) && mergeSha !== sha
        ? readChecks(api, mergeSha)
        : null,
    ]);
    if (!allRequiredChecksPassed(rules, head, merge)) {
      if (hasLabel(pull)) await clearLabel();
      return;
    }
    const comments = await api.list(`/issues/${pr}/comments`);
    const notified = comments.some(
      (comment) =>
        comment.user?.login === 'github-actions[bot]' &&
        comment.user.type === 'Bot' &&
        comment.body?.startsWith(COMMENT_MARKER + '\n'),
    );
    if (!hasLabel(pull)) await api.ensureLabel(LABEL);
    if (!(await current())) return clearLabel();
    if (!hasLabel(pull)) await api.addLabel(pr, LABEL.name);
    if (!(await current())) return clearLabel();
    if (!notified) {
      const body = [
        COMMENT_MARKER,
        `@${pull.user.login} All your checks passed! Now go to the [Talentim Sprints page](${SPRINTS_URL}) and merge your PR!`,
        '',
        `Checks passed for \`${sha.slice(0, 12)}\`.`,
      ].join('\n');
      await api.writePullComment(pr, undefined, body);
    }
  } catch (error) {
    await clearLabel();
    throw error;
  }
}
