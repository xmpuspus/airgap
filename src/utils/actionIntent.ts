// A keyword says which action a message mentions. These rules say if the person
// asks for that action, asks about it, or says not to do it.

// "I'm not online, create a ticket" is a request. The "not" belongs to the
// first clause, so each clause gets its own check.
const CLAUSE_BREAK = /[,.;:!?\n]+|\s(?:but|pero)\s/;

// "The internet is not working create a ticket" describes a fault, so a "not"
// after "is" or "are" does not count.
const NEGATION_BEFORE =
  /\b(?:do not|don't|dont|(?<!\b(?:is|are|was|were)\s+)not|never|no need to|without|instead of|huwag|wag|ayaw|ayoko)\b(?:\s+\S+){0,4}\s*$/;

// "I never got a reply please call me back" has its request after "please".
// "Do not please call me back" does not: there the "not" is next to it.
const REQUEST_START =
  /(?<!\b(?:not|don't|dont|never|huwag|wag)\s+)\b(?:please|pls|kindly|can you|could you)\b/;

// A question about the procedure. It blocks a read-only lookup too, because
// "how do I check my balance" wants steps and not the balance.
const PROCEDURE =
  /\b(?:how (?:do|can|should|would|to|does|long)|where (?:do|can|to)|when (?:do|can|will|does)|which|why|steps? (?:to|for)|way to|tell me how|what happens|what causes|do i (?:need|have) to|should i|can (?:a|an|the)|paano|pano|bakit|saan)\b/;

const HOW_TO = /\b(?:how (?:do|does|can|should|to)|steps? (?:to|for)|paano|pano)\b/;

// A message that opens as a question asks about an action. "Will you call me
// back" is a request, so "will you" is not in the list.
const OPENS_AS_QUESTION =
  /^\s*(?:what|who|is|are|was|were|does|did|will(?! you)|ano|sino|kailan|magkano)\b/;

const ABOUT_THE_RULES =
  /\b(?:fees?|costs?|process|procedure|requirements?|documents?|rules?|polic(?:y|ies)|reporting|explain|meaning)\b/;

// "Change my plan requirements" and "file a complaint how" ask about the
// action. Later words, as in "file a complaint about hidden fees", describe it.
const QUESTION_AFTER =
  /^\s*(?:how|paano|pano|fees?|costs?|process|procedure|requirements?|documents?|rules?|polic(?:y|ies))\b/;

function escapeForRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function plain(text: string): string {
  return text.toLowerCase().replace(/[‘’]/g, "'");
}

/** Whole-word match, so "bill" does not match "billion". */
export function mentionsKeyword(query: string, keyword: string): boolean {
  const needle = plain(keyword).trim();
  if (!needle) return false;
  return new RegExp(`(^|\\W)${escapeForRegExp(needle)}(\\W|$)`).test(plain(query));
}

/** An action or a tool counts as a change unless its template marks it as read-only. */
export function changesSomething(action?: {stateChanging?: boolean}): boolean {
  return action?.stateChanging !== false;
}

/**
 * True when the message asks for the action behind the keyword. A lookup that
 * only reads can start from a question such as "what is my balance". An action
 * that changes something cannot.
 */
export function asksForAction(query: string, keyword: string, isChange: boolean): boolean {
  if (!mentionsKeyword(query, keyword)) return false;
  const needle = plain(keyword).trim();
  return plain(query)
    .split(CLAUSE_BREAK)
    .filter(clause => mentionsKeyword(clause, needle))
    .some(clause => {
      // The keyword can hold a rule word itself, as in "change my policy", so
      // the rules read only the words around it.
      const at = clause.indexOf(needle);
      const before = clause.slice(0, at);
      const after = clause.slice(at + needle.length);
      if (NEGATION_BEFORE.test(before.split(REQUEST_START).pop() ?? '')) return false;
      if (PROCEDURE.test(before) || QUESTION_AFTER.test(after)) return false;
      // A lookup goes out at once, so "and tell me how to check it" stops it.
      if (!isChange) return !HOW_TO.test(after);
      return !OPENS_AS_QUESTION.test(before) && !ABOUT_THE_RULES.test(before);
    });
}

// A reply counts only when each part of it says yes, or each part says no.
// "Yes but change it to 1499" and "ok?" are neither, so the app sends nothing.
const POLITE = '(?:please|po|na|nga|now|and|thanks|thank you)';
const YES_PART =
  '(?:yes|y|yep|yeah|yup|ok|okay|sure|confirm|proceed|go ahead|do it|send it|send|submit it|oo|opo|sige|ipadala mo)';
const NO_PART =
  "(?:no|n|nope|cancel|cancel it|stop|never ?mind|(?:do not|don't|dont)(?: send(?: it)?| do it)?|not now|hindi|huwag|wag)";
const only = (part: string) => new RegExp(`^(?:${POLITE} )*${part}(?: (?:${part}|${POLITE}))*$`);
const YES = only(YES_PART);
const NO = only(NO_PART);

function reply(text: string): string {
  return plain(text)
    .replace(/[.,!\s]+/g, ' ')
    .trim();
}

export function isYes(text: string): boolean {
  return YES.test(reply(text));
}

export function isNo(text: string): boolean {
  return NO.test(reply(text));
}
