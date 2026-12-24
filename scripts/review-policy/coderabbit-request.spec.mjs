import { describe, expect, it, vi } from 'vitest';
import { resolveCoderabbitPulls } from './coderabbit-readiness.mjs';
import { requestCoderabbitAfterCi } from './coderabbit-request.mjs';
import {
  botReview,
  rateLimitComment,
  check,
  OTHER_SHA,
  pull,
  REPOSITORY,
  SHA,
} from './testing/fixtures.mjs';

const ACTIONS_APP = 15368;
const TALENTIM_APP = 6044586;
const TALENTIM_CHECK = 'Talentim Experience gate';
const LABEL = { name: 'review-ready' };
const WAITING_FOR_CODERABBIT = {
  status: 'in_progress',
  conclusion: null,
  output: { title: 'Waiting for CodeRabbit' },
};
const RULES = [
  {
    type: 'required_status_checks',
    parameters: {
      required_status_checks: [
        { context: 'build', integration_id: ACTIONS_APP },
        { context: TALENTIM_CHECK, integration_id: TALENTIM_APP },
        { context: 'CodeRabbit', integration_id: 347564 },
        { context: 'review-policy', integration_id: ACTIONS_APP },
      ],
    },
  },
];

function ciRun(name, app, overrides = {}) {
  return check({ name, app: { id: app }, ...overrides });
}

function fixture({
  stars = 10,
  draft = false,
  labels = [],
  rules = RULES,
  reviews = [],
  startReview = true,
} = {}) {
  const target = pull({ draft, labels, merge_commit_sha: null });
  const runs = new Map([
    [SHA, [ciRun('build', ACTIONS_APP), ciRun(TALENTIM_CHECK, TALENTIM_APP)]],
  ]);
  const statuses = new Map();
  const comments = [];
  const wait = vi.fn(async () => {});
  const api = {
    get: vi.fn(async (path) => {
      switch (path) {
        case '/pulls/1':
          return { ...target };
        case '/rules/branches/main':
          return rules;
        case '':
          return { private: false, stargazers_count: stars };
        default:
          throw new Error(`Unexpected GET ${path}`);
      }
    }),
    list: vi.fn(async (path) => {
      if (path === '/pulls/1/reviews') return reviews;
      if (path === '/issues/1/comments') return comments;
      const [, sha, name] =
        /^\/commits\/([a-f0-9]{40})\/(statuses|check-runs\?(?:check_name=CodeRabbit&)?filter=all)$/.exec(
          path,
        );
      return (name === 'statuses' ? statuses : runs).get(sha) ?? [];
    }),
    ensureLabel: vi.fn(async () => {}),
    writePullComment: vi.fn(async (_number, id, body) => {
      const comment = comments.find((item) => item.id === id);
      if (comment) {
        comment.body = body;
        return;
      }
      comments.push({
        id: 1,
        body,
        user: { login: 'github-actions[bot]', type: 'Bot' },
      });
    }),
    removeLabel: vi.fn(async () => {
      target.labels = [];
    }),
    addLabel: vi.fn(async () => {
      target.labels = [LABEL];
      if (startReview) {
        runs.get(target.head.sha).push(
          check({
            id: 20,
            head_sha: target.head.sha,
            status: 'in_progress',
            conclusion: null,
          }),
        );
      }
      return target.labels;
    }),
    publishStatus: vi.fn(async (sha, context, decision) => {
      const status = {
        context,
        state: decision.state,
        creator: null,
      };
      statuses.set(sha, [status, ...(statuses.get(sha) ?? [])]);
    }),
  };
  return {
    api,
    target,
    runs,
    statuses,
    wait,
    comments,
    reconcile: (manual = false) =>
      requestCoderabbitAfterCi({
        api,
        repository: REPOSITORY,
        number: 1,
        manual,
        wait,
      }),
  };
}

describe('CodeRabbit request targets', () => {
  it('finds a fork PR by head SHA when a completed workflow has no PR references', async () => {
    const api = {
      list: vi.fn(async () => [
        pull(),
        pull({ number: 2, head: { sha: OTHER_SHA } }),
        pull({ number: 3, state: 'closed' }),
      ]),
    };
    const event = {
      repository: { full_name: REPOSITORY },
      workflow_run: {
        path: '.github/workflows/application.yml',
        event: 'pull_request',
        head_sha: SHA,
        pull_requests: [],
      },
    };
    expect(
      await resolveCoderabbitPulls({
        api,
        event,
        eventName: 'workflow_run',
        repository: REPOSITORY,
      }),
    ).toEqual([1]);
    event.workflow_run.event = 'push';
    expect(
      await resolveCoderabbitPulls({
        api,
        event,
        eventName: 'workflow_run',
        repository: REPOSITORY,
      }),
    ).toEqual([]);
  });

  it('uses the Talentim check from its own app as a hint for the current test merge commit', async () => {
    const api = {
      list: vi.fn(async () => [pull({ merge_commit_sha: OTHER_SHA })]),
    };
    const event = {
      repository: { full_name: REPOSITORY },
      check_run: ciRun(TALENTIM_CHECK, TALENTIM_APP, { head_sha: OTHER_SHA }),
    };
    expect(
      await resolveCoderabbitPulls({
        api,
        event,
        eventName: 'check_run',
        repository: REPOSITORY,
      }),
    ).toEqual([1]);
    event.check_run.app.id = ACTIONS_APP;
    expect(
      await resolveCoderabbitPulls({
        api,
        event,
        eventName: 'check_run',
        repository: REPOSITORY,
      }),
    ).toEqual([]);
  });
});

describe('requesting a CodeRabbit review after CI', () => {
  it.each([9, 0])('leaves the review manual at %s stars', async (stars) => {
    const { api, reconcile } = fixture({ stars });
    expect(await reconcile()).toBe('manual-review');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it.each(['failure', 'skipped', 'neutral', 'cancelled'])(
    'waits for a successful required check instead of %s',
    async (conclusion) => {
      const { api, runs, reconcile } = fixture();
      runs
        .get(SHA)
        .push(ciRun(TALENTIM_CHECK, TALENTIM_APP, { id: 11, conclusion }));
      expect(await reconcile()).toBe('waiting-for-ci');
      expect(api.addLabel).not.toHaveBeenCalled();
    },
  );

  it('requires the configured app and ignores successes on another commit', async () => {
    const { api, runs, reconcile } = fixture();
    runs.set(SHA, [
      ciRun('build', ACTIONS_APP),
      ciRun(TALENTIM_CHECK, ACTIONS_APP),
      ciRun(TALENTIM_CHECK, TALENTIM_APP, { head_sha: OTHER_SHA }),
    ]);
    expect(await reconcile()).toBe('waiting-for-ci');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('requests review when the trusted Talentim check is waiting for CodeRabbit', async () => {
    const { api, runs, reconcile } = fixture();
    runs.set(SHA, [
      ciRun('build', ACTIONS_APP),
      ciRun(TALENTIM_CHECK, TALENTIM_APP, WAITING_FOR_CODERABBIT),
    ]);
    expect(await reconcile()).toBe('requested');
    expect(api.addLabel).toHaveBeenCalledWith(1, LABEL.name);
  });

  it.each([
    {
      status: 'in_progress',
      conclusion: null,
      output: { title: 'Validating task assignment' },
    },
    { ...WAITING_FOR_CODERABBIT, status: 'queued' },
    { ...WAITING_FOR_CODERABBIT, status: 'completed', conclusion: 'failure' },
  ])(
    'waits when the Talentim check is $status with $output.title',
    async (gate) => {
      const { api, runs, reconcile } = fixture();
      runs.set(SHA, [
        ciRun('build', ACTIONS_APP),
        ciRun(TALENTIM_CHECK, TALENTIM_APP, gate),
      ]);
      expect(await reconcile()).toBe('waiting-for-ci');
      expect(api.addLabel).not.toHaveBeenCalled();
    },
  );

  it('still waits for independent CI when Talentim is ready for CodeRabbit', async () => {
    const { api, runs, reconcile } = fixture();
    runs.set(SHA, [
      ciRun('build', ACTIONS_APP, { conclusion: 'failure' }),
      ciRun(TALENTIM_CHECK, TALENTIM_APP, WAITING_FOR_CODERABBIT),
    ]);
    expect(await reconcile()).toBe('waiting-for-ci');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('rejects the waiting message from a different app', async () => {
    const { api, runs, reconcile } = fixture();
    runs.set(SHA, [
      ciRun('build', ACTIONS_APP),
      ciRun(TALENTIM_CHECK, ACTIONS_APP, WAITING_FOR_CODERABBIT),
    ]);
    expect(await reconcile()).toBe('waiting-for-ci');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('uses a current test merge result before falling back to the head result', async () => {
    const { api, target, runs, reconcile } = fixture();
    target.merge_commit_sha = OTHER_SHA;
    runs.set(OTHER_SHA, [
      ciRun('build', ACTIONS_APP, {
        head_sha: OTHER_SHA,
        conclusion: 'failure',
      }),
    ]);
    expect(await reconcile()).toBe('waiting-for-ci');
    expect(api.addLabel).not.toHaveBeenCalled();
    runs.set(OTHER_SHA, [ciRun('build', ACTIONS_APP, { head_sha: OTHER_SHA })]);
    expect(await reconcile()).toBe('requested');
  });

  it('requests one incremental review after CI on the next head and releases the label before the next push', async () => {
    const reviews = [];
    const { api, target, runs, reconcile } = fixture({ reviews });
    expect(await reconcile()).toBe('requested');
    expect(target.labels).toEqual([]);
    reviews.push(botReview({ state: 'CHANGES_REQUESTED' }));
    expect(await reconcile()).toBe('already-requested');
    expect(api.addLabel).toHaveBeenCalledTimes(1);
    target.head = { sha: OTHER_SHA };
    expect(await reconcile()).toBe('waiting-for-ci');
    expect(api.removeLabel).toHaveBeenCalledWith(1, LABEL.name);
    runs.set(OTHER_SHA, [
      ciRun('build', ACTIONS_APP, { head_sha: OTHER_SHA }),
      ciRun(TALENTIM_CHECK, TALENTIM_APP, { head_sha: OTHER_SHA }),
    ]);
    expect(await reconcile()).toBe('requested');
    expect(target.labels).toEqual([]);
    expect(await reconcile()).toBe('already-requested');
    expect(api.addLabel).toHaveBeenCalledTimes(2);
  });

  it('waits for a fresh official check on the requested head before removing the label', async () => {
    const { target, runs, wait, reconcile } = fixture({ startReview: false });
    runs.get(SHA).push(check({ conclusion: 'skipped' }));
    wait
      .mockImplementationOnce(async () => {
        runs
          .get(SHA)
          .push(
            check({ id: 15, conclusion: 'skipped' }),
            check({ id: 18, head_sha: OTHER_SHA }),
            check({ id: 22, app: { id: ACTIONS_APP } }),
          );
      })
      .mockImplementationOnce(async () => {
        expect(target.labels).toEqual([LABEL]);
        runs.get(SHA).push(check({ id: 19 }));
      });
    expect(await reconcile()).toBe('requested');
    expect(wait).toHaveBeenCalledTimes(2);
    expect(target.labels).toEqual([]);
  });

  it('keeps the request pending until a delayed official scan starts', async () => {
    const { api, target, runs, wait, statuses, reconcile } = fixture({
      startReview: false,
    });
    let elapsed = 0;
    wait.mockImplementation(async (ms) => {
      expect(target.labels).toEqual([LABEL]);
      expect(statuses.get(SHA)[0].state).toBe('pending');
      elapsed += ms;
      if (elapsed >= 90000) runs.get(SHA).push(check());
    });
    expect(await reconcile()).toBe('requested');
    expect(statuses.get(SHA)[0].state).toBe('success');
    expect(api.addLabel).toHaveBeenCalledTimes(1);
    expect(target.labels).toEqual([]);
  });

  it('bounds retries across CI events, cleans up every attempt and exposes failure', async () => {
    const { target, api, wait, statuses, reconcile } = fixture({
      startReview: false,
    });
    const windows = [0, 0, 0];
    const delays = [];
    wait.mockImplementation(async (ms) => {
      if (target.labels.length)
        windows[api.addLabel.mock.calls.length - 1] += ms;
      else delays.push(ms);
    });
    expect(await reconcile()).toBe('start-unconfirmed');
    expect(windows).toEqual([120000, 120000, 120000]);
    expect(delays).toEqual([15000, 30000]);
    expect(target.labels).toEqual([]);
    expect(statuses.get(SHA).map((status) => status.state)).toEqual([
      'failure',
      'pending',
      'pending',
      'pending',
    ]);
    expect(await reconcile()).toBe('retry-exhausted');
    expect(api.addLabel).toHaveBeenCalledTimes(3);
    expect(api.removeLabel).toHaveBeenCalledTimes(3);
    expect(api.writePullComment).toHaveBeenCalledTimes(1);
  });

  it('retries a skipped label trigger and stops after the next scan starts', async () => {
    const { api, runs, target, wait, reconcile } = fixture({
      startReview: false,
    });
    runs.get(SHA).push(check({ conclusion: 'skipped' }));
    wait.mockImplementation(async () => {
      if (target.labels.length && api.addLabel.mock.calls.length === 2)
        runs
          .get(SHA)
          .push(check({ id: 30, status: 'in_progress', conclusion: null }));
    });
    expect(await reconcile()).toBe('requested');
    expect(api.addLabel).toHaveBeenCalledTimes(2);
    expect(target.labels).toEqual([]);
  });

  it.each(['success', 'failure'])(
    'allows manual recovery from a recorded %s without duplicating a scan',
    async (state) => {
      const { api, statuses, runs, reconcile } = fixture();
      statuses.set(SHA, [{ context: 'coderabbit-request/pr-1', state }]);
      runs.get(SHA).push(check({ conclusion: 'skipped' }));
      await reconcile();
      expect(api.addLabel).not.toHaveBeenCalled();
      expect(await reconcile(true)).toBe('requested');
      expect(await reconcile(true)).toBe('already-requested');
      expect(api.addLabel).toHaveBeenCalledTimes(1);
    },
  );

  it('does not bypass required CI on manual recovery', async () => {
    const { api, statuses, runs, reconcile } = fixture();
    statuses.set(SHA, [
      { context: 'coderabbit-request/pr-1', state: 'failure' },
    ]);
    runs
      .get(SHA)
      .push(ciRun('build', ACTIONS_APP, { id: 11, conclusion: 'failure' }));
    expect(await reconcile(true)).toBe('waiting-for-ci');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('catches a scan starting while the request is being recorded', async () => {
    const { api, runs, reconcile, statuses } = fixture();
    api.writePullComment.mockImplementationOnce(async () => {
      runs.get(SHA).push(check({ status: 'in_progress', conclusion: null }));
    });
    expect(await reconcile()).toBe('requested');
    expect(statuses.get(SHA)[0].state).toBe('success');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('does not retry an explicit failure from CodeRabbit', async () => {
    const { api, runs, wait, reconcile, statuses } = fixture({
      startReview: false,
    });
    wait.mockImplementationOnce(async () => {
      runs.get(SHA).push(check({ conclusion: 'failure' }));
    });
    expect(await reconcile()).toBe('check-failed');
    expect(statuses.get(SHA)[0].state).toBe('failure');
    expect(api.addLabel).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['late check', 'requested', ({ runs }) => runs.get(SHA).push(check())],
    [
      'late review',
      'requested',
      ({ reviews }) => reviews.push(botReview({ state: 'CHANGES_REQUESTED' })),
    ],
    [
      'new push',
      'head-changed',
      ({ target }) => {
        target.head = { sha: OTHER_SHA };
      },
    ],
    [
      'draft',
      'head-changed',
      ({ target }) => {
        target.draft = true;
      },
    ],
    [
      'new merge',
      'head-changed',
      ({ target }) => {
        target.merge_commit_sha = OTHER_SHA;
      },
    ],
    [
      'CI regression',
      'waiting-for-ci',
      ({ runs }) =>
        runs
          .get(SHA)
          .push(ciRun('build', ACTIONS_APP, { id: 11, conclusion: 'failure' })),
    ],
    [
      'quota notice',
      'rate-limited',
      ({ comments }) => comments.push(rateLimitComment()),
    ],
  ])(
    'checks for %s during backoff before sending another label',
    async (_, expected, change) => {
      const reviews = [];
      const scenario = fixture({ reviews, startReview: false });
      const { target, api, wait, reconcile } = scenario;
      wait.mockImplementation(async () => {
        if (!target.labels.length) change({ ...scenario, reviews });
      });
      expect(await reconcile()).toBe(expected);
      expect(api.addLabel).toHaveBeenCalledTimes(1);
      expect(target.labels).toEqual([]);
    },
  );

  it('recovers an interrupted final attempt without resetting the budget', async () => {
    const { target, api, statuses, reconcile } = fixture({
      startReview: false,
      labels: [LABEL],
    });
    statuses.set(
      SHA,
      Array(3).fill({ context: 'coderabbit-request/pr-1', state: 'pending' }),
    );
    expect(await reconcile()).toBe('start-unconfirmed');
    expect(statuses.get(SHA)[0].state).toBe('failure');
    expect(api.addLabel).not.toHaveBeenCalled();
    expect(target.labels).toEqual([]);
  });

  it('recognizes a delayed scan after exhaustion without sending a fourth request', async () => {
    const { api, runs, statuses, reconcile } = fixture({ startReview: false });
    expect(await reconcile()).toBe('start-unconfirmed');
    runs.get(SHA).push(check());
    expect(await reconcile()).toBe('already-requested');
    expect(statuses.get(SHA)[0].state).toBe('success');
    expect(api.addLabel).toHaveBeenCalledTimes(3);
  });

  it('stops when the official check reports a quota limit', async () => {
    const { api, runs, statuses, wait, reconcile } = fixture({
      startReview: false,
    });
    wait.mockImplementationOnce(async () => {
      runs.get(SHA).push(
        check({
          conclusion: 'skipped',
          output: { title: 'Review rate limited' },
        }),
      );
    });
    expect(await reconcile()).toBe('rate-limited');
    expect(statuses.get(SHA)[0].state).toBe('failure');
    expect(api.addLabel).toHaveBeenCalledTimes(1);
  });

  it('waits for a queued scan without dispatching a duplicate', async () => {
    const { api, runs, wait, reconcile } = fixture();
    const queued = check({ status: 'queued', conclusion: null });
    runs.get(SHA).push(queued);
    wait.mockImplementationOnce(async () => {
      queued.status = 'in_progress';
    });
    expect(await reconcile(true)).toBe('already-running');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('removes the label even when observing the check fails', async () => {
    const { target, wait, reconcile } = fixture();
    wait.mockRejectedValueOnce(new Error('interrupted'));
    await expect(reconcile()).rejects.toThrow('interrupted');
    expect(target.labels).toEqual([]);
  });

  it('cleans up when the head changes while waiting for the check', async () => {
    const { target, wait, reconcile } = fixture();
    wait.mockImplementationOnce(async () => {
      target.head = { sha: OTHER_SHA };
    });
    expect(await reconcile()).toBe('head-changed');
    expect(target.labels).toEqual([]);
    expect(await reconcile()).toBe('waiting-for-ci');
  });

  it('does not duplicate a review already in progress', async () => {
    const { api, runs, reconcile } = fixture();
    runs.get(SHA).push(check({ status: 'in_progress', conclusion: null }));
    expect(await reconcile()).toBe('already-running');
    expect(api.addLabel).not.toHaveBeenCalled();
  });

  it('cleans a previously recorded label without requesting another review', async () => {
    const { api, target, reconcile } = fixture();
    expect(await reconcile()).toBe('requested');
    target.labels = [LABEL];
    expect(await reconcile()).toBe('already-requested');
    expect(target.labels).toEqual([]);
    expect(api.addLabel).toHaveBeenCalledTimes(1);
  });

  it('recovers a completed label write without requesting a duplicate review', async () => {
    const { api, reconcile } = fixture();
    api.publishStatus.mockImplementationOnce(
      api.publishStatus.getMockImplementation(),
    );
    api.publishStatus.mockRejectedValueOnce(new Error('GitHub unavailable'));
    await expect(reconcile()).rejects.toThrow();
    expect(await reconcile()).toBe('already-requested');
    expect(api.addLabel).toHaveBeenCalledTimes(1);
  });

  it('recovers a successful label write before a draft transition removes it', async () => {
    const { api, target, reconcile, statuses } = fixture();
    api.publishStatus.mockImplementationOnce(
      api.publishStatus.getMockImplementation(),
    );
    api.publishStatus.mockRejectedValueOnce(new Error('GitHub unavailable'));
    await expect(reconcile()).rejects.toThrow();
    target.draft = true;
    expect(await reconcile()).toBe('draft');
    expect(statuses.get(SHA)[0].state).toBe('success');
    expect(api.removeLabel).toHaveBeenCalledWith(1, LABEL.name);
    target.draft = false;
    expect(await reconcile()).toBe('already-requested');
    expect(api.addLabel).toHaveBeenCalledTimes(1);
  });

  it('does not use another commit’s label to complete an interrupted request', async () => {
    const { api, target, runs, reconcile, statuses } = fixture();
    const writeComment = api.writePullComment.getMockImplementation();
    api.writePullComment.mockImplementationOnce(async (...args) => {
      await writeComment(...args);
      target.head = { sha: OTHER_SHA };
    });
    expect(await reconcile()).toBe('head-changed');
    expect(statuses.get(SHA)[0].state).toBe('pending');
    expect(api.addLabel).not.toHaveBeenCalled();

    runs.set(OTHER_SHA, [
      ciRun('build', ACTIONS_APP, { head_sha: OTHER_SHA }),
      ciRun(TALENTIM_CHECK, TALENTIM_APP, { head_sha: OTHER_SHA }),
    ]);
    expect(await reconcile()).toBe('requested');
    target.head = { sha: SHA };
    expect(await reconcile()).toBe('requested');
    expect(api.addLabel).toHaveBeenCalledTimes(2);
    expect(api.removeLabel).toHaveBeenCalledWith(1, LABEL.name);
  });

  it('rechecks the head before writing the label and cleans up a racing push', async () => {
    const before = fixture();
    before.api.ensureLabel.mockImplementation(async () => {
      before.target.head = { sha: OTHER_SHA };
    });
    expect(await before.reconcile()).toBe('head-changed');
    expect(before.api.addLabel).not.toHaveBeenCalled();
    const during = fixture();
    during.api.addLabel.mockImplementation(async () => {
      during.target.head = { sha: OTHER_SHA };
      during.target.labels = [LABEL];
      return [LABEL];
    });
    expect(await during.reconcile()).toBe('head-changed');
    expect(during.api.removeLabel).toHaveBeenCalledWith(1, LABEL.name);
    expect(during.statuses.get(SHA)[0].state).toBe('pending');
  });

  it('skips drafts and heads already reviewed by CodeRabbit', async () => {
    const draft = fixture({ draft: true, labels: [LABEL] });
    expect(await draft.reconcile()).toBe('draft');
    expect(draft.api.removeLabel).toHaveBeenCalledWith(1, LABEL.name);
    const reviewed = fixture({ reviews: [botReview()] });
    expect(await reviewed.reconcile()).toBe('already-reviewed');
    expect(reviewed.api.addLabel).not.toHaveBeenCalled();
  });

  it('fails closed when the required CI rules cannot be established', async () => {
    const { api, reconcile } = fixture({ rules: [] });
    await expect(reconcile()).rejects.toThrow(
      'Required CI checks are unavailable.',
    );
    expect(api.addLabel).not.toHaveBeenCalled();
  });
});
