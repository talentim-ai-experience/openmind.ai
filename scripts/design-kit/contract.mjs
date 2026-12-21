import { createHash } from 'node:crypto';

export const DESIGN_KIT_ASSET_NAME = 'openmind-design-kit.json';
export const DESIGN_KIT_ASSET_BYTES_MAX = 1_048_576;
export const GIT_COMMIT = /^[a-f0-9]{40}$/;
export const DESIGN_KIT_TEMPLATE_NAMES = [
  'buttonPrimary',
  'buttonSecondary',
  'buttonGhost',
  'input',
  'textarea',
  'brand',
  'brandCompact',
  'welcome',
  'composer',
];

export function kitVersion({ sourceFiles, css, templates, fontLicenses }) {
  return createHash('sha256')
    .update(JSON.stringify({ sourceFiles, css, templates, fontLicenses }))
    .digest('hex');
}

export function assertStaticStyles(styles) {
  if (typeof styles !== 'string' || /@import\b|<\/style/i.test(styles))
    throw new Error('DESIGN_KIT_UNSAFE_STYLES');
  for (const [, , resource] of styles.matchAll(
    /url\s*\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi,
  )) {
    if (!/^data:font\/woff2;base64,[a-z0-9+/=\s]+$/i.test(resource))
      throw new Error('DESIGN_KIT_EXTERNAL_RESOURCE');
  }
}

export function assertStaticKit(kit) {
  if (
    kit?.productId !== 'openmind' ||
    !GIT_COMMIT.test(kit.sourceCommit) ||
    !Array.isArray(kit.sourceFiles) ||
    !kit.sourceFiles.length ||
    kit.sourceFiles.some(
      ({ path, blobSha }) =>
        !/^web\/[a-z0-9_./-]+$/i.test(path) ||
        path.split('/').includes('..') ||
        !GIT_COMMIT.test(blobSha),
    ) ||
    !Array.isArray(kit.componentManifest) ||
    !Array.isArray(kit.fontLicenses) ||
    Object.keys(kit.templates ?? {}).length !==
      DESIGN_KIT_TEMPLATE_NAMES.length ||
    DESIGN_KIT_TEMPLATE_NAMES.some(
      (name) => typeof kit.templates?.[name] !== 'string',
    ) ||
    kit.version !== kitVersion(kit)
  )
    throw new Error('DESIGN_KIT_INTEGRITY_INVALID');
  assertStaticStyles(kit.css);
}
