'use strict';

// Shared KB helpers, extracted so kb-validate.js, kb-import.js, and the
// new kb-studio.js share one implementation. Pure functions (no
// side effects beyond the explicit exportToDir / summarizeKB I/O
// helpers) so unit tests can exercise them without setting up files.

const fs = require('fs');
const path = require('path');

const REQUIRED_FIELDS = ['id', 'category', 'title', 'content', 'keywords', 'tags'];

const EXPECTED_CSV_COLUMNS = REQUIRED_FIELDS;

function parseCSVRow(row) {
  const fields = [];
  let i = 0;
  while (i < row.length) {
    if (row[i] === '"') {
      let field = '';
      i++;
      while (i < row.length) {
        if (row[i] === '"' && row[i + 1] === '"') {
          field += '"';
          i += 2;
        } else if (row[i] === '"') {
          i++;
          break;
        } else {
          field += row[i++];
        }
      }
      fields.push(field);
      if (row[i] === ',') i++;
    } else {
      let field = '';
      while (i < row.length && row[i] !== ',') {
        field += row[i++];
      }
      fields.push(field.trim());
      if (row[i] === ',') i++;
    }
  }
  return fields;
}

function parseCSV(rawText) {
  const rows = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (ch === '"') {
      if (inQuotes && rawText[i + 1] === '"') {
        current += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        current += ch;
      }
    } else if ((ch === '\r' && rawText[i + 1] === '\n') || ch === '\n') {
      if (inQuotes) {
        current += ch === '\r' ? '\r\n' : '\n';
        if (ch === '\r') i++;
      } else {
        if (ch === '\r') i++;
        if (current.trim() !== '') rows.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') rows.push(current);
  return rows;
}

function csvToDocs(rawText) {
  const rows = parseCSV(rawText);
  if (rows.length < 2) {
    throw new Error('CSV has no data rows (need header + at least one data row)');
  }
  const header = parseCSVRow(rows[0]).map(h => h.toLowerCase().trim());
  const colIdx = {};
  for (const col of EXPECTED_CSV_COLUMNS) {
    const idx = header.indexOf(col);
    if (idx === -1) throw new Error(`Missing column in CSV header: '${col}'`);
    colIdx[col] = idx;
  }
  const docs = [];
  const skipped = [];
  for (let r = 1; r < rows.length; r++) {
    const fields = parseCSVRow(rows[r]);
    const get = col => (fields[colIdx[col]] || '').trim();
    const id = get('id');
    const category = get('category');
    const title = get('title');
    const content = get('content');
    if (!id || !category || !title || !content) {
      skipped.push({row: r, reason: 'missing required field (id/category/title/content)'});
      continue;
    }
    const keywords = get('keywords')
      ? get('keywords')
          .split(';')
          .map(s => s.trim())
          .filter(Boolean)
      : [];
    const tags = get('tags')
      ? get('tags')
          .split(';')
          .map(s => s.trim())
          .filter(Boolean)
      : [];
    docs.push({id, category, title, content, keywords, tags});
  }
  return {docs, skipped};
}

function validateDoc(doc, index, filename, seenIds) {
  const errors = [];
  const label = `${filename}[${index}]`;
  for (const field of REQUIRED_FIELDS) {
    if (!(field in doc)) {
      errors.push(`${label}: missing required field '${field}'`);
      continue;
    }
    const val = doc[field];
    if (field === 'keywords') {
      if (!Array.isArray(val) || val.length === 0) {
        errors.push(`${label}: '${field}' must be a non-empty array`);
      }
    } else if (field === 'tags') {
      if (!Array.isArray(val)) {
        errors.push(`${label}: '${field}' must be an array`);
      }
    } else {
      if (typeof val !== 'string' || val.length === 0) {
        errors.push(`${label}: '${field}' must be a non-empty string`);
      }
    }
  }
  if (doc.id && typeof doc.id === 'string') {
    if (seenIds.has(doc.id)) {
      errors.push(`${label}: duplicate id '${doc.id}' (first seen in ${seenIds.get(doc.id)})`);
    } else {
      seenIds.set(doc.id, filename);
    }
  }
  return errors;
}

function validateDocs(docs, filename = '<inline>') {
  const errors = [];
  const seenIds = new Map();
  for (let i = 0; i < docs.length; i++) {
    errors.push(...validateDoc(docs[i], i, filename, seenIds));
  }
  return errors;
}

function splitByCategory(docs) {
  const out = new Map();
  for (const doc of docs) {
    if (!out.has(doc.category)) out.set(doc.category, []);
    out.get(doc.category).push(doc);
  }
  return out;
}

function safeFilename(category) {
  return category.replace(/[^a-z0-9-]/gi, '_').toLowerCase();
}

function exportToDir(byCategory, outDir) {
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, {recursive: true});
  const files = [];
  for (const [category, docs] of byCategory) {
    const file = path.join(outDir, `${safeFilename(category)}.json`);
    fs.writeFileSync(file, JSON.stringify(docs, null, 2) + '\n', 'utf8');
    files.push(file);
  }
  return files;
}

const listJson = dir =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter(name => name.endsWith('.json'))
        .sort()
    : [];

/** The records of one file, or null when the file holds something else. */
function readRecords(file) {
  try {
    const docs = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(docs) && docs.every(doc => doc && doc.id && doc.content) ? docs : null;
  } catch {
    return null;
  }
}

/**
 * Two documents can have the same name and the same heading. The importer made
 * these IDs, so it can give the second section another one. A CSV row keeps the
 * ID that a person gave it.
 */
function withOwnIds(docs, taken = []) {
  const isSection = doc => Boolean(doc.metadata && doc.metadata.imported);
  const used = new Set([...taken, ...docs.filter(doc => !isSection(doc)).map(doc => doc.id)]);
  return docs.map(doc => {
    if (!isSection(doc)) return doc;
    let {id} = doc;
    for (let count = 2; used.has(id); count++) id = `${doc.id}-${count}`;
    used.add(id);
    return {...doc, id};
  });
}

/**
 * Writes records into a knowledge folder, one file for each category. Without
 * `replace` it merges. A new CSV record takes the place of an old record with
 * the same ID. A document takes the place of its own old sections. A JSON file
 * that holds no records, such as a configuration, stays as it is.
 */
function saveRecords(imported, outDir, {replace = false} = {}) {
  let docs = imported;
  if (docs.length === 0) throw new Error('No records to save');
  const present = listJson(outDir);
  const before = present.filter(name => readRecords(path.join(outDir, name)));
  for (const doc of docs) {
    const name = `${safeFilename(doc.category)}.json`;
    if (present.includes(name) && !before.includes(name)) {
      throw new Error(`${path.join(outDir, name)} is not a knowledge file, so no file changed.`);
    }
  }
  const files = new Map();
  let updated = 0;
  if (!replace) {
    // A record that a person wrote can cite the same page, so only the mark of
    // the importer says that a record is an old section.
    const sectionOf = ({category, metadata}) =>
      metadata && metadata.imported ? `${category} ${metadata.imported}` : null;
    const sections = new Set(docs.map(sectionOf).filter(Boolean));
    const kept = new Map(
      before.map(name => {
        const old = readRecords(path.join(outDir, name));
        const stay = old.filter(doc => !sections.has(sectionOf(doc)));
        updated += old.length - stay.length;
        return [name, stay];
      }),
    );
    docs = withOwnIds(
      docs,
      [...kept.values()].flat().map(doc => doc.id),
    );
    const ids = new Set(docs.map(doc => doc.id));
    for (const [name, records] of kept) {
      const stay = records.filter(doc => !ids.has(doc.id));
      updated += records.length - stay.length;
      files.set(name, stay);
    }
  }
  for (const [category, records] of splitByCategory(docs)) {
    const name = `${safeFilename(category)}.json`;
    files.set(name, [...(files.get(name) || []), ...records]);
  }
  fs.mkdirSync(outDir, {recursive: true});
  const written = [];
  for (const [name, records] of files) {
    // An empty file stays only if it was empty before.
    if (records.length === 0) {
      if (readRecords(path.join(outDir, name)).length === 0) written.push(name);
      continue;
    }
    fs.writeFileSync(path.join(outDir, name), JSON.stringify(records, null, 2) + '\n', 'utf8');
    written.push(name);
  }
  const removed = before.filter(name => !written.includes(name));
  for (const name of removed) fs.rmSync(path.join(outDir, name));
  return {written, removed, updated};
}

const RESERVED =
  /^(?:arguments|async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|eval|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|knowledgeFiles|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|with|yield)$/;

// Metro bundles only files that code imports, so the app needs this list.
function writeManifest(knowledgeDir) {
  // The app reads each listed file as records, so another JSON file stays out.
  const files = listJson(knowledgeDir).filter(file => {
    try {
      return Array.isArray(JSON.parse(fs.readFileSync(path.join(knowledgeDir, file), 'utf8')));
    } catch {
      // A broken file must stop the build, not disappear from the app.
      return true;
    }
  });
  // A file name can hold a dash, start with a digit or be a word of the
  // language. An identifier cannot, and two files need two identifiers.
  const names = [];
  for (const file of files) {
    const base = path
      .basename(file, '.json')
      .replace(/[^a-zA-Z0-9]+(.)?/g, (_all, next) => (next ? next.toUpperCase() : ''));
    let name = base;
    for (
      let count = 1;
      !/^[a-zA-Z]/.test(name) || RESERVED.test(name) || names.includes(name);
      count++
    ) {
      name = `file${count}${base}`;
    }
    names.push(name);
  }
  const imports = files.map((file, i) => `import ${names[i]} from './${file}';`);
  const content = [
    '/**',
    ' * Knowledge Base Manifest (auto-generated)',
    ' * Run: node scripts/generate-manifest.js',
    ' */',
    ...imports,
    '',
    'export const knowledgeFiles = {',
    ...names.map(name => `  ${name},`),
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(knowledgeDir, 'manifest.ts'), content);
  return files;
}

function summarizeKB(kbDir) {
  const out = {totalDocs: 0, categories: {}, files: 0, bytes: 0};
  if (!fs.existsSync(kbDir)) return out;
  const files = fs.readdirSync(kbDir).filter(f => f.endsWith('.json'));
  out.files = files.length;
  for (const f of files) {
    const stat = fs.statSync(path.join(kbDir, f));
    out.bytes += stat.size;
    const docs = JSON.parse(fs.readFileSync(path.join(kbDir, f), 'utf8'));
    if (!Array.isArray(docs)) continue;
    out.totalDocs += docs.length;
    for (const d of docs) {
      const c = d.category || 'unknown';
      out.categories[c] = (out.categories[c] || 0) + 1;
    }
  }
  return out;
}

// A dated record stops being an answer after its review date or its last valid
// day. This lists the records that are close to that date, the oldest first.
function dueRecords(docs, today, warnDays = 14) {
  return docs
    .flatMap(({id, title, metadata = {}}) => {
      const date = [metadata.reviewBy, metadata.validTo].filter(Boolean).sort()[0];
      if (!date || metadata.historical) return [];
      const days = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
      return days <= warnDays ? [{id, title, date, days, source: metadata.source}] : [];
    })
    .sort((a, b) => a.days - b.days);
}

module.exports = {
  REQUIRED_FIELDS,
  dueRecords,
  EXPECTED_CSV_COLUMNS,
  parseCSVRow,
  parseCSV,
  csvToDocs,
  validateDoc,
  validateDocs,
  splitByCategory,
  exportToDir,
  saveRecords,
  withOwnIds,
  writeManifest,
  summarizeKB,
  safeFilename,
};
