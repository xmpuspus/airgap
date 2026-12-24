// Runs the real interactive tool in a copy of the two folders that it needs, so
// the test never touches the documents of this repository.

const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '../..');
let app;

beforeEach(() => {
  app = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-studio-'));
  fs.cpSync(path.join(ROOT, 'scripts/lib'), path.join(app, 'scripts/lib'), {recursive: true});
  fs.copyFileSync(path.join(ROOT, 'scripts/kb-studio.js'), path.join(app, 'scripts/kb-studio.js'));
  fs.cpSync(path.join(ROOT, 'src/knowledge'), path.join(app, 'src/knowledge'), {recursive: true});
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(app, 'node_modules'));
  fs.writeFileSync(
    path.join(app, 'library.md'),
    '# Library hours\n\nOpen at 9 AM.\n\n## Fines\n\nA late book costs PHP 5 per day.\n',
  );
});
afterEach(() => fs.rmSync(app, {recursive: true, force: true}));

// Answers each question after the tool asks it.
function talk(answers) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/kb-studio.js'], {cwd: app});
    let output = '';
    let asked = 0;
    const answerNext = data => {
      output += data;
      const questions = answers.slice(0, asked + 1).map(([question]) => question);
      const next = answers[asked];
      if (next && output.lastIndexOf(questions[asked]) >= output.length - 90) {
        if (output.trimEnd().endsWith(questions[asked])) {
          asked += 1;
          child.stdin.write(`${next[1]}\n`);
        }
      }
    };
    child.stdout.on('data', answerNext);
    child.stderr.on('data', data => (output += data));
    child.on('error', reject);
    child.on('close', code => resolve({code, output}));
  });
}

test('replaces the sample documents of this app with a Markdown file', async () => {
  const {code, output} = await talk([
    ['https address:', 'library.md'],
    ['(blank to skip):', 'late book'],
    ['(blank to skip):', ''],
    ['press Enter for 1:', ''],
    ['stop (Enter)?', 'r'],
  ]);
  expect(output).toContain('Library hours: Fines');
  expect(output).toContain('Saved 2 record(s) to');
  expect(code).toBe(0);
  const files = fs.readdirSync(path.join(app, 'src/knowledge')).sort();
  expect(files).toEqual(['index.ts', 'library.json', 'manifest.ts']);
  const manifest = fs.readFileSync(path.join(app, 'src/knowledge/manifest.ts'), 'utf8');
  expect(manifest).toContain("import library from './library.json';");
});

test('"add" keeps the records of the same category', async () => {
  const faq = path.join(app, 'src/knowledge/faq.json');
  const before = JSON.parse(fs.readFileSync(faq, 'utf8')).length;
  fs.writeFileSync(
    path.join(app, 'more.csv'),
    'id,category,title,content,keywords,tags\nnew-1,faq,New,Text,new,\n',
  );
  const {code} = await talk([
    ['https address:', 'more.csv'],
    ['(blank to skip):', ''],
    ['press Enter for 1:', ''],
    ['stop (Enter)?', 'a'],
  ]);
  expect(code).toBe(0);
  const after = JSON.parse(fs.readFileSync(faq, 'utf8'));
  expect(after).toHaveLength(before + 1);
  expect(after.map(doc => doc.id)).toContain('new-1');
});

test('an empty document changes no file', async () => {
  fs.writeFileSync(path.join(app, 'empty.md'), '\n\n');
  const before = fs.readdirSync(path.join(app, 'src/knowledge'));
  const {code, output} = await talk([['https address:', 'empty.md']]);
  expect(code).toBe(1);
  expect(output).toContain('No text found');
  expect(fs.readdirSync(path.join(app, 'src/knowledge'))).toEqual(before);
});

test('saves to a template and runs only the questions of that template', async () => {
  for (const name of ['airline', 'banking']) {
    fs.mkdirSync(path.join(app, 'examples', name), {recursive: true});
    fs.writeFileSync(path.join(app, 'examples', name, 'airgap.config.json'), '{}');
  }
  fs.mkdirSync(path.join(app, '__tests__'));
  fs.writeFileSync(
    path.join(app, '__tests__/run-industry-tests.mjs'),
    "import fs from 'node:fs';\nfs.writeFileSync('ran.json', JSON.stringify(process.argv.slice(2)));\n",
  );
  const {code} = await talk([
    ['https address:', 'library.md'],
    ['(blank to skip):', ''],
    ['press Enter for 1:', '3'],
    ['journey suite? [Y/n]', ''],
  ]);
  expect(code).toBe(0);
  expect(fs.readdirSync(path.join(app, 'examples/banking/knowledge'))).toEqual(['library.json']);
  const ran = JSON.parse(fs.readFileSync(path.join(app, 'ran.json'), 'utf8'));
  expect(ran).toEqual(['--industry', 'banking']);
});

test('changes no file when the person stops', async () => {
  const before = fs.readdirSync(path.join(app, 'src/knowledge'));
  const {code} = await talk([
    ['https address:', 'library.md'],
    ['(blank to skip):', ''],
    ['press Enter for 1:', '1'],
    ['stop (Enter)?', ''],
  ]);
  expect(code).toBe(1);
  expect(fs.readdirSync(path.join(app, 'src/knowledge'))).toEqual(before);
});
