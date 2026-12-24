'use strict';
/* global AbortSignal */

// Reads a file or a web page into knowledge records. The rules that split a
// document are in sections.js.

const {spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');
const {markdownToDocs, slug} = require('./sections');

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
      `${address} is ${type || 'an unknown type'}. Save it as a file and import that.`,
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
