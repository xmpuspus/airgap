// A model has no clock. A record only knows the date it was checked. The
// device clock is the one honest source for "what time is it", so the
// orchestrator answers that question here, before retrieval and before any model.

// Each pattern covers the whole question, because "what time do you open" is for the records.
const NOW = '(?: (?:it|is it|is it now|now|today|is today|is it today|right now))?';
const CLOCK_PATTERNS = [
  `(?:what|which)(?:'s| is)?(?: the)?(?: current)? (?:time|date|day)(?: and (?:time|date))?${NOW}`,
  "what(?:'s| is) today's date",
  `(?:the )?(?:time|date)(?: and (?:time|date))?${NOW}`,
  "(?:anong|ano ang|ano'ng) (?:oras|petsa|araw)(?: na)?(?: ba)?(?: ngayon)?",
].map(pattern => new RegExp(`^${pattern}$`, 'i'));

export function isClockQuestion(text: string): boolean {
  const question = text
    .replace(/’/g, "'")
    .replace(/[?.!]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return CLOCK_PATTERNS.some(pattern => pattern.test(question));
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
