import { CODERABBIT_APP_ID, CODERABBIT_LOGIN } from '../constants.mjs';

export const SHA = 'a'.repeat(40);
export const OTHER_SHA = 'b'.repeat(40);
export const REPOSITORY = 'example/openmind';

export function pull(overrides = {}) {
  return {
    number: 1,
    state: 'open',
    draft: false,
    user: { id: 1 },
    head: { sha: SHA },
    base: { ref: 'main', repo: { full_name: REPOSITORY } },
    ...overrides,
  };
}

export function check(overrides = {}) {
  return {
    id: 10,
    name: 'CodeRabbit',
    app: { id: CODERABBIT_APP_ID },
    head_sha: SHA,
    status: 'completed',
    conclusion: 'success',
    started_at: '2026-01-01T00:00:10Z',
    completed_at: '2026-01-01T00:00:30Z',
    ...overrides,
  };
}

export function botReview(overrides = {}) {
  return {
    id: 20,
    state: 'APPROVED',
    commit_id: SHA,
    submitted_at: '2026-01-01T00:00:20Z',
    user: { id: 3, type: 'Bot', login: CODERABBIT_LOGIN },
    ...overrides,
  };
}

export function rateLimitComment(sha = SHA, overrides = {}) {
  return {
    id: 42,
    user: { type: 'Bot', login: CODERABBIT_LOGIN },
    updated_at: '2026-01-01T00:01:00Z',
    body: [
      '<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->',
      '> ## Review limit reached',
      '> **Next included review available in 35 minutes.**',
      `> Reviewing files that changed from the base of the PR and between ${OTHER_SHA} and ${sha}.`,
      '<!-- end of auto-generated comment: rate limited by coderabbit.ai -->',
    ].join('\n'),
    ...overrides,
  };
}

export function snapshot(overrides = {}) {
  return {
    pullRequest: pull(),
    checkRuns: [check()],
    reviews: [botReview()],
    ...overrides,
  };
}
