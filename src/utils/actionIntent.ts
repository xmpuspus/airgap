// A keyword says which action a message mentions. These rules say if the person
// asks for that action, asks about it, or says not to do it.

// "I'm not online, create a ticket" is a request. The "not" belongs to the
// first clause, so each clause gets its own check.
const CLAUSE_BREAK = /[,.;:!?\n]+|\s(?:but|pero)\s/;

const NEGATION_BEFORE =
  /\b(?:do not|don't|dont|not|never|no need to|without|instead of|huwag|wag|ayaw|ayoko)\b(?:\s+\S+){0,4}\s*$/;

// A question about the procedure. It blocks a read-only lookup too, because
// "how do I check my balance" wants steps and not the balance.
const PROCEDURE =
  /\b(?:how (?:do|can|should|would|to|does|long)|where (?:do|can|to)|when (?:do|can|will|does)|which|why|steps? (?:to|for)|way to|tell me how|what happens|what causes|do i (?:need|have) to|should i|can (?:a|an|the)|paano|pano|bakit|saan)\b/;

// A message that opens as a question asks about an action. "Will you call me
// back" is a request, so "will you" is not in the list.
const OPENS_AS_QUESTION =
  /^\s*(?:what|who|is|are|was|were|does|did|will(?! you)|ano|sino|kailan|magkano)\b/;

const ABOUT_THE_RULES =
  /\b(?:fees?|costs?|process|procedure|requirements?|documents?|rules?|polic(?:y|ies)|reporting|explain|meaning)\b/;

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

/** An action counts as a change unless its template marks it as read-only. */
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
      const before = clause.slice(0, clause.indexOf(needle));
      if (NEGATION_BEFORE.test(before)) return false;
      // The keyword can hold a rule word itself, as in "change my policy".
      const rest = clause.replace(needle, ' ');
      if (PROCEDURE.test(rest)) return false;
      if (!isChange) return true;
      return !OPENS_AS_QUESTION.test(rest) && !ABOUT_THE_RULES.test(rest);
    });
}

const YES =
  /^(?:yes|yep|yeah|ok|okay|sure|confirm|send it|go ahead|yes,? (?:please|send it)|oo|opo|sige|oo,? ipadala mo)$/;
const NO =
  /^(?:no|nope|cancel|stop|never ?mind|no,? (?:thanks|thank you|do not send it)|hindi|huwag|wag)$/;

function reply(text: string): string {
  return plain(text)
    .replace(/[.!]+$/, '')
    .trim();
}

export function isYes(text: string): boolean {
  return YES.test(reply(text));
}

export function isNo(text: string): boolean {
  return NO.test(reply(text));
}
