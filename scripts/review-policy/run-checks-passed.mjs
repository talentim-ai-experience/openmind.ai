import { reconcileChecksPassed } from './checks-passed.mjs';
import { createGitHubClient } from './github-client.mjs';

try {
  const repository = process.env['GITHUB_REPOSITORY'];
  const api = createGitHubClient({
    repository,
    token: process.env['GH_TOKEN'],
  });
  await reconcileChecksPassed({
    api,
    repository,
    number: process.env['PULL_REQUEST'],
  });
} catch {
  console.error('Could not update the pull request checks notification.');
  process.exitCode = 1;
}
