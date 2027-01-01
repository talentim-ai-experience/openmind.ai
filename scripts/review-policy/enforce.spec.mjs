import { afterEach, describe, expect, it, vi } from 'vitest';
import { enforceReviewPolicy } from './enforce.mjs';
import {
  OTHER_SHA,
  REPOSITORY,
  SHA,
  botReview,
  check,
  pull,
  rateLimitComment,
} from './testing/fixtures.mjs';

function apiFixture() {
  return {
    get: vi.fn().mockResolvedValue(pull()),
    publish: vi.fn().mockResolvedValue({}),
    list: vi.fn(async (path) => {
      if (path.startsWith('/pulls?')) return [pull()];
      if (path.startsWith('/commits/')) return [check()];
      return [botReview()];
    }),
  };
}

function enforce(api, target = { kind: 'pull', number: 1 }, wait) {
  return enforceReviewPolicy({ api, repository: REPOSITORY, target, wait });
}

describe('CodeRabbit check completion before a GitHub review', () => {
  const target = { kind: 'commit', sha: SHA };

  function afterScan() {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:50Z'));
    const api = apiFixture();
    const checks = [check(), check({ id: 5, conclusion: 'skipped' })];
    const reviews = [];
    const comments = [];
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull()];
      if (path.startsWith('/commits/')) return checks;
      if (path === '/pulls/1/reviews') return reviews;
      if (path === '/issues/1/comments') return comments;
      throw new Error('Unexpected metadata request.');
    });
    const wait = vi.fn(async (ms) => vi.advanceTimersByTime(ms));
    return { api, wait, checks, reviews, comments };
  }

  afterEach(() => vi.useRealTimers());

  it('reports the missing review after one grace period and accepts a later approval event', async () => {
    const { api, wait, reviews } = afterScan();
    await enforce(api, target, wait);
    expect(wait).toHaveBeenCalledExactlyOnceWith(160000);
    expect(api.publish).toHaveBeenNthCalledWith(
      2,
      SHA,
      expect.objectContaining({
        state: 'pending',
        description: expect.stringContaining('scan passed'),
      }),
    );
    expect(api.publish).toHaveBeenLastCalledWith(SHA, {
      state: 'failure',
      description: expect.stringContaining('No CodeRabbit review'),
      targetUrl:
        'https://github.com/example/openmind/blob/main/docs/MERGE_PROTECTION.md#coderabbit-scan-passed-without-approval',
    });
    reviews.push(botReview({ submitted_at: '2026-01-01T00:04:00Z' }));
    await enforce(api);
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
  });

  it('recovers a delayed approval even if the review relay never runs', async () => {
    const { api, wait, reviews } = afterScan();
    reviews.push(
      botReview({ id: 12, commit_id: OTHER_SHA, state: 'CHANGES_REQUESTED' }),
    );
    wait.mockImplementationOnce(async () => {
      reviews.push(botReview({ submitted_at: '2026-01-01T00:02:00Z' }));
    });
    await enforce(api, target, wait);
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
  });

  it('accepts an approval submitted during the scan without waiting', async () => {
    const { api, wait, reviews } = afterScan();
    reviews.push(botReview());
    await enforce(api, target, wait);
    expect(wait).not.toHaveBeenCalled();
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
  });

  it('reloads the newest scan before accepting an approval', async () => {
    const { api, wait, checks, reviews } = afterScan();
    wait.mockImplementationOnce(async () => {
      reviews.push(botReview());
      checks.push(check({ id: 11, status: 'in_progress', conclusion: null }));
    });
    await enforce(api, target, wait);
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({
        state: 'pending',
        description: expect.stringMatching(/Waiting for a completed/),
      }),
    );
  });

  it('does not approve the previous commit if the PR advances during the wait', async () => {
    const { api, wait, reviews } = afterScan();
    wait.mockImplementationOnce(async () => {
      reviews.push(botReview());
      api.list.mockResolvedValueOnce([pull({ head: { sha: OTHER_SHA } })]);
    });
    await enforce(api, target, wait);
    expect(
      api.publish.mock.calls.every(
        ([sha, status]) => sha === SHA && status.state === 'pending',
      ),
    ).toBe(true);
  });

  it('does not retry a submitted request for changes as a missing review', async () => {
    const { api, wait, reviews } = afterScan();
    reviews.push(botReview({ state: 'CHANGES_REQUESTED' }));
    await enforce(api, target, wait);
    expect(wait).not.toHaveBeenCalled();
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({
        state: 'pending',
        description: 'CodeRabbit must approve the latest commit.',
      }),
    );
  });

  it('preserves quota feedback and does not wait for a rate-limited review', async () => {
    const { api, wait, comments } = afterScan();
    comments.push(rateLimitComment());
    await enforce(api, target, wait);
    expect(wait).not.toHaveBeenCalled();
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({
        state: 'pending',
        description: expect.stringMatching(/review limit reached/),
      }),
    );
  });
});

describe('review policy publication', () => {
  it('publishes pending before discovering open PRs, then a verified success on HEAD', async () => {
    const api = apiFixture();
    api.list.mockImplementationOnce(async (path) => {
      expect(path).toBe('/pulls?state=open&base=main');
      expect(api.publish).toHaveBeenCalledWith(
        SHA,
        expect.objectContaining({ state: 'pending' }),
      );
      return [pull()];
    });
    await expect(enforce(api)).resolves.toEqual([1]);
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
  });

  it('reports a later current-head quota comment even when the native check still says skipped', async () => {
    const api = apiFixture();
    const staleCheck = check({
      conclusion: 'skipped',
      output: { title: 'Review skipped: incremental reviews are disabled' },
    });
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull()];
      if (path.startsWith('/commits/')) return [staleCheck];
      if (path === '/issues/1/comments') return [rateLimitComment()];
      return [];
    });
    await enforce(api);
    expect(api.publish).toHaveBeenLastCalledWith(SHA, {
      state: 'pending',
      description:
        'CodeRabbit review limit reached. Last reported wait: 35 minutes.',
      targetUrl: 'https://github.com/example/openmind/pull/1#issuecomment-42',
    });
  });

  it('keeps the latest check reason when quota comments have another author, commit, or earlier timestamp', async () => {
    const api = apiFixture();
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull()];
      if (path.startsWith('/commits/'))
        return [
          check({
            conclusion: 'skipped',
            output: {
              title: 'Review skipped: incremental reviews are disabled',
            },
          }),
        ];
      if (path === '/issues/1/comments')
        return [
          rateLimitComment(OTHER_SHA),
          rateLimitComment(SHA, {
            user: { type: 'User', login: 'coderabbitai[bot]' },
          }),
          rateLimitComment(SHA, { updated_at: '2026-01-01T00:00:15Z' }),
        ];
      return [];
    });
    await enforce(api);
    expect(api.publish).toHaveBeenLastCalledWith(SHA, {
      state: 'pending',
      description: 'CodeRabbit skipped incremental review of this commit.',
    });
  });

  it('does not replace a running or approved review with a previous quota comment', async () => {
    const api = apiFixture();
    const running = check({ status: 'in_progress', conclusion: null });
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull()];
      if (path.startsWith('/commits/')) return [running];
      if (path === '/issues/1/comments') return [rateLimitComment()];
      return [botReview()];
    });
    await enforce(api);
    expect(api.list).not.toHaveBeenCalledWith('/issues/1/comments');
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({
        state: 'pending',
        description: expect.stringMatching(/Waiting for a completed/),
      }),
    );
    running.status = 'completed';
    running.conclusion = 'success';
    await enforce(api);
    expect(api.list).not.toHaveBeenCalledWith('/issues/1/comments');
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
  });

  it('fails closed on metadata errors and publishes only fixed error text', async () => {
    const api = apiFixture();
    api.list.mockRejectedValueOnce(new Error('private response body'));
    await expect(enforce(api)).rejects.toThrow(
      'Review policy verification failed.',
    );
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'error' }),
    );
    expect(JSON.stringify(api.publish.mock.calls)).not.toContain(
      'private response',
    );
  });

  it('attempts an unavailable status when the initial pending write fails', async () => {
    const api = apiFixture();
    api.publish.mockRejectedValueOnce(new Error('private response body'));
    await expect(enforce(api)).rejects.toThrow(
      'Review policy verification failed.',
    );
    expect(api.publish.mock.calls).toEqual([
      [SHA, expect.objectContaining({ state: 'pending' })],
      [SHA, expect.objectContaining({ state: 'error' })],
    ]);
    expect(api.list).not.toHaveBeenCalled();
    expect(JSON.stringify(api.publish.mock.calls)).not.toContain(
      'private response',
    );
  });

  it('cannot publish success for an old snapshot after HEAD changes', async () => {
    const api = apiFixture();
    api.get
      .mockResolvedValueOnce(pull())
      .mockResolvedValueOnce(pull({ head: { sha: OTHER_SHA } }));
    await enforce(api);
    expect(
      api.publish.mock.calls.some(([, result]) => result.state === 'success'),
    ).toBe(false);
    expect(api.publish).toHaveBeenLastCalledWith(
      OTHER_SHA,
      expect.objectContaining({ state: 'pending' }),
    );
  });

  it('does not share an approved SHA status with a second unapproved PR', async () => {
    const api = apiFixture();
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull(), pull({ number: 2 })];
      if (path.startsWith('/commits/'))
        return [check({ completed_at: new Date().toISOString() })];
      if (path === '/pulls/2/reviews') return [];
      return [botReview()];
    });
    api.get.mockImplementation(async (path) => {
      if (path === '/pulls/2') return pull({ number: 2 });
      return pull();
    });
    await enforce(api);
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'pending' }),
    );
  });

  it('finds fork PRs by head SHA when a check event has no PR references', async () => {
    const api = apiFixture();
    await enforce(api, { kind: 'commit', sha: SHA });
    expect(api.list).toHaveBeenCalledWith('/pulls?state=open&base=main');
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
  });

  it('skips another base branch and invalidates approval when the last PR closes', async () => {
    const api = apiFixture();
    api.get.mockResolvedValue(pull({ base: { ref: 'feature' } }));
    await enforce(api);
    expect(api.publish).not.toHaveBeenCalled();
    api.get.mockResolvedValue(pull({ state: 'closed' }));
    api.list.mockResolvedValue([]);
    await enforce(api);
    expect(api.publish.mock.calls).toEqual([
      [SHA, expect.objectContaining({ state: 'pending' })],
    ]);
    expect(api.list).toHaveBeenCalledWith('/pulls?state=open&base=main');
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it('refreshes a remaining approved PR when another PR on the same SHA closes', async () => {
    const api = apiFixture();
    api.get.mockImplementation(async (path) => {
      if (path === '/pulls/1') return pull({ state: 'closed' });
      return pull({ number: 2 });
    });
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull({ number: 2 })];
      if (path.startsWith('/commits/')) return [check()];
      return [botReview()];
    });
    await enforce(api);
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'success' }),
    );
    expect(api.list).toHaveBeenCalledWith('/pulls/2/reviews');
    expect(api.list).not.toHaveBeenCalledWith('/pulls/1/reviews');
  });

  it('does not change statuses for a PR targeting another repository', async () => {
    const api = apiFixture();
    api.get.mockResolvedValue(
      pull({ base: { ref: 'main', repo: { full_name: 'other/repo' } } }),
    );
    await enforce(api);
    expect(api.publish).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();
  });
});
