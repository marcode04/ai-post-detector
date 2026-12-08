// Combine heuristic findings and statistical signals into one explainable score.

import { runAll } from "./heuristics.js";
import { burstiness, countWords } from "./stats.js";

export const CAVEAT =
  "AI-text detection is unreliable. This score reflects stylistic patterns common in " +
  "LLM-generated LinkedIn posts, not proof of authorship: humans write like this too, and " +
  "edited AI text often slips through. Results on short posts (< ~80 words) are especially noisy.";

// Points at which the heuristic sub-score reaches ~63% (1 - 1/e).
const HEURISTIC_SCALE = 18;

export const WEIGHTS = { heuristics: 0.6, burstiness: 0.1, perplexity: 0.3 };
export const THRESHOLDS = { ai: 65, mixed: 35 };

const round1 = (x) => Math.round(x * 10) / 10;

export function verdict(score, thresholds = THRESHOLDS) {
  if (score >= thresholds.ai) return "Likely AI-styled";
  if (score >= thresholds.mixed) return "Mixed signals";
  return "Likely human-styled";
}

/** Weighted mean (0-100) of the available component scores (each 0-1), renormalising missing weights. */
export function combineScore(components, weights = WEIGHTS) {
  const keys = Object.keys(components).filter((k) => weights[k] > 0);
  const totalW = keys.reduce((a, k) => a + weights[k], 0);
  if (!totalW) return 0;
  return (100 * keys.reduce((a, k) => a + weights[k] * components[k], 0)) / totalW;
}

/** Heuristic points squashed to 0-1, lightly normalised for long posts. */
export function heuristicScore(points, words) {
  const lengthFactor = Math.max(1, words / 250);
  return 1 - Math.exp(-(points / lengthFactor) / HEURISTIC_SCALE);
}

/**
 * @param {string} text
 * @param {object|null} perplexity result of the perplexity scorer, or null when not (yet) available
 */
export function analyze(text, perplexity = null) {
  const words = countWords(text);
  const findings = runAll(text);
  const points = findings.reduce((a, f) => a + f.weight, 0);
  const heuristic = heuristicScore(points, words);

  const burst = burstiness(text);
  const ppl = perplexity ?? { available: false, reason: "Not computed" };

  const components = { heuristics: heuristic };
  if (burst.available) components.burstiness = burst.ai_likeness;
  if (ppl.available) components.perplexity = ppl.ai_likeness;
  const totalW = Object.keys(components).reduce((a, k) => a + WEIGHTS[k], 0);
  const score = combineScore(components);

  let confidence;
  if (words < 40) confidence = "very low";
  else if (words < 80) confidence = "low";
  else confidence = ppl.available ? "moderate" : "low-moderate";

  const summary = new Map();
  for (const f of findings) summary.set(f.label, (summary.get(f.label) || 0) + 1);

  return {
    score: round1(score),
    verdict: verdict(score),
    confidence,
    word_count: words,
    caveat: CAVEAT,
    components: Object.fromEntries(
      Object.entries(components).map(([k, v]) => [k, { score: round1(100 * v), weight: WEIGHTS[k] / totalW }]),
    ),
    heuristic_points: round1(points),
    findings,
    finding_summary: [...summary].sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count })),
    statistics: { burstiness: burst, perplexity: ppl },
  };
}
