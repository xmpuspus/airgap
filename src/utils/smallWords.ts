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

/** Writes the country in "roaming in the us" as "US", so that it differs from "help us". */
export const markCountry = (text: string) => text.replace(/\bthe us\b/gi, 'the US');

export const isSmallWord = (word: string) => word !== 'US' && SMALL_WORDS.has(word.toLowerCase());
