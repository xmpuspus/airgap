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

// After these words, "us" is the company or the people, as in "help us".
const NOT_A_COUNTRY =
  /\b(?:about|with|of|for|by|let|help|helps|tell|give|gives|show|send|contact|call|calls|email|text|message|reach|visit|join|follow|ask|meet|find|charge|between|like|than|remind|notify|update)\s+$/i;
const LONGEST_BEFORE = 12;

/** Writes the country in "roaming in us" as "US", so that it differs from "help us". */
export const markCountry = (text: string) =>
  text.replace(/\bus\b/gi, (us, at: number) => {
    const before = text.slice(Math.max(0, at - LONGEST_BEFORE), at);
    return us !== 'US' && NOT_A_COUNTRY.test(before) ? 'us' : 'US';
  });

export const isSmallWord = (word: string) => word !== 'US' && SMALL_WORDS.has(word.toLowerCase());
