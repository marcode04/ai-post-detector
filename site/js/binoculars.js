// Binoculars zero-shot AI-text detection (Hans et al., 2024, "Spotting LLMs With Binoculars").
//
//   score = log-perplexity of the text under the performer model
//           ---------------------------------------------------------------
//           cross-perplexity: how surprised the performer is, on average, by
//           the observer's next-token predictions
//
// Low scores mean AI-like text. Dividing by cross-perplexity cancels out how "naturally
// predictable" a topic is, which is what makes plain perplexity misfire on simple human text.
//
// The observer is a base model and the performer its instruction-tuned sibling; both must share
// a tokenizer. The transformers.js module is injected so this runs from a CDN import or from npm.

export const MODEL_PAIRS = {
  "smollm2-135m": {
    observer: "onnx-community/SmolLM2-135M-ONNX",
    performer: "HuggingFaceTB/SmolLM2-135M-Instruct",
    dtype: "int8",
    downloadMb: 273,
  },
  "smollm2-360m": {
    observer: "onnx-community/SmolLM2-360M-ONNX",
    performer: "HuggingFaceTB/SmolLM2-360M-Instruct",
    dtype: "int8",
    downloadMb: 728,
  },
};

const MIN_TOKENS = 20;
const MAX_TOKENS = 512;

// Map the raw score to 0 (human-like) .. 1 (AI-like). Hand-set from HC3 with SmolLM2-135M:
// human answers had median 0.88 (10th percentile 0.81), ChatGPT answers median 0.66.
export const HUMAN_LIKE_AT = 0.9;
export const AI_LIKE_AT = 0.7;

export function aiLikeness(score) {
  return Math.max(0, Math.min(1, (HUMAN_LIKE_AT - score) / (HUMAN_LIKE_AT - AI_LIKE_AT)));
}

export async function loadBinocularsScorer(transformers, { pair = "smollm2-135m", onProgress } = {}) {
  const cfg = MODEL_PAIRS[pair];
  if (!cfg) throw new Error(`Unknown model pair: ${pair}`);
  const { AutoTokenizer, AutoModelForCausalLM } = transformers;
  const opts = { dtype: cfg.dtype, progress_callback: onProgress };
  const [tokenizer, observer, performer] = await Promise.all([
    AutoTokenizer.from_pretrained(cfg.observer),
    AutoModelForCausalLM.from_pretrained(cfg.observer, opts),
    AutoModelForCausalLM.from_pretrained(cfg.performer, opts),
  ]);

  return async function binoculars(text) {
    const enc = tokenizer(text, { truncation: true, max_length: MAX_TOKENS });
    const ids = enc.input_ids.data;
    if (ids.length < MIN_TOKENS) {
      return { available: false, reason: "Text too short for a stable estimate" };
    }
    const [{ logits: obs }, { logits: perf }] = [await observer(enc), await performer(enc)];
    const [, seq, vocab] = perf.dims;
    const o = obs.data;
    const p = perf.data;

    let logPpl = 0;
    let xPpl = 0;
    const n = seq - 1;
    for (let i = 0; i < n; i++) {
      const off = i * vocab;
      const pLse = logSumExp(p, off, vocab);
      const oLse = logSumExp(o, off, vocab);
      logPpl += pLse - p[off + Number(ids[i + 1])];
      // Cross-entropy of the performer's distribution against the observer's.
      let ce = 0;
      for (let v = 0; v < vocab; v++) ce += Math.exp(o[off + v] - oLse) * (pLse - p[off + v]);
      xPpl += ce;
    }
    logPpl /= n;
    xPpl /= n;
    const score = logPpl / xPpl;
    return {
      available: true,
      pair: `${cfg.observer} + ${cfg.performer}`,
      tokens: seq,
      log_ppl: round3(logPpl),
      x_ppl: round3(xPpl),
      score: round3(score),
      ai_likeness: round3(aiLikeness(score)),
      ai_like_at: AI_LIKE_AT,
      human_like_at: HUMAN_LIKE_AT,
    };
  };
}

const round3 = (x) => Math.round(x * 1000) / 1000;

function logSumExp(a, off, len) {
  let max = -Infinity;
  for (let i = 0; i < len; i++) if (a[off + i] > max) max = a[off + i];
  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.exp(a[off + i] - max);
  return max + Math.log(sum);
}
