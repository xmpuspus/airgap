// Words that say nothing about the topic of a question. With them, the search finds
// a record about an "item" for "I forgot my password", because of the "I".
// "us" is not here, because "roaming in the US" needs it.
export const SMALL_WORDS = new Set(
  (
    'a an the this that these those here there ' +
    'i me my mine we our you your yours he him his she her it its they them their ' +
    'am is are was were be been being do does did have has had can could will would shall should ' +
    'may might must to of in on at by for from with as into about and or but if so than too very ' +
    'just also what which who whom whose when where why how please tell give ' +
    'ang ng sa na ba po mga'
  ).split(' '),
);
