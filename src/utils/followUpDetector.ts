import type {KBDocument} from '../types/knowledge';
import type {ConversationTurn} from './promptBuilder';
import {isSmallWord, markCountry} from './smallWords';

// Topic keywords that signal a new standalone query even when short.
// If a 1-3 word query contains one of these, it's a new topic, not a follow-up.
const TOPIC_KEYWORDS = new Set([
  // Products / services
  'apn',
  'sim',
  'esim',
  'fiber',
  'roaming',
  'store',
  'plan',
  'plans',
  'gcash',
  'wifi',
  'promo',
  'promos',
  'postpaid',
  'prepaid',
  'load',
  'data',
  'hotspot',
  'volte',
  '5g',
  '4g',
  'lte',
  'broadband',
  // Actions / categories
  'billing',
  'payment',
  'balance',
  'topup',
  'top-up',
  'porting',
  'troubleshoot',
  'troubleshooting',
  'signal',
  'outage',
  // Locations
  'bgc',
  'cebu',
  'davao',
  'makati',
  'baguio',
  'iloilo',
]);

// Patterns that indicate a follow-up to the previous topic
const FOLLOW_UP_PATTERNS = [
  // Direct references
  /^(tell me more|more info|more details|explain more|elaborate)/i,
  /^(what about|how about|and what about)/i,
  /^(what else|anything else|is there more)/i,

  // Pronouns referring to previous topic
  /\b(how much is it|how much does it cost|what does it cost)\b/i,
  /\b(is it available|can i get it|how do i get it)\b/i,
  /\b(what are the details|give me details)\b/i,

  // Ordinal references
  /\b(the first one|the second one|the third one|the last one|the cheapest one|the best one)\b/i,
  /\b(that one|this one|the one you mentioned|the one above)\b/i,

  // Comparison follow-ups
  /\b(compared to|versus|vs|or the other one|which is better)\b/i,
  /\b(any alternatives|other options|something else|another plan)\b/i,

  // Clarification
  /^(what do you mean|i don't understand|can you clarify)/i,
  /^(huh|what)\b/i,
  /^(sorry|wait|actually|but)\b/i,

  // Yes/no responses (following a question from the bot)
  /^(yes|yeah|yep|sure|ok|okay|no|nope|nah|not really)$/i,

  // Short queries that likely reference previous context
  /^(how much|what price|how long|when|where|which)\?*$/i,
];

// The start of a follow-up, which says nothing about its topic.
const START = /^(?:(?:and|so|ok|okay|sorry|wait|actually|but|what about|how about)\b[\s,]*)+/i;
// "is it online?", "can I do it online?" and "does it expire?"
const ABOUT_IT =
  /^(?:is|are|does|do|can|will)(?: (?:i|we|you))?(?: do)? (?:it|that|they|them) [\p{L}-]+[\s?!.]*$/iu;
const LAST_TOPIC = new Set(['it', 'its', 'they', 'them']);
const THIS = new Set(['this', 'that', 'these', 'those']);
// Words that ask something about a topic but do not start one, as in "is there a cheaper one?".
const WORDS_ABOUT_A_TOPIC = new Set(
  (
    'price cost fee rate requirement step detail info information duration deadline option ' +
    'alternative cheap cheaper cheapest fast faster fastest good better best big bigger small ' +
    'smaller first second third last one monthly total exact exactly many much long often far soon late ' +
    'early free available include included need needed required qualify eligible apply work happen ' +
    'both either any other else more again mean understand clarify explain elaborate really sure ' +
    'yes yeah yep ok okay no nope nah not huh next anything something mentioned above get got ' +
    'take time limit whats hows dont cant wont isnt arent doesnt didnt'
  ).split(' '),
);
// "are there any monthly fees?" has a topic, and "is there a fee?" asks about the last one.
const NAMES_A_FEE = /\b(?:monthly|yearly|annual|late|early) (?:fee|rate|price|cost|charge)s?\b/i;
// "is there a cheaper one?" is about the last topic and not about the record on the screen.
const ASKS_FOR_ANOTHER =
  /\b(?:more|else|other|another|next|alternatives?|options?|cheap\w*|fast\w*|better|best|big\w*|small\w*|first|second|third|last|versus|vs)\b/i;

const stem = (word: string) => word.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '');
const isAboutATopic = (word: string) =>
  WORDS_ABOUT_A_TOPIC.has(word.toLowerCase()) || WORDS_ABOUT_A_TOPIC.has(stem(word));

const SHORT_FORMS = new Set(['s', 're', 've', 'll', 'd', 'm']);

/** "don't" says nothing about a topic, and "what's" is the word "what". */
function withoutShortForm(token: string): string[] {
  const parts = token.split(/['’]/).filter(Boolean);
  const end = parts.length === 2 ? parts[1].toLowerCase() : '';
  if (end === 't') return [];
  return SHORT_FORMS.has(end) ? [parts[0]] : parts;
}

const bigWords = (text: string) =>
  markCountry(text)
    .split(/[^\p{L}\p{N}'’]+/u)
    .flatMap(withoutShortForm)
    .filter(word => !isSmallWord(word));

const topicWords = (text: string) =>
  bigWords(text)
    .filter(word => !isAboutATopic(word))
    .map(stem);

/** True if the question speaks of the last topic, as "it" does. In "this store", "this" does not. */
function pointsBack(text: string): boolean {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.some((word, i) => {
    const next = words[i + 1];
    const isAlone =
      next === undefined || SHORT_FORMS.has(next) || isSmallWord(next) || isAboutATopic(next);
    return LAST_TOPIC.has(word) || (THIS.has(word) && isAlone);
  });
}

/** True for "how do I apply?" if a record has the title "How to apply". It is then the topic. */
export function asksForTitle(query: string, records: KBDocument[]): boolean {
  if (pointsBack(query)) return false;
  const asked = new Set(bigWords(query).map(stem));
  return records.some(({title}) => {
    const words = bigWords(title).map(stem);
    return words.length > 0 && words.every(word => asked.has(word));
  });
}

interface FollowUpRecords {
  /** What the search finds for the question together with the last topic. */
  withTopic: KBDocument[];
  /** What the last answer showed. */
  shown?: KBDocument[];
  /** Searches for the question alone. */
  findAlone: () => Promise<KBDocument[]>;
}

/**
 * The records that a follow-up may show. "gift cards" after a question about refunds only
 * looks like a follow-up, so a record must have one of its words. "Is it free?" has no topic
 * of its own, so it is about the records that the last answer showed.
 */
export async function recordsForFollowUp(
  query: string,
  {withTopic, shown = [], findAlone}: FollowUpRecords,
): Promise<KBDocument[]> {
  const [start = ''] = START.exec(query.trim()) ?? [];
  const asked = query.trim().slice(start.length);
  const words = topicWords(asked);
  const onScreen = shown.length > 0 ? shown : withTopic;
  if (words.length === 0) {
    const another = ASKS_FOR_ANOTHER.test(asked) && withTopic.length > 0;
    const records = another ? withTopic : onScreen;
    return records.length > 0 ? records : findAlone();
  }
  const fits = ({title, content, keywords}: KBDocument) => {
    const text = topicWords([title, content, ...keywords].join(' '));
    return words.some(word => text.includes(word));
  };
  // In "is it online?", "it" is the last topic. In "what about gift cards, do they expire?",
  // "they" is the new one.
  const stays = onScreen.length > 0 && pointsBack(asked) && !/about/i.test(start);
  if (stays && ABOUT_IT.test(asked)) return onScreen;
  // After a delivery question, "what if it is damaged?" is for a record with the title "Damaged
  // items". One word in the text of another record is too little.
  const needsName = stays && words.length === 1;
  const replaces = (record: KBDocument) => fits(needsName ? {...record, content: ''} : record);
  const fitting = withTopic.filter(replaces);
  if (fitting.length > 0) return fitting;
  const alone = await findAlone();
  if (!stays) return alone;
  const better = alone.filter(replaces);
  return better.length > 0 ? better : onScreen;
}

/**
 * Detect if the current query is a follow-up to the previous conversation.
 */
export function isFollowUp(currentQuery: string, history: ConversationTurn[]): boolean {
  if (!history || history.length === 0) return false;

  const trimmed = currentQuery.trim();

  // Very short queries (1-3 words) are likely follow-ups if there's history
  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount <= 3 && history.length >= 2) {
    // Unless it's a clear standalone greeting or topic
    if (/^(hi|hello|hey|good morning|good afternoon|bye|goodbye|thanks|thank you)\b/i.test(trimmed))
      return false;

    // If any word matches a known topic keyword, treat as a new topic
    const queryWords = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .split(/\s+/);
    if (queryWords.some(w => TOPIC_KEYWORDS.has(w))) return false;

    return true;
  }

  // "what about monthly fees?" has a topic, and "what is the monthly fee?" asks about the last one.
  const namesAFee = NAMES_A_FEE.test(trimmed) && !pointsBack(trimmed);
  if (namesAFee && /^(?:and )?(?:what|how) about\b/i.test(trimmed)) return false;

  // Check follow-up patterns
  for (const pattern of FOLLOW_UP_PATTERNS) {
    if (pattern.test(trimmed)) return true;
  }

  if (ABOUT_IT.test(trimmed)) return true;

  // "how do I apply?" has no topic of its own.
  const words = bigWords(trimmed);
  return words.length > 0 && !namesAFee && words.every(isAboutATopic);
}

/**
 * Extract product names and PHP amounts from bot response text.
 * Captures things like "Plan 999", "MegaSurf 299", "PHP 599", "PHP 99/month".
 */
function extractBotEntities(botText: string): string[] {
  const entities: string[] = [];

  // Product names: "Plan 999", "MegaSurf 299", "Super Surf 99", "Fiber 100Mbps"
  const productPattern = /\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)*\s+\d+(?:\s*Mbps)?)\b/g;
  let match;
  while ((match = productPattern.exec(botText)) !== null) {
    entities.push(match[1].toLowerCase());
  }

  // PHP amounts: "PHP 299", "PHP 99"
  const pricePattern = /PHP\s*(\d[\d,]*)/gi;
  while ((match = pricePattern.exec(botText)) !== null) {
    entities.push(`php ${match[1].replace(/,/g, '')}`);
  }

  return entities;
}

/**
 * Expand a follow-up query by incorporating context from the previous exchange.
 * This helps MiniSearch find relevant results even when the user's query
 * is vague like "how much is it?" or "tell me more".
 *
 * Strategy: extract key nouns/topics from the last user query,
 * plus product names and prices from the last bot response,
 * and prepend them to the current query for search.
 */
export function expandQuery(currentQuery: string, history: ConversationTurn[]): string {
  if (history.length < 2) return currentQuery;

  // Find the last user query (most important for topic)
  const lastUserTurn = [...history].reverse().find(t => t.role === 'user');

  if (!lastUserTurn) return currentQuery;

  // Primarily use the previous USER query for topic context
  const previousContext = lastUserTurn.text;

  // Extract significant words (skip common words)
  const stopWords = new Set([
    'the',
    'a',
    'an',
    'is',
    'are',
    'was',
    'were',
    'be',
    'been',
    'being',
    'have',
    'has',
    'had',
    'do',
    'does',
    'did',
    'will',
    'would',
    'could',
    'should',
    'may',
    'might',
    'can',
    'shall',
    'to',
    'of',
    'in',
    'for',
    'on',
    'with',
    'at',
    'by',
    'from',
    'as',
    'into',
    'through',
    'during',
    'before',
    'after',
    'above',
    'below',
    'between',
    'and',
    'but',
    'or',
    'not',
    'no',
    'nor',
    'so',
    'yet',
    'both',
    'each',
    'all',
    'any',
    'few',
    'more',
    'most',
    'other',
    'some',
    'such',
    'than',
    'too',
    'very',
    'just',
    'also',
    'about',
    'up',
    'out',
    'off',
    'over',
    'under',
    'again',
    'further',
    'then',
    'once',
    'here',
    'there',
    'when',
    'where',
    'why',
    'how',
    'what',
    'which',
    'who',
    'whom',
    'this',
    'that',
    'these',
    'those',
    'i',
    'me',
    'my',
    'mine',
    'we',
    'our',
    'you',
    'your',
    'he',
    'him',
    'his',
    'she',
    'her',
    'it',
    'its',
    'they',
    'them',
    'their',
    'if',
    'only',
    'based',
    'information',
    'reference',
    'according',
    'provided',
    'answer',
    'question',
    'help',
    'please',
    'thanks',
    'thank',
  ]);

  const words = previousContext
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 3 && !stopWords.has(w));

  // Count frequency, take top 5 most relevant words
  const freq: Record<string, number> = {};
  for (const w of words) {
    freq[w] = (freq[w] || 0) + 1;
  }

  const topKeywords = Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([w]) => w);

  // For ordinal/reference follow-ups, also extract entities from the bot response
  const isOrdinalRef =
    /\b(the (cheapest|first|second|third|last|best|most|fastest) one)\b/i.test(currentQuery) ||
    /\b(that one|this one|the one)\b/i.test(currentQuery);

  if (isOrdinalRef) {
    const lastBotTurn = [...history].reverse().find(t => t.role === 'bot');
    if (lastBotTurn) {
      const botEntities = extractBotEntities(lastBotTurn.text);
      // Add bot entities (deduplicated) to provide product context
      for (const entity of botEntities.slice(0, 3)) {
        if (!topKeywords.includes(entity)) {
          topKeywords.push(entity);
        }
      }
    }
  }

  // Prepend topic keywords to the current query for search
  return `${topKeywords.join(' ')} ${currentQuery}`;
}
