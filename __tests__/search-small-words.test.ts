// Small words such as "I" and "my" must not find a record on their own.

import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {searchKB} from '../src/services/searchService';

const record = (id: string, title: string, content: string, keywords: string[] = []) => ({
  id,
  title,
  content,
  keywords,
  category: 'faq',
  tags: [],
});
const RECORDS = [
  record('returns', 'Returns', 'Return an item to the store within 30 days with the receipt.'),
  record('hours', 'Opening hours', 'We are open from 9 to 5. Our staff can help you.'),
  record('about', 'About this assistant', 'An automated assistant.', ['who are you']),
];

const load = () =>
  replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(RECORDS)}}));
beforeAll(load);
afterAll(() => revertToCompiledKnowledge());

const found = (question: string) => searchKB(question).map(({id}) => id);

it.each(['I forgot my password', 'tell me a joke', 'where is the toilet', 'can I pay with a card'])(
  '"%s" finds no record',
  question => {
    expect(found(question)).toEqual([]);
  },
);

it('finds a record by the words that matter', () => {
  expect(found('can I return an item')).toEqual(['returns']);
  expect(found('what are your opening hours')).toEqual(['hours']);
});

it('does not put a plan before a record that fits much better', () => {
  revertToCompiledKnowledge();
  try {
    expect(searchKB('How do I check my prepaid balance?')[0].title).toBe(
      'How to check prepaid balance',
    );
    expect(searchKB('Show me postpaid plans')[0].category).toBe('plan');
  } finally {
    load();
  }
});

it('keeps the small words of a question that is a keyword of a record', () => {
  expect(found('Who are you?')[0]).toBe('about');
});
