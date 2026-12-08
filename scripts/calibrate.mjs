// Runs the full scorer, including quantized GPT-2 perplexity, on the fixture posts.
// Use it to sanity-check thresholds after changing detectors or the model:  npm run calibrate

import * as transformers from "@huggingface/transformers";
import { loadPerplexityScorer } from "../site/js/perplexity.js";
import { analyze } from "../site/js/scoring.js";
import * as fixtures from "../tests/fixtures.js";

const perplexity = await loadPerplexityScorer(transformers);

for (const [name, text] of Object.entries(fixtures)) {
  const r = analyze(text, await perplexity(text));
  const p = r.statistics.perplexity;
  const comps = Object.entries(r.components).map(([k, v]) => `${k}=${v.score}`).join(" ");
  console.log(
    `${name.padEnd(13)} score=${String(r.score).padStart(5)}  ${r.verdict.padEnd(20)} ` +
      `ppl=${p.perplexity} surprisal_std=${p.token_surprisal_std}  [${comps}]`,
  );
}
