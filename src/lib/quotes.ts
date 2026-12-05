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
    id: "buffett-fearful",
    text: "Be fearful when others are greedy, and be greedy when others are fearful.",
    author: "Warren Buffett",
    role: "Investor · Berkshire Hathaway",
    source: "“Buy American. I Am.” — The New York Times, 16 October 2008",
    image: "/quotes/buffett.jpg",
    credit: "Photo: USA International Trade Administration · Public domain",
  },
  {
    id: "buffett-wonderful",
    text: "It's far better to buy a wonderful company at a fair price than a fair company at a wonderful price.",
    author: "Warren Buffett",
    role: "Investor · Berkshire Hathaway",
    source: "Berkshire Hathaway shareholder letter, 1989",
    image: "/quotes/buffett.jpg",
    credit: "Photo: USA International Trade Administration · Public domain",
  },
  {
    id: "graham-enemy",
    text: "The investor's chief problem—and even his worst enemy—is likely to be himself.",
    author: "Benjamin Graham",
    role: "Investor & author · 1894–1976",
    source: "The Intelligent Investor",
    image: "/quotes/graham.jpg",
    credit: "Photo: Wikimedia Commons · Public domain",
  },
  {
    id: "keynes-old-ideas",
    text: "The difficulty lies, not in the new ideas, but in escaping from the old ones, which ramify, for those brought up as most of us have been, into every corner of our minds.",
    author: "John Maynard Keynes",
    role: "Economist · 1883–1946",
    source: "The General Theory of Employment, Interest and Money (1936), Preface",
    image: "/quotes/keynes.jpg",
    credit: "Photo: Wikimedia Commons · Public domain",
  },
  {
    id: "smith-butcher",
    text: "It is not from the benevolence of the butcher, the brewer, or the baker, that we expect our dinner, but from their regard to their own interest.",
    author: "Adam Smith",
    role: "Economist & philosopher · 1723–1790",
    source: "The Wealth of Nations (1776), Book I, Chapter II",
    image: "/quotes/smith.jpg",
    credit: "Portrait (Muir) · Wikimedia Commons · Public domain",
  },
  {
    id: "schumpeter-creative-destruction",
    text: "This process of Creative Destruction is the essential fact about capitalism.",
    author: "Joseph Schumpeter",
    role: "Economist · 1883–1950",
    source: "Capitalism, Socialism and Democracy (1942)",
    image: "/quotes/schumpeter.jpg",
    credit: "Photo: Wikimedia Commons · Public domain",
  },
  {
    id: "bogle-haystack",
    text: "Don't look for the needle in the haystack. Just buy the haystack!",
    author: "John C. Bogle",
    role: "Founder of Vanguard · 1929–2019",
    source: "The Little Book of Common Sense Investing (2007)",
    image: "/quotes/bogle.jpg",
    credit: "Photo: Bill Cramer · Wikimedia Commons · CC BY-SA 4.0 · cropped",
  },
  {
    id: "dalio-pain",
    text: "Pain + Reflection = Progress.",
    author: "Ray Dalio",
    role: "Founder · Bridgewater Associates",
    source: "Principles (2017)",
    image: "/quotes/dalio.jpg",
    credit: "Photo: Hedge Funds · Wikimedia Commons · CC BY 3.0 · cropped",
  },
  {
    id: "hayek-curious-task",
    text: "The curious task of economics is to demonstrate to men how little they really know about what they imagine they can design.",
    author: "Friedrich A. Hayek",
    role: "Economist · Nobel laureate · 1899–1992",
    source: "The Fatal Conceit (1988)",
    image: "/quotes/hayek.jpg",
    credit: "Photo: Wikimedia Commons · CC BY-SA 3.0 · cropped",
  },
  {
    id: "friedman-inflation",
    text: "Inflation is always and everywhere a monetary phenomenon.",
    author: "Milton Friedman",
    role: "Economist · Nobel laureate · 1912–2006",
    image: "/quotes/friedman.jpg",
    credit: "Photo: Wikimedia Commons · CC0",
  },
];

/** Picks a random quote, never the same one as `lastId` (when there is a choice). */
export function pickQuote(lastId: string | null, rand: () => number = Math.random): WelcomeQuote {
  const pool = WELCOME_QUOTES.filter((q) => q.id !== lastId);
  return pool[Math.floor(rand() * pool.length)] ?? WELCOME_QUOTES[0];
}
