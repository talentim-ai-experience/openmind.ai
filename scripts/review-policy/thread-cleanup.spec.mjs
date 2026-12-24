import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { cleanupMergedThreads } from './thread-cleanup.mjs';
import {
  botReview,
  check,
  OTHER_SHA,
  pull,
  REPOSITORY,
  SHA,
} from './testing/fixtures.mjs';

const BOT = { __typename: 'Bot', login: 'coderabbitai' };
const USER = { __typename: 'User', login: 'reviewer' };

function thread(authors = [BOT], overrides = {}) {
  return {
    id: 'thread',
    isResolved: false,
    viewerCanResolve: true,
    pullRequest: {
      repository: { nameWithOwner: REPOSITORY },
      number: 1,
      state: 'MERGED',
      baseRefName: 'main',
      headRefOid: SHA,
    },
    comments: {
      totalCount: authors.length,
      nodes: authors.map((author) => ({
        author,
        createdAt: '2026-01-01T00:00:10Z',
      })),
    },
    ...overrides,
  };
}

function fixture({
  change = {},
  reviews = [botReview()],
  checks = [check()],
  pages = [[thread()]],
  live = thread(),
} = {}) {
  const merged = pull({
    state: 'closed',
    merged: true,
    merged_at: '2026-01-01T00:01:00Z',
    ...change,
  });
  const resolve = vi.fn(async (id) => ({
    resolveReviewThread: { thread: { id, isResolved: true } },
  }));
  const api = {
    get: vi.fn(async () => merged),
    list: vi.fn(async (path) =>
      path.startsWith('/commits/') ? checks : reviews,
    ),
    graphql: vi.fn(async (query, variables) => {
      if (query.includes('mutation Resolve')) return resolve(variables.id);
      if (query.includes('query Thread(')) return { node: live };
      const page = Number(variables.after);
      const pageInfo = {
        hasNextPage: page + 1 < pages.length,
        endCursor: String(page + 1),
      };
      const reviewThreads = { nodes: pages[page], pageInfo };
      return { repository: { pullRequest: { reviewThreads } } };
    }),
  };
  return {
    api,
    resolve,
    cleanup: () =>
      cleanupMergedThreads({
        api,
        repository: REPOSITORY,
        number: '1',
        sha: SHA,
      }),
  };
}

describe('post-merge review thread cleanup', () => {
  it('keeps review checks mandatory without requiring thread resolution', () => {
    const { rules } = JSON.parse(
      readFileSync('.github/rulesets/openmind-main-review.json', 'utf8'),
    );
    expect(
      rules.find((rule) => rule.type === 'pull_request').parameters
        .required_review_thread_resolution,
    ).toBe(false);
    expect(
      rules.find((rule) => rule.type === 'required_status_checks').parameters
        .required_status_checks,
    ).toEqual(
      expect.arrayContaining([
        { context: 'CodeRabbit', integration_id: 347564 },
        { context: 'review-policy', integration_id: 15368 },
      ]),
    );
  });

  it.each([
    { change: { state: 'open' } },
    { change: { merged: false } },
    { change: { head: { sha: OTHER_SHA } } },
    { change: { base: { ref: 'other' } } },
    { change: { base: { ref: 'main', repo: { full_name: 'other/repo' } } } },
    { reviews: [botReview({ commit_id: OTHER_SHA })] },
    { reviews: [botReview({ state: 'COMMENTED' })] },
    { checks: [check({ conclusion: 'skipped' })] },
  ])('requires a verified merge and current approval %j', async (options) => {
    const { api, cleanup } = fixture(options);
    expect(await cleanup()).toBe(0);
    expect(api.graphql).not.toHaveBeenCalled();
  });

  it('paginates and resolves only open CodeRabbit threads with bot participation', async () => {
    const pages = [
      [
        thread([USER]),
        thread([BOT], { isResolved: true }),
        thread([{ ...BOT, login: 'other' }]),
      ],
      [thread()],
    ];
    const { cleanup, resolve } = fixture({ pages, live: thread([BOT, BOT]) });
    expect(await cleanup()).toBe(1);
    expect(resolve).toHaveBeenCalledExactlyOnceWith('thread');
  });

  it.each([
    thread([BOT, USER, BOT]),
    thread([BOT, null]),
    thread([{ ...USER, login: BOT.login }]),
    thread([BOT], { isResolved: true }),
    thread([BOT], { viewerCanResolve: false }),
    thread([BOT], { pullRequest: { ...thread().pullRequest, number: 2 } }),
    thread([BOT], {
      pullRequest: { ...thread().pullRequest, headRefOid: OTHER_SHA },
    }),
    thread([BOT], { comments: { ...thread().comments, totalCount: 2 } }),
    thread([BOT], {
      comments: {
        totalCount: 1,
        nodes: [{ author: BOT, createdAt: '2026-01-01T00:02:00Z' }],
      },
    }),
  ])('checks live thread metadata again before writing (%#)', async (live) => {
    const { cleanup, resolve } = fixture({ live });
    expect(await cleanup()).toBe(0);
    expect(resolve).not.toHaveBeenCalled();
  });
});
