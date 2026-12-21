import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertStaticKit,
  DESIGN_KIT_ASSET_BYTES_MAX,
  DESIGN_KIT_ASSET_NAME,
} from './contract.mjs';

const REPOSITORY = 'talentim-ai-experience/openmind.ai';
const API_ORIGIN = 'https://api.github.com';
const UPLOAD_ORIGIN = 'https://uploads.github.com';
const RELEASE_LOOKUP = `
  query DesignKitRelease($tag: String!) {
    repository(owner: "talentim-ai-experience", name: "openmind.ai") {
      release(tagName: $tag) { databaseId }
    }
  }
`;

function createGithubClient(token) {
  return async (method, origin, path, body) => {
    const response = await fetch(origin + path, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok)
      throw new Error(`DESIGN_KIT_GITHUB_HTTP_${response.status}`);
    return response.json();
  };
}

function assertMatchingAsset(asset, digest, size) {
  if (
    asset?.name !== DESIGN_KIT_ASSET_NAME ||
    asset.state !== 'uploaded' ||
    asset.size !== size ||
    asset.digest !== digest
  )
    throw new Error('DESIGN_KIT_RELEASE_ASSET_MISMATCH');
}

export async function publishDesignKit(github, bytes, commit) {
  const tag = `design-kit-${commit}`;
  const releases = `/repos/${REPOSITORY}/releases`;
  const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  const result = await github(
    'POST',
    API_ORIGIN,
    '/graphql',
    JSON.stringify({
      query: RELEASE_LOOKUP,
      variables: { tag },
    }),
  );
  if (result.errors?.length || !result.data?.repository)
    throw new Error('DESIGN_KIT_RELEASE_LOOKUP_FAILED');
  const existingId = result.data.repository.release?.databaseId;
  const release =
    existingId == null
      ? await github(
          'POST',
          API_ORIGIN,
          releases,
          JSON.stringify({
            tag_name: tag,
            target_commitish: commit,
            name: `OpenMind design kit ${commit.slice(0, 12)}`,
            body: 'Static design reference for this OpenMind commit.',
            draft: true,
            make_latest: 'false',
          }),
        )
      : await github('GET', API_ORIGIN, `${releases}/${existingId}`);
  if (
    release.tag_name !== tag ||
    release.target_commitish !== commit ||
    !Number.isSafeInteger(release.id) ||
    release.id <= 0
  )
    throw new Error('DESIGN_KIT_RELEASE_PROVENANCE_INVALID');

  const [existing] = release.assets.filter(
    (asset) => asset.name === DESIGN_KIT_ASSET_NAME,
  );
  if (existing) {
    assertMatchingAsset(existing, digest, bytes.length);
  } else {
    if (!release.draft) throw new Error('DESIGN_KIT_PUBLISHED_ASSET_MISSING');
    const asset = await github(
      'POST',
      UPLOAD_ORIGIN,
      `${releases}/${release.id}/assets?name=${DESIGN_KIT_ASSET_NAME}`,
      bytes,
    );
    assertMatchingAsset(asset, digest, bytes.length);
  }
  if (release.draft) {
    await github(
      'PATCH',
      API_ORIGIN,
      `${releases}/${release.id}`,
      JSON.stringify({
        draft: false,
        make_latest: 'false',
      }),
    );
  }
  const ref = await github(
    'GET',
    API_ORIGIN,
    `/repos/${REPOSITORY}/git/ref/tags/${tag}`,
  );
  if (ref.object?.type !== 'commit' || ref.object.sha !== commit)
    throw new Error('DESIGN_KIT_RELEASE_TAG_MISMATCH');
  return tag;
}

async function main() {
  const env = process.env;
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REPOSITORY !== REPOSITORY ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    !env.GH_TOKEN
  )
    throw new Error('DESIGN_KIT_PUBLICATION_CONTEXT_INVALID');
  const assetPath = resolve('dist/openmind-design-kit', DESIGN_KIT_ASSET_NAME);
  const bytes = readFileSync(assetPath);
  if (bytes.length > DESIGN_KIT_ASSET_BYTES_MAX)
    throw new Error('DESIGN_KIT_SIZE_LIMIT');
  const kit = JSON.parse(bytes.toString('utf8'));
  assertStaticKit(kit);
  if (kit.sourceCommit !== env.GITHUB_SHA)
    throw new Error('DESIGN_KIT_SOURCE_COMMIT_MISMATCH');
  const tag = await publishDesignKit(
    createGithubClient(env.GH_TOKEN),
    bytes,
    kit.sourceCommit,
  );
  console.log('Published OpenMind design kit ' + tag);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(
      /^DESIGN_KIT_[A-Z0-9_]+$/.test(error?.message ?? '')
        ? error.message
        : 'DESIGN_KIT_PUBLISH_FAILED',
    );
    process.exitCode = 1;
  });
}
