// A model has no clock. A record only knows the date it was checked. The
// device clock is the one honest source for "what time is it", so the
// orchestrator answers that question here, before retrieval and before any model.

// The polite words around a question, such as "hi" and "please".
const BEFORE =
  /^(?:(?:hi|hey|hello|ok|please|sorry|(?:can|could) you (?:please )?tell me|do you know|tell me) )+/;
const AFTER =
  /(?: (?:please|exactly|now|right now|today|currently|at the moment|on (?:my|this) (?:i?phone|ipad|tablet|device)|na|ba|po|ngayon))+$/;
// After an answer with opening hours, this asks about the hours.
const ABOUT_THE_TOPIC = /^(?:what|which) (?:time|date|day) exactly$/;
// Each pattern covers the whole question, because "what time do you open" is for the records.
const CLOCK_PATTERNS = [
  /^(?:what|which)(?:'?s| is)?(?: the)?(?: current| exact)? (?:time|date|day)(?: and (?:time|date))?(?: of the (?:week|month))?(?: is it| it is| is| it)?$/,
  /^what(?:'?s| is) today'?s date$/,
  /^(?:the )?(?:current )?(?:date and time|time and date)$/,
  /^(?:anong|ano ang|ano'ng) (?:oras|petsa|araw)$/,
];
// "time now" and "tell me the date". The word alone can belong to the topic before it.
const CLOCK_WORDS = /^(?:the )?(?:current )?(?:time|date)(?: and (?:time|date))?$/;
const LONGEST = 100;

export function isClockQuestion(text: string): boolean {
  if (text.length > LONGEST) return false;
  const asked = text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[?.!,\s]+/g, ' ')
    .trim();
  if (ABOUT_THE_TOPIC.test(asked)) return false;
  const question = asked.replace(BEFORE, '').replace(AFTER, '');
  return (
    CLOCK_PATTERNS.some(pattern => pattern.test(question)) ||
    (question !== asked && CLOCK_WORDS.test(question))
  );
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
}

export function formatDeviceClock(
  now: Date = new Date(),
  language = 'en',
  timeZone: string = deviceTimeZone(),
): string {
  const formatter = new Intl.DateTimeFormat(language, {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone,
  });
  return `${formatter.format(now)} (${timeZone})`;
}
