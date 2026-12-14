// Build the documentation website from the repository's Markdown into `site/` (GitHub Pages).
//   node scripts/build-docs.mjs [--out site] [--check]
// Every page keeps its path in the repository (README.md becomes index.html), so relative links
// written for GitHub work on the site too. A link to a file that is not a page (source code,
// examples, LICENSE) goes to GitHub. A link to a missing file or heading fails the build.
// --check builds into a temporary folder and only reports problems. No dependencies.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml, renderMarkdown } from './lib/markdown.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const outArg = args.indexOf('--out');
const out = check ? mkdtempSync(path.join(tmpdir(), 'syncline-site-')) : path.resolve(root, outArg >= 0 ? args[outArg + 1] : 'site');
const REPO = 'https://github.com/DukoDevs/syncline';
const version = JSON.parse(readFileSync(path.join(root, 'packages/core/package.json'), 'utf8')).version;

const list = (dir, re) =>
  readdirSync(path.join(root, dir))
    .filter((f) => re.test(f))
    .sort()
    .map((f) => `${dir}/${f}`);

// The navigation, in order. Pages not listed here (each ADR) are still built and linked.
const NAV = [
  ['Start', [['README.md', 'Overview'], ['docs/guides/getting-started.md', 'Getting started']]],
  ['Guides', [['docs/guides/backend.md', 'Your own backend'], ['docs/guides/conflicts.md', 'Conflicts'], ['docs/guides/migrations.md', 'Schema changes']]],
  [
    'Packages',
    [
      ['packages/core/README.md', 'syncline'],
      ['packages/redux/README.md', 'syncline-redux'],
      ['packages/storage-sqlite/README.md', 'syncline-storage-sqlite'],
      ['packages/storage-indexeddb/README.md', 'syncline-storage-indexeddb'],
      ['packages/server/README.md', 'syncline-server'],
    ],
  ],
  [
    'Examples',
    [
      ['examples/redux-todo/README.md', 'Redux todo'],
      ['examples/web-todo/README.md', 'Web todo'],
      ['examples/expo-todo/README.md', 'Expo todo'],
      ['examples/server/README.md', 'Example server'],
    ],
  ],
  ['Reference', [['spec/PROTOCOL.md', 'Protocol v1'], ['spec/vectors/README.md', 'Test vectors'], ['docs/ENGINEERING.md', 'Engineering plan'], ['docs/adr/README.md', 'Decisions (ADRs)']]],
  [
    'Project',
    [
      ['CHANGELOG.md', 'Changelog'],
      ['CONTRIBUTING.md', 'Contributing'],
      ['SECURITY.md', 'Security'],
      ['CODE_OF_CONDUCT.md', 'Code of conduct'],
      ['docs/RELEASING.md', 'Releasing'],
    ],
  ],
];
const pages = [...new Set([...NAV.flatMap(([, items]) => items.map(([f]) => f)), ...list('docs/adr', /^\d{4}-(?!template).*\.md$/)])];
const ASSETS = ['docs/demo.gif'];

// Links into a submodule go to that repository.
const SUBMODULES = [...readFileSync(path.join(root, '.gitmodules'), 'utf8').matchAll(/path = (\S+)\s+url = (\S+?)(?:\.git)?\s/g)].map(([, p, url]) => ({ path: p, url }));

const pageUrl = (file) => file.replace(/(^|\/)README\.md$/, '$1index.html').replace(/\.md$/, '.html');
const problems = [];
const rendered = new Map();

/** Rewrite a link written for GitHub, relative to `from`, into a site link. */
function rewrite(from, href, kind) {
  if (/^[a-z]+:/i.test(href) || href.startsWith('//')) return href;
  const [target, hash = ''] = href.split('#');
  const frag = hash ? `#${hash}` : '';
  if (!target) {
    if (kind === 'link') pendingAnchors.push({ from, file: from, id: hash });
    return frag;
  }
  const abs = path.posix.normalize(path.posix.join(path.posix.dirname(from), target));
  const rel = (to) => path.posix.relative(path.posix.dirname(pageUrl(from)), to) || path.posix.basename(to);
  // A submodule may not be checked out (CI clones without them): link to its repository.
  const sub = SUBMODULES.find((m) => abs === m.path || abs.startsWith(`${m.path}/`));
  if (sub) return `${sub.url}/${target.endsWith('/') ? 'tree' : 'blob'}/HEAD${abs.slice(sub.path.length)}${frag}`;
  if (abs.startsWith('..') || !existsSync(path.join(root, abs))) {
    problems.push(`${from}: link to a missing file: ${href}`);
    return href;
  }
  const isDir = statSync(path.join(root, abs)).isDirectory();
  const asPage = isDir ? path.posix.join(abs, 'README.md') : abs;
  if (pages.includes(asPage)) {
    if (hash && kind === 'link') pendingAnchors.push({ from, file: asPage, id: hash });
    return rel(pageUrl(asPage)) + frag;
  }
  if (ASSETS.includes(abs)) return rel(abs);
  return `${REPO}/${isDir ? 'tree' : kind === 'image' ? 'raw' : 'blob'}/main/${abs.replace(/\/$/, '')}${frag}`;
}
const pendingAnchors = [];

function navHtml(current) {
  const up = path.posix.dirname(pageUrl(current));
  const href = (f) => path.posix.relative(up, pageUrl(f)) || 'index.html';
  return NAV.map(
    ([group, items]) =>
      `<div class="group"><h2>${group}</h2><ul>${items
        .map(([f, label]) => {
          const here = f === current || (current.startsWith('docs/adr/') && f === 'docs/adr/README.md');
          return `<li><a href="${href(f)}"${here ? ' aria-current="page"' : ''}>${escapeHtml(label)}</a></li>`;
        })
        .join('')}</ul></div>`,
  ).join('');
}

function layout(file, { html, title, headings }) {
  const up = path.posix.relative(path.posix.dirname(pageUrl(file)), '.') || '.';
  const toc = headings.filter((h) => h.level === 2);
  const name = file === 'README.md' ? 'Syncline' : `${title} · Syncline`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)}</title>
<meta name="description" content="Offline-first data sync for React Native and the web. Any backend, zero runtime dependencies, built for Redux Toolkit.">
<link rel="stylesheet" href="${up}/style.css">
</head>
<body>
<header class="top">
  <a class="brand" href="${up}/index.html">Syncline <span class="ver">v${version}</span></a>
  <nav class="links"><a href="${up}/docs/guides/getting-started.html">Get started</a><a href="${up}/spec/PROTOCOL.html">Protocol</a><a href="https://www.npmjs.com/package/@dukodevs/syncline" rel="noopener">npm</a><a href="${REPO}" rel="noopener">GitHub</a></nav>
</header>
<div class="wrap">
<details class="side" open><summary>Menu</summary><nav aria-label="Documentation">${navHtml(file)}</nav></details>
<main>
<article>
${html}
</article>
<footer class="foot">
  ${file === '404.md' ? '<span></span>' : `<a href="${REPO}/edit/main/${file}" rel="noopener">Edit this page on GitHub</a>`}
  <span>Syncline is MIT licensed</span>
</footer>
</main>
${toc.length > 2 ? `<aside class="toc" aria-label="On this page"><h2>On this page</h2><ul>${toc.map((h) => `<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`).join('')}</ul></aside>` : '<aside class="toc"></aside>'}
</div>
</body>
</html>
`;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of pages) {
  if (!existsSync(path.join(root, file))) {
    problems.push(`page listed but missing: ${file}`);
    continue;
  }
  const src = readFileSync(path.join(root, file), 'utf8');
  const doc = renderMarkdown(src, {
    link: (h) => rewrite(file, h, 'link'),
    image: (s) => rewrite(file, s, 'image'),
    // Diagrams are shown as their Mermaid source: the site loads no third-party script.
    fence: (lang, code) => (lang === 'mermaid' ? `<figure class="diagram"><figcaption>Diagram (Mermaid source; GitHub renders it)</figcaption><pre><code>${escapeHtml(code)}</code></pre></figure>` : undefined),
  });
  rendered.set(file, doc);
  const dest = path.join(out, pageUrl(file));
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, layout(file, doc));
}
for (const { from, file, id } of pendingAnchors) {
  const doc = rendered.get(file);
  if (doc && !doc.headings.some((h) => h.id === decodeURIComponent(id))) problems.push(`${from}: link to a missing heading: ${file}#${id}`);
}
for (const asset of ASSETS) {
  mkdirSync(path.dirname(path.join(out, asset)), { recursive: true });
  cpSync(path.join(root, asset), path.join(out, asset));
}
cpSync(path.join(root, 'scripts/docs/style.css'), path.join(out, 'style.css'));
writeFileSync(path.join(out, '.nojekyll'), '');
writeFileSync(
  path.join(out, '404.html'),
  // Served at any missing path, so its links are absolute.
  layout('404.md', { html: '<h1 id="not-found">Page not found</h1><p>Start from the <a href="./index.html">overview</a>.</p>', title: 'Page not found', headings: [] }).replace(
    /(href|src)="(?!https?:|#|\/)(?:\.\/)?/g,
    '$1="/syncline/',
  ),
);

if (check) rmSync(out, { recursive: true, force: true });
if (problems.length) {
  console.error(problems.map((p) => `  ${p}`).join('\n'));
  console.error(`docs: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`docs: ${pages.length} pages${check ? ' checked' : ` written to ${path.relative(root, out) || out}`}`);
