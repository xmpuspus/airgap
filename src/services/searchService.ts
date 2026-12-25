import type {KBCategory, KBDocument} from '../types/knowledge';
import {getSearchIndex, getAllDocuments, getDocumentById} from '../knowledge';
import {config} from '../config/loader';
import {isSmallWord, markCountry} from '../utils/smallWords';

// Read at call time so a template or a test can change the depth after load.
function defaultTopK(): number {
  return config.knowledge.search?.topK ?? 3;
}

// Negation patterns: extract the negated term
const NEGATION_PATTERNS = [
  /\bnot?\s+(\w+)/gi,
  /\bdon'?t\s+want\s+(\w+)/gi,
  /\bwithout\s+(\w+)/gi,
  /\bexcept\s+(\w+)/gi,
  /\bexclude\s+(\w+)/gi,
  /\bnot\s+interested\s+in\s+(\w+)/gi,
];

// A customer who writes "no signal" reports a problem. Treating "signal" as an
// exclusion would drop the troubleshooting records that answer it.
const SYMPTOM_PHRASE =
  /^(?:no\s+(?:signal|internet|service|connection)|not\s+(?:working|loading|connecting))$/i;

/**
 * "No water" is a problem and not an exclusion when a record has these words for itself.
 * In "plans no wifi", the text before the phrase shows that the person asks for plans.
 */
function namesProblem(phrase: string, before: string): boolean {
  if (SYMPTOM_PHRASE.test(phrase)) return true;
  if (!/^not?\s/i.test(phrase)) return false;
  if (/^no\s/i.test(phrase) && /\bplans\s+$/i.test(before)) return false;
  const words = ` ${normalizeKeyword(phrase)} `;
  return [...recordNames().keys()].some(name => ` ${name} `.includes(words));
}

/**
 * Extract negated terms from a query.
 * "I don't want postpaid" -> ['postpaid']
 */
export function extractNegatedTerms(query: string): string[] {
  const negated: string[] = [];
  for (const pattern of NEGATION_PATTERNS) {
    for (const match of query.matchAll(pattern)) {
      if (match[1] && !namesProblem(match[0], query.slice(0, match.index))) {
        negated.push(match[1].toLowerCase());
      }
    }
  }
  return [...new Set(negated)];
}

function stripNegations(query: string): string {
  let stripped = query;
  for (const pattern of NEGATION_PATTERNS) {
    stripped = stripped.replace(pattern, (match, _word, at: number, text: string) =>
      namesProblem(match, text.slice(0, at)) ? match : '',
    );
  }
  return stripped.replace(/\s+/g, ' ').trim();
}

/**
 * Filter results by removing documents whose category, tags, or title
 * match any of the negated terms.
 */
function applyNegationFilter(results: KBDocument[], negatedTerms: string[]): KBDocument[] {
  if (negatedTerms.length === 0) return results;
  return results.filter(doc => {
    const docText = [doc.category, doc.title, ...(doc.tags || []), ...(doc.keywords || [])]
      .join(' ')
      .toLowerCase();
    return !negatedTerms.some(term => docText.includes(term));
  });
}

// Enough for the zone with the USA to pass the other roaming zones, and too little for it to
// come first for "what can you offer us?".
const COUNTRY_LIFT = 1.25;

/**
 * Finds records by the words of a query. A record comes first if the query is its title or one
 * of its keywords, also without small words: "I have no appointment" is "no appointment".
 */
function searchWords(query: string) {
  const names = recordNames();
  const whole = normalizeKeyword(query);
  const short = whole.split(' ').filter(word => !isSmallWord(word));
  const named = new Set([...(names.get(whole) ?? []), ...(names.get(short.join(' ')) ?? [])]);
  const first = ({id}: {id: string}) => Number(named.has(id));
  return [...rankWords(query)].sort((a, b) => first(b) - first(a));
}

/** Orders records by their words. A query that is a record's keyword keeps its small words. */
function rankWords(query: string) {
  if (matchesKnowledgeKeyword(query)) return getSearchIndex().search(query);
  const question = markCountry(query);
  const results = getSearchIndex().search(question, {
    processTerm: term => (isSmallWord(term) ? null : term.toLowerCase()),
  });
  if (!/\bus\b/i.test(question)) return results;
  // "us" can be the country in "roaming rates for us" or the people in "can you help us".
  // So it moves a record up, but it does not find a record alone.
  const withUs = new Set(
    getSearchIndex()
      .search('us')
      .map(({id}) => id),
  );
  return results
    .map(result => {
      const lift = withUs.has(result.id) ? COUNTRY_LIFT : 1;
      return Object.assign({}, result, {score: result.score * lift});
    })
    .sort((a, b) => b.score - a.score);
}

export function searchKB(query: string, options?: {topK?: number}): KBDocument[] {
  const topK = options?.topK ?? defaultTopK();

  // Strip negation phrases from the search query so MiniSearch focuses on what the user DOES want
  const negatedTerms = extractNegatedTerms(query);
  const searchQuery = negatedTerms.length > 0 ? stripNegations(query) : query;

  const results = searchWords(searchQuery || query);

  let mapped: KBDocument[] = results.slice(0, topK * 2).map(result => {
    // Preserve the BM25 score on the metadata field so the safety layer
    // can compute a real confidence value instead of a static placeholder.
    const score = (result as unknown as {score?: number}).score;
    const metadata = {
      ...((result.metadata as Record<string, unknown> | undefined) ?? {}),
      ...(typeof score === 'number' ? {score} : {}),
    };
    return {
      id: result.id as string,
      category: result.category as KBCategory,
      title: result.title as string,
      content: result.content as string,
      keywords: getDocumentById(result.id as string)?.keywords ?? [],
      tags: result.tags as string[],
      metadata,
    };
  });

  mapped = applyNegationFilter(mapped, negatedTerms);
  mapped = applyCategoryBoost(mapped, query);

  const order = valueOrder(query);
  if (order) {
    const ranked = applyNegationFilter(rankCatalogue(searchQuery, order), negatedTerms);
    // The keyword score stays on the record for the confidence check.
    const score = (results[0] as unknown as {score?: number} | undefined)?.score;
    mapped =
      ranked.length > 0
        ? ranked.map(doc => ({...doc, metadata: {...doc.metadata, score}}))
        : sortByValue(mapped, order.getValue, order.direction);
  }

  return mapped.slice(0, topK);
}

/** True for "cheapest" or "fastest", which compare values, if a record has such a value. */
export function comparesValues(query: string): boolean {
  const order = valueOrder(query);
  return order !== null && getAllDocuments().some(doc => order.getValue(doc) !== null);
}

// How much an exact word match adds to the closeness in meaning. Measured on 150
// questions over three templates: 0.05 put the right record first most often.
const WORD_WEIGHT = 0.05;

/**
 * The records that are close enough in meaning, the best one first. Shared
 * words move a record up a little. An empty list means that none is close enough.
 */
export function rankByMeaning(
  query: string,
  meaning: Map<string, number>,
  options?: {topK?: number},
): KBDocument[] {
  const excluded = extractNegatedTerms(query);
  const words = new Map(
    searchWords(excluded.length > 0 ? stripNegations(query) || query : query).map(result => [
      result.id as string,
      result.score,
    ]),
  );
  const bestWords = Math.max(...words.values(), Number.EPSILON);
  const limit = config.knowledge.search?.model?.minScore ?? 0;
  const asked = normalizeKeyword(query);
  return applyNegationFilter(getAllDocuments(), excluded)
    .map(doc => {
      const closeness = meaning.get(doc.id) ?? 0;
      const wordScore = words.get(doc.id) ?? 0;
      // A question that equals the title or a keyword of a record always gets that record.
      const named = [doc.title, ...doc.keywords].some(name => normalizeKeyword(name) === asked);
      const total = (named ? 3 : 0) + closeness + (WORD_WEIGHT * wordScore) / bestWords;
      return {doc, closeness, wordScore, named, total};
    })
    .filter(({closeness, named}) => named || closeness >= limit)
    .sort((a, b) => b.total - a.total)
    .slice(0, options?.topK ?? defaultTopK())
    .map(({doc, closeness, wordScore}) => ({
      ...doc,
      metadata: {...doc.metadata, score: wordScore, closeness},
    }));
}

// Category intent detection — map query keywords to expected categories
const CATEGORY_SIGNALS: {keywords: string[]; category: KBCategory}[] = [
  {
    keywords: ['plan', 'plans', 'prepaid', 'postpaid', 'promo', 'pricing', 'surf', 'giga'],
    category: 'plan',
  },
  {keywords: ['store', 'branch', 'location', 'nearest', 'address'], category: 'store'},
  {keywords: ['roaming', 'abroad', 'travel', 'international'], category: 'roaming'},
  {
    keywords: ['troubleshoot', 'fix', 'not working', 'no signal', 'slow', 'restart'],
    category: 'troubleshooting',
  },
  {keywords: ['pay', 'payment', 'bill', 'gcash', 'bank'], category: 'payment'},
];

// Whole-word match, so "airplane" does not signal "plan".
function hasWord(text: string, word: string): boolean {
  return new RegExp(`\\b${word}\\b`).test(text);
}

// A record moves up for its category only if its words score at least half as well as the best.
// Without this, "how do I check my prepaid balance" gets a prepaid plan.
const BOOST_FROM = 0.5;

/**
 * Boost results whose category matches the detected query intent.
 * Moves matching-category results to the front without dropping others.
 */
function applyCategoryBoost(results: KBDocument[], query: string): KBDocument[] {
  const lower = query.toLowerCase();
  const score = (doc: KBDocument) => Number(doc.metadata?.score ?? 0);
  const best = Math.max(...results.map(score));
  for (const signal of CATEGORY_SIGNALS) {
    if (signal.keywords.some(kw => hasWord(lower, kw))) {
      const matching = results.filter(
        r => r.category === signal.category && score(r) >= BOOST_FROM * best,
      );
      if (matching.length > 0) {
        return [...matching, ...results.filter(r => !matching.includes(r))];
      }
    }
  }
  return results;
}

// Keyword-to-sort mapping for re-ranking
const PRICE_ASC_KEYWORDS = [
  'cheapest',
  'most affordable',
  'budget',
  'lowest price',
  'least expensive',
  'cheap',
];
const PRICE_DESC_KEYWORDS = ['most expensive', 'premium', 'highest price', 'top tier'];
const SPEED_DESC_KEYWORDS = ['fastest', 'highest speed', 'most speed', 'best speed'];

// Records without a value sort last in either direction.
function sortByValue(
  results: KBDocument[],
  getValue: (doc: KBDocument) => number | null,
  direction: 'asc' | 'desc',
): KBDocument[] {
  return [...results].sort((a, b) => {
    const valueA = getValue(a);
    const valueB = getValue(b);
    if (valueA === null && valueB === null) return 0;
    if (valueA === null) return 1;
    if (valueB === null) return -1;
    return direction === 'asc' ? valueA - valueB : valueB - valueA;
  });
}

interface ValueOrder {
  getValue: (doc: KBDocument) => number | null;
  direction: 'asc' | 'desc';
}

function valueOrder(query: string): ValueOrder | null {
  const lower = query.toLowerCase();
  const price = (doc: KBDocument) => getNumericMeta(doc, 'price');
  if (PRICE_ASC_KEYWORDS.some(kw => lower.includes(kw))) return {getValue: price, direction: 'asc'};
  if (PRICE_DESC_KEYWORDS.some(kw => lower.includes(kw))) {
    return {getValue: price, direction: 'desc'};
  }
  if (SPEED_DESC_KEYWORDS.some(kw => lower.includes(kw))) {
    return {getValue: parseSpeed, direction: 'desc'};
  }
  return null;
}

// Words that say how to sort, or that carry no topic.
const NOT_A_TOPIC = new Set(
  [...PRICE_ASC_KEYWORDS, ...PRICE_DESC_KEYWORDS, ...SPEED_DESC_KEYWORDS]
    .join(' ')
    .concat(
      ' a an and are can do does for give have i in is it me my of offer on one ones please show',
    )
    .concat(
      ' tell that the there to us want what whats which with you your best price prices about',
    )
    .split(' '),
);

function topicWords(text: string): string[] {
  return normalizeKeyword(text)
    .split(' ')
    .filter(word => word && !NOT_A_TOPIC.has(word))
    .map(word => (word.length > 3 ? word.replace(/s$/, '') : word));
}

// Every record with a value whose text has each topic word of the question.
function rankCatalogue(query: string, {getValue, direction}: ValueOrder): KBDocument[] {
  const wanted = topicWords(query);
  const fits = getAllDocuments().filter(doc => {
    if (getValue(doc) === null) return false;
    const words = new Set(
      topicWords([doc.category, doc.title, doc.content, ...doc.keywords, ...doc.tags].join(' ')),
    );
    return wanted.every(word => words.has(word));
  });
  return sortByValue(fits, getValue, direction);
}

function getNumericMeta(doc: KBDocument, field: string): number | null {
  const val = doc.metadata?.[field];
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = parseFloat(val);
    return isNaN(parsed) ? null : parsed;
  }
  return null;
}

function parseSpeed(doc: KBDocument): number | null {
  const speed = doc.metadata?.speed;
  if (typeof speed === 'number') return speed;
  if (typeof speed === 'string') {
    // "100 Mbps", "50Mbps" and "1 Gbps" all become a number of megabits.
    const match = speed.match(/(\d+(?:\.\d+)?)\s*(g)?/i);
    return match ? parseFloat(match[1]) * (match[2] ? 1000 : 1) : null;
  }
  return null;
}

export function getDocById(id: string): KBDocument | undefined {
  return getDocumentById(id);
}

function normalizeKeyword(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Rebuilt when the document list changes, for example after a knowledge sync.
let namedDocs: KBDocument[] | null = null;
let namedRecords = new Map<string, string[]>();

/** Each title and keyword, with the IDs of the records that have it. */
function recordNames(): Map<string, string[]> {
  const docs = getAllDocuments();
  if (docs !== namedDocs) {
    namedDocs = docs;
    namedRecords = new Map();
    for (const {id, title, keywords} of docs) {
      for (const name of [title, ...keywords].map(normalizeKeyword)) {
        namedRecords.set(name, [...(namedRecords.get(name) ?? []), id]);
      }
    }
  }
  return namedRecords;
}

/**
 * True when the whole query equals a title or a keyword of some record. The
 * follow-up detector treats every short question as a follow-up, so a keyword such
 * as "sino ka" or a title such as "About us" shows that it is a new topic.
 */
export function matchesKnowledgeKeyword(query: string): boolean {
  const normalized = normalizeKeyword(query);
  return normalized.length > 0 && recordNames().has(normalized);
}
