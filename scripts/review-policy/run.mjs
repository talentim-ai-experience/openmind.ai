import { appendFileSync, readFileSync } from 'node:fs';
import { createGitHubClient } from './github-client.mjs';
import { resolveReviewTarget } from './events.mjs';
import { enforceReviewPolicy } from './enforce.mjs';

try {
  const repository = process.env['GITHUB_REPOSITORY'];
  const event = JSON.parse(
    readFileSync(process.env['GITHUB_EVENT_PATH'], 'utf8'),
  );
  const api = createGitHubClient({
    repository,
    token: process.env['GH_TOKEN'],
  });
  const target = await resolveReviewTarget({
    eventName: process.env['GITHUB_EVENT_NAME'],
    event,
    api,
    repository,
  });
  const pulls = await enforceReviewPolicy({ api, repository, target });
  appendFileSync(
    process.env['GITHUB_OUTPUT'],
    `pull_requests=${JSON.stringify(pulls)}\n`,
  );
} catch {
  console.error(
    'Review policy could not be verified. No approval was granted.',
  );
  process.exitCode = 1;
}
