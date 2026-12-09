// Statistical signal: burstiness (sentence-length variation).

const SENT_SPLIT = /(?<=[.!?])\s+|\n+/u;
const WORD = /[\p{L}\p{N}_'\u2019-]+/gu;

export const MIN_PROSE_WORDS = 4;
export const MIN_PROSE_SENTENCES = 5;

export const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const pstdev = (xs) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export const countWords = (text) => (text.match(WORD) || []).length;

export function splitSentences(text) {
  return text.split(SENT_SPLIT).map((s) => (s || "").trim()).filter((s) => countWords(s) > 0);
}

/**
 * Coefficient of variation of prose-sentence length. Humans vary more; LLMs are uniform.
 *
 * One- to three-word fragments ("Curious. Humble.") are excluded: on LinkedIn they are an AI
 * stylistic tic that inflates variance, and the heuristic layer already scores them.
 */
export function burstiness(text) {
  const lengths = splitSentences(text).map(countWords).filter((n) => n >= MIN_PROSE_WORDS);
  if (lengths.length < MIN_PROSE_SENTENCES) {
    return {
      available: false,
      reason: `Needs at least ${MIN_PROSE_SENTENCES} sentences of ${MIN_PROSE_WORDS}+ words`,
      sentence_lengths: lengths,
    };
  }
  const m = mean(lengths);
  const cv = m ? pstdev(lengths) / m : 0;
  // cv <= 0.25 -> very uniform (AI-like, 1.0); cv >= 0.75 -> very bursty (human-like, 0.0)
  return {
    available: true,
    sentence_lengths: lengths,
    mean_sentence_length: round(m, 1),
    coefficient_of_variation: round(cv, 3),
    ai_likeness: round(clamp((0.75 - cv) / 0.5), 3),
  };
}
