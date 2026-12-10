// Plain-language explanations for every signal, shown in tooltips, the "Why" table and the glossary.
// Keys are the `detector` ids from heuristics.js.

export const SIGNAL_INFO = {
  hook_phrase: {
    name: "Stock LinkedIn phrase",
    meaning: "A ready-made phrase that AI tools (and LinkedIn influencers) use to grab attention or ask for engagement.",
    example: "Here's the thing… / Let that sink in. / Agree?",
  },
  not_x_but_y: {
    name: "\"It's not X, it's Y\"",
    meaning: "Sets up a contrast to sound insightful: denies one thing, then states the \"real\" point. A very common AI pattern.",
    example: "It's not about the tools. It's about the people.",
  },
  tricolon: {
    name: "Three-word punchline",
    meaning: "Three short words or phrases in a row for rhythm and drama, usually as a sentence on their own.",
    example: "Curious. Humble. Relentless.",
  },
  rhetorical_hook: {
    name: "Question the writer answers themselves",
    meaning:
      "A short question asked only to build suspense before the answer, or to open the post. " +
      "Real questions to readers can match too, so check the context.",
    example: "We changed one thing. The result? Sales doubled.",
  },
  colon_reveal: {
    name: "Colon set-up",
    meaning: "A short line ending in a colon that announces a \"lesson\" or reveal coming next.",
    example: "The lesson is simple: …",
  },
  buzzword: {
    name: "Buzzword",
    meaning: "A word AI models use far more often than people do. One alone means little; many together add up.",
    example: "leverage, robust, seamless, delve, game-changing",
  },
  emoji_bullet: {
    name: "Emoji as a bullet point",
    meaning: "Lines that start with an emoji or arrow instead of a normal bullet: a typical AI formatting habit.",
    example: "✅ Ship fast  /  → Clean your data",
  },
  emoji_decor: {
    name: "Decorative emoji",
    meaning: "Several emoji used for decoration (only counted when there are 3 or more).",
    example: "🚀 … 💡 … 👇",
  },
  em_dash: {
    name: "Long dash (—)",
    meaning: "AI models overuse the long dash. Only counted when there are 2 or more; many people use it too.",
    example: "It's not the résumé — it's the mindset.",
  },
  hashtag: {
    name: "Many hashtags",
    meaning: "A block of hashtags at the end (only counted when there are 3 or more).",
    example: "#leadership #growth #hiring",
  },
  broetry: {
    name: "One-line paragraphs",
    meaning:
      "Most paragraphs are a single short line, so the post reads like a poem (\"broetry\"). " +
      "Only the first line is highlighted, but it scores the whole post's layout.",
    example: "I got rejected 47 times.\n\n47.\n\nHere's what I learned.",
  },
};

export const STAT_INFO = [
  {
    name: "Sentence-length variation",
    meaning:
      "People mix short and long sentences; AI text is often more even. Low variation counts as more AI-like. " +
      "Needs at least 5 normal-length sentences.",
  },
  {
    name: "Binoculars model check",
    meaning:
      "Two related small language models (SmolLM2, a base and a chat version) read the text in your browser. " +
      "Binoculars compares how predictable the text is " +
      "to one model with how predictable it is to the other. Text written by chat models is predictable in " +
      "their particular way, so it gets a low score. The AI-like and human-like range is shown next to the " +
      "score. It only measures; it doesn't judge the post.",
  },
];

export function explain(detector) {
  return SIGNAL_INFO[detector]?.meaning ?? "";
}

// Short "how it works / how long it takes" guide shown for the selected model-check option.
export const MODE_GUIDE = {
  off: {
    how:
      "Only the pattern checks and sentence-length variation, run by plain code in your browser. " +
      "No model and no download; the text never leaves your device.",
    time: "Instant.",
  },
  browser: {
    how:
      "Adds the Binoculars check with two small open models (SmolLM2-135M) that run on your own computer. " +
      "They are downloaded once from Hugging Face and cached by your browser. The text never leaves your device.",
    time:
      "First time: a ~275 MB download, usually 1–3 minutes depending on your connection. " +
      "After that: about 1–2 seconds per post. Heavy for phones.",
  },
};

export const JUDGE_GUIDE = {
  how:
    "Sends the post to a large AI model (Llama 3.3 70B) on Cloudflare Workers AI, which gives its opinion and " +
    "quotes the parts that influenced it. It's a separate opinion and doesn't change the score above. In our tests " +
    "it recognised typical AI-style posts well, but rated carefully written AI posts as human, so treat it as a " +
    "second opinion. " +
    "For this check only, the text goes to Cloudflare; it isn't stored.",
  time:
    "Usually 3–7 seconds. Free for roughly 140 checks a day across the whole site, at most 5 a minute per visitor.",
};
