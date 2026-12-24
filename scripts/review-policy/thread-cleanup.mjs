import { parsePullNumber } from './coderabbit-readiness.mjs';
import { CODERABBIT_LOGIN, SHA_PATTERN, TARGET_BRANCH } from './constants.mjs';
import { evaluateReviewPolicy } from './policy.mjs';

const BOT_LOGIN = CODERABBIT_LOGIN.replace(/\[bot\]$/, '');
const THREADS = `
  query Threads($owner: String!, $repo: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviewThreads(first: 50, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id isResolved viewerCanResolve
            comments(first: 1) { nodes { author { __typename login } } }
          }
        }
      }
    }
  }`;
const THREAD = `
  query Thread($id: ID!) {
    node(id: $id) {
      ... on PullRequestReviewThread {
        id isResolved viewerCanResolve
        pullRequest { number state headRefOid baseRefName repository { nameWithOwner } }
        comments(first: 100) {
          totalCount
          nodes { createdAt author { __typename login } }
        }
      }
    }
  }`;
const RESOLVE = `
  mutation Resolve($id: ID!) {
    resolveReviewThread(input: { threadId: $id }) {
      thread { id isResolved }
    }
  }`;

function isCandidate(thread) {
  const author = thread?.comments?.nodes?.[0]?.author;
  return (
    thread?.isResolved === false &&
    thread.viewerCanResolve === true &&
    author?.__typename === 'Bot' &&
    author.login === BOT_LOGIN
  );
}

function canResolve(thread, pull, repository) {
  if (!isCandidate(thread)) return false;
  const { pullRequest, comments } = thread;
  const mergedAt = Date.parse(pull.merged_at);
  return (
    pullRequest?.repository?.nameWithOwner === repository &&
    pullRequest.number === pull.number &&
    pullRequest.state === 'MERGED' &&
    pullRequest.headRefOid === pull.head.sha &&
    pullRequest.baseRefName === TARGET_BRANCH &&
    comments.totalCount === comments.nodes.length &&
    comments.nodes.every(
      (comment) =>
        comment?.author?.__typename === 'Bot' &&
        Date.parse(comment.createdAt) <= mergedAt,
    )
  );
}

async function resolveThreads(api, repository, pull) {
  const [owner, repo] = repository.split('/');
  let after = null;
  let resolved = 0;
  for (let page = 0; page < 50; page++) {
    const result = await api.graphql(THREADS, {
      owner,
      repo,
      number: pull.number,
      after,
    });
    const { nodes, pageInfo } = result.repository.pullRequest.reviewThreads;
    for (const candidate of nodes.filter(isCandidate)) {
      const { id } = candidate;
      // Re-read participants immediately before each write. GitHub has no
      // conditional resolution based on the last reply or comment count.
      const { node } = await api.graphql(THREAD, { id });
      if (node?.id !== id || !canResolve(node, pull, repository)) continue;
      const { resolveReviewThread } = await api.graphql(RESOLVE, { id });
      if (
        resolveReviewThread?.thread?.id !== id ||
        resolveReviewThread.thread.isResolved !== true
      )
        throw new Error('Thread resolution was not confirmed.');
      resolved++;
    }
    if (!pageInfo.hasNextPage) return resolved;
    if (!pageInfo.endCursor || pageInfo.endCursor === after) break;
    after = pageInfo.endCursor;
  }
  throw new Error('Thread pagination limit reached.');
}

export async function cleanupMergedThreads({ api, repository, number, sha }) {
  const pullNumber = parsePullNumber(number);
  if (!SHA_PATTERN.test(sha)) throw new Error('Invalid merged head.');
  const path = `/pulls/${pullNumber}`;
  const pull = await api.get(path);
  if (
    pull.number !== pullNumber ||
    pull.state !== 'closed' ||
    pull.merged !== true ||
    pull.draft !== false ||
    pull.base?.ref !== TARGET_BRANCH ||
    pull.base.repo?.full_name !== repository ||
    pull.head?.sha !== sha ||
    !Number.isFinite(Date.parse(pull.merged_at))
  )
    return 0;

  const [checkRuns, reviews] = await Promise.all([
    api.list(
      `/commits/${sha}/check-runs?check_name=CodeRabbit&filter=all`,
      'check_runs',
    ),
    api.list(`${path}/reviews`),
  ]);
  const decision = evaluateReviewPolicy({
    pullRequest: pull,
    checkRuns,
    reviews,
  });
  if (decision.state !== 'success') return 0;
  return resolveThreads(api, repository, pull);
}
