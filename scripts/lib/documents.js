'use strict';
/* global AbortSignal */

// Reads a file or a web page into knowledge records. The rules that split a
// document are in sections.js.

const {spawnSync} = require('child_process');
const {createHash} = require('crypto');
const fs = require('fs');
const path = require('path');
const {markdownToDocs, slug} = require('./sections');

const pairs = text => Object.fromEntries(text.match(/\S+ \S+/g).map(pair => pair.split(' ')));
const ENTITIES = {
  nbsp: ' ',
  ...pairs(
    'amp & lt < gt > quot " apos \' lsquo ‘ rsquo ’ ldquo “ rdquo ” ndash – mdash \u2014 hellip … ' +
      'peso ₱ euro € pound £ yen ¥ cent ¢ deg ° times × frac12 ½ bull • middot · copy © reg ® trade ™ szlig ß',
  ),
};
// "&eacute;" is the letter e with the accent that the name gives.
const ACCENTS = pairs(
  'grave \u0300 acute \u0301 circ \u0302 tilde \u0303 uml \u0308 ring \u030a cedil \u0327',
);

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (whole, code) => {
    if (code[0] !== '#') {
      const accent = ACCENTS[code.slice(1)];
      if (accent) return (code[0] + accent).normalize('NFC');
      return ENTITIES[code.toLowerCase()] ?? whole;
    }
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

// Reads the words of a page. It is not an HTML sanitizer: the result is plain
// text, and the app never renders it as HTML.
function htmlToMarkdown(html) {
  const inside = (text, tag) =>
    [...text.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`, 'gi'))]
      .map(match => match[1])
      .join('\n<p></p>\n');
  const page = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|template|svg|nav|footer|aside|select|textarea)\b[\s\S]*?<\/\1\s*>/gi,
      ' ',
    )
    // Some sites wrap a whole page in one form. A form without text is a search box.
    .replace(/<form\b[\s\S]*?<\/form\s*>/gi, form =>
      /<(?:p|h[1-6]|li|td)\b/i.test(form) ? form : ' ',
    );
  // The header of an article holds its title. The header of a page holds a menu.
  const body =
    inside(page, 'main') ||
    inside(page, 'article') ||
    (inside(page, 'body') || page).replace(/<header\b[\s\S]*?<\/header\s*>/gi, ' ');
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
  // The app ships this mark, so it does not hold the name of a folder.
  const origin = createHash('sha256')
    .update(path.relative(process.cwd(), input))
    .digest('hex')
    .slice(0, 12);
  if (['.md', '.markdown', '.txt'].includes(extension)) {
    return markdownToDocs(fs.readFileSync(input, 'utf8'), {name, source, origin});
  }
  if (['.html', '.htm'].includes(extension)) {
    return markdownToDocs(htmlToMarkdown(fs.readFileSync(input, 'utf8')), {name, source, origin});
  }
  if (extension === '.pdf') return markdownToDocs(pdfToText(input), {name, source, origin});
  throw new Error(
    `Cannot read a ${
      extension || 'file without an extension'
    }. Use CSV, Markdown, text, HTML, PDF or an https address.`,
  );
}

module.exports = {htmlToMarkdown, markdownToDocs, readDocument};
