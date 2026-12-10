#!/usr/bin/env node
/**
 * npm run build:legal
 *
 * One source of truth for the Privacy Policy and Terms of Service: app/legal/privacy.md and
 * app/legal/terms.md. This turns them into
 *   • app/src/legal/content.ts      the app's copy (parsed blocks, drawn by <LegalDoc>)
 *   • ../privacy/index.html         GitHub Pages: …/duoreels-prototype/privacy/
 *   • ../terms/index.html           GitHub Pages: …/duoreels-prototype/terms/
 * Run it after every change to the .md files, then commit all four outputs.
 *
 * Markdown understood (all the texts use): # / ## / ### headings, paragraphs, "- " and "1. "
 * lists, **bold**, *italic* (shown bold: no italics in the design system), [links](url),
 * bare emails and https:// links, | tables |, and --- rules.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(APP, '..');
const SITE = 'https://duoreels.app';

const DOCS = [
  { key: 'privacy', title: 'Privacy Policy' },
  { key: 'terms', title: 'Terms of Service' },
];

/* ---------- inline: [{ s, b?, href? }] ---------- */

function splitAutolinks(text, bold, out) {
  const re = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})|(https?:\/\/[^\s)]+[^\s).,;:])/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) push(out, { s: text.slice(last, m.index), b: bold });
    push(out, { s: m[0], b: bold, href: m[1] ? `mailto:${m[1]}` : m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) push(out, { s: text.slice(last), b: bold });
}

function push(out, span) {
  if (!span.s) return;
  const clean = { s: span.s };
  if (span.b) clean.b = true;
  if (span.href) clean.href = span.href;
  const prev = out[out.length - 1];
  if (prev && !prev.href && !clean.href && !!prev.b === !!clean.b) prev.s += clean.s;
  else out.push(clean);
}

function inline(text) {
  const out = [];
  let bold = false;
  let italic = false;
  let buf = '';
  const flush = () => {
    splitAutolinks(buf, bold || italic, out);
    buf = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length) {
      buf += text[++i];
    } else if (c === '*' && text[i + 1] === '*') {
      flush();
      bold = !bold;
      i++;
    } else if (c === '*' && (italic || /\S/.test(text[i + 1] ?? ''))) {
      flush();
      italic = !italic;
    } else if (c === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(text.slice(i));
      if (!m) {
        buf += c;
        continue;
      }
      flush();
      for (const span of inline(m[1])) push(out, { ...span, b: span.b || bold || italic, href: m[2] });
      i += m[0].length - 1;
    } else {
      buf += c;
    }
  }
  flush();
  return out;
}

/* ---------- blocks ---------- */

const cells = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => inline(c.trim()));

function parse(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = null;
  let list = null;
  const end = () => {
    para = null;
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    let m;
    if (!t) {
      end();
    } else if ((m = /^(#{1,3})\s+(.*)$/.exec(t))) {
      end();
      blocks.push({ t: `h${m[1].length}`, text: inline(m[2]) });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      end();
      blocks.push({ t: 'hr' });
    } else if (t.startsWith('|') && /^\|?\s*:?-{3,}/.test((lines[i + 1] ?? '').trim())) {
      end();
      const head = cells(t);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
      i--;
      blocks.push({ t: 'table', head, rows });
    } else if ((m = /^([-*+]|\d+[.)])\s+(.*)$/.exec(t))) {
      const kind = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (!list || list.t !== kind) {
        para = null;
        list = { t: kind, items: [] };
        if (kind === 'ol') list.start = parseInt(m[1], 10);
        blocks.push(list);
      }
      list.items.push(m[2]);
    } else if (list && /^\s+/.test(line)) {
      list.items[list.items.length - 1] += ` ${t}`; // wrapped list item
    } else if (para) {
      para.raw += ` ${t}`;
    } else {
      list = null;
      para = { t: 'p', raw: t };
      blocks.push(para);
    }
  }
  return blocks.map((b) => {
    if (b.t === 'p') return { t: 'p', text: inline(b.raw) };
    if (b.t === 'ul' || b.t === 'ol') return { ...b, items: b.items.map(inline) };
    return b;
  });
}

/* ---------- HTML ---------- */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function webHref(href) {
  if (/^(https?:|mailto:)/.test(href)) return href;
  const key = href.replace(/^\/?(legal\/)?/, '').replace(/\/$/, '');
  return DOCS.some((d) => d.key === key) ? `../${key}/` : href;
}

function spansHtml(spans) {
  return spans
    .map((sp) => {
      let h = esc(sp.s);
      if (sp.b) h = `<strong>${h}</strong>`;
      if (sp.href) {
        const href = webHref(sp.href);
        const ext = /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : '';
        h = `<a href="${esc(href)}"${ext}>${h}</a>`;
      }
      return h;
    })
    .join('');
}

function blocksHtml(blocks) {
  return blocks
    .map((b) => {
      switch (b.t) {
        case 'h1':
        case 'h2':
        case 'h3':
          return `<${b.t}>${spansHtml(b.text)}</${b.t}>`;
        case 'p':
          return `<p>${spansHtml(b.text)}</p>`;
        case 'hr':
          return '<hr>';
        case 'ul':
        case 'ol': {
          const start = b.t === 'ol' && b.start && b.start !== 1 ? ` start="${b.start}"` : '';
          return `<${b.t}${start}>\n${b.items.map((it) => `  <li>${spansHtml(it)}</li>`).join('\n')}\n</${b.t}>`;
        }
        case 'table':
          return [
            '<div class="table"><table>',
            `  <thead><tr>${b.head.map((c) => `<th>${spansHtml(c)}</th>`).join('')}</tr></thead>`,
            '  <tbody>',
            ...b.rows.map((r) => `    <tr>${r.map((c) => `<td>${spansHtml(c)}</td>`).join('')}</tr>`),
            '  </tbody>',
            '</table></div>',
          ].join('\n');
        default:
          return '';
      }
    })
    .join('\n\n');
}

function page(doc, blocks) {
  const other = DOCS.find((d) => d.key !== doc.key);
  return `<!DOCTYPE html>
<!-- Generated by app/scripts/build-legal.mjs from app/legal/${doc.key}.md. Don't edit by hand: change the .md and run "npm run build:legal" in app/. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Duoreels · ${doc.title}</title>
<meta name="description" content="Duoreels ${doc.title}">
<link rel="canonical" href="${SITE}/${doc.key}.html">
<meta http-equiv="refresh" content="0; url=${SITE}/${doc.key}.html">
<script>location.replace("${SITE}/${doc.key}.html"+location.hash)</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&family=Geist:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#000;--surface:#1C1C1E;--line:#2C2C30;--white:#fff;--text2:#C7C7CE;--meta:#A1A1AA;--violet:#8E6CFF;
  --disp:'Big Shoulders Display',Impact,sans-serif;--ui:'Geist',system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--text2);font-family:var(--ui);-webkit-font-smoothing:antialiased}
main{max-width:720px;margin:0 auto;padding:28px 20px 80px}
.brand{display:inline-block;font-family:var(--disp);font-weight:900;font-size:28px;letter-spacing:.02em;color:var(--white);text-decoration:none;text-transform:uppercase}
nav{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:36px}
nav a.other{font-weight:600;font-size:14px}
h1{font-weight:700;font-size:28px;line-height:1.2;color:var(--white);margin:0 0 16px}
h2{font-weight:700;font-size:20px;line-height:1.3;color:var(--white);margin:36px 0 10px}
h3{font-weight:700;font-size:16px;line-height:1.4;color:var(--white);margin:24px 0 8px}
p,li{font-size:16px;line-height:1.5}
p{margin:0 0 14px}
ul,ol{margin:0 0 14px;padding-left:24px}
li{margin:0 0 6px}
strong{font-weight:600;color:var(--white)}
a{color:var(--violet);text-decoration:none}
a:hover{text-decoration:underline}
hr{border:0;border-top:1px solid var(--line);margin:28px 0}
.table{overflow-x:auto;margin:4px 0 18px;border-radius:12px;background:var(--surface)}
table{border-collapse:collapse;min-width:100%;font-size:15px;line-height:1.45}
th,td{text-align:left;vertical-align:top;padding:10px 14px;border-top:1px solid var(--line)}
thead th{border-top:0;color:var(--white);font-weight:600;white-space:nowrap}
td:first-child{color:var(--white);white-space:nowrap}
footer{margin-top:48px;color:var(--meta);font-size:14px}
</style>
</head>
<body>
<main>
<nav><a class="brand" href="../">Duoreels</a><a class="other" href="../${other.key}/">${other.title}</a></nav>

${blocksHtml(blocks)}

<footer>Duoreels · <a href="../${other.key}/">${other.title}</a></footer>
</main>
</body>
</html>
`;
}

/* ---------- write ---------- */

const parsed = DOCS.map((doc) => ({ doc, blocks: parse(readFileSync(join(APP, 'legal', `${doc.key}.md`), 'utf8')) }));

const ts = `// Generated by scripts/build-legal.mjs from legal/*.md. Don't edit by hand:
// change the .md files and run "npm run build:legal".
import type { LegalBlock } from './types';

${parsed.map(({ doc, blocks }) => `export const ${doc.key.toUpperCase()}: LegalBlock[] = [\n${blocks.map((b) => `  ${JSON.stringify(b)},`).join('\n')}\n];`).join('\n\n')}
`;
mkdirSync(join(APP, 'src', 'legal'), { recursive: true });
writeFileSync(join(APP, 'src', 'legal', 'content.ts'), ts);

for (const { doc, blocks } of parsed) {
  mkdirSync(join(ROOT, doc.key), { recursive: true });
  writeFileSync(join(ROOT, doc.key, 'index.html'), page(doc, blocks));
}

console.log(`Legal pages built: src/legal/content.ts, ../privacy/index.html, ../terms/index.html`);
