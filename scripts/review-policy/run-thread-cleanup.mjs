import { createGitHubClient } from './github-client.mjs';
import { cleanupMergedThreads } from './thread-cleanup.mjs';

try {
  const repository = process.env['GITHUB_REPOSITORY'];
  const api = createGitHubClient({
    repository,
    token: process.env['GH_TOKEN'],
  });
  const count = await cleanupMergedThreads({
    api,
    repository,
    number: process.env['PULL_REQUEST'],
    sha: process.env['MERGED_HEAD'],
  });
  console.log(`CodeRabbit threads resolved after merge: ${count}`);
} catch {
  console.error('::warning::Could not complete post-merge thread cleanup.');
  process.exitCode = 1;
}
