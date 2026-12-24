'use strict';
/* global AbortSignal */

// Turns a person's own files into knowledge records. Each heading starts a new
// record, so an answer shows one topic and not a whole document.

const {spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');

// A longer record fills a phone screen and hides the part that answers.
const MAX_RECORD_CHARS = 1500;

const COMMON_WORDS = new Set(
  'a an and are as at be by do for from how i in is it my of on or our the this to we what when where which who why with you your'.split(
    ' ',
  ),
);

function slug(text) {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function readableName(name) {
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function keywordsFrom(title) {
  const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const kept = [...new Set(words.filter(word => !COMMON_WORDS.has(word)))];
  return kept.length > 0 ? kept : [title.toLowerCase()];
}

// Splits between paragraphs. A single paragraph over the limit splits between lines
// or sentences.
function splitLong(text) {
  if (text.length <= MAX_RECORD_CHARS) return [text];
  for (const separator of ['\n\n', '\n', /(?<=[.!?])\s/, ' ']) {
    const pieces = text.split(separator);
    if (pieces.length < 2) continue;
    const joiner = typeof separator === 'string' ? separator : ' ';
    const parts = [];
    let current = '';
    for (const piece of pieces.flatMap(value =>
      joiner === '\n\n' && value.length > MAX_RECORD_CHARS ? splitLong(value) : [value],
    )) {
      const next = current ? current + joiner + piece : piece;
      if (current && next.length > MAX_RECORD_CHARS) {
        parts.push(current);
        current = piece;
      } else {
        current = next;
      }
    }
    if (current) parts.push(current);
    if (parts.every(part => part.length <= MAX_RECORD_CHARS)) return parts;
  }
  return text.match(new RegExp(`[\\s\\S]{1,${MAX_RECORD_CHARS}}`, 'g'));
}

// Reading text only. Links keep their words, and images go.
function plainInline(text) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2');
}

function markdownToDocs(markdown, {name, source}) {
  const category = slug(name) || 'documents';
  const sections = [];
  let headings = [];
  let lines = [];
  let inCode = false;
  const close = () => {
    const content = plainInline(lines.join('\n'))
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (content) sections.push({titles: headings.map(heading => heading.text), content});
    lines = [];
  };

  for (const line of markdown
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const heading = inCode ? null : line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!heading) {
      lines.push(line);
      continue;
    }
    close();
    const level = heading[1].length;
    headings = headings.filter(open => open.level < level);
    headings.push({level, text: plainInline(heading[2]).trim()});
  }
  close();

  const used = new Map();
  return sections.flatMap(({titles, content}) => {
    const title = titles.slice(-2).join(': ') || readableName(name);
    const parts = splitLong(content);
    return parts.map((part, i) => {
      const base = `${category}-${slug(titles[titles.length - 1] || name) || 'section'}`;
      const count = (used.get(base) || 0) + 1;
      used.set(base, count);
      return {
        id: count === 1 ? base : `${base}-${count}`,
        category,
        title: parts.length > 1 ? `${title} (part ${i + 1} of ${parts.length})` : title,
        content: part,
        keywords: keywordsFrom(titles.join(' ') || name),
        tags: [category],
        metadata: {source},
      };
    });
  });
}

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', peso: '₱'};

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

// Reads the words of a page. It is not an HTML sanitizer: the result is plain
// text, and the app never renders it as HTML.
function htmlToMarkdown(html) {
  const page = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|template|svg|nav|footer|header|form|aside)\b[\s\S]*?<\/\1\s*>/gi,
      ' ',
    );
  const main = page.match(/<(main|article)\b[^>]*>([\s\S]*?)<\/\1\s*>/i);
  const body = main
    ? main[2]
    : (page.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i) || [])[1] || page;
  const text = body
    .replace(/\s+/g, ' ')
    .replace(/<h([1-6])\b[^>]*>(.*?)<\/h\1\s*>/gi, (_all, level, words) => {
      return `\n\n${'#'.repeat(Number(level))} ${words.replace(/<[^>]*>/g, ' ').trim()}\n\n`;
    })
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/t[dh]\s*>\s*(?=<t[dh]\b)/gi, ' | ')
    .replace(/<br\s*\/?>|<\/tr\s*>/gi, '\n')
    .replace(/<\/(p|div|section|ul|ol|table|dl|dd|dt|blockquote|pre)\s*>|<p\b[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ');
  return decodeEntities(text)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pdfToText(file) {
  const result = spawnSync('pdftotext', ['-layout', '-nopgbrk', file, '-'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error && result.error.code === 'ENOENT') {
    throw new Error(
      'Reading a PDF needs pdftotext. Install poppler (macOS: brew install poppler, Debian: apt install poppler-utils).',
    );
  }
  if (result.status !== 0) throw new Error(`pdftotext could not read ${file}: ${result.stderr}`);
  const text = result.stdout.replace(/[ \t]{2,}/g, ' ').trim();
  if (!text) throw new Error(`${file} has no text layer. It is probably a scan.`);
  return text;
}

async function fetchPage(address) {
  const url = new URL(address);
  if (url.protocol !== 'https:') throw new Error(`Use an https address: ${address}`);
  const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error(`${address} returned HTTP ${response.status}`);
  const type = response.headers.get('content-type') || '';
  if (!/text\/(html|plain|markdown)/.test(type)) {
    throw new Error(
      `${address} is ${type || 'an unknown type'}. Save it as a file and import the file.`,
    );
  }
  const body = await response.text();
  return {
    name: slug(url.pathname.split('/').filter(Boolean).pop() || url.hostname),
    text: type.includes('html') ? htmlToMarkdown(body) : body,
  };
}

/** Reads one file or https address, except CSV, into knowledge records. */
async function readDocument(input) {
  if (/^https?:\/\//i.test(input)) {
    const {name, text} = await fetchPage(input);
    return markdownToDocs(text, {name, source: input});
  }
  const extension = path.extname(input).toLowerCase();
  const name = path.basename(input, path.extname(input));
  const source = path.basename(input);
  if (['.md', '.markdown', '.txt'].includes(extension)) {
    return markdownToDocs(fs.readFileSync(input, 'utf8'), {name, source});
  }
  if (['.html', '.htm'].includes(extension)) {
    return markdownToDocs(htmlToMarkdown(fs.readFileSync(input, 'utf8')), {name, source});
  }
  if (extension === '.pdf') return markdownToDocs(pdfToText(input), {name, source});
  throw new Error(
    `Cannot read a ${
      extension || 'file without an extension'
    }. Use CSV, Markdown, text, HTML, PDF or an https address.`,
  );
}

module.exports = {htmlToMarkdown, markdownToDocs, readDocument};
