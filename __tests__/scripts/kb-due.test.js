const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const {dueRecords} = require('../../scripts/lib/kb.js');

const script = path.resolve(__dirname, '../../scripts/kb-due.js');
const record = (id, metadata) => ({
  id,
  category: 'fees',
  title: `Record ${id}`,
  content: 'The fee is 100.',
  keywords: ['fee'],
  tags: [],
  metadata,
});

describe('records that need a new check', () => {
  const today = '2026-12-24';

  test('warns 14 days before the date, and not earlier', () => {
    const docs = [
      record('in-14', {reviewBy: '2027-01-07'}),
      record('in-15', {reviewBy: '2027-01-08'}),
      record('past', {reviewBy: '2026-11-09'}),
      record('undated', {}),
    ];
    expect(dueRecords(docs, today).map(({id, days}) => [id, days])).toEqual([
      ['past', -45],
      ['in-14', 14],
    ]);
  });

  test('takes the earlier of the review date and the last valid day', () => {
    const [due] = dueRecords(
      [record('holidays', {reviewBy: '2027-06-01', validTo: '2026-12-31'})],
      today,
    );
    expect(due).toMatchObject({id: 'holidays', date: '2026-12-31', days: 7});
  });

  test('leaves out a record that stays as history', () => {
    const docs = [record('old', {reviewBy: '2026-01-01', historical: true})];
    expect(dueRecords(docs, today)).toEqual([]);
  });

  test('the command lists each due record with its source and fails', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'airgap-due-'));
    const run = (...args) =>
      spawnSync(process.execPath, [script, '--dir', directory, '--today', today, ...args], {
        encoding: 'utf8',
      });
    try {
      fs.writeFileSync(
        path.join(directory, 'fees.json'),
        JSON.stringify([
          record('passport', {reviewBy: '2027-01-20', source: 'https://example.gov/fees'}),
        ]),
      );
      const quiet = run();
      expect([quiet.status, quiet.stdout]).toEqual([
        0,
        'No record needs a new check in the next 14 days.\n',
      ]);

      const due = run('--days', '30');
      expect(due.status).toBe(1);
      expect(due.stdout).toContain('Record passport');
      expect(due.stdout).toContain('2027-01-20');
      expect(due.stdout).toContain('https://example.gov/fees');
    } finally {
      fs.rmSync(directory, {recursive: true, force: true});
    }
  });
});
