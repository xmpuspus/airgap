#!/usr/bin/env node
'use strict';

// kb-due.js lists the records whose review date or last valid day is near or past.
// Usage: node scripts/kb-due.js [--dir DIR]... [--days 14] [--today YYYY-MM-DD]
// It exits with 1 if a record is due, so a scheduled job can act on it.

const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {dueRecords} = require('./lib/kb');

const {values} = parseArgs({
  options: {
    dir: {type: 'string', multiple: true, default: [path.resolve(__dirname, '../src/knowledge')]},
    days: {type: 'string', default: '14'},
    today: {type: 'string', default: new Date().toISOString().slice(0, 10)},
  },
});

const docs = values.dir.flatMap(directory =>
  fs
    .readdirSync(directory)
    .filter(file => file.endsWith('.json'))
    .flatMap(file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'))),
);
const due = dueRecords(docs, values.today, Number(values.days));

if (due.length === 0) {
  console.log(`No record needs a new check in the next ${values.days} days.`);
} else {
  for (const {title, date, days, source} of due) {
    const when = days < 0 ? `${-days} days ago` : `in ${days} days`;
    console.log(`- ${title}: ${date} (${when})${source ? `, source ${source}` : ''}`);
  }
  process.exitCode = 1;
}
