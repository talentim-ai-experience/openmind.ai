import { appendFileSync, readFileSync } from 'node:fs';
import { resolveCoderabbitPulls } from './coderabbit-readiness.mjs';
import {
  REQUEST_FAILURES,
  requestCoderabbitAfterCi,
} from './coderabbit-request.mjs';
import { createGitHubClient } from './github-client.mjs';

try {
  const repository = process.env['GITHUB_REPOSITORY'];
  const api = createGitHubClient({
    repository,
    token: process.env['GH_TOKEN'],
  });
  switch (process.argv[2]) {
    case 'resolve': {
      const event = JSON.parse(
        readFileSync(process.env['GITHUB_EVENT_PATH'], 'utf8'),
      );
      const pulls = await resolveCoderabbitPulls({
        api,
        event,
        eventName: process.env['GITHUB_EVENT_NAME'],
        repository,
      });
      appendFileSync(
        process.env['GITHUB_OUTPUT'],
        `pull_requests=${JSON.stringify(pulls)}\n`,
      );
      break;
    }
    case 'request': {
      const outcome = await requestCoderabbitAfterCi({
        api,
        repository,
        number: process.env['PULL_REQUEST'],
        manual: process.env['GITHUB_EVENT_NAME'] === 'workflow_dispatch',
      });
      if (REQUEST_FAILURES[outcome]) {
        console.error(`::error::${outcome} - ${REQUEST_FAILURES[outcome]}`);
        process.exitCode = 1;
      }
      console.log(`CodeRabbit request: ${outcome}`);
      break;
    }
    default:
      throw new Error('Unsupported review request command.');
  }
} catch {
  console.error('CodeRabbit review readiness could not be reconciled.');
  process.exitCode = 1;
}
