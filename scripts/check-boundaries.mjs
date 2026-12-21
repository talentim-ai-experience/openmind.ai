import { checkChatPrivacy } from './check-chat-privacy.mjs';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOTS = [
  'auth-service',
  'bff-service',
  'main-api',
  'agent-service',
  'shared',
  'orchestrator-sdk',
  'web',
];
async function files(path) {
  const entries = await readdir(path, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((e) =>
        e.isDirectory() ? files(`${path}/${e.name}`) : `${path}/${e.name}`,
      ),
    )
  ).flat();
}
for (const root of ROOTS)
  for (const path of await files(`${root}/src`)) {
    if (!/\.(tsx?|mjs)$/.test(path) || /\.(spec|test)\./.test(path)) continue;
    const text = await readFile(path, 'utf8');
    checkChatPrivacy(path, text);
    if (path.includes('/features/'))
      assert(
        !/from ['"][^'"]*components\/ui\//.test(text),
        `${path}: use system controls`,
      );
    if (path.endsWith('.tsx') && !path.endsWith('.stories.tsx'))
      assert(
        text.split('\n').length < 150,
        `${path}: split this React component`,
      );
  }
console.log('Privacy, frontend boundaries and component size checks passed.');
