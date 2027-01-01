import { describe, expect, it, vi } from 'vitest';
import { reconcileChecksPassed } from './checks-passed.mjs';
import {
  OTHER_SHA,
  REPOSITORY,
  SHA,
  check,
  pull,
} from './testing/fixtures.mjs';

const LABEL = 'Checks passed';
const BOT = { login: 'github-actions[bot]', type: 'Bot' };

function fixture() {
  const pr = pull({
    user: { login: 'contributor' },
    labels: [],
    merge_commit_sha: OTHER_SHA,
  });
  const gate = check({
    name: 'Talentim Experience gate',
    app: { id: 6044586 },
  });
  const runs = [gate, check()];
  const mergeRuns = [];
  const mergeStatuses = [];
  const statuses = [
    { context: 'review-policy', state: 'success', creator: BOT },
  ];
  const rules = [
    {
      type: 'required_status_checks',
      parameters: {
        required_status_checks: [
          { context: 'review-policy', integration_id: 15368 },
          { context: 'CodeRabbit', integration_id: 347564 },
          { context: gate.name, integration_id: gate.app.id },
        ],
      },
    },
  ];
  const comments = [];
  const api = {
    get: vi.fn(async () => globalThis.structuredClone(pr)),
    list: vi.fn(async (path) => {
      switch (path) {
        case '/rules/branches/main':
          return rules;
        case '/issues/1/comments':
          return comments;
        case `/commits/${SHA}/check-runs?filter=all`:
          return runs;
        case `/commits/${OTHER_SHA}/check-runs?filter=all`:
          return mergeRuns;
        case `/commits/${SHA}/statuses`:
          return statuses;
        case `/commits/${OTHER_SHA}/statuses`:
          return mergeStatuses;
        default:
          throw new Error('Unexpected metadata request.');
      }
    }),
    ensureLabel: vi.fn(),
    addLabel: vi.fn(async (_, name) => pr.labels.push({ name })),
    removeLabel: vi.fn(async (_, name) => {
      pr.labels = pr.labels.filter((label) => label.name !== name);
    }),
    writePullComment: vi.fn(async (_, _id, body) =>
      comments.push({ user: BOT, body }),
    ),
  };
  const run = () =>
    reconcileChecksPassed({ api, number: '1', repository: REPOSITORY });
  return {
    api,
    pr,
    gate,
    runs,
    mergeRuns,
    mergeStatuses,
    statuses,
    rules,
    comments,
    run,
  };
}

describe('checks-passed notification', () => {
  it('creates a green label and mentions the live PR author once across reruns and head changes', async () => {
    const { api, pr, runs, mergeRuns, mergeStatuses, statuses, comments, run } =
      fixture();
    comments.push({
      user: pr.user,
      body: '<!-- openmind-checks-passed -->\nexisting comment',
    });
    await run();
    await run();
    expect(api.ensureLabel).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: LABEL, color: '0e8a16' }),
    );
    expect(api.addLabel).toHaveBeenCalledExactlyOnceWith(1, LABEL);
    pr.head.sha = OTHER_SHA;
    pr.merge_commit_sha = null;
    await run();
    expect(pr.labels).toEqual([]);
    mergeRuns.push(...runs.map((run) => ({ ...run, head_sha: OTHER_SHA })));
    mergeStatuses.push(...statuses);
    mergeRuns[0].status = 'in_progress';
    await run();
    expect(pr.labels).toEqual([]);
    mergeRuns[0].status = 'completed';
    await run();
    expect(pr.labels).toEqual([{ name: LABEL }]);
    expect(api.writePullComment).toHaveBeenCalledTimes(1);
    expect(comments[1].body).toContain(
      '@contributor All your checks passed! Now go to the [Talentim Sprints page](https://app.talentim.ai/en/experience/sprints) and merge your PR!',
    );
  });

  it.each([
    ['missing CodeRabbit', ({ runs }) => runs.pop()],
    [
      'pending review policy',
      ({ statuses }) => {
        statuses[0].state = 'pending';
      },
    ],
    [
      'wrong policy publisher',
      ({ statuses }) => {
        statuses[0].creator = { login: 'contributor' };
      },
    ],
    [
      'wrong gate app',
      ({ gate }) => {
        gate.app.id = 1;
      },
    ],
    [
      'waiting for CodeRabbit',
      ({ gate }) =>
        Object.assign(gate, {
          status: 'in_progress',
          conclusion: null,
          output: { title: 'Waiting for CodeRabbit' },
        }),
    ],
    [
      'failed merge check',
      ({ gate, mergeRuns }) =>
        mergeRuns.push({ ...gate, head_sha: OTHER_SHA, conclusion: 'failure' }),
    ],
    [
      'newer cancelled check',
      ({ gate, runs }) =>
        runs.push({ ...gate, id: gate.id + 1, conclusion: 'cancelled' }),
    ],
    ['missing rules', ({ rules }) => rules.pop()],
    [
      'draft PR',
      ({ pr }) => {
        pr.draft = true;
      },
    ],
    [
      'closed PR',
      ({ pr }) => {
        pr.state = 'closed';
      },
    ],
    [
      'retargeted PR',
      ({ pr }) => {
        pr.base.ref = 'other';
      },
    ],
  ])(
    'removes only its own label and sends no comment for %s',
    async (_, change) => {
      const state = fixture();
      state.pr.labels.push({ name: LABEL }, { name: 'review-ready' });
      change(state);
      await state.run();
      expect(state.pr.labels).toEqual([{ name: 'review-ready' }]);
      expect(state.api.writePullComment).not.toHaveBeenCalled();
    },
  );

  it('clears a stale label when GitHub cannot supply check evidence', async () => {
    const { api, pr, run } = fixture();
    pr.labels.push({ name: LABEL });
    api.list.mockRejectedValueOnce(new Error('Unavailable'));
    await expect(run()).rejects.toThrow('Unavailable');
    expect(pr.labels).toEqual([]);
    expect(api.writePullComment).not.toHaveBeenCalled();
  });

  it('rechecks the PR head after labeling and suppresses stale notifications', async () => {
    const { api, pr, run } = fixture();
    api.addLabel.mockImplementationOnce(async (_, name) => {
      pr.labels.push({ name });
      pr.head.sha = OTHER_SHA;
    });
    await run();
    expect(pr.labels).toEqual([]);
    expect(api.writePullComment).not.toHaveBeenCalled();
  });
});
