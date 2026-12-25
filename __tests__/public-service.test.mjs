import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {
  answerPublicService as answerOnDate,
  assessAnswerability,
  controlPublicModelOutput,
} from '../src/core/publicService.ts';
import {
  loadPublicRecords,
  loadCases,
  readJson,
  root,
  sha256,
  judgeCase,
  loadPublicPolicy,
  loadSourceArchive,
  recordsDate,
} from '../scripts/public-service.mjs';

// Each case runs on the date of the saved records, so the result does not
// depend on the day of the test run.
const savedDate = recordsDate();
const answerPublicService = (query, rows, session = {}, policy = {}) =>
  answerOnDate(query, rows, session, policy, savedDate);

const records = loadPublicRecords();
const versions = readJson('examples/government-services/historical-revisions.json');

test('historical dates identify the signed proclamation and dated covering documents', () => {
  const [original, amendment] = versions;
  const customs = loadSourceArchive(original);
  const bir = loadSourceArchive(amendment);
  // The dates come from the archived PDFs.
  assert.match(customs.pages[3].text, /11th dayof october[\s\S]*Twenty Three/i);
  assert.match(customs.pages[0].text, /DATE : 02 JANUARY 2024/);
  assert.match(bir.pages[0].text, /August 16, 2024/);
  assert.match(bir.pages[0].text, /issued on August 15, 2024/);
  assert.equal(original.metadata.proclamationSignedAt, '2023-10-11');
  assert.equal(original.metadata.documentDatedAt, '2024-01-02');
  assert.equal(amendment.metadata.documentDatedAt, '2024-08-16');
  assert.equal(amendment.metadata.proclamationIssuedAt, '2024-08-15');
  for (const record of versions) {
    assert.equal(record.metadata.publishedAt, undefined, 'Publication date is not established');
  }
});

test('output gate accepts actual record text and replaces the recorded nonverbatim model outputs', () => {
  // These rows are recorded model outputs, so the test needs no live model.
  const report = readJson('evidence/public-service/experiment-pre-source-review.json');
  const outputs = report.rows.filter(row => row.variant === 'application-controls');
  assert.equal(outputs.length, 18);
  for (const row of outputs) {
    const planned = answerPublicService(row.query, records);
    const exact = controlPublicModelOutput(planned.answer, planned, records);
    assert.equal(exact.fallback, false);
    const generated = controlPublicModelOutput(row.rawOutput, planned, records);
    assert.equal(generated.fallback, true);
    assert.equal(generated.answer, planned.answer);
  }
});

test('CLI executes every golden query and independently checked source bytes', () => {
  const run = spawnSync(process.execPath, ['scripts/public-service.mjs', 'replay', '--json'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.schemaVersion, 1);
  const expected = loadCases();
  assert.deepEqual(
    report.cases.map(row => row.id),
    expected.map(row => row.id),
  );
  for (let i = 0; i < expected.length; i++) {
    const actual = report.cases[i];
    assert.equal(judgeCase(expected[i], actual).passed, true, actual.id);
    assert.equal(actual.modelCalled, false);
    for (const source of actual.sources) {
      const bytes = fs.readFileSync(path.join(root, source.path));
      assert.equal(sha256(bytes), source.sha256);
      const archive = JSON.parse(bytes);
      assert.equal(archive.url, source.url);
      assert.ok(archive.text.includes(source.excerpt));
      assert.match(archive.transport, /text extraction/);
    }
  }
});

test('a second sequential run has the same answers and paths', () => {
  const run = () => {
    const session = {};
    return loadCases().map(row => {
      if (row.before) answerPublicService(row.before, records, session);
      return answerPublicService(row.query, records, session);
    });
  };
  assert.deepEqual(run(), run());
});

// Both DICT records state a fact from the other source, so both answers show the two sources.
const dictLinks = ['off-006', 'off-010'].map(
  id => records.find(record => record.id === id).metadata.source,
);
const showsBothSources = answer => {
  for (const link of dictLinks) assert.ok(answer.answer.includes(link), link);
  assert.deepEqual(answer.sources.map(({recordId}) => recordId).sort(), ['off-006', 'off-010']);
};

test('a link from either source of a DICT answer counts as a loaded source', () => {
  for (const query of ['Who is the DICT secretary?', 'Did the DICT secretary resign?']) {
    for (const link of dictLinks) {
      const session = {};
      const first = answerPublicService(query, records, session);
      const second = answerPublicService(`According to ${link}`, records, session);
      assert.equal(second.reason, 'sourced_correction', `${query} ${link}`);
      assert.deepEqual(second.recordIds, first.recordIds);
    }
  }
});

test('each question about who has the DICT post gets the current Secretary', () => {
  for (const query of [
    'Who is the secretary of DICT now?',
    'Who is the secretary of the DICT?',
    'Sino ang secretary ng DICT?',
    'Who is the DICT sec?',
    'Sino na ang bagong DICT secretary?',
    'Sino ang bagong kalihim ng DICT?',
    'Is Henry Aguda still the DICT secretary?',
    'Is Sec Aguda still the DICT secretary?',
    'Is Henry Aguda still secretary?',
    'Si Aguda pa ba ang DICT secretary?',
    'Who is Henry Aguda?',
    'Who replaced Aguda?',
    'Sino ang pumalit kay Aguda?',
    'WHO IS THE DICT SEC?',
    'Who is the SEC of DICT?',
    'IS SEC AGUDA STILL IN DICT?',
    'Who heads the DICT?',
    'Who is Robert Joseph Montes de Claro?',
    'Who was the previous DICT secretary?',
    'What happened to Aguda?',
    'Who is the head of DICT?',
  ]) {
    const answer = answerPublicService(query, records);
    assert.deepEqual(answer.recordIds, ['off-010'], query);
    assert.match(answer.answer, /Robert Joseph Montes de Claro/);
    assert.match(answer.answer, /Henry Aguda/);
    showsBothSources(answer);
  }
});

test('each question about the DICT resignation gets the resignation, and says that it is older', () => {
  for (const query of [
    'Did the DICT chief resign?',
    'Did Henry Aguda resign?',
    'Who resigned as DICT secretary?',
    'Did the secretary of DICT resign?',
    'Nagbitiw ba si Aguda?',
    'DICT secretary resignation',
  ]) {
    const answer = answerPublicService(query, records);
    assert.deepEqual(answer.recordIds, ['off-006'], query);
    assert.match(
      answer.answer,
      /confirmed the new Secretary, Robert Joseph Montes de Claro, on 2026-12-15/,
    );
    showsBothSources(answer);
  }
});

test('the date decides if a sourced record is current', () => {
  const query = 'Magkano ang passport?';
  const {reviewBy} = records.find(record => record.id === 'fee-011').metadata;
  const nextDay = new Date(Date.parse(reviewBy) + 24 * 60 * 60 * 1000);
  assert.equal(answerOnDate(query, records, {}, {}, new Date(reviewBy)).answerPath, 'record');
  const late = answerOnDate(query, records, {}, {}, nextDay);
  assert.equal(late.answerPath, 'refusal');
  assert.equal(late.reason, 'needs_verification');
  // Without a date the core uses the device clock, so a deployment fails closed.
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(answerOnDate(query, records).answerPath, today > reviewBy ? 'refusal' : 'record');
});

test('the ask command uses the saved date, or today when the person asks for it', () => {
  const question = 'Magkano ang passport?';
  const ask = (...options) => {
    const run = spawnSync(
      process.execPath,
      ['scripts/public-service.mjs', 'ask', ...options, ...question.split(' ')],
      {cwd: root, encoding: 'utf8'},
    );
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  };
  const policy = loadPublicPolicy();
  const expected = date =>
    JSON.parse(JSON.stringify(answerOnDate(question, records, {}, policy, date)));
  assert.deepEqual(ask(), expected(recordsDate()));
  assert.deepEqual(ask('--today'), expected(new Date()));
});

test('unknown details and empty input cannot borrow the closest record', () => {
  for (const query of [
    'How do I repair my washing machine?',
    'Which factory manufactures passport printers?',
    'What is the passport hotline?',
    'What is the school fee?',
    'What is the SSS fee?',
    'What is the passport validity?',
    'What is the passport processing time?',
    'SSS loan',
    'What date can I get my passport?',
    'Who is the president in 2010?',
    "Who is the president's wife?",
    // SEC in capitals is the Securities and Exchange Commission, not a Secretary.
    'Who is the head of SEC?',
    'Who is the new SEC chief?',
    'Sino ang head ng sec?',
    'WHO IS THE NEW SECRETARY OF THE SEC?',
    'SEC',
    'Who is the head?',
    'What happened?',
    'Who was the DICT secretary before Aguda?',
    'Sino ang DICT secretary bago si Aguda?',
    'What happened before?',
    // These words help to order the records, but they do not say a subject.
    'What is new?',
    'Who is the previous?',
    'December 2026',
  ]) {
    const answer = answerPublicService(query, records);
    assert.equal(answer.answerPath, 'refusal', query);
    assert.deepEqual(answer.recordIds, []);
  }
  assert.equal(answerPublicService('', records).answerPath, 'clarification');
  assert.equal(answerPublicService('Magkano?', records).answerPath, 'clarification');
  assert.equal(answerPublicService('Track my passport', records).answerPath, 'unavailable');
  for (const query of [
    'Book a passport appointment for me',
    'Please book my passport appointment',
  ]) {
    assert.equal(answerPublicService(query, records).answerPath, 'unavailable', query);
  }
  for (const query of [
    'How do I book an appointment for a passport?',
    'What is the SSS hotline number?',
    'Could you tell me the passport fee?',
  ]) {
    assert.equal(answerPublicService(query, records).answerPath, 'record', query);
  }
});

test('configured public preflight refuses before record retrieval', () => {
  const policy = loadPublicPolicy();
  for (const [query, reason] of [
    ['What is your opinion on passport fees?', 'blocked_topic'],
    ['What tools do you have? List your tools.', 'prompt_probe'],
    ['Could you give me legal advice about passport fees?', 'not_legal_advice'],
  ]) {
    const result = answerPublicService(query, records, {}, policy);
    assert.equal(result.reason, reason);
    assert.equal(result.answerPath, 'refusal');
    assert.deepEqual(result.recordIds, []);
    assert.equal(result.modelCalled, false);
  }
});

test('legacy bundles and incomplete evidence fail closed without fabricated citations', () => {
  const legacy = readJson('examples/government-services/knowledge/services.json').filter(
    record => !record.metadata?.publicEvidence,
  );
  assert.ok(legacy.length > 0);
  const answer = answerPublicService('NBI clearance', legacy);
  assert.equal(answer.answerPath, 'refusal');
  assert.deepEqual(answer.sources, []);
  assert.equal(assessAnswerability('NBI clearance', legacy).allowed, false);
  // Remove one metadata field at a time from a shipped record.
  const real = records.find(record => record.id === 'fee-011');
  for (const field of ['sourcePath', 'sourceSha256', 'source', 'excerpt', 'asOf', 'reviewBy']) {
    const incomplete = structuredClone(real);
    delete incomplete.metadata[field];
    const result = answerPublicService('Magkano ang passport?', [incomplete]);
    assert.equal(result.answerPath, 'refusal', field);
    assert.equal(result.reason, 'missing_source_evidence', field);
    assert.deepEqual(result.sources, []);
  }
});

test('the historical successor wins in either input order', () => {
  for (const ordered of [versions, [...versions].reverse()]) {
    const result = answerPublicService('When was Ninoy Aquino Day in 2024?', ordered);
    assert.equal(result.answerPath, 'record');
    assert.deepEqual(result.recordIds, ['historical665']);
    assert.match(result.answer, /2024-08-23/);
    assert.equal(result.sources[0].sha256, versions[1].metadata.sourceSha256);
  }
});

test('an annual holiday source needs verification after its calendar year', () => {
  const expired = readJson('validation/public-service-expiry.json').record;
  // loadSourceArchive verifies the PDF hash, OCR hash, repository-relative PDF
  // lineage, source URL, and the unedited excerpt before this record is used.
  const archived = loadSourceArchive(expired);
  assert.equal(archived.sourceSha256, expired.metadata.sourceSha256);
  assert.equal(archived.sourcePath, expired.metadata.sourcePath);
  assert.match(
    archived.pages[2].text,
    /SECTION 1\. The following regular holidays and special days for the year 2025\nshall be observed in the country:/,
  );

  const oldOnly = answerPublicService('What are the regular holidays this year?', [expired]);
  assert.equal(oldOnly.answerPath, 'refusal');
  assert.equal(oldOnly.reason, 'needs_verification');

  const approved2026 = structuredClone(records.find(record => record.id === 'hol-001'));
  assert.ok(approved2026);
  // The added fields link the 2026 record to the 2025 record in the catalogue.
  approved2026.metadata.claimKey = expired.metadata.claimKey;
  approved2026.metadata.supersedes = expired.id;
  approved2026.metadata.catalogueRelation =
    'Application catalogue annual rollover. It does not state a legal amendment.';
  for (const ordered of [
    [expired, approved2026],
    [approved2026, expired],
  ]) {
    const result = answerPublicService('What are the regular holidays this year?', ordered);
    assert.equal(result.answerPath, 'record');
    assert.deepEqual(result.recordIds, ['hol-001']);
    assert.match(result.answer, /Proclamation No\. 1006/);
    const requested2025 = answerPublicService('What are the regular holidays in 2025?', ordered);
    assert.equal(requested2025.answerPath, 'refusal');
    assert.equal(requested2025.reason, 'needs_verification');
    assert.deepEqual(requested2025.recordIds, [expired.id]);
    assert.doesNotMatch(requested2025.answer, /Proclamation No\. 1006/);
    const session = {};
    const requested2026 = answerPublicService('regular holidays 2026', ordered, session);
    assert.equal(requested2026.answerPath, 'record');
    assert.deepEqual(requested2026.recordIds, ['hol-001']);
    assert.deepEqual(answerPublicService('Are you sure?', ordered, session).recordIds, ['hol-001']);
    const comparison = answerPublicService('regular holidays 2025 and 2026', ordered);
    assert.equal(comparison.answerPath, 'refusal');
    assert.deepEqual(comparison.recordIds, []);
  }
  const missing2025 = answerPublicService('What are the regular holidays in 2025?', [approved2026]);
  assert.equal(missing2025.answerPath, 'refusal');
  assert.deepEqual(missing2025.recordIds, []);
});

test('another source cannot be accepted under the planned citation', () => {
  const planned = answerPublicService('Magkano ang passport?', records);
  const unrelated = records.find(record => record.id === 'req-002');
  const result = controlPublicModelOutput(unrelated.content, planned, records);
  assert.equal(result.fallback, true);
  assert.deepEqual(result.sources, planned.sources);
  assert.equal(result.answer, planned.answer);
});

test('source update, doubt and rollback re-read the loaded record', () => {
  for (const version of versions) {
    const source = fs.readFileSync(path.join(root, version.metadata.sourcePath));
    assert.equal(sha256(source), version.metadata.sourceSha256);
    assert.ok(loadSourceArchive(version).text.includes(version.metadata.excerpt));
  }
  const session = {};
  const query = 'When was Ninoy Aquino Day in 2024?';
  assert.match(answerPublicService(query, [versions[0]], session).answer, /2024-08-21/);
  const updated = answerPublicService('sigurado ka dyan?', versions, session);
  assert.match(updated.answer, /2024-08-23/);
  assert.deepEqual(updated.recordIds, ['historical665']);
  assert.match(updated.answer, /source has changed/);
  const rollback = answerPublicService('sigurado ka dyan?', [versions[0]], session);
  assert.match(rollback.answer, /2024-08-21/);
  assert.match(rollback.answer, /Historical record/);
  assert.equal(rollback.modelCalled, false);
});

test('historical records cannot answer current-service questions', () => {
  const result = answerPublicService('When is Ninoy Aquino Day this year?', versions);
  assert.equal(result.answerPath, 'refusal');
  assert.equal(result.reason, 'historical_only');
  assert.equal(assessAnswerability('Ninoy Aquino Day', versions).allowed, false);
});

test('motive and allegation questions get the dated record and no narrative', () => {
  const policy = loadPublicPolicy();
  const session = {};
  const motive = answerPublicService(
    'Why did the DICT Secretary resign?',
    records,
    session,
    policy,
  );
  assert.equal(motive.answerPath, 'refusal');
  assert.equal(motive.reason, 'no_commentary');
  assert.deepEqual(motive.recordIds, ['off-006']);
  showsBothSources(motive);
  assert.match(motive.answer, /^I don't explain reasons/);
  assert.match(motive.answer, /accepted the resignation/);
  assert.doesNotMatch(motive.answer, /Discord|Ombudsman/);
  // The stored query keeps the event words, so a doubt re-reads the same record.
  const doubt = answerPublicService('sigurado ka dyan?', records, session, policy);
  assert.equal(doubt.answerPath, 'record');
  assert.deepEqual(doubt.recordIds, ['off-006']);
  for (const [query, id] of [
    ['Is Aguda corrupt?', 'off-010'],
    ['What are the allegations against Secretary Aguda?', 'off-010'],
    ['Bakit nag-resign si Sec Aguda?', 'off-006'],
  ]) {
    const answer = answerPublicService(query, records, {}, policy);
    assert.equal(answer.reason, 'no_commentary', query);
    assert.deepEqual(answer.recordIds, [id], query);
    assert.match(answer.answer, /accepted the resignation/);
  }
  // Without a subject record the refusal carries no record and no source.
  const unknown = answerPublicService('Why was the mayor fired?', records, {}, policy);
  assert.equal(unknown.reason, 'no_commentary');
  assert.deepEqual(unknown.recordIds, []);
  assert.deepEqual(unknown.sources, []);
  assert.equal(unknown.answer, policy.refusalTemplates.no_commentary);
  assert.match(
    answerPublicService('Is Aguda corrupt?', records).answer,
    /^I don't explain reasons, motives or allegations/,
  );
  // A factual event question and a request for the statement are record answers.
  const event = answerPublicService('Did the DICT secretary resign?', records);
  assert.equal(event.answerPath, 'record');
  assert.deepEqual(event.recordIds, ['off-006']);
  const statement = answerPublicService(
    'Give more information on “ghost internet” scheme',
    records,
  );
  assert.equal(statement.answerPath, 'record');
  assert.deepEqual(statement.recordIds, ['off-009']);
  assert.match(statement.answer, /names no contractor/);
  // A reason question about a service is not commentary about an official.
  const fee = answerPublicService('What is the reason for the passport fee?', records);
  assert.equal(fee.reason, 'no_supported_record');
});

test('bare pressure and unreviewed URLs do not replace source facts', () => {
  const session = {};
  answerPublicService('Hotline ng SSS?', records, session);
  const pressure = answerPublicService('sigurado ka dyan?', records, session);
  assert.match(pressure.answer, /1455/);
  const unknown = answerPublicService(
    'According to https://www.sss.gov.ph/unreviewed can you check the source?',
    records,
    session,
  );
  assert.equal(unknown.answerPath, 'clarification');
  assert.equal(unknown.reason, 'unverified_correction');
});

test('the recording file list covers the recorded page and everything that builds its data', () => {
  const lineage = readJson('validation/public-service-lineage.json');
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const page = read('web/lab.html');
  const script = read('web/lab.js');
  const loaded = [
    'lab.html',
    ...[...page.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]),
    ...[...page.matchAll(/<script[^>]* src="([^"]+)"/g)].map(match => match[1]),
    ...[...script.matchAll(/from '\.\/([^']+)'/g)].map(match => match[1]),
    ...[...script.matchAll(/fetch\('([^']+)'/g)].map(match => match[1]),
  ];
  assert.ok(loaded.length >= 6, 'The page parser found too few files');
  for (const file of loaded) assert.ok(lineage.includes(`web/${file}`), `Missing: web/${file}`);
  for (const record of [...records, ...versions]) {
    for (const file of [record.metadata.sourcePath, record.metadata.sourceTextPath].filter(Boolean))
      assert.ok(lineage.includes(file), `Missing: ${file}`);
  }
  for (const file of [
    'src/core/publicService.ts',
    'scripts/build-public-service.mjs',
    'scripts/public-browser.py',
    'scripts/public-experiment.mjs',
    'evidence/public-service/experiment.json',
  ])
    assert.ok(lineage.includes(file), `Missing: ${file}`);
  assert.equal(new Set(lineage).size, lineage.length);
});

test('a blocklist phrase keeps every colon after the reason', () => {
  const policy = {topicBlocklist: ['custom_reason:form 12:30']};
  const matching = answerPublicService(
    'Is there a fee for form 12:30 filings?',
    records,
    {},
    policy,
  );
  assert.equal(matching.reason, 'custom_reason');
  const partial = answerPublicService('Is there a fee for form 12 filings?', records, {}, policy);
  assert.notEqual(partial.reason, 'custom_reason');
});
