// A person brings their own documents. Each case runs the real command on real
// files, then reads what the app would load.

const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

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

  test('adds to a category and keeps the records that are there', () => {
    const csv = write('more.csv', `${HEADER}\np2,plans,New plan,Costs 10,new plan,\n`);
    expect(run(csv).status).toBe(0);
    expect(load('plans.json').map(doc => doc.id)).toEqual(['sample', 'p2']);
  });

  test('a record with a known ID replaces the old one, in whichever file it is', () => {
    const csv = write('hours.csv', `${HEADER}\nsample,hours,Hours,Open 9 to 5,hours,\n`);
    expect(run(csv).status).toBe(0);
    expect(load('hours.json').map(doc => doc.content)).toEqual(['Open 9 to 5']);
    // The only record of this file moved, and an app with two equal IDs does not start.
    expect(fs.existsSync(path.join(knowledge, 'plans.json'))).toBe(false);
    expect(manifest()).not.toContain('plans');
  });

  test('importing a changed document again drops the sections that are gone', () => {
    const file = write('returns.md', '# Refunds\n\nIn 30 days.\n\n# Gifts\n\nNo refund.\n');
    expect(run(file).status).toBe(0);
    write('returns.md', '# Refunds\n\nIn 14 days.\n');
    expect(run(file).status).toBe(0);
    expect(load('returns.json').map(doc => doc.content)).toEqual(['In 14 days.']);
  });

  test('keeps a record that a person wrote and that cites the imported page', () => {
    const written = (id, content) => ({
      ...{id, category: 'returns', title: id, content},
      ...{keywords: [id], tags: [], metadata: {source: 'returns.md'}},
    });
    fs.writeFileSync(
      path.join(knowledge, 'returns.json'),
      JSON.stringify([written('returns-policy', 'PHP 130'), written('returns-refunds', 'By hand')]),
    );
    const file = write('returns.md', '# Refunds\n\nIn 30 days.\n');
    expect(run(file).status).toBe(0);
    expect(run(file).status).toBe(0);
    expect(load('returns.json').map(doc => doc.content)).toEqual([
      'PHP 130',
      'By hand',
      'In 30 days.',
    ]);
  });

  test('two pages with the same name and heading both stay, also in one command', () => {
    const [a, b] = ['a', 'b'].map(folder => {
      fs.mkdirSync(path.join(dir, folder));
      return write(`${folder}/faq.md`, `# Refunds\n\nShop ${folder}.\n`);
    });
    expect(run(a, b).status).toBe(0);
    expect(load('faq.json').map(doc => doc.content)).toEqual(['Shop a.', 'Shop b.']);
    expect(new Set(load('faq.json').map(doc => doc.id)).size).toBe(2);

    // A new version of one of them leaves the other one alone.
    write('a/faq.md', '# Refunds\n\nShop a, new.\n');
    expect(run(a).status).toBe(0);
    expect(
      load('faq.json')
        .map(doc => doc.content)
        .sort(),
    ).toEqual(['Shop a, new.', 'Shop b.']);
    expect(new Set(load('faq.json').map(doc => doc.id)).size).toBe(2);
  });

  test('a CSV row keeps its ID, in either order', () => {
    const page = write('faq.md', '# Refunds\n\nFrom the page.\n');
    const csv = write(
      'rows.csv',
      `${HEADER}\nfaq-refunds,faq,Refunds,From row 1,refunds,\nfaq-refunds-2,faq,Refunds,From row 2,refunds,\n`,
    );
    for (const order of [
      [page, csv],
      [csv, page],
    ]) {
      expect(run(...order).status).toBe(0);
      const byId = Object.fromEntries(load('faq.json').map(doc => [doc.id, doc.content]));
      expect(Object.keys(byId)).toHaveLength(3);
      expect(byId['faq-refunds']).toBe('From row 1');
      expect(byId['faq-refunds-2']).toBe('From row 2');
    }
  });

  test('a page keeps its records apart from another page with the same name', () => {
    const old = {
      ...{id: 'faq-refunds', category: 'faq', title: 'Refunds', content: 'Shop A: 30 days.'},
      ...{keywords: ['refunds'], tags: []},
      metadata: {source: 'https://a.example/faq', imported: 'https://a.example/faq'},
    };
    fs.writeFileSync(path.join(knowledge, 'faq.json'), JSON.stringify([old]));
    const file = write('faq.md', '# Refunds\n\nShop B: 7 days.\n');
    expect(run(file).status).toBe(0);
    write('faq.md', '# Refunds\n\nShop B: 14 days.\n');
    expect(run(file).status).toBe(0);
    expect(load('faq.json').map(doc => doc.content)).toEqual([
      'Shop A: 30 days.',
      'Shop B: 14 days.',
    ]);
    expect(new Set(load('faq.json').map(doc => doc.id)).size).toBe(2);
  });

  test('two categories that give one file name share the file', () => {
    const csv = write(
      'bills.csv',
      `${HEADER}\nb1,Billing,Pay,Pay by the 5th,pay,\nb2,billing,Late fee,Costs 50,late,\n`,
    );
    const files = [write('配送.md', '# 配送\n\n三天。\n'), write('退货.md', '# 退货\n\n七天。\n')];
    expect(run(csv, ...files).status).toBe(0);
    expect(load('billing.json').map(doc => doc.id)).toEqual(['b1', 'b2']);
    const saved = fs
      .readdirSync(knowledge)
      .filter(name => name.endsWith('.json'))
      .flatMap(load);
    expect(saved.map(doc => doc.content)).toEqual(expect.arrayContaining(['三天。', '七天。']));
  });

  test('does not touch a JSON file that holds no records', () => {
    // A forgotten "/knowledge" points the command at the folder of a template.
    const settings = path.join(knowledge, 'airgap.config.json');
    fs.writeFileSync(settings, '{"app": {}}');
    const file = write('returns.md', '# Refunds\n\nIn 30 days.\n');
    expect(run(file).status).toBe(0);
    expect(run(file, '--replace').status).toBe(0);
    expect(fs.readFileSync(settings, 'utf8')).toBe('{"app": {}}');
    // The app reads each file in the list as records.
    expect(manifest()).not.toContain('airgap.config.json');

    fs.writeFileSync(path.join(knowledge, 'package.json'), '{"name": "x"}');
    const clash = run(write('package.md', '# Parcels\n\nWe wrap them.\n'));
    expect(clash.status).toBe(1);
    expect(clash.stderr).toContain('package.json');
    expect(load('package.json')).toEqual({name: 'x'});
  });

  test('a file name that is a JavaScript word still gives a list that parses', () => {
    // Another tool can add a file whose name gives the same identifier.
    fs.writeFileSync(path.join(knowledge, 'two_days.json'), '[]');
    fs.writeFileSync(path.join(knowledge, 'file5return.json'), '[]');
    const files = [
      ...['return.md', 'default.md', '2-days.md', 'two-days.md'],
      ...['knowledge-files.md', 'file4-return.md'],
    ].map(name => write(name, `# ${name}\n\nText.\n`));
    expect(run(...files).status).toBe(0);
    const imports = [...manifest().matchAll(/^import (\S+) from/gm)].map(([, name]) => name);
    expect(new Set(imports).size).toBe(imports.length);
    const code = manifest()
      .replace(/^import (\S+) from .*$/gm, 'const $1 = 1;')
      .replace('export const', 'const');
    expect(() => new vm.Script(code)).not.toThrow();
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
      // The mark must not hold the folder, because the app ships it.
      metadata: {source: 'returns.md', imported: expect.stringMatching(/^[0-9a-f]{12}$/)},
    });
    const [delivery] = load('help.json');
    expect(delivery.title).toBe('Delivery fee');
    expect(delivery.content).toBe('Delivery costs ₱50 & takes 2 days.');
    expect(delivery.metadata.imported).toMatch(/^[0-9a-f]{12}$/);
    expect(manifest()).toContain("import returns from './returns.json';");
  });

  test('explains a file type that it cannot read', () => {
    const result = run(write('notes.docx', 'x'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.docx');
    expect(result.stderr).toContain('PDF');
    // A person reads this, so it is one message and not a stack trace.
    expect(result.stderr).not.toMatch(/^\s+at /m);
  });

  test('refuses a plain http address', () => {
    const result = run('http://example.com/help');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('https');
  });
});

test('generate-manifest writes the file list that this repository has', () => {
  const root = path.join(__dirname, '../..');
  const app = path.join(dir, 'app');
  fs.cpSync(path.join(root, 'scripts/lib'), path.join(app, 'scripts/lib'), {recursive: true});
  fs.copyFileSync(
    path.join(root, 'scripts/generate-manifest.js'),
    path.join(app, 'scripts/generate-manifest.js'),
  );
  fs.cpSync(path.join(root, 'src/knowledge'), path.join(app, 'src/knowledge'), {recursive: true});
  const list = path.join(app, 'src/knowledge/manifest.ts');
  const committed = fs.readFileSync(list, 'utf8');
  fs.rmSync(list);
  const result = spawnSync(process.execPath, [path.join(app, 'scripts/generate-manifest.js')], {
    encoding: 'utf8',
  });
  expect(result.stderr).toBe('');
  expect(fs.readFileSync(list, 'utf8')).toBe(committed);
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

  test('gives each section its own ID, also next to a numbered heading', () => {
    const docs = markdownToDocs('# Returns\n\na\n\n# Returns\n\nb\n\n# Returns 2\n\nc\n', {
      name: 'faq',
      source: 'faq',
    });
    expect(new Set(docs.map(doc => doc.id)).size).toBe(3);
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
  test('keeps each article of a page, with the heading in its header', () => {
    const text = htmlToMarkdown(
      '<body><header>Site menu</header><article><header><h2>Fees</h2></header><p>PHP 50</p></article><article><h2>Hours</h2><p>9 to 5</p></article></body>',
    );
    expect(text).toBe('## Fees\n\nPHP 50\n\n## Hours\n\n9 to 5');
  });

  test('keeps a page that is wrapped in one form, and drops a search box', () => {
    const text = htmlToMarkdown(
      '<body><form><label>Search</label><input></form><form id="page"><h1>Refunds</h1><p>In 30 days.</p></form></body>',
    );
    expect(text).toBe('# Refunds\n\nIn 30 days.');
  });

  test('reads the common named characters', () => {
    expect(
      htmlToMarkdown('<p>Don&rsquo;t pay &euro;5 or &pound;4 at the caf&eacute; &ndash; ever</p>'),
    ).toBe('Don’t pay €5 or £4 at the café – ever');
  });

  test('keeps table cells apart', () => {
    const text = htmlToMarkdown(
      '<main><h1>Rates</h1><table><tr><th>Plan</th><th>Price</th></tr><tr><td>Basic</td><td>PHP 99</td></tr></table></main>',
    );
    expect(text).toContain('Plan | Price');
    expect(text).toContain('Basic | PHP 99');
  });
});
