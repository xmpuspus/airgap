'use strict';

// Splits a document into knowledge records. Each heading starts a new record,
// so an answer shows one topic and not a whole document. This file uses no Node
// module, because the browser demo runs it too.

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

// Splits between paragraphs. A single paragraph over the limit splits between
// lines or sentences.
function splitLong(text) {
  if (text.length <= MAX_RECORD_CHARS) return [text];
  for (const separator of ['\n\n', '\n', /(?<=[.!?])\s/, ' ']) {
    const joiner = typeof separator === 'string' ? separator : ' ';
    const pieces = text
      .split(separator)
      .flatMap(piece => (joiner === '\n\n' ? splitLong(piece) : [piece]));
    if (pieces.length < 2) continue;
    const parts = [];
    let current = '';
    for (const piece of pieces) {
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

// Keeps the words of a link and drops an image.
function plainInline(text) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2');
}

/** `origin` tells two documents apart when both have the same name and source. */
function markdownToDocs(markdown, {name, source, origin = source}) {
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

  const used = new Set();
  return sections.flatMap(({titles, content}) => {
    const title = titles.slice(-2).join(': ') || readableName(name);
    const parts = splitLong(content);
    return parts.map((part, i) => {
      const base = `${category}-${slug(titles[titles.length - 1] || name) || 'section'}`;
      let id = base;
      for (let count = 2; used.has(id); count++) id = `${base}-${count}`;
      used.add(id);
      return {
        id,
        category,
        title: parts.length > 1 ? `${title} (part ${i + 1} of ${parts.length})` : title,
        content: part,
        keywords: keywordsFrom(titles.join(' ') || name),
        tags: [category],
        metadata: {source, imported: origin},
      };
    });
  });
}

module.exports = {markdownToDocs, slug};
