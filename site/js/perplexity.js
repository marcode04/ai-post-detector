// GPT-2 perplexity computed locally with transformers.js (ONNX Runtime in the browser or Node).
// The transformers.js module is injected so the same code runs from a CDN import or from npm.

import { perplexityFromNll } from "./stats.js";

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
