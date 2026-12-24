#!/usr/bin/env node
'use strict';

// kb-import.js: turn your own documents into the knowledge that the app loads.
// Reads CSV, Markdown, text, HTML, PDF and https pages. It writes one JSON file
// per category, then rebuilds the file list, so the app loads all of them.

const fs = require('fs');
const path = require('path');
const {
  csvToDocs,
  safeFilename,
  saveRecords,
  validateDocs,
  withOwnIds,
  writeManifest,
} = require('./lib/kb');
const {readDocument} = require('./lib/documents');

const USAGE = `Usage: npm run kb:import -- <file or https address> [more files] [--replace] [--out <dir>]

  Reads .csv, .md, .txt, .html, .pdf and https pages.
  --replace   Remove the documents that are in the app now.
  --out       Write somewhere other than src/knowledge.`;

function parseArguments(args) {
  const inputs = [];
  let outDir = path.resolve(__dirname, '../src/knowledge');
  let replace = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--replace') replace = true;
    else if (args[i] === '--out' && args[i + 1]) outDir = path.resolve(args[++i]);
    else if (args[i].startsWith('--')) throw new Error(`Unknown option ${args[i]}\n\n${USAGE}`);
    else inputs.push(args[i]);
  }
  if (inputs.length === 0) throw new Error(USAGE);
  return {inputs, outDir, replace};
}

async function readInput(input) {
  const isAddress = /^https?:\/\//i.test(input);
  if (!isAddress && !fs.existsSync(input)) throw new Error(`File not found: ${input}`);
  if (path.extname(input).toLowerCase() !== '.csv') return readDocument(input);
  const {docs, skipped} = csvToDocs(fs.readFileSync(input, 'utf8'));
  for (const row of skipped) console.warn(`${input} row ${row.row}: skipped, ${row.reason}`);
  return docs;
}

async function run() {
  const {inputs, outDir, replace} = parseArguments(process.argv.slice(2));
  const found = [];
  for (const input of inputs) {
    const records = await readInput(input);
    if (records.length === 0) throw new Error(`No text found in ${input}`);
    found.push(...records);
  }
  const docs = withOwnIds(found);
  // Check everything before a single file changes.
  const errors = validateDocs(docs, 'import');
  if (errors.length > 0) throw new Error(errors.join('\n'));

  const {written, removed, updated} = saveRecords(docs, outDir, {replace});
  const mine = new Set(docs.map(doc => `${safeFilename(doc.category)}.json`));
  const older = written.filter(name => !mine.has(name));

  console.log(`Imported ${docs.length} records into ${mine.size} files in ${outDir}:`);
  for (const name of mine) console.log(`  ${name}`);
  if (updated > 0) console.log(`They took the place of ${updated} older records.`);
  if (removed.length > 0) console.log(`Removed: ${removed.join(', ')}`);
  if (older.length > 0) {
    console.log(`\nThese older files are still in the app: ${older.join(', ')}`);
    console.log('Run the command again with --replace to remove them.');
  }
  // Only the app folder has a loader. A template folder needs no file list.
  if (fs.existsSync(path.join(outDir, 'index.ts'))) {
    writeManifest(outDir);
    console.log('\nUpdated the file list. The app loads these records at its next start.');
  }
}

run().catch(error => {
  console.error(error.message);
  process.exit(1);
});
