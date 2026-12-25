// npm run setup asks questions. The menu and the hints must not end up in the answers.
const {spawnSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '../..');
let copy;

beforeEach(() => {
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'airgap-setup-'));
  for (const part of ['scripts', 'examples/banking', 'src/knowledge', 'airgap.config.json']) {
    fs.cpSync(path.join(root, part), path.join(copy, part), {recursive: true});
  }
});

afterEach(() => fs.rmSync(copy, {recursive: true, force: true}));

const setup = answers =>
  spawnSync('bash', ['scripts/setup.sh'], {
    cwd: copy,
    encoding: 'utf8',
    input: answers.join('\n'),
    timeout: 5000,
  });

test('uses the template that the person picks', () => {
  const run = setup(['Metro Bank', 'MetroBot', '3', '', '', '', 'y', '']);
  expect([run.status, run.stderr.includes('3) banking')]).toEqual([0, true]);
  expect(run.stdout).toContain('Template : banking');
  expect(run.stdout).not.toContain('[WARN]');

  const records = folder =>
    fs.readdirSync(path.join(folder, 'knowledge')).filter(file => file.endsWith('.json'));
  expect(records(path.join(copy, 'src'))).toEqual(records(path.join(root, 'examples/banking')));
  const config = JSON.parse(fs.readFileSync(path.join(copy, 'airgap.config.json'), 'utf8'));
  expect(config.brand).toMatchObject({name: 'Metro Bank', botName: 'MetroBot'});
  expect(config.$schema).toBe('./airgap.schema.json');
});

test('asks again for a template number that is not in the menu', () => {
  const run = setup(['Metro Bank', 'MetroBot', '12', '3', '', '', '', 'y', '']);
  expect(run.status).toBe(0);
  expect(run.stderr).toContain('Enter a number from 1 to 9.');
  expect(run.stdout).toContain('Template : banking');
});

test('stops without a change when the input ends', () => {
  const config = path.join(copy, 'airgap.config.json');
  const before = fs.readFileSync(config, 'utf8');
  for (const answers of [[], ['Metro Bank'], ['Metro Bank', 'MetroBot', '12']]) {
    const run = setup(answers);
    expect([run.error, run.status]).toEqual([undefined, 1]);
  }
  expect(fs.readFileSync(config, 'utf8')).toBe(before);
});

test('asks again for a missing name, and keeps the hint out of the name', () => {
  const run = setup(['', 'Metro Bank', 'MetroBot', '3', '', '', '', 'y', '']);
  expect(run.status).toBe(0);
  const config = JSON.parse(fs.readFileSync(path.join(copy, 'airgap.config.json'), 'utf8'));
  expect(config.brand.name).toBe('Metro Bank');
});
