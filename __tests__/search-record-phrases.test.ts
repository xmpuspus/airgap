// "No water" is the title of a water record, so it names a problem. It must not
// leave out the records about water.
import {readFileSync, readdirSync} from 'fs';
import {join} from 'path';
import {config} from '../src/config/loader';
import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {searchKB} from '../src/services/searchService';

const examples = join(__dirname, '../examples');

function load(template: string) {
  const directory = join(examples, template, 'knowledge');
  const files = Object.fromEntries(
    readdirSync(directory)
      .filter(file => file.endsWith('.json'))
      .map(file => [file, readFileSync(join(directory, file), 'utf8')]),
  );
  replaceKnowledgeFromBundle(JSON.stringify({files}));
}

afterEach(() => revertToCompiledKnowledge());

test.each([
  ['water-utility', 'No water at any faucet', 'ts-001'],
  ['water-utility', 'there is no water in my house', 'ts-001'],
  ['water-utility', 'no water pressure', 'faq-004'],
  ['electric-utility', 'no power', 'ts-001'],
  ['electric-utility', 'we have no electricity', 'ts-001'],
  ['healthcare', 'I have no insurance', 'faq-014'],
  ['healthcare', 'prescription not ready', 'ts-003'],
  ['airline', 'miles not credited', 'ts-005'],
  ['insurance', 'ID card not showing', 'trouble-id-card-not-showing'],
  ['healthcare', 'is my plan not covered', 'ts-004'],
  ['healthcare', 'are dental plans not covered', 'ts-004'],
  ['banking', 'credit card with no fee', 'product-credit-card-standard'],
])('in %s, "%s" finds %s first', (template, query, id) => {
  load(template);
  expect(searchKB(query)[0]?.id).toBe(id);
});

test.each([
  ['Is your hotline open 24 hours?', 'faq-006'],
  ['what are your support hours', 'faq-006'],
  ['How do I open a ticket?', 'faq-006'],
  ['is my ticket still open', 'faq-006'],
  ['close my ticket', 'faq-006'],
  ['open a complaint', 'faq-006'],
  ['I want to open a dispute', 'faq-036'],
  ['What time do you open?', 'faq-056'],
  ['are you open on Sunday', 'faq-056'],
  ['when do you close', 'faq-056'],
  ['are you open today', 'faq-056'],
  ['Are you open on holidays?', 'faq-056'],
  ['are you closed today', 'faq-056'],
  ['do you close on holidays', 'faq-056'],
  ['Open a new line today', 'faq-003'],
])('the store hours do not answer for customer support: "%s"', (question, id) => {
  load('telco');
  expect(searchKB(question)[0]?.id).toBe(id);
});

test.each([
  ['no appointment needed', 'svc-002'],
  ['I have no appointment', 'faq-008'],
  ['I got no appointment confirmation', 'ts-002'],
  ['no appointment reminder received', 'ts-002'],
])('a record with the keyword comes first for "%s"', (question, id) => {
  // Most templates weigh a title more than a keyword. The sample app does not.
  const search = config.knowledge.search!;
  const {boostTitle, boostKeywords} = search;
  Object.assign(search, {boostTitle: 3, boostKeywords: 2});
  try {
    load('healthcare');
    expect(searchKB(question)[0]?.id).toBe(id);
  } finally {
    Object.assign(search, {boostTitle, boostKeywords});
  }
});

test('"exclude" leaves records out, also when a title has the same words', () => {
  const record = (id: string, title: string) => {
    return {id, title, content: `${title}.`, category: 'faq', keywords: [], tags: [], metadata: {}};
  };
  const records = [
    record('prepaid', 'Prepaid mobile plans'),
    record('postpaid', 'Postpaid mobile plans'),
    record('help', 'How to exclude postpaid plans from a comparison'),
  ];
  replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(records)}}));
  const found = searchKB('Show me mobile plans, exclude postpaid').map(({id}) => id);
  expect(found).toEqual(['prepaid']);
});

test('an exclusion in the same question does not remove the problem', () => {
  load('water-utility');
  const found = searchKB('no water, not autopay');
  expect(found[0]?.id).toBe('ts-001');
  expect(found.some(doc => doc.keywords.includes('autopay'))).toBe(false);
});

test.each([
  ['water-utility', 'bill not autopay', /autopay/i],
  ['telco', 'plans not postpaid', /postpaid/i],
  // A record has the problem "no WiFi", but this person asks for plans.
  ['telco', 'plans no wifi', /wifi|fiber/i],
])('in %s, "%s" leaves these records out', (template, question, unwanted) => {
  load(template);
  const found = searchKB(question).map(({title, keywords}) => [title, ...keywords].join(' '));
  expect(found.length).toBeGreaterThan(0);
  expect(found.filter(names => unwanted.test(names))).toEqual([]);
});
