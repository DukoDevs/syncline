// scripts/lib/markdown.mjs, used to build the documentation site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderInline, renderMarkdown, slugify } from '../scripts/lib/markdown.mjs';

test('heading ids match GitHub, so links written for GitHub keep working', () => {
  assert.equal(slugify('6. Decision log: choices we had, and choices we made'), '6-decision-log-choices-we-had-and-choices-we-made');
  assert.equal(slugify('`createSyncEngine(options)`'), 'createsyncengineoptions');
  const { headings } = renderMarkdown('# Title\n\n## Setup\n\n## Setup\n');
  assert.deepEqual(
    headings.map((h) => h.id),
    ['title', 'setup', 'setup-1'],
  );
});

test('inline: code is literal, links and emphasis render, HTML is escaped', () => {
  assert.equal(renderInline('`a **b** <c>`'), '<code>a **b** &lt;c&gt;</code>');
  assert.equal(renderInline('**bold** and *it*'), '<strong>bold</strong> and <em>it</em>');
  assert.equal(renderInline('<script>x</script> a<br/>b'), '&lt;script&gt;x&lt;/script&gt; a<br>b');
  assert.equal(renderInline('[`x.md`](x.md)', { link: (h) => h.replace('.md', '.html') }), '<a href="x.html"><code>x.md</code></a>');
  assert.equal(renderInline('see https://example.com/a.'), 'see <a href="https://example.com/a" rel="noopener">https://example.com/a</a>.');
  assert.equal(renderInline('![alt "q"](a.gif)'), '<img src="a.gif" alt="alt &quot;q&quot;">');
});

test('blocks: fences, tables, lists, quotes and rules', () => {
  const { html } = renderMarkdown(
    [
      '```ts',
      'const a = 1 < 2;',
      '```',
      '',
      '| A | B |',
      '|---|---|',
      '| `x \\| y` | 2 |',
      '',
      '- one',
      '- two',
      '',
      '3. three',
      '4. four',
      '',
      '> **Note** quoted',
      '',
      '---',
    ].join('\n'),
  );
  assert.match(html, /<pre><code class="language-ts">const a = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<th>A<\/th><th>B<\/th>/);
  assert.match(html, /<td><code>x \| y<\/code><\/td><td>2<\/td>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<ol start="3"><li>three<\/li><li>four<\/li><\/ol>/);
  assert.match(html, /<blockquote><p><strong>Note<\/strong> quoted<\/p><\/blockquote>/);
  assert.match(html, /<hr>/);
});

test('a table with an empty header row has no header', () => {
  const { html } = renderMarkdown('| | |\n|---|---|\n| **Key** | value |\n');
  assert.doesNotMatch(html, /<thead>/);
  assert.match(html, /<td><strong>Key<\/strong><\/td><td>value<\/td>/);
});

test('fence hook can replace a block', () => {
  const { html } = renderMarkdown('```mermaid\ngraph TD\n```\n', { fence: (lang) => (lang === 'mermaid' ? '<div>diagram</div>' : undefined) });
  assert.equal(html, '<div>diagram</div>');
});
