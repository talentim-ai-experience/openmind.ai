import { describe, expect, it } from 'vitest';
import { evaluateReviewPolicy } from './policy.mjs';
import {
  OTHER_SHA,
  botReview,
  check,
  pull,
  snapshot,
} from './testing/fixtures.mjs';

describe('required review policy', () => {
  it('allows a completed authentic CodeRabbit approval without a human approval', () => {
    expect(evaluateReviewPolicy(snapshot()).state).toBe('success');
  });

  it('does not accept a human approval in place of CodeRabbit approval', () => {
    const reviews = [
      botReview({ user: { id: 2, type: 'User', login: 'reviewer' } }),
    ];
    expect(evaluateReviewPolicy(snapshot({ reviews })).state).toBe('pending');
  });

  it.each(['skipped', 'neutral', 'cancelled', 'failure', 'timed_out'])(
    'blocks %s CodeRabbit checks even with approvals',
    (conclusion) => {
      const result = evaluateReviewPolicy(
        snapshot({ checkRuns: [check({ conclusion })] }),
      );
      expect(result.state).not.toBe('success');
    },
  );

  it.each([
    { checks: [] },
    { checks: [check({ status: 'in_progress', conclusion: null })] },
    { checks: [check({ app: { id: 999 } })] },
    { checks: [check({ head_sha: OTHER_SHA })] },
    { checks: [check({ started_at: null })] },
    { checks: [check({ completed_at: null })] },
  ])(
    'blocks missing, running, forged, stale, or incomplete check metadata',
    ({ checks }) => {
      expect(
        evaluateReviewPolicy(snapshot({ checkRuns: checks })).state,
      ).not.toBe('success');
    },
  );

  it('rejects a passing native rate-limit check as review approval', () => {
    const checkRuns = [check({ output: { title: 'Review rate limited' } })];
    expect(evaluateReviewPolicy(snapshot({ checkRuns }))).toEqual({
      state: 'pending',
      description: expect.stringMatching(/review limit reached/),
    });
  });

  it('does not reuse a green check before a newer failed review', () => {
    const checkRuns = [check(), check({ id: 11, conclusion: 'failure' })];
    expect(evaluateReviewPolicy(snapshot({ checkRuns })).state).toBe('failure');
  });

  it.each(['CHANGES_REQUESTED', 'DISMISSED', 'COMMENTED'])(
    'blocks a latest bot decision of %s',
    (state) => {
      const reviews = [botReview(), botReview({ id: 40, state })];
      expect(evaluateReviewPolicy(snapshot({ reviews })).state).not.toBe(
        'success',
      );
    },
  );

  it('rejects approvals from a different commit or a user impersonating the bot', () => {
    for (const review of [
      botReview({ commit_id: OTHER_SHA }),
      botReview({ user: { id: 3, type: 'User', login: 'coderabbitai[bot]' } }),
      botReview({ submitted_at: '2026-01-01T00:00:01Z' }),
    ]) {
      const reviews = [review];
      expect(evaluateReviewPolicy(snapshot({ reviews })).state).not.toBe(
        'success',
      );
    }
  });

  it('requires another scan after a request for changes, even if threads were resolved', () => {
    const reviews = [
      botReview({ id: 10, state: 'CHANGES_REQUESTED' }),
      botReview({ id: 20, submitted_at: '2026-01-01T00:01:00Z' }),
    ];
    expect(evaluateReviewPolicy(snapshot({ reviews })).description).toMatch(
      /Re-run CodeRabbit/,
    );
    const checkRuns = [
      check({
        started_at: '2026-01-01T00:00:40Z',
        completed_at: '2026-01-01T00:01:01Z',
      }),
    ];
    expect(evaluateReviewPolicy(snapshot({ reviews, checkRuns })).state).toBe(
      'success',
    );
  });

  it('keeps drafts blocked', () => {
    const pullRequest = pull({ draft: true });
    expect(evaluateReviewPolicy(snapshot({ pullRequest })).state).toBe(
      'pending',
    );
  });
});
