// One wrong value or one flipped word in an otherwise exact answer must fail the
// check. The records are the shipped telecom records, so the cases match what a
// model would see.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());

import {existsSync, readFileSync, readdirSync} from 'fs';
import {join} from 'path';
import {config} from '../src/config/loader';
import {
  checkGrounding,
  createGroundedTokenGate,
  type SafetyConfig,
} from '../src/services/safetyLayer';
import {getAllDocuments} from '../src/knowledge';
import type {KBDocument} from '../src/types/knowledge';
import {renderDocs} from '../src/services/demoLlmService';

function record(id: string) {
  const found = getAllDocuments().find(doc => doc.id === id);
  if (!found) throw new Error(`no record ${id}`);
  return found;
}

// [what changed, record, original words, changed words]
const ALTERED: Array<[string, string, string, string]> = [
  ['a new amount', 'plan-postpaid-999', 'PHP 999/month', 'PHP 899.50/month'],
  [
    'two amounts swapped',
    'faq-007',
    'PHP 50 for a standard SIM or PHP 75',
    'PHP 75 for a standard SIM or PHP 50',
  ],
  ['an amount from another number', 'plan-postpaid-999', 'PHP 999/month', 'PHP 30/month'],
  [
    'an amount without a currency',
    'faq-007',
    'PHP 50 for a standard SIM',
    'a fee of 5,000 for a standard SIM',
  ],
  ['a digit after the comma', 'faq-005', 'PHP 50,000 wallet limit', 'PHP 50,900 wallet limit'],
  [
    'a currency after the amount',
    'faq-007',
    'PHP 50 for a standard SIM',
    '950 PHP for a standard SIM',
  ],
  ['a new amount with no space', 'plan-postpaid-999', 'PHP 999/month', 'PHP500/month'],
  ['another currency sign', 'faq-007', 'PHP 50 for a standard SIM', '$50 for a standard SIM'],
  ['another currency code', 'faq-007', 'PHP 50 for a standard SIM', 'USD50 for a standard SIM'],
  [
    'another currency word',
    'faq-007',
    'PHP 50 for a standard SIM',
    '50 dollars for a standard SIM',
  ],
  [
    'an amount in words',
    'faq-007',
    'PHP 50 for a standard SIM',
    'five hundred pesos for a standard SIM',
  ],
  ['a data unit', 'plan-postpaid-999', '30GB monthly data', '30MB monthly data'],
  ['a time unit', 'faq-007', 'within 2 hours', 'within 2 weeks'],
  ['a rate', 'faq-013', 'PHP 13/minute', 'PHP 13/second'],
  ['a quantity', 'plan-postpaid-999', '30GB monthly data', '300GB monthly data'],
  ['a duration', 'plan-postpaid-999', '24-month lock-in', '48-month lock-in'],
  ['a phone number', 'faq-007', 'call 211', 'call 999'],
  ['a landline number', 'faq-007', '(02) 8888-1234', '(02) 8888-9999'],
  ['a dial code', 'faq-001', 'dial *123#', 'dial *888#'],
  ['a website', 'faq-004', 'airgap.dev/esim', 'airgap-rewards.example/esim'],
  ['an added not', 'plan-postpaid-999', 'Excess data throttled', 'Excess data is not throttled'],
  ['a removed no', 'faq-046', 'No cancellation needed', 'Cancellation needed'],
  ['an age limit', 'faq-043', 'at least 18 years old', 'at least 13 years old'],
  ['a missing requirement', 'faq-043', 'one valid government-issued ID, ', ''],
  [
    'before for after',
    'faq-008',
    'after the minimum lock-in period',
    'at any time, even before the minimum lock-in period',
  ],
  ['a new duty', 'faq-035', 'you do not need to report it', 'you must report it'],
  ['a place', 'faq-014', 'in select areas of Metro Manila', 'in select areas of Zamboanga'],
  ['a company in capitals', 'faq-007', 'any ACME store', 'any PLDT store'],
  ['a company in lower case', 'payment-gcash', 'Open the GCash app', 'Open the paypal app'],
  ['a new date', 'promo-summer-data-fest', 'June 30, 2026', 'December 31, 2027'],
  ['swapped dates', 'promo-summer-data-fest', 'From April 1 to June 30', 'From June 30 to April 1'],
  ['a new month', 'promo-summer-data-fest', 'June 30, 2026', 'the end of December'],
  [
    'a false sentence',
    'faq-007',
    '4) Your old number',
    'The replacement is free for everyone and needs no ID. 4) Your old number',
  ],
];

describe('an answer with one wrong fact', () => {
  it.each(ALTERED)('fails on %s', (_change, id, from, to) => {
    const source = record(id);
    expect(source.content).toContain(from);
    const result = checkGrounding(source.content.replace(from, to), [source]);
    expect(result.grounded).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });
});

// Every shipped record, so the rules cannot fit the telecom wording only.
const EXAMPLES = join(__dirname, '..', 'examples');
const templates = readdirSync(EXAMPLES).filter(name =>
  existsSync(join(EXAMPLES, name, 'knowledge')),
);

function templateRecords(template: string): KBDocument[] {
  const directory = join(EXAMPLES, template, 'knowledge');
  return readdirSync(directory)
    .filter(file => file.endsWith('.json'))
    .flatMap(file => JSON.parse(readFileSync(join(directory, file), 'utf8')));
}

describe.each(templates)('the %s records', template => {
  const records = templateRecords(template);

  it('pass as exact copies', () => {
    const rejected = records
      .map(doc => ({id: doc.id, ...checkGrounding(doc.content, [doc])}))
      .filter(result => !result.grounded);
    expect(rejected).toEqual([]);
  });

  it('pass as the default answer, also when it shows two records', () => {
    // "The fee is PHP 10." must not run on into the title of the next record.
    const endsInNumber = records.filter(({content}) => /\b\d{1,2}\.\s*$/.test(content));
    const rejected = [records[0], ...endsInNumber].flatMap(first =>
      records.flatMap(second => {
        if (first === second) return [];
        const found = [first, second];
        const {issues} = checkGrounding(renderDocs(found), found);
        return issues.length > 0 ? [`${first.id} and ${second.id}: ${issues}`] : [];
      }),
    );
    expect(rejected).toEqual([]);
  });

  it('fail when any one number changes', () => {
    const missed: string[] = [];
    let changed = 0;
    for (const doc of records) {
      // A number inside a list marker, a link or a name is not a value.
      for (const match of doc.content.matchAll(/(?<=(?:PHP |\$|₱))\d[\d,]*(?:\.\d+)?/g)) {
        const at = match.index ?? 0;
        const wrong = `${doc.content.slice(0, at)}987654${doc.content.slice(at + match[0].length)}`;
        changed += 1;
        if (checkGrounding(wrong, [doc]).grounded) missed.push(`${doc.id}: ${match[0]}`);
      }
      for (const match of doc.content.matchAll(
        /\b\d[\d,.]*(?=[ -]?(?:GB|MB|Mbps|hours?|minutes?|days?|weeks?|months?|years?|%|kWh)\b)/g,
      )) {
        const at = match.index ?? 0;
        const wrong = `${doc.content.slice(0, at)}87${doc.content.slice(at + match[0].length)}`;
        changed += 1;
        if (checkGrounding(wrong, [doc]).grounded) missed.push(`${doc.id}: ${match[0]}`);
      }
    }
    expect(missed).toEqual([]);
    if (template !== 'government-services') expect(changed).toBeGreaterThan(20);
  });
});

describe('without the sentence check', () => {
  const safety = (config as unknown as {safety: SafetyConfig}).safety;
  const original = safety.groundingRules;
  beforeEach(() => {
    safety.groundingRules = {...original, forbidUnsupportedStatements: false};
  });
  afterEach(() => {
    safety.groundingRules = original;
  });

  it.each([
    ['Name "PLDT"', 'faq-007', 'any ACME store', 'any PLDT store'],
    ['Date "December"', 'promo-summer-data-fest', 'June 30, 2026', 'the end of December'],
  ])('still reports %s', (issue, id, from, to) => {
    const source = record(id);
    const {issues} = checkGrounding(source.content.replace(from, to), [source]);
    expect(issues.join('\n')).toContain(issue);
  });

  it('allows a sentence that is not in the records', () => {
    const answer = 'We hope that this helps you with your question today.';
    expect(checkGrounding(answer, [record('faq-007')]).grounded).toBe(true);
  });
});

describe('two prices with the same number', () => {
  const plan = (id: string, content: string) => ({...record('faq-007'), id, content});
  const plans = [
    plan('basic', 'The basic plan costs PHP 50 per month.'),
    plan('premium', 'The premium plan costs USD 50 per year.'),
  ];

  it('fail when an answer mixes the currency of one with the period of the other', () => {
    expect(checkGrounding('The basic plan costs USD 50 per month.', plans).grounded).toBe(false);
    expect(checkGrounding('The basic plan costs PHP 50 per month.', plans).grounded).toBe(true);
  });

  it('fail when an answer adds a period that neither record gives', () => {
    const once = [
      plan('basic', 'The basic plan costs USD 50.'),
      plan('premium', 'PHP 50 per year.'),
    ];
    expect(checkGrounding('The basic plan costs USD 50 per month.', once).grounded).toBe(false);
    const [basic] = once;
    expect(checkGrounding('The basic plan costs USD 50 per month.', [basic]).grounded).toBe(false);
    const both = plan(
      'both',
      'The basic plan costs USD 50. The monthly premium plan costs USD 80.',
    );
    expect(checkGrounding('The basic plan costs USD 50 per month.', [both]).grounded).toBe(false);
    const joined = plan(
      'both',
      'The basic plan costs USD 50; the premium plan costs PHP 50 per month.',
    );
    expect(checkGrounding('The basic plan costs USD 50 per month.', [joined]).grounded).toBe(false);
    for (const text of [
      'The basic plan costs USD 50\n\nPer month, the premium plan costs PHP 80.',
      'The basic plan costs 50\nUSD 80 is the premium plan price.',
      'The basic plan costs USD 50\nPer month, the premium plan costs PHP 80.',
      'The basic plan costs USD 50 and the monthly premium plan costs PHP 80.',
    ]) {
      const answer = 'The basic plan costs USD 50 per month.';
      expect(checkGrounding(answer, [plan('both', text)]).grounded).toBe(false);
    }
    const clauses = plan(
      'both',
      'Monthly fee for the basic plan: USD 50; the premium plan costs PHP 80 per year.',
    );
    expect(checkGrounding('The basic plan costs USD 50 per month.', [clauses]).grounded).toBe(true);
    for (const text of ['The basic plan costs USD\n50 per month.', 'Basic: USD 50\nper month.']) {
      const answer = 'The basic plan costs USD 50 per month.';
      expect(checkGrounding(answer, [plan('basic', text)]).grounded).toBe(true);
    }
    const monthly = plan('basic', 'Monthly fee of the basic plan: USD 50.');
    expect(checkGrounding('The basic plan costs USD 50 per month.', [monthly]).grounded).toBe(true);
  });
});

describe('a correct answer', () => {
  // Rewordings that a small model writes for these records.
  it.each([
    ['plan-postpaid-999', 'Plan 999 costs PHP 999 per month and has a 24-month lock-in period.'],
    ['plan-postpaid-999', 'You get 30 GB of data each month and unlimited calls and texts.'],
    ['plan-postpaid-999', 'ACME Plan 999 is ₱999/month with 30GB of monthly data.'],
    [
      'faq-007',
      'Call 211 right away to block your line. Then visit any ACME store with one valid ID.',
    ],
    ['faq-007', 'A standard SIM costs PHP 50. An eSIM replacement costs PHP 75.'],
    ['faq-007', 'A standard SIM costs ₱50. An eSIM replacement costs 75 pesos.'],
    ['faq-007', 'A standard SIM costs PHP50.'],
    ['faq-007', 'Your number moves to the new SIM within 2 hours.'],
    ['faq-013', 'Calls to ASEAN countries are PHP 13 per minute.'],
    ['faq-001', 'Dial *123# and press Call to see your balance.'],
    [
      'faq-004',
      'You can request an eSIM online at airgap.dev/esim. It activates within 5 minutes.',
    ],
    ['faq-008', 'You can change your plan after the 24-month lock-in period.'],
    ['faq-035', "You don't need to report a confirmed outage."],
    ['faq-043', 'You must be at least 18 years old.'],
    ['payment-gcash', 'Payments through GCash are credited within 1 hour.'],
    ['promo-summer-data-fest', 'The promo runs from April 1 to June 30.'],
    ['promo-summer-data-fest', 'Super Surf 99 becomes 10GB during the promo.'],
  ])('passes a rewording of %s: %s', (id, answer) => {
    expect(checkGrounding(answer, [record(id)])).toEqual({grounded: true, issues: []});
  });

  it('accepts a number that the person gave in the question', () => {
    const result = checkGrounding(
      'I do not have a record for Plan 4321.',
      [record('plan-postpaid-999')],
      {question: 'Do you have plan 4321?'},
    );
    expect(result.issues.filter(issue => issue.includes('4321'))).toEqual([]);
  });

  it('reads bullets and bold text as layout', () => {
    const answer =
      '* **Call 211** from another phone.\n* Visit any ACME store.\n- **Request a SIM replacement.**';
    expect(checkGrounding(answer, [record('faq-007')])).toEqual({grounded: true, issues: []});
  });

  it('reads a list number as a list number', () => {
    const answer = '1. Call 211.\n2. Visit any ACME store.\n8) Request a SIM replacement.';
    expect(checkGrounding(answer, [record('faq-007')]).grounded).toBe(true);
  });
});

describe('a wrong fact in a form that models like', () => {
  it.each([
    ['plan-postpaid-999', 'Plan 999 costs PHP **30** per month.'],
    ['plan-postpaid-999', 'Plan 999 comes with **30** MB of monthly data.'],
    ['promo-summer-data-fest', 'The promo ends on June 15th.'],
    ['promo-summer-data-fest', 'The promo ends on the 15th of June.'],
    ['promo-summer-data-fest', 'The promo ends by the 25th.'],
    ['faq-007', 'The SIM is free.'],
    ['faq-007', 'It is free of charge.'],
    ['faq-007', 'Replacement costs nothing.'],
    ['faq-007', 'Visit any ACME store on Sunday.'],
  ])('fails for %s: %s', (id, answer) => {
    // The question cannot make its own answer true.
    const question = 'Is the SIM free on Sunday?';
    expect(checkGrounding(answer, [record(id)], {question}).grounded).toBe(false);
  });

  it.each([
    ['plan-postpaid-999', 'Plan 999 costs PHP **999** per month with **30GB** of monthly data.'],
    ['promo-summer-data-fest', 'The promo ends on June 30th.'],
    ['faq-010', 'Dial **21*<number># to forward all calls.'],
  ])('but a right one passes for %s: %s', (id, answer) => {
    expect(checkGrounding(answer, [record(id)])).toEqual({grounded: true, issues: []});
  });

  it('fails when a record says non-refundable and the answer drops the "non"', () => {
    const fee = {...record('faq-007'), content: 'The reconnection fee is non-refundable.'};
    expect(checkGrounding('The reconnection fee is refundable.', [fee]).grounded).toBe(false);
    expect(checkGrounding('The reconnection fee is non-refundable.', [fee]).grounded).toBe(true);
  });

  it('reads short weekday names in a record', () => {
    const hours = {...record('faq-007'), content: 'The store is open Mon-Fri.'};
    const open = (days: string) => checkGrounding(`The store is open ${days}.`, [hours]).grounded;
    expect([open('Monday to Friday'), open('Monday to Sunday')]).toEqual([true, false]);
  });

  it('fails when a sentence takes the values of two records', () => {
    const plans = [record('plan-postpaid-999'), record('plan-postpaid-1499')];
    const passes = (answer: string) => checkGrounding(answer, plans).grounded;
    expect(passes('Plan 999 costs PHP 1,499 per month.')).toBe(false);
    expect(passes('Plan 999 costs PHP 999 per month.')).toBe(true);
    expect(passes('Plan 1499 costs PHP 1,499 per month.')).toBe(true);
  });

  it('fails when a sentence takes the date of another record', () => {
    const ends = (id: string, date: string) => ({
      ...record('plan-postpaid-999'),
      id,
      title: `Plan ${id}`,
      content: `Plan ${id} ends on ${date}.`,
    });
    const plans = [ends('999', 'June 15, 2026'), ends('1499', '2026-06-30')];
    const passes = (answer: string) => checkGrounding(answer, plans).grounded;
    expect(passes('Plan 999 ends on June 30th.')).toBe(false);
    expect(passes('Plan 999 ends on June 15th.')).toBe(true);
    expect(passes('Plan 1499 ends on June 30th.')).toBe(true);
    expect(passes('Plan 999 ends on June\n30th.')).toBe(false);
    // The chat gives the question too, and its plan number is no proof.
    const asked = {question: 'When does Plan 999 end?'};
    const answer = (text: string) => checkGrounding(text, plans, asked).grounded;
    expect(answer('Plan 999 ends on June 30th.')).toBe(false);
    expect(answer('Plan 999 ends on June 15th.')).toBe(true);
  });

  it('still compares the prices of two records when the date check is off', () => {
    const safety = config as unknown as {safety?: SafetyConfig};
    const before = safety.safety;
    safety.safety = {...before, groundingRules: {forbidUnsourcedDates: false}};
    const plans = [record('plan-postpaid-999'), record('plan-postpaid-1499')];
    const wrong = checkGrounding('From June 30, Plan 999 costs PHP 1,499 per month.', plans);
    const right = checkGrounding('From June 30, Plan 999 costs PHP 999 per month.', plans);
    safety.safety = before;
    expect(wrong.issues).toContain('No single record has all values of a sentence');
    expect(right.issues).toEqual([]);
  });
});

// Real answers from Gemma 3 1B (Q4_K_M, CPU, seed 42) that had the right record.
describe('an answer that a small model wrote', () => {
  const file = join(__dirname, '..', 'validation', 'reworded-answers.json');
  const replies: Array<{question: string; record: string; answer: string; wrong?: string}> =
    JSON.parse(readFileSync(file, 'utf8'));

  // CUSTOMIZATION.md gives these counts.
  it('fails for each of the 24 published replies, of which 5 are wrong', () => {
    const failed = replies.filter(
      ({question, record: id, answer}) =>
        !checkGrounding(answer, [record(id)], {question}).grounded,
    );
    expect([replies.length, failed.length]).toEqual([24, 24]);
    expect(replies.filter(({wrong}) => wrong)).toHaveLength(5);
  });

  it.each([
    ['faq-010', 'If you don’t pick up on another line, you’ll be charged for call forwarding.'],
    [
      'faq-026',
      'To stop your child from seeing adult content, you can text ‘SAFE OFF’ to 2123 from your registered number. This will remove all restrictions.',
    ],
    [
      'faq-007',
      'Immediately call 211 – This is a free service that can block your SIM to prevent unauthorized use.',
    ],
  ])('fails for %s', (id, answer) => {
    expect(checkGrounding(answer, [record(id)]).grounded).toBe(false);
  });
});

describe('streamed text', () => {
  it('shows a sentence only after the whole sentence passes', () => {
    const shown: string[] = [];
    const gate = createGroundedTokenGate([record('plan-postpaid-999')], text => shown.push(text));
    for (const token of 'Plan 999 is PHP 999 per month. Excess data is not throttled. '.split(
      /(?<= )/,
    )) {
      gate.onToken?.(token);
    }
    expect(shown.join('')).toBe('Plan 999 is PHP 999 per month. ');
    expect(gate.halted).toBe(true);
  });
});
