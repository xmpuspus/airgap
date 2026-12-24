// Words that say nothing about the topic of a question. With them, the search finds
// a record about an "item" for "I forgot my password", because of the "I".
const SMALL_WORDS = new Set(
  (
    'a an the this that these those here there ' +
    'i me my mine we us our you your yours he him his she her it its they them their ' +
    'am is are was were be been being do does did have has had can could will would shall should ' +
    'may might must to of in on at by for from with as into about and or but if so than too very ' +
    'just also what which who whom whose when where why how please tell give ' +
    'ang ng sa na ba po mga'
  ).split(' '),
);

// "us" is the company or the people, as in "help us" and "send it to us". It is a country only
// at the start of a question, or next to a word about a place or a journey.
const BEFORE_A_COUNTRY =
  /(?:^|\b(?:the|in|roaming|(?:roaming|travel\w*|ship\w*|fly\w*|flights?|trip|calls?|going) (?:to|for)))\s*$/i;
const AFTER_A_COUNTRY = /^\s+(?:roaming|visa|dollars?|numbers?|travel|trip|shipping|sim)\b/i;
const NEAR = 24;

/** Writes the country in "roaming in us" as "US", so that it differs from "help us". */
export const markCountry = (text: string) =>
  text.replace(/\bus\b/gi, (us, at: number) => {
    const isCountry =
      us === 'US' ||
      BEFORE_A_COUNTRY.test(text.slice(Math.max(0, at - NEAR), at)) ||
      AFTER_A_COUNTRY.test(text.slice(at + us.length, at + NEAR));
    return isCountry ? 'US' : 'us';
  });

export const isSmallWord = (word: string) => word !== 'US' && SMALL_WORDS.has(word.toLowerCase());
