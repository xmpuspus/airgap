// "No water" is the title of a water record, so it names a problem. It must not
// leave out the records about water.
import {readFileSync, readdirSync} from 'fs';
import {join} from 'path';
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
  ['electric-utility', 'no power', 'ts-001'],
  ['electric-utility', 'we have no electricity', 'ts-001'],
  ['healthcare', 'I have no insurance', 'faq-014'],
  ['healthcare', 'prescription not ready', 'ts-003'],
  ['airline', 'miles not credited', 'ts-005'],
  ['insurance', 'ID card not showing', 'trouble-id-card-not-showing'],
  ['banking', 'credit card with no fee', 'product-credit-card-standard'],
])('in %s, "%s" finds %s first', (template, query, id) => {
  load(template);
  expect(searchKB(query)[0]?.id).toBe(id);
});

test('words that no record has as a problem still leave records out', () => {
  load('water-utility');
  expect(searchKB('bill not autopay').every(doc => !doc.keywords.includes('autopay'))).toBe(true);
  load('telco');
  expect(searchKB('plans not postpaid').every(doc => !/postpaid/i.test(doc.title))).toBe(true);
});
