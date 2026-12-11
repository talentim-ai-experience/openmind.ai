import { describe, expect, it, vi } from 'vitest';
import { enforceReviewPolicy } from './enforce.mjs';
import {
  OTHER_SHA,
  REPOSITORY,
  SHA,
  botReview,
  check,
  pull,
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

function enforce(api, target = { kind: 'pull', number: 1 }) {
  return enforceReviewPolicy({ api, repository: REPOSITORY, target });
}

describe('review policy publication', () => {
  it('publishes pending before inspecting reviews, then a verified success on HEAD', async () => {
    const api = apiFixture();
    api.list.mockImplementation(async (path) => {
      if (path.startsWith('/pulls?')) return [pull()];
      expect(api.publish).toHaveBeenCalledWith(
        SHA,
        expect.objectContaining({ state: 'pending' }),
      );
      if (path.startsWith('/commits/')) return [check()];
      return [botReview()];
    });
    await enforce(api);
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
      if (path.startsWith('/commits/')) return [check()];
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

  it('does not publish approvals for another base branch or a closed PR', async () => {
    const api = apiFixture();
    api.get.mockResolvedValue(pull({ base: { ref: 'feature' } }));
    await enforce(api);
    expect(api.publish).not.toHaveBeenCalled();
    api.get.mockResolvedValue(pull({ state: 'closed' }));
    api.list.mockResolvedValue([]);
    await enforce(api);
    expect(api.publish).not.toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledWith('/pulls?state=open&base=main');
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
    expect(api.list).not.toHaveBeenCalledWith('/pulls/1/reviews');
  });

  it('does not publish a pending status for a check commit without an open PR', async () => {
    const api = apiFixture();
    api.list.mockResolvedValue([]);
    await enforce(api, { kind: 'commit', sha: SHA });
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('invalidates stale approval when the eligible PR lookup is unavailable', async () => {
    const api = apiFixture();
    api.get.mockResolvedValue(pull({ state: 'closed' }));
    api.list.mockRejectedValueOnce(new Error('Unavailable metadata'));
    await expect(enforce(api)).rejects.toThrow(
      'Review policy verification failed.',
    );
    expect(api.publish).toHaveBeenLastCalledWith(
      SHA,
      expect.objectContaining({ state: 'error' }),
    );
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
