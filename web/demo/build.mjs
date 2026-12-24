#!/usr/bin/env node
// Bundles the app's request code for the browser demo, once for each template.
// Output goes to web/demo/dist, which git ignores.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {nativeModules} from './native.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(here, 'dist');
const examples = path.join(root, 'examples');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

const templates = fs
  .readdirSync(examples)
  .filter(name => fs.existsSync(path.join(examples, name, 'airgap.config.json')))
  .sort();

function templateKnowledge(name) {
  const directory = path.join(examples, name, 'knowledge');
  return Object.fromEntries(
    fs
      .readdirSync(directory)
      .filter(file => file.endsWith('.json'))
      .map(file => [path.basename(file, '.json'), readJson(path.join(directory, file))]),
  );
}

// The visitor's own text starts from a config without tools or sample facts.
function ownTextConfig() {
  const config = readJson(path.join(examples, 'telco', 'airgap.config.json'));
  return {
    ...config,
    brand: {name: 'Your company', botName: 'Assistant', hotline: 'your support line'},
    actions: [],
    tools: [],
    quickReplies: [],
    onboarding: {...config.onboarding, features: []},
    prompts: {
      ...config.prompts,
      welcome: 'Ask a question about the text you pasted.',
      fallback: 'I did not find that in your text. Try the words that your text uses.',
    },
  };
}

function plugin(config, knowledge) {
  const virtual = {
    ...nativeModules,
    config: `export default ${JSON.stringify(config)};`,
    manifest: `export const knowledgeFiles = ${JSON.stringify(knowledge)};`,
  };
  return {
    name: 'airgap-browser',
    setup(builder) {
      builder.onResolve({filter: /.*/}, ({path: request, importer}) => {
        if (request in nativeModules) return {path: request, namespace: 'browser'};
        if (request.endsWith('airgap.config.json')) return {path: 'config', namespace: 'browser'};
        if (request === './manifest' && importer.includes(path.join('src', 'knowledge'))) {
          return {path: 'manifest', namespace: 'browser'};
        }
        return null;
      });
      builder.onLoad({filter: /.*/, namespace: 'browser'}, ({path: name}) => ({
        contents: virtual[name],
        loader: 'js',
      }));
    },
  };
}

async function bundle(name, config, knowledge) {
  await build({
    entryPoints: [path.join(here, 'engine.ts')],
    outfile: path.join(out, `${name}.js`),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    define: {__DEV__: 'false', 'process.env.NODE_ENV': '"production"'},
    plugins: [plugin(config, knowledge)],
  });
}

fs.rmSync(out, {recursive: true, force: true});
fs.mkdirSync(out, {recursive: true});
await Promise.all([
  ...templates.map(name =>
    bundle(
      name,
      readJson(path.join(examples, name, 'airgap.config.json')),
      templateKnowledge(name),
    ),
  ),
  bundle('your-text', ownTextConfig(), {
    start: [
      {
        id: 'start',
        category: 'help',
        title: 'Paste your text',
        content: 'Paste your own text first, then ask a question about it.',
        keywords: ['help'],
        tags: [],
        metadata: {},
      },
    ],
  }),
]);
const list = templates.map(name => {
  const {brand} = readJson(path.join(examples, name, 'airgap.config.json'));
  return {
    name,
    label: brand.name,
    kind: name.replace(/-/g, ' ').replace(/^telco$/, 'telecom'),
  };
});
fs.writeFileSync(path.join(out, 'templates.json'), `${JSON.stringify(list, null, 2)}\n`);
process.stdout.write(`Built the browser demo for ${templates.length} templates.\n`);
