export interface WelcomeQuote {
  id: string;
  /** Exact wording, as published in the cited source. */
  text: string;
  author: string;
  role: string;
  /** Where the words were first published (only when verified). */
  source?: string;
  image: string;
  /** Photo credit line shown on the portrait. */
  credit: string;
}

/**
 * Every quote below was checked against its published source (book, letter or newspaper
 * text written by the person themselves). Do NOT add a quote unless its attribution is
 * documented in the person's own writing — many famous "quotes" are misattributed.
 */
export const WELCOME_QUOTES: readonly WelcomeQuote[] = [
  {
    id: "bogle-haystack",
    text: "Don't look for the needle in the haystack. Just buy the haystack!",
    author: "John C. Bogle",
    role: "Founder of Vanguard · 1929–2019",
    source: "The Little Book of Common Sense Investing (2007)",
    image: "/quotes/bogle.jpg",
    credit: "Photo: Bill Cramer · Wikimedia Commons · CC BY-SA 4.0 · cropped",
  },
];

/** Picks a random quote, never the same one as `lastId` (when there is a choice). */
export function pickQuote(lastId: string | null, rand: () => number = Math.random): WelcomeQuote {
  const pool = WELCOME_QUOTES.filter((q) => q.id !== lastId);
  return pool[Math.floor(rand() * pool.length)] ?? WELCOME_QUOTES[0];
}
