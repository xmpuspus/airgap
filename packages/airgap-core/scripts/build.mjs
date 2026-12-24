#!/usr/bin/env node
// Bundles the app's request code into one function. Each call of createAirgap()
// runs the bundle again, so two instances share only the storage that both get.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {nativeModules} from '../src/native.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const optionsFile = path.join(root, 'src', 'options.ts');
const virtual = {
  ...nativeModules,
  config: 'export default __airgap.config;',
  manifest: 'export const knowledgeFiles = {records: __airgap.documents};',
};

const appModules = {
  name: 'app-modules',
  setup(builder) {
    builder.onResolve({filter: /.*/}, ({path: request, importer}) => {
      if (request in nativeModules) return {path: request, namespace: 'options'};
      if (request.endsWith('airgap.config.json')) return {path: 'config', namespace: 'options'};
      if (request === './manifest' && importer.includes(path.join('src', 'knowledge'))) {
        return {path: 'manifest', namespace: 'options'};
      }
      return null;
    });
    builder.onLoad({filter: /.*/, namespace: 'options'}, ({path: name}) => ({
      contents: virtual[name],
      loader: 'js',
    }));
  },
};

async function bundle(entry, globalName, plugins = []) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    globalName,
    target: 'es2020',
    legalComments: 'none',
    define: {__DEV__: 'false', 'process.env.NODE_ENV': '"production"'},
    plugins,
  });
  return result.outputFiles[0].text.trim();
}

const options = await bundle(optionsFile, 'setup');
const engine = await bundle(path.join(root, 'src', 'engine.ts'), 'engine', [appModules]);
const body = `// Built from https://github.com/xmpuspus/airgap. Edit the sources there.
${options}
function createAirgap(options) {
  const __airgap = {
    options,
    config: setup.toConfig(options),
    documents: setup.toDocuments(options.records),
    tellConnection() {},
  };
  ${engine}
  return engine.default;
}
`;

fs.rmSync(out, {recursive: true, force: true});
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, 'index.mjs'), `${body}export {createAirgap};\n`);
fs.writeFileSync(path.join(out, 'index.cjs'), `${body}exports.createAirgap = createAirgap;\n`);
// TypeScript reads index.d.ts as an ES module, so CommonJS code needs its own copy.
fs.copyFileSync(path.join(root, 'index.d.ts'), path.join(out, 'index.d.cts'));
process.stdout.write(`Built airgap-core, ${Math.round(body.length / 1024)} KB.\n`);
