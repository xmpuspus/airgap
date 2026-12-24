// "Cheapest" and "fastest" compare every record with a price or a speed, not
// only the records that the keyword search puts first.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());

import {getAllDocuments} from '../src/knowledge';
import {searchKB} from '../src/services/searchService';

const priced = getAllDocuments().filter(doc => typeof doc.metadata?.price === 'number');
const price = (id: string) => priced.find(doc => doc.id === id)?.metadata?.price as number;

test('finds the lowest price in the whole catalogue', () => {
  const lowest = Math.min(...priced.map(doc => doc.metadata?.price as number));
  const [first] = searchKB('cheapest plan');
  expect(price(first.id)).toBe(lowest);
});

test('finds the highest price in the whole catalogue', () => {
  const highest = Math.max(...priced.map(doc => doc.metadata?.price as number));
  expect(price(searchKB('What is your most expensive plan?')[0].id)).toBe(highest);
});

test.each(['cheapest postpaid plan', 'What is the cheapest postpaid plan you have?'])(
  'keeps the kind of plan in %j',
  query => {
    const postpaid = priced.filter(doc => doc.id.startsWith('plan-postpaid'));
    const lowest = Math.min(...postpaid.map(doc => doc.metadata?.price as number));
    const [first] = searchKB(query);
    expect(first.id).toMatch(/^plan-postpaid/);
    expect(price(first.id)).toBe(lowest);
  },
);

test('reads a gigabit speed as faster than a megabit speed', () => {
  expect(searchKB('fastest fiber plan')[0].id).toBe('plan-fiber-1000');
});

test('falls back to the search when no priced record fits the words', () => {
  const results = searchKB('cheapest way to call home from Japan');
  expect(results.length).toBeGreaterThan(0);
  expect(results.every(doc => doc.content.length > 0)).toBe(true);
});

test('respects a plan that the person does not want', () => {
  const results = searchKB('cheapest plan, not prepaid');
  expect(results.length).toBeGreaterThan(0);
  expect(results.some(doc => doc.id.startsWith('plan-prepaid'))).toBe(false);
});
