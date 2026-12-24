// Compares a model answer with the records it used. Two kinds of rule run here:
//   - value rules: each amount, quantity, code, phone number and link in the
//     answer must be in a record, with the same unit;
//   - statement rules: a sentence must agree with the record sentence that it
//     restates, for example on "not", "before" and "after".
// The rules are strict on purpose. When an answer fails, the app shows the
// record as written, so a false alarm costs wording and never a fact.

// "P500" is a price in pesos.
const CURRENCY = '(?:php|usd|eur|gbp|pesos?|dollars?|[₱$€£]|\\bp(?=\\d{2}))';
const CURRENCIES: Array<[string, RegExp]> = [
  ['php', /^(?:php|pesos?|p|₱)$/],
  ['usd', /^(?:usd|dollars?|\$)$/],
  ['eur', /^(?:eur|€)$/],
  ['gbp', /^(?:gbp|£)$/],
];
const BROKEN_PRICE = new RegExp(`(${CURRENCY})[ \\t]*\\n[ \\t]*(?=\\d)`, 'gi');
const AMOUNT = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
const PERIOD = '(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|kwh|gb|mb|text|call|sms)';
// Small letters only: "Per month, the other plan..." starts a new sentence.
const BROKEN_RATE = new RegExp(
  `[ \\t]*\\n[ \\t]*(?=(?:\\/|(?:per|a|an|each|every)[ \\t])[ \\t]*${PERIOD}\\b)`,
  'g',
);

const UNITS: Array<[string, RegExp]> = [
  ['gbps', /^gbps$/],
  ['mbps', /^mbps$/],
  ['kbps', /^kbps$/],
  ['tb', /^tb$/],
  ['gb', /^gb$/],
  ['mb', /^mb$/],
  ['kb', /^kb$/],
  ['kwh', /^kwh$/],
  ['kw', /^kw$/],
  ['percent', /^(?:%|percent)$/],
  ['second', /^(?:seconds?|secs?)$/],
  ['minute', /^(?:minutes?|mins?)$/],
  ['hour', /^(?:hours?|hrs?)$/],
  ['day', /^days?$/],
  ['week', /^weeks?$/],
  ['month', /^months?$/],
  ['year', /^years?$/],
];
const UNIT =
  '(?:gbps|mbps|kbps|tb|gb|mb|kb|kwh|kw|%|percent|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)';

/** The caller writes each date as this mark, because it owns the date rules. */
export const dateMark = (month: number, day: number): string => `@${month}-${day}@`;
const DATE_MARK = /@(\d{1,2}-\d{1,2})@/g;
const LINK = /\b(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})((?:\/[^\s),;]*)?)/gi;
const DIAL_CODE = /[*#]\d[\d*]*#/g;
const PHONE = /\(\d{2,4}\)[\s-]?\d{3,4}[\s-]?\d{3,4}|\b\d{1,4}-\d{2,4}-\d{3,4}(?:-\d{3,4})?\b/g;
const CLOCK_TIME = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b\.?/gi;
const SMALL_NUMBERS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
const LIST_NUMBER = /(^|\n|[.:;!?]\s+)(\d{1,2})[).](?=\s)/g;
const VALUE = new RegExp(
  `(${CURRENCY})?\\s*(${AMOUNT})(?![\\d])` +
    `(?:\\s*(${CURRENCY})(?![a-z])|[\\s-]?(?:(?:working|business|calendar)\\s)?(${UNIT})(?![a-z]))?` +
    `(?:\\s*(?:\\/|per|a|an|each|every)\\s*(${PERIOD})\\b)?`,
  'gi',
);
const NUMBER_WORDS =
  /\b(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)[\s-]+)+(?:pesos?|dollars?|php)\b/gi;

export interface Fact {
  raw: string;
  kind: 'date' | 'link' | 'code' | 'phone' | 'time' | 'money' | 'quantity' | 'number' | 'words';
  key: string;
  /** The period after a price, such as "month" in "PHP 999/month". */
  rate?: string;
  currency?: string;
}

function currencyName(raw: string): string {
  const sign = raw.toLowerCase();
  return CURRENCIES.find(([, pattern]) => pattern.test(sign))?.[0] ?? sign;
}

function unitName(raw: string): string {
  const unit = raw.toLowerCase();
  return UNITS.find(([, pattern]) => pattern.test(unit))?.[0] ?? unit;
}

// "Daily" and "annual" do not start with the name of their period.
const PERIOD_STEMS: Record<string, string> = {day: 'da(?:y|il)', year: '(?:year|annual)'};

function periodName(raw: string | undefined): string | undefined {
  return raw ? unitName(raw).replace(/s$/, '') : undefined;
}

/** Every value in the text, in reading order. The caller removes dates first. */
export function readFacts(text: string): Fact[] {
  const facts: Array<Fact & {at: number}> = [];
  let rest = text;
  // Each pattern blanks what it read, so "211" in a phone number is not read twice.
  const take = (pattern: RegExp, read: (match: RegExpMatchArray) => Fact | null) => {
    rest = rest.replace(pattern, (...args) => {
      const groups = args.slice(
        0,
        args.findIndex(arg => typeof arg === 'number'),
      );
      const at = args[groups.length] as number;
      const fact = read(groups as unknown as RegExpMatchArray);
      if (fact) facts.push({...fact, at});
      return ' '.repeat(groups[0].length);
    });
  };

  take(DATE_MARK, ([raw, key]) => ({raw, kind: 'date', key}));
  take(LINK, ([raw, host, path]) => ({
    raw,
    kind: 'link',
    key: (host + path).toLowerCase().replace(/[./]+$/, ''),
  }));
  take(DIAL_CODE, ([raw]) => ({raw, kind: 'code', key: raw}));
  take(PHONE, ([raw]) => ({raw, kind: 'phone', key: raw.replace(/\D/g, '')}));
  take(CLOCK_TIME, ([raw, hour, minute, half]) => ({
    raw,
    kind: 'time',
    key: `${Number(hour)}:${minute ?? '00'}${half.toLowerCase()}m`,
  }));
  take(NUMBER_WORDS, ([raw]) => ({
    raw,
    kind: 'words',
    key: raw.toLowerCase().replace(/\s+/g, ' '),
  }));
  take(LIST_NUMBER, () => null);
  take(VALUE, ([raw, before, amount, after, unit, period]) => {
    const value = String(Number(amount.replace(/,/g, '')));
    if (before || after) {
      const shown = before
        ? `${before}${/\w$/.test(before) ? ' ' : ''}${amount}`
        : `${amount} ${after}`;
      return {
        raw: shown,
        kind: 'money',
        key: value,
        rate: periodName(period),
        currency: currencyName(before || after),
      };
    }
    if (unit) return {raw: raw.trim(), kind: 'quantity', key: `${value} ${unitName(unit)}`};
    return {raw: raw.trim(), kind: 'number', key: value};
  });
  return facts.sort((a, b) => a.at - b.at).map(({at: _at, ...fact}) => fact);
}

// "4G", "5G" and "S20" name a thing and state no quantity. "PHP500" is a price.
function dropNamesWithDigits(text: string): string {
  return text.replace(
    /\b(?!(?:php|usd|eur|gbp|p(?=\d\d))\d)(?:[a-z]+\d+[a-z]*|\d+(?:g|x))\b/gi,
    match => ' '.repeat(match.length),
  );
}

export function factsOf(text: string): Fact[] {
  // "By the 25th" states the number 25.
  return readFacts(dropNamesWithDigits(text.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, '$1')));
}

// Words that state a price or a day without a number.
const VALUE_WORD =
  /\b(free|complimentary|waived|nothing|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?\b/gi;

// "Mon" and "Monday" get the same key.
function valueWords(text: string): Array<{raw: string; key: string}> {
  return [...text.matchAll(VALUE_WORD)].map(([raw]) => ({
    raw,
    key: raw.slice(0, 3).toLowerCase(),
  }));
}

const FACT_NAME: Record<Fact['kind'], string> = {
  date: 'Date',
  link: 'Link',
  code: 'Code',
  phone: 'Phone number',
  time: 'Time',
  money: 'Amount',
  quantity: 'Quantity',
  number: 'Number',
  words: 'Amount',
};

export interface FactIndex {
  byKind: Map<string, Set<string>>;
  /** Each price by its number, because "PHP 50 a month" does not support "USD 50 a month". */
  prices: Map<string, Array<Pick<Fact, 'currency' | 'rate'> & {sentence: string}>>;
  numbers: Set<string>;
  questionNumbers: Set<string>;
  valueWords: Set<string>;
}

export function indexFacts(recordText: string, question = ''): FactIndex {
  const index: FactIndex = {
    byKind: new Map(),
    prices: new Map(),
    numbers: new Set(),
    questionNumbers: new Set(factsOf(question).map(fact => fact.key.split(' ')[0])),
    valueWords: new Set(valueWords(recordText).map(word => word.key)),
  };
  // A record that says "two valid IDs" supports "2 valid IDs".
  SMALL_NUMBERS.forEach((word, i) => {
    if (new RegExp(`\\b${word}\\b`, 'i').test(recordText)) index.numbers.add(String(i + 1));
  });
  for (const fact of factsOf(recordText)) {
    const known = index.byKind.get(fact.kind) ?? new Set();
    index.byKind.set(fact.kind, known.add(fact.key));
    index.numbers.add(fact.key.split(' ')[0]);
  }
  // A line can break inside a price, as in "USD", "50" and "per month".
  const text = recordText.replace(BROKEN_PRICE, '$1 ').replace(BROKEN_RATE, ' ');
  // sentencesOf() reads "50." as a list number, and a price often ends that way.
  for (const part of text.split(/(?<=[.!?;])\s+|\n+/)) {
    const prices = factsOf(part).filter(fact => fact.kind === 'money');
    // "Monthly fee: PHP 999" gives a period in other words. In a part with two
    // plans, the period can belong to the other one.
    const ownPeriod = prices.length === 1 && !prices[0].rate;
    for (const {key, currency, rate} of prices) {
      const price = {currency, rate, sentence: ownPeriod ? part.toLowerCase() : ''};
      index.prices.set(key, [...(index.prices.get(key) ?? []), price]);
    }
  }
  return index;
}

/** One line for each value in the answer that the records do not support. */
export function unsupportedValues(answer: string, index: FactIndex): string[] {
  const issues: string[] = [];
  for (const fact of factsOf(answer)) {
    if (fact.kind === 'date') continue;
    const known = index.byKind.get(fact.kind);
    let supported = known?.has(fact.key) ?? false;
    if (fact.kind === 'link' && !supported) {
      // A shorter link on the same site is fine. A different site is not.
      supported = [...(known ?? [])].some(link => link.startsWith(`${fact.key}/`));
    }
    if (fact.kind === 'number' && !supported) {
      supported = index.numbers.has(fact.key) || index.questionNumbers.has(fact.key);
    }
    if (fact.kind === 'money') {
      // A record can give the period in other words, as in "Monthly fee: PHP 999".
      const period = new RegExp(`\\b${PERIOD_STEMS[fact.rate ?? ''] ?? fact.rate}`);
      supported = (index.prices.get(fact.key) ?? []).some(
        ({currency, rate, sentence}) =>
          currency === fact.currency &&
          (!fact.rate || (rate ? rate === fact.rate : period.test(sentence))),
      );
    }
    if (!supported) {
      issues.push(
        `${FACT_NAME[fact.kind]} "${fact.raw}" is not present in the retrieved knowledge base`,
      );
    }
  }
  for (const {raw, key} of valueWords(answer)) {
    if (!index.valueWords.has(key)) {
      issues.push(`"${raw}" is not present in the retrieved knowledge base`);
    }
  }
  return issues;
}

// A full stop after these does not end a sentence.
const ABBREVIATION =
  /(?:\b(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|no|st|mr|mrs|ms|dr|jr|sr|vs|approx)|\b\d{1,2})\.$/i;

/** Splits text into sentences. Each keeps its closing space, so they join back. */
export function sentencesOf(text: string): string[] {
  const parts = text.match(/[^.!?\n]*(?:[.!?]+(?=\s|$)|\n+|[.!?]+|$)\s*/g) ?? [];
  const sentences: string[] = [];
  let open = '';
  for (const part of parts) {
    open += part;
    const body = open.trimEnd();
    const lineEnds = /\n\s*$/.test(open);
    const closed = /[.!?]$/.test(body) && open.length > body.length && !ABBREVIATION.test(body);
    if (lineEnds || closed) {
      sentences.push(open);
      open = '';
    }
  }
  if (open) sentences.push(open);
  return sentences.filter(sentence => sentence.length > 0);
}

/** The part of a streamed text that ends with a finished sentence. */
export function completeSentences(text: string): string {
  const sentences = sentencesOf(text);
  const last = sentences[sentences.length - 1] ?? '';
  const finished = /\n\s*$/.test(last) || /[.!?]\s+$/.test(last);
  return finished ? text : text.slice(0, text.length - last.length);
}

// Words that carry no claim, so they do not count for or against an answer.
const FILLER = new Set(
  (
    'a about above according after all also am an and any are as at available back based be because been ' +
    'before below between both but by can cannot come comes could current currently dial did do does done ' +
    'during each either else every find first following for from get gets give given go had has have ' +
    'help here how however i if in include included includes including information into is it its just ' +
    'last later let like made make makes may me more most must my new next no nor not he she him her his ' +
    'now of offer offers on once one only onto option options or other our out over own per please ' +
    'provide provided provides record records right run runs same see set should show shows since so ' +
    'some such sure take takes text than thank that the their them then there these they this those ' +
    'through time to too two under until up upon us use using via was way we well were what when where ' +
    'which while who will with within without would yes you your away also move moves cost costs price ' +
    'priced says state states note have ' +
    // The value and date rules read these.
    'php usd eur gbp peso pesos dollar dollars percent second seconds minute minutes hour hours day days ' +
    'week weeks month months year years today monday tuesday wednesday thursday friday saturday sunday ' +
    'january february march april june july august september october november december'
  ).split(' '),
);

// "plan" and "plans", or "activate" and "activation", count as one word.
function stem(word: string): string {
  const singular = word.length > 3 ? word.replace(/s$/, '') : word;
  return singular.slice(0, 5);
}

function claimWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(LINK, ' ')
    .replace(/n't\b/g, '')
    .split(/[^\p{L}']+/u)
    .map(word => word.replace(/'s$|'/g, ''))
    .filter(word => word.length > 2 && !FILLER.has(word))
    .map(stem);
}

const NEGATION = /\b(?:no|not|never|without|cannot|none|nor|neither)\b|\bnon-|n't\b/g;
const CLAUSE = /[;:—()]|,\s+(?=(?:and|but|or|so|then|you|we|it)\b)/;
// "I have no record of that" states a gap in the records and no fact.
const NO_RECORD =
  /\b(?:i|we)\s+(?:do not|don't|cannot|can't)\s+(?:have|find|see|confirm|answer)\b|\bno (?:record|information)\b/;

function negations(text: string): number {
  return (text.toLowerCase().replace(/[’‘]/g, "'").match(NEGATION) ?? []).length;
}

const OPPOSITES: Array<[RegExp, RegExp]> = [
  [/\bbefore\b/, /\bafter\b/],
  [/\bminimum\b|\bat least\b/, /\bmaximum\b|\bat most\b/],
  [/\babove\b|\bmore than\b|\bover\b/, /\bbelow\b|\bless than\b|\bunder\b/],
  [/\binclud/, /\bexclud/],
  [/\bprepaid\b/, /\bpostpaid\b/],
  [/\brequired?\b|\bmandatory\b|\bmust\b/, /\boptional\b/],
  [/\ballowed\b|\bpermitted\b/, /\bprohibited\b|\bforbidden\b|\bbanned\b/],
];
const REQUIREMENT = /\b(?:requirements?|requires?|must|bring|submit|present)\b/i;

interface RecordClause {
  text: string;
  words: Set<string>;
  /** The sentence lists what a person must have or do. */
  requirement: boolean;
}

export interface StatementIndex {
  clauses: RecordClause[];
  known: Set<string>;
}

export function indexStatements(recordText: string, extraWords = ''): StatementIndex {
  const clauses = sentencesOf(recordText)
    .flatMap(sentence =>
      sentence.split(CLAUSE).map(text => ({
        text: text.toLowerCase(),
        words: new Set(claimWords(text)),
        requirement: REQUIREMENT.test(sentence),
      })),
    )
    .filter(clause => clause.words.size > 0);
  return {clauses, known: new Set([...claimWords(recordText), ...claimWords(extraWords)])};
}

function share(words: string[], of: Set<string>): number {
  return words.filter(word => of.has(word)).length / words.length;
}

// Says how a clause differs from the record clause that it restates, or null.
function disagreement(said: string, words: string[], source: RecordClause): string | null {
  if ((negations(source.text) === 0) !== (negations(said) === 0)) {
    return 'disagrees with the record on "not"';
  }
  const reversed = OPPOSITES.some(
    ([one, other]) =>
      (one.test(said) && !one.test(source.text) && other.test(source.text)) ||
      (other.test(said) && !other.test(source.text) && one.test(source.text)),
  );
  if (reversed) return 'reverses a condition of the record';
  const isPartOfList =
    source.requirement &&
    words.length >= 6 &&
    [...source.words].some(word => !words.includes(word));
  return isPartOfList ? 'leaves out part of a requirement' : null;
}

function statementIssue(clause: string, index: StatementIndex): string | null {
  const said = clause.toLowerCase().replace(/[’‘]/g, "'");
  const words = claimWords(clause);
  if (words.length === 0 || NO_RECORD.test(said)) return null;
  if (words.length >= 3 && share(words, index.known) < 0.7) return 'is not in the records';

  const shares = index.clauses.map(source => share(words, source.words));
  const best = Math.max(0, ...shares);
  if (best < (words.length < 2 ? 1 : 0.6)) return null;
  if (best >= 0.75 && best < 1 && words.some(word => !index.known.has(word))) {
    return 'changes a word of the record';
  }
  // Two record clauses can match equally well. One that agrees is enough.
  const found = index.clauses
    .filter((_source, i) => shares[i] === best)
    .map(source => disagreement(said, words, source));
  return found.includes(null) ? null : found[0];
}

/**
 * One line for each sentence that disagrees with the records. The line gives
 * the sentence number only, because a log must not hold model text.
 */
export function unsupportedStatements(answer: string, index: StatementIndex): string[] {
  return sentencesOf(answer).flatMap((sentence, i) => {
    const reasons = sentence
      .split(CLAUSE)
      .map(clause => statementIssue(clause, index))
      .filter(reason => reason !== null);
    return [...new Set(reasons)].map(reason => `Sentence ${i + 1} ${reason}`);
  });
}

/** True when two values appear in the opposite order to the record. */
export function reordersValues(answer: string, recordText: string): boolean {
  const recordOrders = sentencesOf(recordText).map(sentence =>
    factsOf(sentence).map(fact => `${fact.kind}:${fact.key}`),
  );
  return sentencesOf(answer).some(sentence => {
    const order = factsOf(sentence).map(fact => `${fact.kind}:${fact.key}`);
    return order.some((first, i) =>
      order.slice(i + 1).some(second => {
        if (first === second || first.split(':')[0] !== second.split(':')[0]) return false;
        const together = recordOrders.filter(o => o.includes(first) && o.includes(second));
        return together.length > 0 && together.every(o => o.indexOf(first) > o.lastIndexOf(second));
      }),
    );
  });
}
