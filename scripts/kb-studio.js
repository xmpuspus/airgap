#!/usr/bin/env node
'use strict';

// kb-studio.js — interactive walk-through for non-engineer operators.
// Walks: pick a document -> validate -> preview MiniSearch top-K hits
// in-process -> export to this app or to a template -> run the journey suite
// for a template. Uses the built-in readline, so a fresh clone needs nothing
// beyond `npm install`.

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const {execFileSync} = require('child_process');
const MiniSearch = require('minisearch');

const {csvToDocs, saveRecords, validateDocs, writeManifest} = require('./lib/kb');
const {readDocument} = require('./lib/documents');

const REPO_ROOT = path.resolve(__dirname, '..');
const APP_KNOWLEDGE_DIR = path.join(REPO_ROOT, 'src', 'knowledge');
const EXAMPLES_DIR = path.join(REPO_ROOT, 'examples');

const KNOWN_VERTICALS = [
  'airline',
  'banking',
  'electric-utility',
  'government-services',
  'healthcare',
  'insurance',
  'telco',
  'water-utility',
];

function listVerticals() {
  if (!fs.existsSync(EXAMPLES_DIR)) return KNOWN_VERTICALS;
  return fs
    .readdirSync(EXAMPLES_DIR, {withFileTypes: true})
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .filter(name => fs.existsSync(path.join(EXAMPLES_DIR, name, 'airgap.config.json')))
    .sort();
}

function makePrompt() {
  const rl = readline.createInterface({input: process.stdin, output: process.stdout});
  const ask = q =>
    new Promise(resolve => {
      rl.question(q, answer => resolve(answer.trim()));
    });
  return {
    ask,
    close: () => rl.close(),
  };
}

function previewSearch(docs, query, topK = 3) {
  const idx = new MiniSearch({
    fields: ['title', 'content', 'keywords'],
    storeFields: ['id', 'category', 'title'],
    searchOptions: {
      boost: {title: 2, keywords: 3, content: 1},
      fuzzy: 0.2,
    },
  });
  // MiniSearch dislikes id collisions across batches; use addAll once.
  idx.addAll(
    docs.map(d => ({
      id: d.id,
      category: d.category,
      title: d.title,
      content: d.content,
      keywords: (d.keywords ?? []).join(' '),
    })),
  );
  return idx.search(query).slice(0, topK);
}

function header(title) {
  console.log('');
  console.log(`== ${title} ==`);
}

async function main() {
  console.log('KB Studio Lite');
  console.log('Walks you from a CSV to a populated industry knowledge base.');
  const {ask, close} = makePrompt();

  try {
    // Step 1: the document
    header('1. Pick a document');
    const input = await ask('File (CSV, Markdown, text, HTML or PDF) or https address: ');
    if (!input) {
      console.log('No document given, exiting.');
      return 1;
    }
    const isAddress = /^https?:\/\//i.test(input);
    const file = isAddress || path.isAbsolute(input) ? input : path.resolve(REPO_ROOT, input);
    if (!isAddress && !fs.existsSync(file)) {
      console.error(`Not found: ${file}`);
      return 1;
    }

    let docs;
    let skipped = [];
    try {
      if (path.extname(file).toLowerCase() === '.csv') {
        ({docs, skipped} = csvToDocs(fs.readFileSync(file, 'utf8')));
      } else {
        docs = await readDocument(file);
      }
    } catch (err) {
      console.error(`Could not read the document: ${err.message}`);
      return 1;
    }
    console.log(`Read ${docs.length} records and skipped ${skipped.length}.`);
    if (docs.length === 0) {
      console.error('No text found, so no file changed.');
      return 1;
    }

    // Step 2: validate in-memory
    header('2. Validate');
    const errors = validateDocs(docs, path.basename(file));
    if (errors.length > 0) {
      console.log(`Validation surfaced ${errors.length} issue(s):`);
      for (const e of errors.slice(0, 20)) console.log(`  - ${e}`);
      if (errors.length > 20) console.log(`  (+ ${errors.length - 20} more)`);
      const ok = await ask('Continue anyway? [y/N] ');
      if (!/^y/i.test(ok)) return 1;
    } else {
      console.log('All rows pass schema validation.');
    }

    // Step 3: preview MiniSearch
    header('3. Preview MiniSearch hits');
    while (true) {
      const q = await ask('Try a query (blank to skip): ');
      if (!q) break;
      const hits = previewSearch(docs, q, 3);
      if (hits.length === 0) {
        console.log('No hits.');
        continue;
      }
      for (const h of hits) {
        console.log(`  [${h.category}] ${h.title}  (score ${h.score.toFixed(2)})`);
      }
    }

    // Step 4: export
    header('4. Export to industry KB');
    const verticals = listVerticals();
    console.log('Where do these records go?');
    console.log('  1. This app (src/knowledge)');
    verticals.forEach((v, i) => console.log(`  ${i + 2}. The ${v} template`));
    console.log(`  ${verticals.length + 2}. <custom path>`);
    const choice = (await ask(`Choose [1-${verticals.length + 2}], or press Enter for 1: `)) || '1';
    const chosenIdx = parseInt(choice, 10) - 2;
    let outDir;
    let chosenVertical = null;
    if (chosenIdx === -1) {
      outDir = APP_KNOWLEDGE_DIR;
    } else if (chosenIdx >= 0 && chosenIdx < verticals.length) {
      chosenVertical = verticals[chosenIdx];
      outDir = path.join(EXAMPLES_DIR, chosenVertical, 'knowledge');
    } else if (chosenIdx === verticals.length) {
      const custom = await ask('Custom output directory: ');
      if (!custom) return 1;
      outDir = path.isAbsolute(custom) ? custom : path.resolve(REPO_ROOT, custom);
    } else {
      console.log('Invalid choice.');
      return 1;
    }

    const older = fs.existsSync(outDir)
      ? fs.readdirSync(outDir).filter(name => name.endsWith('.json'))
      : [];
    let removeOlder = false;
    if (older.length > 0) {
      console.log(`${outDir} has ${older.length} files: ${older.join(', ')}`);
      const ok = await ask('Replace them (r), add to them (a), or stop (Enter)? ');
      if (!/^[ra]/i.test(ok)) {
        console.log('Stopped. No file changed.');
        return 1;
      }
      removeOlder = /^r/i.test(ok);
    }
    const {updated} = saveRecords(docs, outDir, {replace: removeOlder});
    console.log(`Saved ${docs.length} record(s) to ${outDir}.`);
    if (updated > 0) console.log(`They took the place of ${updated} older record(s).`);
    if (outDir === APP_KNOWLEDGE_DIR) {
      writeManifest(outDir);
      console.log('Updated the file list. The app loads these records at its next start. Done.');
      return 0;
    }

    // Step 5: optional journey run
    header('5. Run journey suite');
    const runJourneys = await ask('Run the industry journey suite? [Y/n] ');
    if (/^n/i.test(runJourneys)) {
      console.log('Skipping. Done.');
      return 0;
    }
    const runner = path.join(REPO_ROOT, '__tests__', 'run-industry-tests.mjs');
    if (!fs.existsSync(runner)) {
      console.log('No journey runner found; skipping.');
      return 0;
    }
    const only = chosenVertical ? ['--industry', chosenVertical] : [];
    try {
      execFileSync(process.execPath, [runner, ...only], {cwd: REPO_ROOT, stdio: 'inherit'});
    } catch {
      console.log('Journey suite failed; review the output above.');
      return 1;
    }
    console.log('Done.');
    return 0;
  } finally {
    close();
  }
}

main()
  .then(code => process.exit(code ?? 0))
  .catch(err => {
    console.error(err);
    process.exit(1);
  });
