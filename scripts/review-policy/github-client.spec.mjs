import { describe, expect, it, vi } from 'vitest';
import { createGitHubClient } from './github-client.mjs';
import { REPOSITORY, SHA } from './testing/fixtures.mjs';

function client(fetchImpl) {
  return createGitHubClient({
    repository: REPOSITORY,
    token: 'test-token',
    fetchImpl,
  });
}

describe('GitHub review metadata client', () => {
  it('paginates past the first 100 reviews before making a decision', async () => {
    const first = Array.from({ length: 100 }, (_, id) => ({ id }));
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(Response.json(first))
      .mockResolvedValueOnce(
        Response.json([{ id: 101, state: 'CHANGES_REQUESTED' }]),
      );
    const result = await client(fetchImpl).list('/pulls/1/reviews');
    expect(result).toHaveLength(101);
    expect(fetchImpl.mock.calls[1][0]).toMatch(/per_page=100&page=2$/);
  });

  it('reads paginated check-run envelopes and rejects malformed responses', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(Response.json({ check_runs: [] }));
    expect(
      await client(fetchImpl).list('/commits/ref/check-runs', 'check_runs'),
    ).toEqual([]);
    fetchImpl.mockResolvedValue(Response.json({ invalid: true }));
    await expect(client(fetchImpl).list('/pulls')).rejects.toThrow(
      'GitHub metadata response is invalid.',
    );
  });

  it('publishes only a fixed context and status metadata to the same repository', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({}));
    await client(fetchImpl).publish(SHA, {
      state: 'pending',
      description: 'Waiting.',
    });
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      `https://api.github.com/repos/${REPOSITORY}/statuses/${SHA}`,
    );
    expect(JSON.parse(options.body)).toEqual({
      context: 'review-policy',
      state: 'pending',
      description: 'Waiting.',
    });
    expect(options.redirect).toBe('error');
  });

  it('creates and applies the review label with repository-local requests', async () => {
    const label = { name: 'review-ready', color: '0e8a16' };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(label))
      .mockResolvedValueOnce(Response.json([label]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = client(fetchImpl);
    await api.ensureLabel(label);
    expect(await api.addLabel(1, label.name)).toEqual([label]);
    await api.removeLabel(1, label.name);
    expect(
      fetchImpl.mock.calls.map(([url, options]) => [
        new URL(url).pathname,
        options.method,
      ]),
    ).toEqual([
      [`/repos/${REPOSITORY}/labels/review-ready`, 'GET'],
      [`/repos/${REPOSITORY}/labels`, 'POST'],
      [`/repos/${REPOSITORY}/issues/1/labels`, 'POST'],
      [`/repos/${REPOSITORY}/issues/1/labels/review-ready`, 'DELETE'],
    ]);
  });

  it('creates or updates the recorded review request comment in the repository', async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async () => Response.json({ id: 1 }));
    const api = client(fetchImpl);
    await api.writePullComment(2, undefined, 'Request record');
    await api.writePullComment(2, 1, 'Updated record');
    expect(
      fetchImpl.mock.calls.map(([url, options]) => [
        new URL(url).pathname,
        options.method,
        JSON.parse(options.body),
      ]),
    ).toEqual([
      [
        `/repos/${REPOSITORY}/issues/2/comments`,
        'POST',
        { body: 'Request record' },
      ],
      [
        `/repos/${REPOSITORY}/issues/comments/1`,
        'PATCH',
        { body: 'Updated record' },
      ],
    ]);
  });

  it('does not replay comment creation after an ambiguous failure', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 502 }));
    await expect(
      client(fetchImpl).writePullComment(1, undefined, 'Checks passed'),
    ).rejects.toThrow('GitHub metadata request failed.');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('links a review policy status to the official quota comment', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({}));
    const targetUrl = `https://github.com/${REPOSITORY}/pull/1#issuecomment-42`;
    await client(fetchImpl).publish(SHA, {
      state: 'pending',
      description: 'CodeRabbit review limit reached.',
      targetUrl,
    });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      context: 'review-policy',
      state: 'pending',
      description: 'CodeRabbit review limit reached.',
      target_url: targetUrl,
    });
  });

  it('retries a transient response once without exposing response bodies', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('private provider response', { status: 503 }),
      )
      .mockResolvedValueOnce(Response.json([]));
    expect(await client(fetchImpl).list('/pulls')).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    fetchImpl.mockResolvedValue(
      new Response('private response', { status: 403 }),
    );
    await expect(client(fetchImpl).get('/pulls')).rejects.toThrow(
      'GitHub metadata request failed.',
    );
  });

  it('sanitizes network exceptions and rejects invalid configuration', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new Error('test-token private data'));
    await expect(client(fetchImpl).get('/pulls')).rejects.toThrow(
      'GitHub metadata request failed.',
    );
    expect(() =>
      createGitHubClient({ repository: '../repo', token: 'test-token' }),
    ).toThrow();
    expect(() => createGitHubClient({ repository: REPOSITORY })).toThrow();
    expect(() =>
      client(fetchImpl).publish('../ref', { state: 'success' }),
    ).toThrow();
    await expect(client(fetchImpl).get('/../../other/repo')).rejects.toThrow(
      'Invalid metadata path.',
    );
  });
});

describe('review thread metadata', () => {
  it('sends GraphQL variables to GitHub and rejects partial data without replaying the request', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ data: {}, errors: [{ message: 'private' }] }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 502 }));
    const api = client(fetchImpl);
    const query = 'query Thread($id: ID!) { node(id: $id) { id } }';
    const variables = { id: 'thread' };
    await expect(api.graphql(query, variables)).rejects.toThrow(
      'GitHub thread metadata is unavailable.',
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.github.com/graphql',
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        body: JSON.stringify({ query, variables }),
      }),
    );
    await expect(api.graphql(query, variables)).rejects.toThrow(
      'GitHub metadata request failed.',
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
