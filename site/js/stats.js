// Statistical signals: burstiness (sentence-length variation) and LM perplexity.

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

/** Turn per-token negative log-likelihoods (nats) into the perplexity signal. */
export function perplexityFromNll(nll, model = "gpt2") {
  const ppl = Math.exp(mean(nll));
  // Uncalibrated, hand-set range for 8-bit quantized GPT-2 on short English social posts:
  // ppl <= 25 -> fully AI-like, ppl >= 100 -> fully human-like. In our samples LLM-styled
  // posts sat around 35-65 and human posts around 100-140.
  return {
    available: true,
    model,
    tokens: nll.length + 1,
    perplexity: round(ppl, 2),
    // Informational only: emoji/hashtags spike surprisal on LinkedIn posts, so the spread
    // did not separate AI from human text in testing and is not part of the score.
    token_surprisal_std: round(pstdev(nll), 3),
    ai_likeness: round(clamp((100 - ppl) / 75), 3),
  };
}
