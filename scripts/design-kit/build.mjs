import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as bundle } from 'esbuild';
import { JSDOM } from 'jsdom';
import { build as buildCss } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {
  assertStaticKit,
  assertStaticStyles,
  DESIGN_KIT_ASSET_BYTES_MAX,
  DESIGN_KIT_ASSET_NAME,
  kitVersion,
} from './contract.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ENTRY_FILE = 'openmind-design-kit-entry.tsx';
const STYLESHEET = 'web/src/styles.css';
const FONT_FILES = [
  'web/public/fonts/figtree-latin-variable.woff2',
  'web/public/fonts/inter-latin-variable.woff2',
  'web/public/fonts/noto-sans-hebrew-variable.woff2',
];
const FONT_NOTICES = [
  'web/public/fonts/OFL-Figtree.txt',
  'web/public/fonts/OFL-Inter.txt',
  'web/public/fonts/OFL-NotoSansHebrew.txt',
];
const COMPONENT_MANIFEST = [
  {
    name: 'Button',
    purpose:
      'Original OpenMind Button with primary, secondary and ghost treatments.',
  },
  {
    name: 'Input',
    purpose:
      'Original readonly OpenMind Input; label, placeholder and synthetic value.',
  },
  {
    name: 'Textarea',
    purpose: 'Original readonly OpenMind Textarea; synthetic draft content.',
  },
  { name: 'Brand', purpose: 'Original OpenMind logo and wordmark.' },
  { name: 'Welcome', purpose: 'Original OpenMind empty-chat orientation.' },
  {
    name: 'ConversationComposer',
    purpose:
      'Original OpenMind composer, with optional proposed adjacent counter badge.',
  },
];

function componentEntry() {
  const source = (path) => JSON.stringify(join(ROOT, 'web/src', path));
  return `
    import { createElement as h } from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { Button } from ${source('components/system/button.tsx')};
    import { Input } from ${source('components/system/input.tsx')};
    import { Textarea } from ${source('components/system/textarea.tsx')};
    import { Brand } from ${source('components/shared/brand.tsx')};
    import { Welcome } from ${source('features/chat/components/welcome.tsx')};
    import { ConversationComposer } from ${source('features/chat/components/conversation-composer.tsx')};
    const render = (component, props) => renderToStaticMarkup(h(component, props));
    export const templates = {
      buttonPrimary: render(Button, { type:'button', className:'auth-submit', children:'Design button' }),
      buttonSecondary: render(Button, { type:'button', variant:'secondary', children:'Design button' }),
      buttonGhost: render(Button, { type:'button', variant:'ghost', children:'Design button' }),
      input: render(Input, { readOnly:true, value:'', placeholder:'Design input', 'aria-label':'Design input' }),
      textarea: render(Textarea, { readOnly:true, value:'', placeholder:'Design message', 'aria-label':'Design message' }),
      brand: render(Brand, {}), brandCompact: render(Brand, {compact:true}),
      welcome: render(Welcome, {}), composer: render(ConversationComposer, {draft:'', disabled:false, onChange:()=>{}, onSubmit:()=>{}}),
    };
  `;
}

function verifiedSources(sourceCommit, scriptInputs) {
  const inputs = scriptInputs.filter((path) => path.startsWith('web/'));
  const files = [
    ...new Set([STYLESHEET, ...inputs, ...FONT_FILES, ...FONT_NOTICES]),
  ].sort();
  return files.map((path) => {
    const contents = readFileSync(join(ROOT, path));
    const expected = execFileSync(
      'git',
      ['rev-parse', `${sourceCommit}:${path}`],
      {
        cwd: ROOT,
        encoding: 'utf8',
      },
    ).trim();
    const blobSha = createHash('sha1')
      .update(`blob ${contents.length}\0`)
      .update(contents)
      .digest('hex');
    if (expected !== blobSha) throw new Error('DESIGN_KIT_SOURCE_IS_MODIFIED');
    return { path, blobSha };
  });
}

async function sourceTemplates(scratch, sourceCommit) {
  const bundlePath = join(scratch, 'templates.cjs');
  const result = await bundle({
    absWorkingDir: ROOT,
    stdin: {
      contents: componentEntry(),
      resolveDir: ROOT,
      sourcefile: ENTRY_FILE,
      loader: 'tsx',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: bundlePath,
    jsx: 'automatic',
    external: ['react', 'react-dom/server', 'react/jsx-runtime'],
    logLevel: 'silent',
    metafile: true,
    plugins: [
      {
        name: 'openmind-system-primitives',
        setup(build) {
          build.onResolve(
            { filter: /^\.\.\/\.\.\/\.\.\/components\/system$/ },
            () => ({ path: 'system-primitives', namespace: 'design-kit' }),
          );
          build.onResolve(
            { filter: /^\//, namespace: 'design-kit' },
            (args) => ({ path: args.path, namespace: 'file' }),
          );
          build.onLoad({ filter: /.*/, namespace: 'design-kit' }, () => ({
            contents: `export {Button} from ${JSON.stringify(join(ROOT, 'web/src/components/system/button.tsx'))}; export {Textarea} from ${JSON.stringify(join(ROOT, 'web/src/components/system/textarea.tsx'))};`,
            loader: 'ts',
          }));
        },
      },
    ],
  });
  const inputs = Object.keys(result.metafile.inputs);
  if (
    inputs.some(
      (input) =>
        !input.startsWith('web/') &&
        !input.startsWith('node_modules/') &&
        input !== ENTRY_FILE &&
        input !== 'design-kit:system-primitives',
    )
  )
    throw new Error('DESIGN_KIT_UNEXPECTED_TEMPLATE_SOURCE');
  const files = verifiedSources(sourceCommit, inputs);
  const { templates } = createRequire(import.meta.url)(bundlePath);
  return { templates, files };
}

async function stylesheetFor(scratch, templates) {
  const classes = new Set();
  for (const template of Object.values(templates)) {
    const fragment = JSDOM.fragment(template);
    if (
      fragment.querySelector(
        'script, iframe, object, embed, base, link, style, foreignObject, animate, set, meta',
      )
    )
      throw new Error('DESIGN_KIT_UNSAFE_TEMPLATE');
    for (const element of fragment.querySelectorAll('*')) {
      for (const { name, value } of element.attributes) {
        if (/^on/i.test(name)) throw new Error('DESIGN_KIT_UNSAFE_TEMPLATE');
        if (
          /^(?:src|srcset|poster|background|data|action|formaction|ping|xlink:href)$/i.test(
            name,
          )
        )
          throw new Error('DESIGN_KIT_EXTERNAL_RESOURCE');
        if (name === 'href' && value && !value.startsWith('#'))
          throw new Error('DESIGN_KIT_EXTERNAL_RESOURCE');
        if (name === 'style') assertStaticStyles(value);
      }
      for (const value of element.classList) classes.add(value);
    }
  }
  const rawCss = readFileSync(join(ROOT, STYLESHEET), 'utf8');
  const tailwindImport = "@import 'tailwindcss';";
  if (!rawCss.startsWith(tailwindImport))
    throw new Error('DESIGN_KIT_UNSUPPORTED_STYLESHEET_IMPORT');
  const cssSource = `@import 'tailwindcss' source(none);\n@source inline(${JSON.stringify([...classes].join(' '))});\n${rawCss.slice(tailwindImport.length)}`;
  writeFileSync(join(scratch, 'styles.css'), cssSource);
  writeFileSync(
    join(scratch, 'index.html'),
    '<!doctype html><link rel="stylesheet" href="./styles.css">',
  );
  await buildCss({
    configFile: false,
    root: scratch,
    publicDir: false,
    logLevel: 'silent',
    plugins: [tailwindcss()],
    build: { outDir: 'dist', emptyOutDir: true },
  });
  const assets = join(scratch, 'dist/assets');
  const stylesheet = readdirSync(assets).find((name) => name.endsWith('.css'));
  if (!stylesheet) throw new Error('DESIGN_KIT_STYLESHEET_MISSING');
  let css = readFileSync(join(assets, stylesheet), 'utf8');
  for (const path of FONT_FILES) {
    const name = path.split('/').at(-1);
    const encodedFont = readFileSync(join(ROOT, path)).toString('base64');
    css = css.replaceAll(
      `/fonts/${name}`,
      `data:font/woff2;base64,${encodedFont}`,
    );
  }
  return css;
}

export async function buildOpenMindDesignKit(outputPath) {
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
  const scratch = mkdtempSync(join(ROOT, 'node_modules/.openmind-design-kit-'));
  try {
    const { templates, files: sourceFiles } = await sourceTemplates(
      scratch,
      sourceCommit,
    );
    const css = await stylesheetFor(scratch, templates);
    const fontLicenses = FONT_NOTICES.map((path) => ({
      fileName: path.split('/').at(-1),
      text: readFileSync(join(ROOT, path), 'utf8'),
    }));
    const kit = {
      productId: 'openmind',
      sourceCommit,
      sourceFiles,
      css,
      templates,
      componentManifest: COMPONENT_MANIFEST,
      fontLicenses,
    };
    const artifact = { ...kit, version: kitVersion(kit) };
    assertStaticKit(artifact);
    mkdirSync(dirname(outputPath), { recursive: true });
    const content = JSON.stringify(artifact) + '\n';
    if (Buffer.byteLength(content) > DESIGN_KIT_ASSET_BYTES_MAX)
      throw new Error('DESIGN_KIT_SIZE_LIMIT');
    writeFileSync(outputPath, content);
    return { sourceCommit, version: artifact.version };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const request = resolve(
    ROOT,
    'dist/openmind-design-kit',
    DESIGN_KIT_ASSET_NAME,
  );
  const artifact = await buildOpenMindDesignKit(request);
  console.log('Built OpenMind design kit ' + artifact.version);
}
