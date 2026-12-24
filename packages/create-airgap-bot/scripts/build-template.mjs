import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {cp, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(scriptDir, '..');
const repositoryRoot = resolve(scriptDir, '../../..');
const templateRoot = join(packageRoot, 'template');
const execFileAsync = promisify(execFile);
const excludedSegments = new Set([
  'node_modules',
  'build',
  'Pods',
  '.gradle',
  '.cxx',
  '.kotlin',
  'coverage',
  'tmp',
]);

const directories = ['android', 'assets', 'examples', 'ios', 'scripts', 'src', 'validation'];
const files = [
  '.editorconfig',
  '.eslintrc.js',
  '.prettierrc.json',
  '.watchmanconfig',
  '__tests__/helpers/rn-mocks.js',
  '__tests__/jest.setup.ts',
  'CUSTOMIZATION.md',
  'DEPLOYMENT.md',
  'Gemfile',
  'LICENSE',
  'airgap.config.json',
  'airgap.schema.json',
  'app.json',
  'babel.config.js',
  'docs/enterprise-integration.md',
  'docs/kb-studio.md',
  'docs/provider-validation.md',
  'docs/safety-layer.md',
  'docs/sync-architecture.md',
  'docs/tool-calling.md',
  'index.js',
  'jest.config.js',
  'metro.config.js',
  'package-lock.json',
  'package.json',
  'tsconfig.json',
];

async function trackedSourcePaths() {
  const {stdout} = await execFileAsync(
    'git',
    ['-C', repositoryRoot, 'ls-files', '-z', '--', ...directories, ...files],
    {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024},
  );
  const paths = new Set();
  for (const file of stdout.split('\0').filter(Boolean)) {
    const segments = file.split('/');
    for (let length = 1; length <= segments.length; length++) {
      paths.add(segments.slice(0, length).join('/'));
    }
  }
  if (paths.size === 0) {
    throw new Error('Cannot build the packaged template without version-controlled sources');
  }
  return paths;
}

const trackedPaths = await trackedSourcePaths();

// These build the project website and its recordings, or repeat a measurement of
// the project. A new app does not need them.
const repositoryOnly =
  /^(?:scripts\/(?:public[-_]|build-|verify-public|record-|rebuild-recording|validate-recordings|check-|measure-|app-check|recording-flows\/(?!provider-))|validation\/(?:search-questions|reworded-answers))/;

function shouldCopy(source) {
  const pathFromRoot = relative(repositoryRoot, source).split(sep).join('/');
  const segments = pathFromRoot.split('/');
  return (
    trackedPaths.has(pathFromRoot) &&
    !repositoryOnly.test(pathFromRoot) &&
    !segments.some(segment => excludedSegments.has(segment) || segment === '.DS_Store')
  );
}

await rm(templateRoot, {recursive: true, force: true});
await mkdir(templateRoot, {recursive: true});

for (const directory of directories) {
  await cp(join(repositoryRoot, directory), join(templateRoot, directory), {
    recursive: true,
    filter: shouldCopy,
  });
}
for (const file of files) {
  if (!trackedPaths.has(file)) {
    throw new Error(`Template source is not version controlled: ${file}`);
  }
  const destination = join(templateRoot, file);
  await mkdir(dirname(destination), {recursive: true});
  await cp(join(repositoryRoot, file), destination);
}

const packagePath = join(templateRoot, 'package.json');
const packageJson = JSON.parse(await readFile(packagePath, 'utf8'));
delete packageJson.workspaces;
packageJson.private = true;
const appCommands = [
  'android',
  'ios',
  'start',
  'test',
  'lint',
  'setup',
  'generate-manifest',
  'kb:validate',
  'kb:due',
  'kb:import',
  'kb:studio',
];
packageJson.scripts = Object.fromEntries(
  Object.entries(packageJson.scripts).filter(
    ([name]) => appCommands.includes(name) || name.startsWith('providers:'),
  ),
);
// Only the browser demo of the project website uses esbuild.
delete packageJson.devDependencies.esbuild;
await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

const lockPath = join(templateRoot, 'package-lock.json');
const lock = JSON.parse(await readFile(lockPath, 'utf8'));
delete lock.packages[''].workspaces;
delete lock.packages[''].devDependencies.esbuild;
const notInApp =
  /^(?:node_modules\/(?:create-airgap-bot|esbuild|@esbuild\/[^/]+)$|packages\/create-airgap-bot)/;
for (const key of Object.keys(lock.packages)) {
  if (notInApp.test(key)) delete lock.packages[key];
}
await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);

const appFiles = join(packageRoot, 'app-files');
await cp(join(appFiles, 'README.md'), join(templateRoot, 'README.md'));
await cp(join(appFiles, 'AGENTS.md'), join(templateRoot, 'AGENTS.md'));
// npm leaves .gitignore out of a package, so the scaffolder adds the dot.
await cp(join(appFiles, 'gitignore'), join(templateRoot, 'gitignore'));
await cp(join(appFiles, 'tests'), join(templateRoot, '__tests__'), {recursive: true});

// A guide can link to a page that the app does not have. Point it at GitHub.
const repositoryUrl = 'https://github.com/xmpuspus/airgap/blob/main';
async function markdownFiles(directory) {
  const entries = await readdir(directory, {withFileTypes: true, recursive: true});
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => join(entry.parentPath, entry.name));
}
for (const file of await markdownFiles(templateRoot)) {
  const text = await readFile(file, 'utf8');
  const linked = text.replace(
    /\]\((?!https?:|mailto:|#)([^)#\s]+)(#[^)\s]*)?\)/g,
    (all, to, hash) => {
      const target = resolve(dirname(file), to);
      if (existsSync(target)) return all;
      const path = relative(templateRoot, target).split(sep).join('/');
      return `](${repositoryUrl}/${path}${hash ?? ''})`;
    },
  );
  if (linked !== text) await writeFile(file, linked);
}

process.stdout.write(`Built packaged template at ${templateRoot}\n`);
