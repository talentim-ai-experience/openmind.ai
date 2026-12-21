import { describe, expect, it, vi } from 'vitest';
import { resolveReviewTarget } from './events.mjs';
import { CODERABBIT_APP_ID } from './constants.mjs';
import { REPOSITORY, SHA, rateLimitComment } from './testing/fixtures.mjs';

const RELAY_RUN = {
  repository: { full_name: REPOSITORY },
  name: 'PR 12',
  path: '.github/workflows/review-events.yml',
  event: 'pull_request_review',
  display_title: 'PR 12',
};
function relayApi(run = RELAY_RUN) {
  return {
    get: vi.fn().mockResolvedValueOnce(run),
  };
}

function resolve(eventName, event, api = {}) {
  return resolveReviewTarget({
    eventName,
    event: { repository: { full_name: REPOSITORY }, ...event },
    api,
    repository: REPOSITORY,
  });
}

describe('trusted review events', () => {
  it('accepts only numeric PR identifiers, not shell or path input', async () => {
    expect(
      await resolve('pull_request_target', { pull_request: { number: 12 } }),
    ).toEqual({ kind: 'pull', number: 12 });
    for (const number of ['1/../../x', '1; exit 0', 0, undefined]) {
      await expect(
        resolve('pull_request_target', { pull_request: { number } }),
      ).rejects.toThrow('Invalid pull request reference.');
    }
  });

  it('reads relay identity from GitHub without consuming artifacts or head code', async () => {
    const api = relayApi();
    expect(
      await resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).toEqual({ kind: 'pull', number: 12 });
    expect(api.get.mock.calls).toEqual([['/actions/runs/99']]);
  });

  it.each([
    { repository: { full_name: 'other/repo' } },
    { path: 'untrusted.yml' },
    { event: 'push' },
  ])('rejects untrusted relay run metadata %j', async (metadata) => {
    const api = relayApi({ ...RELAY_RUN, ...metadata });
    await expect(
      resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).rejects.toThrow('Review relay could not be verified.');
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('rejects spoofed payload metadata when the fetched run is untrusted', async () => {
    const api = relayApi({
      ...RELAY_RUN,
      name: 'review-policy-events',
      path: '.github/workflows/untrusted.yml',
    });
    await expect(
      resolve('workflow_run', { workflow_run: { ...RELAY_RUN, id: 99 } }, api),
    ).rejects.toThrow('Review relay could not be verified.');
    expect(api.get.mock.calls).toEqual([['/actions/runs/99']]);
  });

  it('fails closed when the relay run cannot be read', async () => {
    const api = relayApi();
    api.get
      .mockReset()
      .mockRejectedValueOnce(new Error('Workflow run read unavailable.'));
    await expect(
      resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).rejects.toThrow('Workflow run read unavailable.');
  });

  it('rejects invalid relay PR hints after verifying the fetched run', async () => {
    const api = relayApi({ ...RELAY_RUN, display_title: 'PR 12; exit 0' });
    await expect(
      resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).rejects.toThrow('Review relay target is invalid.');
  });

  it.each(['99/../../x', '99; exit 0', 0, undefined])(
    'rejects an invalid relay run reference %j before fetching',
    async (id) => {
      const api = relayApi();
      await expect(
        resolve('workflow_run', { workflow_run: { id } }, api),
      ).rejects.toThrow('Invalid pull request reference.');
      expect(api.get).not.toHaveBeenCalled();
    },
  );

  it('accepts CodeRabbit check events and ignores other source apps', async () => {
    const check_run = {
      name: 'CodeRabbit',
      app: { id: CODERABBIT_APP_ID },
      head_sha: SHA,
    };
    expect(await resolve('check_run', { check_run })).toEqual({
      kind: 'commit',
      sha: SHA,
    });
    expect(
      await resolve('check_run', {
        check_run: { ...check_run, app: { id: 15368 } },
      }),
    ).toBeNull();
  });

  it('refreshes a PR when CodeRabbit adds or removes a quota notice', async () => {
    const issue = { number: 12, pull_request: {} };
    const comment = rateLimitComment();
    expect(await resolve('issue_comment', { issue, comment })).toEqual({
      kind: 'pull',
      number: 12,
    });
    expect(
      await resolve('issue_comment', {
        issue,
        comment: { ...comment, body: 'Review updated' },
        changes: { body: { from: comment.body } },
      }),
    ).toEqual({ kind: 'pull', number: 12 });
    expect(
      await resolve('issue_comment', {
        issue,
        comment: { ...comment, user: { type: 'User', login: 'someone' } },
      }),
    ).toBeNull();
    expect(
      await resolve('issue_comment', { issue: { number: 12 }, comment }),
    ).toBeNull();
  });

  it('rejects mismatched repositories and unsupported events', async () => {
    await expect(
      resolve('pull_request_target', {
        repository: { full_name: 'other/repo' },
      }),
    ).rejects.toThrow('Review event repository does not match.');
    await expect(resolve('push', {})).rejects.toThrow(
      'Unsupported review event.',
    );
  });
});
