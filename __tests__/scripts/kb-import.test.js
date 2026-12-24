// A person brings their own documents. Each case runs the real command on real
// files, then reads what the app would load.

const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {markdownToDocs, htmlToMarkdown} = require('../../scripts/lib/documents');

const SCRIPT = path.join(__dirname, '../../scripts/kb-import.js');
const HEADER = 'id,category,title,content,keywords,tags';

let dir;
let knowledge;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-import-'));
  knowledge = path.join(dir, 'knowledge');
  fs.mkdirSync(knowledge);
  // The files of a fresh app: its loader and one sample document.
  fs.writeFileSync(path.join(knowledge, 'index.ts'), 'export {};\n');
  fs.writeFileSync(
    path.join(knowledge, 'plans.json'),
    JSON.stringify([
      {id: 'sample', category: 'plans', title: 'Sample', content: 'x', keywords: ['x'], tags: []},
    ]),
  );
});
afterEach(() => fs.rmSync(dir, {recursive: true, force: true}));

function write(name, text) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}
function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args, '--out', knowledge], {encoding: 'utf8'});
}
const manifest = () => fs.readFileSync(path.join(knowledge, 'manifest.ts'), 'utf8');
const load = name => JSON.parse(fs.readFileSync(path.join(knowledge, name), 'utf8'));

describe('kb:import', () => {
  test('adds each new file to the list that the app loads', () => {
    const csv = write('library.csv', `${HEADER}\nh1,hours,Hours,Open 9 to 5,hours;open,\n`);
    const result = run(csv);
    expect(result.status).toBe(0);
    expect(manifest()).toContain("import hours from './hours.json';");
  });

  test('names the files that stay from before', () => {
    const csv = write('library.csv', `${HEADER}\nh1,hours,Hours,Open 9 to 5,hours;open,\n`);
    const result = run(csv);
    expect(result.stdout).toContain('plans.json');
    expect(result.stdout).toContain('--replace');
    expect(manifest()).toContain('./plans.json');
  });

  test('removes the sample documents with --replace', () => {
    const csv = write('library.csv', `${HEADER}\nh1,hours,Hours,Open 9 to 5,hours;open,\n`);
    expect(run(csv, '--replace').status).toBe(0);
    expect(fs.existsSync(path.join(knowledge, 'plans.json'))).toBe(false);
    expect(fs.existsSync(path.join(knowledge, 'index.ts'))).toBe(true);
    expect(manifest()).not.toContain('./plans.json');
  });

  test('keeps every file when the new document is not valid', () => {
    const empty = write('empty.md', '\n\n');
    const result = run(empty, '--replace');
    expect(result.status).toBe(1);
    expect(fs.existsSync(path.join(knowledge, 'plans.json'))).toBe(true);
  });

  test('reads Markdown and a saved web page in one run', () => {
    const md = write('returns.md', '# Returns\n\nReturn an item within 30 days.\n');
    const html = write(
      'help.html',
      '<html><head><title>Help</title><style>p{}</style></head><body><nav>Menu</nav><h2>Delivery fee</h2><p>Delivery costs &#8369;50 &amp; takes 2 days.</p><script>alert(1)</script></body></html>',
    );
    expect(run(md, html).status).toBe(0);
    expect(load('returns.json')[0]).toMatchObject({
      title: 'Returns',
      content: 'Return an item within 30 days.',
      metadata: {source: 'returns.md'},
    });
    const [delivery] = load('help.json');
    expect(delivery.title).toBe('Delivery fee');
    expect(delivery.content).toBe('Delivery costs ₱50 & takes 2 days.');
    expect(manifest()).toContain("import returns from './returns.json';");
  });

  test('explains a file type that it cannot read', () => {
    const result = run(write('notes.docx', 'x'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.docx');
    expect(result.stderr).toContain('PDF');
  });

  test('refuses a plain http address', () => {
    const result = run('http://example.com/help');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('https');
  });
});

describe('markdownToDocs', () => {
  test('makes one record for each section and keeps the parent heading in the title', () => {
    const docs = markdownToDocs(
      '# Billing\n\nPay by the 5th.\n\n## Late fee\n\nThe fee is PHP 50.\n\n## Refunds\n\n- Ask in 7 days\n- Bring the receipt\n',
      {name: 'billing', source: 'billing.md'},
    );
    expect(docs.map(doc => doc.title)).toEqual([
      'Billing',
      'Billing: Late fee',
      'Billing: Refunds',
    ]);
    expect(docs[2].content).toBe('- Ask in 7 days\n- Bring the receipt');
    expect(new Set(docs.map(doc => doc.id)).size).toBe(3);
    expect(docs[1].keywords).toEqual(expect.arrayContaining(['late', 'fee', 'billing']));
  });

  test('splits a long section between paragraphs and loses no text', () => {
    const paragraphs = Array.from({length: 12}, (_, i) =>
      `Paragraph ${i} ${'word '.repeat(60)}`.trim(),
    );
    const docs = markdownToDocs(`# Guide\n\n${paragraphs.join('\n\n')}`, {
      name: 'guide',
      source: 'g',
    });
    expect(docs.length).toBeGreaterThan(1);
    expect(docs.every(doc => doc.content.length <= 1500)).toBe(true);
    expect(docs.map(doc => doc.content).join('\n\n')).toBe(paragraphs.join('\n\n'));
  });

  test('does not read a comment in a code block as a heading', () => {
    const docs = markdownToDocs('# Setup\n\n```\n# not a heading\nnpm start\n```\n', {
      name: 'setup',
      source: 's',
    });
    expect(docs).toHaveLength(1);
    expect(docs[0].content).toContain('# not a heading');
  });

  test('uses the file name when a document has no heading', () => {
    const [doc] = markdownToDocs('Open 9 to 5.', {name: 'store-hours', source: 's'});
    expect(doc.title).toBe('Store hours');
  });
});

describe('htmlToMarkdown', () => {
  test('keeps table cells apart', () => {
    const text = htmlToMarkdown(
      '<main><h1>Rates</h1><table><tr><th>Plan</th><th>Price</th></tr><tr><td>Basic</td><td>PHP 99</td></tr></table></main>',
    );
    expect(text).toContain('Plan | Price');
    expect(text).toContain('Basic | PHP 99');
  });
});
