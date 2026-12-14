// A small Markdown renderer for the documentation site. No dependencies.
// It covers what the repository's docs use: ATX headings, paragraphs, flat lists, tables, fenced
// code, block quotes, rules, links, images, bold, italics, inline code, bare URLs and <br/>.
// Anything else is shown as text, escaped. Headings get GitHub-style ids, so links written for
// GitHub (#7-sync-protocol-specification-v1-draft) keep working.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ESC[c]);

/** GitHub's heading id: lower case, punctuation removed, spaces to hyphens. */
export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

const stripTags = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

/**
 * Render inline Markdown. `link(href)` and `image(src)` rewrite targets.
 * Code spans, links and URLs are set aside first, so their contents are never reformatted.
 */
export function renderInline(text, { link = (h) => h, image = (s) => s } = {}) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = text.replace(/\\\|/g, keep('|'));
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks, code) => keep(`<code>${escapeHtml(code.trim())}</code>`));
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => keep(`<img src="${escapeHtml(image(src))}" alt="${escapeHtml(alt)}">`));
  s = s.replace(/\[((?:[^\][]|\[[^\]]*\])+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const target = link(href);
    const external = /^https?:/.test(target) ? ' rel="noopener"' : '';
    // The label may hold code spans already set aside: format it here, and let the final pass fill them in.
    return keep(`<a href="${escapeHtml(target)}"${external}>${emphasis(escapeHtml(label))}</a>`);
  });
  s = s.replace(/https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g, (url) => keep(`<a href="${escapeHtml(url)}" rel="noopener">${escapeHtml(url)}</a>`));
  s = emphasis(escapeHtml(s)).replace(/&lt;br\s*\/?&gt;/g, '<br>');
  // Set-aside pieces can contain others (a code span in a link label), so fill in until none are left.
  while (/\u0000\d+\u0000/.test(s)) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
  return s;
}

const emphasis = (html) => html.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>').replace(/\*([^*\s][^*]*?)\*/g, '<em>$1</em>');

const FENCE = /^(`{3,}|~{3,})\s*([\w-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
const ITEM = /^(\s{0,3})([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitRow(line) {
  const cells = [];
  let cur = '';
  let code = false;
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\' && body[i + 1] === '|') {
      cur += '\\|';
      i++;
    } else if (c === '`') {
      code = !code;
      cur += c;
    } else if (c === '|' && !code) {
      cells.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * Render a Markdown document.
 * Options: `link(href)`, `image(src)`, and `fence(lang, code)` which may return HTML for a fenced
 * block (diagrams) or undefined for the default.
 * Returns { html, title, headings: [{ level, id, text }] }.
 */
export function renderMarkdown(src, options = {}) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const headings = [];
  const used = new Map();
  const inline = (t) => renderInline(t, options);
  const isBlockStart = (l) => FENCE.test(l) || HEADING.test(l) || RULE.test(l) || ITEM.test(l) || l.startsWith('>') || l.trim().startsWith('|');

  function blocks(ls) {
    const out = [];
    let i = 0;
    while (i < ls.length) {
      const line = ls[i];
      if (!line.trim()) {
        i++;
        continue;
      }
      let m;
      if ((m = FENCE.exec(line))) {
        const close = new RegExp(`^${m[1][0]}{${m[1].length},}\\s*$`);
        const body = [];
        i++;
        while (i < ls.length && !close.test(ls[i])) body.push(ls[i++]);
        i++;
        const code = body.join('\n');
        const custom = options.fence?.(m[2], code);
        out.push(custom ?? `<pre><code${m[2] ? ` class="language-${escapeHtml(m[2])}"` : ''}>${escapeHtml(code)}</code></pre>`);
        continue;
      }
      if ((m = HEADING.exec(line))) {
        const level = m[1].length;
        const html = inline(m[2]);
        const text = stripTags(html);
        const base = slugify(text);
        const n = used.get(base) ?? 0;
        used.set(base, n + 1);
        const id = n ? `${base}-${n}` : base;
        headings.push({ level, id, text });
        out.push(`<h${level} id="${escapeHtml(id)}"><a class="anchor" href="#${escapeHtml(id)}" aria-hidden="true">#</a>${html}</h${level}>`);
        i++;
        continue;
      }
      if (RULE.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }
      if (line.startsWith('>')) {
        const inner = [];
        while (i < ls.length && ls[i].startsWith('>')) inner.push(ls[i++].replace(/^>\s?/, ''));
        out.push(`<blockquote>${blocks(inner)}</blockquote>`);
        continue;
      }
      if (line.trim().startsWith('|') && i + 1 < ls.length && TABLE_SEP.test(ls[i + 1])) {
        const head = splitRow(line);
        i += 2;
        const rows = [];
        while (i < ls.length && ls[i].trim().startsWith('|')) rows.push(splitRow(ls[i++]));
        // A table whose header cells are all empty (a key-value table) gets no header row.
        const th = head.some((c) => c) ? `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>` : '';
        const tb = rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('');
        out.push(`<div class="table"><table>${th}<tbody>${tb}</tbody></table></div>`);
        continue;
      }
      if ((m = ITEM.exec(line))) {
        const ordered = /\d/.test(m[2]);
        const start = ordered ? parseInt(m[2], 10) : 1;
        const items = [];
        while (i < ls.length) {
          const im = ITEM.exec(ls[i]);
          if (!im || /\d/.test(im[2]) !== ordered) break;
          const body = [im[3]];
          i++;
          while (i < ls.length) {
            const l = ls[i];
            if (!l.trim()) {
              const next = ls.slice(i + 1).find((x) => x.trim());
              if (next !== undefined && /^\s{2,}\S/.test(next) && !ITEM.test(next)) {
                body.push('');
                i++;
                continue;
              }
              break;
            }
            if (ITEM.exec(l) && !/^\s{4,}/.test(l)) break;
            if (/^\s{2,}\S/.test(l) || !isBlockStart(l)) {
              body.push(l.replace(/^\s{2,4}/, ''));
              i++;
            } else break;
          }
          items.push(body);
          while (i < ls.length && !ls[i].trim()) {
            const next = ls.slice(i).find((x) => x.trim());
            if (next && ITEM.test(next) && /\d/.test(ITEM.exec(next)[2]) === ordered) i++;
            else break;
          }
        }
        const lis = items
          .map((b) => {
            const html = blocks(b);
            return `<li>${b.some((l) => !l.trim()) ? html : html.replace(/^<p>([\s\S]*)<\/p>$/, '$1')}</li>`;
          })
          .join('');
        out.push(ordered ? `<ol${start !== 1 ? ` start="${start}"` : ''}>${lis}</ol>` : `<ul>${lis}</ul>`);
        continue;
      }
      const para = [];
      while (i < ls.length && ls[i].trim() && !(para.length && isBlockStart(ls[i]))) para.push(ls[i++].trim());
      out.push(`<p>${inline(para.join('\n'))}</p>`);
    }
    return out.join('\n');
  }

  const html = blocks(lines);
  const first = headings.find((h) => h.level === 1);
  return { html, title: first ? first.text : '', headings };
}
