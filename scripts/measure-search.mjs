#!/usr/bin/env node
// Runs the app's own search on validation/search-questions.json, first by words
// only and then with the search model. A local llama-server does the embedding.
// Usage: npm run search:measure -- path/to/embeddinggemma-2-q4.gguf

import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {nativeModules} from '../web/demo/native.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const model = process.argv[2];
if (!model) {
  console.error('Usage: npm run search:measure -- <search model file>');
  process.exit(1);
}
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'airgap-search-'));
process.on('exit', () => fs.rmSync(directory, {recursive: true, force: true}));
// A free port, because a server that already runs would answer with another model.
const probe = net.createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const PORT = probe.address().port;
probe.close();
await once(probe, 'close');
const server = spawn(
  'llama-server',
  [
    '-m',
    model,
    '--embedding',
    '-ngl',
    '0',
    '-c',
    '2048',
    '-ub',
    '2048',
    '-b',
    '2048',
    '-np',
    '1',
  ].concat('--port', String(PORT)),
  {stdio: 'ignore'},
);
server.on('error', () => {
  console.error('Install llama.cpp first. This script needs its llama-server command.');
  process.exit(1);
});
server.on('exit', () => {
  if (server.killed) return;
  console.error('llama-server stopped. Check the model file.');
  process.exit(1);
});

const modules = {
  ...nativeModules,
  'llama.rn': `
    async function embedding(text) {
      const response = await fetch('http://127.0.0.1:${PORT}/v1/embeddings', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({input: text}),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return {embedding: (await response.json()).data[0].embedding};
    }
    export const initLlama = async () => ({
      // The app falls back to words after a fault. The table must not count that.
      embedding: text => embedding(text).catch(error => {
        globalThis.modelFault = error;
        throw error;
      }),
      release: async () => {},
    });`,
  './modelManager': `
    export const searchModelManager = {
      isModelDownloaded: async () => true,
      getModelPath: () => '',
    };`,
};

async function loadSearch(template, directory) {
  const example = path.join(root, 'examples', template);
  const config = readJson(path.join(example, 'airgap.config.json'));
  config.llm = {...config.llm, mode: 'offline-only'};
  const files = fs.readdirSync(path.join(example, 'knowledge')).filter(f => f.endsWith('.json'));
  const knowledge = Object.fromEntries(
    files.map(file => [
      path.basename(file, '.json'),
      readJson(path.join(example, 'knowledge', file)),
    ]),
  );
  const contents = {
    ...modules,
    config: `export default ${JSON.stringify(config)};`,
    manifest: `export const knowledgeFiles = ${JSON.stringify(knowledge)};`,
  };
  const outfile = path.join(directory, `${template}.mjs`);
  await build({
    stdin: {
      contents: `
        export {findRecords, meaningSearch} from './src/services/meaningSearch';
        export {searchKB} from './src/services/searchService';
        export {initializeSecureStorage} from './src/services/secureStorage';`,
      resolveDir: root,
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    define: {__DEV__: 'false', navigator: '{"onLine":true}'},
    banner: {js: 'globalThis.addEventListener ??= () => {};'},
    logLevel: 'error',
    plugins: [
      {
        name: 'app-in-node',
        setup(builder) {
          builder.onResolve({filter: /.*/}, ({path: request, importer}) => {
            if (request in modules) return {path: request, namespace: 'app'};
            if (request.endsWith('airgap.config.json')) return {path: 'config', namespace: 'app'};
            if (request === './manifest' && importer.includes(path.join('src', 'knowledge'))) {
              return {path: 'manifest', namespace: 'app'};
            }
            return null;
          });
          builder.onLoad({filter: /.*/, namespace: 'app'}, ({path: name}) => ({
            contents: contents[name],
            loader: 'js',
          }));
        },
      },
    ],
  });
  return import(pathToFileURL(outfile));
}

try {
  for (let i = 0; i < 120; i++) {
    const ready = await fetch(`http://127.0.0.1:${PORT}/health`).then(
      response => response.ok,
      () => false,
    );
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  const questions = readJson(path.join(root, 'validation', 'search-questions.json'));
  const rows = [];
  for (const template of new Set(questions.map(question => question.template))) {
    const search = await loadSearch(template, directory);
    await search.initializeSecureStorage();
    if (!(await search.meaningSearch.prepare())) throw new Error('The search model did not start');
    for (const {kind, question, records} of questions.filter(q => q.template === template)) {
      const place = found => found.findIndex(record => records.includes(record.id));
      const words = search.searchKB(question, {topK: 3});
      const meaning = await search.findRecords(question, {topK: 3});
      if (globalThis.modelFault) throw globalThis.modelFault;
      rows.push({
        kind,
        words: [words.length, place(words)],
        model: [meaning.length, place(meaning)],
      });
    }
  }
  const count = (list, by, test) => list.filter(row => test(...row[by])).length;
  const table = {};
  const add = (name, list, test) => {
    table[name] = {
      questions: list.length,
      'words only': count(list, 'words', test),
      'with the search model': count(list, 'model', test),
    };
  };
  const answerable = rows.filter(row => row.kind !== 'other topic');
  const first = (_length, place) => place === 0;
  add('right record first', answerable, first);
  for (const kind of new Set(answerable.map(row => row.kind))) {
    add(
      `  ${kind}`,
      answerable.filter(row => row.kind === kind),
      first,
    );
  }
  add('right record in the first three', answerable, (_length, place) => place >= 0);
  add(
    'other topic, refused',
    rows.filter(row => row.kind === 'other topic'),
    length => length === 0,
  );
  add('good question, refused', answerable, length => length === 0);
  console.table(table);
} finally {
  server.kill();
}
