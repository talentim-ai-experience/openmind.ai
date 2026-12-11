import { describe, expect, it, vi } from 'vitest';
import { resolveReviewTarget } from './events.mjs';
import { CODERABBIT_APP_ID } from './constants.mjs';
import { REPOSITORY, SHA } from './testing/fixtures.mjs';

const RELAY_RUN = {
  repository: { full_name: REPOSITORY },
  name: 'PR 12',
  workflow_id: 27,
  path: '.github/workflows/review-events.yml',
  event: 'pull_request_review',
  display_title: 'PR 12',
};
const RELAY_WORKFLOW = {
  id: 27,
  name: 'review-policy-events',
  path: '.github/workflows/review-events.yml',
};

function relayApi(run = RELAY_RUN, workflow = RELAY_WORKFLOW) {
  return {
    get: vi.fn().mockResolvedValueOnce(run).mockResolvedValueOnce(workflow),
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
    expect(api.get.mock.calls).toEqual([
      ['/actions/runs/99'],
      ['/actions/workflows/27'],
    ]);
  });

  it.each([
    { repository: { full_name: 'other/repo' } },
    { path: 'untrusted.yml' },
    { event: 'push' },
    { workflow_id: undefined },
    { workflow_id: '27/../../x' },
    { workflow_id: '27' },
    { workflow_id: 0 },
    { workflow_id: -1 },
    { workflow_id: 2.7 },
    { workflow_id: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects untrusted relay run metadata %j', async (metadata) => {
    const api = relayApi({ ...RELAY_RUN, ...metadata });
    await expect(
      resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).rejects.toThrow('Review relay could not be verified.');
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it.each([
    { id: 28 },
    { name: 'untrusted-workflow' },
    { path: '.github/workflows/untrusted.yml' },
  ])(
    'rejects spoofed run names with untrusted canonical metadata %j',
    async (metadata) => {
      const api = relayApi(
        { ...RELAY_RUN, name: 'review-policy-events' },
        { ...RELAY_WORKFLOW, ...metadata },
      );
      await expect(
        resolve('workflow_run', { workflow_run: { id: 99 } }, api),
      ).rejects.toThrow('Review relay could not be verified.');
    },
  );

  it('fails closed when canonical workflow metadata cannot be read', async () => {
    const api = relayApi();
    api.get
      .mockReset()
      .mockResolvedValueOnce(RELAY_RUN)
      .mockRejectedValueOnce(new Error('Workflow read unavailable.'));
    await expect(
      resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).rejects.toThrow('Workflow read unavailable.');
  });

  it('rejects invalid relay PR hints after verifying the canonical workflow', async () => {
    const api = relayApi({ ...RELAY_RUN, display_title: 'PR 12; exit 0' });
    await expect(
      resolve('workflow_run', { workflow_run: { id: 99 } }, api),
    ).rejects.toThrow('Review relay target is invalid.');
  });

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
