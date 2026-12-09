// GPT-2 perplexity with transformers.js. Used only as a baseline in scripts/compare-detectors.mjs;
// the site uses Binoculars (site/js/binoculars.js), which separated AI from human text better.

import { clamp } from "../../site/js/stats.js";

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

export const MODEL_ID = "Xenova/gpt2";
const MIN_TOKENS = 20;
const MAX_TOKENS = 1024;

export async function loadPerplexityScorer(transformers, { modelId = MODEL_ID, onProgress } = {}) {
  const { AutoTokenizer, AutoModelForCausalLM } = transformers;
  const tokenizer = await AutoTokenizer.from_pretrained(modelId);
  // 8-bit quantized GPT-2 without KV cache (~127 MB); we only need one forward pass.
  const model = await AutoModelForCausalLM.from_pretrained(modelId, {
    dtype: "q8",
    model_file_name: "decoder_model",
    progress_callback: onProgress,
  });

  return async function perplexity(text) {
    const enc = tokenizer(text, { truncation: true, max_length: MAX_TOKENS });
    const ids = enc.input_ids.data;
    if (ids.length < MIN_TOKENS) {
      return { available: false, reason: "Text too short for a stable perplexity estimate" };
    }
    const { logits } = await model(enc);
    const [, seq, vocab] = logits.dims;
    const data = logits.data;
    const nll = [];
    for (let i = 0; i < seq - 1; i++) {
      const off = i * vocab;
      let max = -Infinity;
      for (let v = 0; v < vocab; v++) if (data[off + v] > max) max = data[off + v];
      let sum = 0;
      for (let v = 0; v < vocab; v++) sum += Math.exp(data[off + v] - max);
      nll.push(max + Math.log(sum) - data[off + Number(ids[i + 1])]);
    }
    return perplexityFromNll(nll, "gpt2 (q8)");
  };
}

/** Turn per-token negative log-likelihoods (nats) into the perplexity signal. */
function perplexityFromNll(nll, model = "gpt2") {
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
    token_surprisal_std: round(Math.sqrt(mean(nll.map((x) => (x - mean(nll)) ** 2))), 3),
    ai_likeness: round(clamp((100 - ppl) / 75), 3),
  };
}
