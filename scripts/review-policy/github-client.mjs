import { setTimeout as delay } from 'node:timers/promises';
import { SHA_PATTERN, STATUS_CONTEXT } from './constants.mjs';

const API_ORIGIN = 'https://api.github.com';
const MAX_PAGES = 50;

export function createGitHubClient({ repository, token, fetchImpl = fetch }) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repository ?? '') ||
    ['.', '..'].includes(repository?.split('/')[1]) ||
    !token
  )
    throw new Error('GitHub review-policy credentials are unavailable.');
  const prefix = `/repos/${repository}`;

  async function request(path, options) {
    const url = new URL(`${API_ORIGIN}${prefix}${path}`);
    if (
      (path !== '' && !path.startsWith('/')) ||
      (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`))
    )
      throw new Error('Invalid metadata path.');
    return send(url, options);
  }

  async function send(
    url,
    { method = 'GET', body, allowMissing = false, retry = true } = {},
  ) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let response;
      try {
        response = await fetchImpl(url.href, {
          method,
          redirect: 'error',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        if (retry && attempt === 0) {
          await delay(250);
          continue;
        }
        throw new Error('GitHub metadata request failed.');
      }
      if (retry && response.status >= 500 && attempt === 0) {
        await delay(250);
        continue;
      }
      if (response.status === 404 && allowMissing) return null;
      if (!response.ok) throw new Error('GitHub metadata request failed.');
      if (response.status === 204) return null;
      try {
        return await response.json();
      } catch {
        throw new Error('GitHub metadata response is invalid.');
      }
    }
    throw new Error('GitHub metadata request failed.');
  }

  async function graphql(query, variables) {
    const result = await send(new URL('/graphql', API_ORIGIN), {
      method: 'POST',
      body: { query, variables },
      // Never replay a resolution without checking the thread again.
      retry: false,
    });
    if (!result?.data || result.errors?.length)
      throw new Error('GitHub thread metadata is unavailable.');
    return result.data;
  }

  async function list(path, key) {
    const items = [];
    const separator = path.includes('?') ? '&' : '?';
    for (let page = 1; page <= MAX_PAGES; page++) {
      const data = await request(
        `${path}${separator}per_page=100&page=${page}`,
      );
      const batch = key === undefined ? data : data?.[key];
      if (!Array.isArray(batch))
        throw new Error('GitHub metadata response is invalid.');
      items.push(...batch);
      if (batch.length < 100) return items;
    }
    throw new Error('GitHub metadata pagination limit reached.');
  }

  function publishStatus(sha, context, decision) {
    if (!SHA_PATTERN.test(sha)) throw new Error('Invalid commit reference.');
    const body = {
      context,
      state: decision.state,
      description: decision.description,
    };
    if (decision.targetUrl) body.target_url = decision.targetUrl;
    return request(`/statuses/${sha}`, { method: 'POST', body });
  }

  function publish(sha, decision) {
    return publishStatus(sha, STATUS_CONTEXT, decision);
  }

  async function ensureLabel(label) {
    const path = `/labels/${encodeURIComponent(label.name)}`;
    if (await request(path, { allowMissing: true })) return;
    try {
      await request('/labels', { method: 'POST', body: label });
    } catch (error) {
      // A job for another PR may have created the shared label first.
      if (!(await request(path, { allowMissing: true }))) throw error;
    }
  }

  function addLabel(number, name) {
    return request(`/issues/${number}/labels`, {
      method: 'POST',
      body: { labels: [name] },
    });
  }

  function removeLabel(number, name) {
    return request(`/issues/${number}/labels/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      allowMissing: true,
    });
  }

  function writePullComment(number, commentId, body) {
    if (commentId != null) {
      if (!Number.isSafeInteger(commentId) || commentId < 1)
        throw new Error('Invalid review request comment reference.');
      return request(`/issues/comments/${commentId}`, {
        method: 'PATCH',
        body: { body },
      });
    }
    return request(`/issues/${number}/comments`, {
      method: 'POST',
      // A lost response can still mean the comment was created.
      retry: false,
      body: { body },
    });
  }

  return {
    get: request,
    graphql,
    list,
    publish,
    publishStatus,
    ensureLabel,
    addLabel,
    removeLabel,
    writePullComment,
  };
}
