import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { publishDesignKit } from './publish.mjs';
import { DESIGN_KIT_ASSET_NAME } from './contract.mjs';

const COMMIT = 'ab'.repeat(20);
const TAG = `design-kit-${COMMIT}`;
const BYTES = Buffer.from('OpenMind kit fixture');
const SHA256 = createHash('sha256').update(BYTES).digest('hex');
const RELEASE_ID = 17;
const ASSET = {
  name: DESIGN_KIT_ASSET_NAME,
  state: 'uploaded',
  size: BYTES.length,
  digest: `sha256:${SHA256}`,
};
const RELEASE = {
  id: RELEASE_ID,
  tag_name: TAG,
  target_commitish: COMMIT,
  draft: true,
  assets: [],
};

function mockGithub(responses) {
  const requests = [];
  return {
    requests,
    async request(method, origin, path, body) {
      requests.push({ method, origin, path, body });
      assert(responses.length, 'unexpected GitHub request');
      return responses.shift();
    },
  };
}

test('verifies the upload before making a new release visible', async () => {
  const github = mockGithub([
    { data: { repository: { release: null } } },
    RELEASE,
    ASSET,
    { ...RELEASE, draft: false, assets: [ASSET] },
    { object: { type: 'commit', sha: COMMIT } },
  ]);
  assert.equal(await publishDesignKit(github.request, BYTES, COMMIT), TAG);
  const [, draft, upload, publish, ref] = github.requests;
  assert.equal(JSON.parse(draft.body).draft, true);
  assert.equal(JSON.parse(draft.body).target_commitish, COMMIT);
  assert.equal(upload.origin, 'https://uploads.github.com');
  assert.equal(upload.body, BYTES);
  assert.equal(JSON.parse(publish.body).draft, false);
  assert.equal(JSON.parse(publish.body).make_latest, 'false');
  assert(ref.path.endsWith(`/git/ref/tags/${TAG}`));
});

test('resumes a draft with the verified bytes without uploading again', async () => {
  const github = mockGithub([
    { data: { repository: { release: { databaseId: RELEASE_ID } } } },
    { ...RELEASE, assets: [ASSET] },
    { ...RELEASE, draft: false, assets: [ASSET] },
    { object: { type: 'commit', sha: COMMIT } },
  ]);
  assert.equal(await publishDesignKit(github.request, BYTES, COMMIT), TAG);
  assert.deepEqual(
    github.requests.map(({ method }) => method),
    ['POST', 'GET', 'PATCH', 'GET'],
  );
});

test('revalidates a published release without replacing its asset', async () => {
  const github = mockGithub([
    { data: { repository: { release: { databaseId: RELEASE_ID } } } },
    { ...RELEASE, draft: false, assets: [ASSET] },
    { object: { type: 'commit', sha: COMMIT } },
  ]);
  assert.equal(await publishDesignKit(github.request, BYTES, COMMIT), TAG);
  assert.deepEqual(
    github.requests.map(({ method }) => method),
    ['POST', 'GET', 'GET'],
  );
});

test('keeps a mismatched draft unpublished', async () => {
  const github = mockGithub([
    { data: { repository: { release: { databaseId: RELEASE_ID } } } },
    { ...RELEASE, assets: [{ ...ASSET, digest: 'sha256:mismatch' }] },
  ]);
  await assert.rejects(publishDesignKit(github.request, BYTES, COMMIT), {
    message: 'DESIGN_KIT_RELEASE_ASSET_MISMATCH',
  });
  assert.equal(github.requests.length, 2);
});
