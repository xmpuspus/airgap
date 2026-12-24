// Small words such as "I" and "my" must not find a record on their own.

import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {rankByMeaning, searchKB} from '../src/services/searchService';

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
  record('us', 'About us', 'A family shop since 1990.'),
  record('account', 'My account', 'Sign in with your email address.'),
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

it('keeps the small words of a question that is the title of a record', () => {
  expect(found('about us')[0]).toBe('us');
  // The search model must not hide a record that a person asks for by its title.
  const closeness = new Map([
    ['us', -1],
    ['hours', 0.9],
  ]);
  expect(rankByMeaning('about us', closeness, {topK: 1}).map(({id}) => id)).toEqual(['us']);
});

it('does not let a small word decide between two records that are as close in meaning', () => {
  const closeness = new Map([
    ['returns', 0.81],
    ['account', 0.8],
  ]);
  expect(rankByMeaning('can I do my thing', closeness).map(({id}) => id)).toEqual([
    'returns',
    'account',
  ]);
});

it('finds the right plan, balance and country in the telecom records', () => {
  revertToCompiledKnowledge();
  try {
    expect(searchKB('do you have roaming in the US')[0].title).toContain('USA');
    for (const question of [
      'roaming in the us',
      'roaming in us how much',
      'is roaming available in us?',
      'us roaming price',
      'Us roaming',
      'what are the roaming rates for us?',
      'how much is data roaming when I visit us?',
      'US roaming',
    ]) {
      expect(searchKB(question)[0].title).toContain('USA');
    }
    expect(searchKB('Are you with us?')).toEqual([]);
    for (const question of [
      'can you help us?',
      'can you assist us?',
      'what can you offer us?',
      'can you get back to us?',
      'do you deliver to us?',
    ]) {
      const first = searchKB(question)[0]?.title;
      expect([question, first]).not.toContain(searchKB('US roaming')[0].title);
    }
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
