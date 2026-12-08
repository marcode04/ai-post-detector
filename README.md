# AI Post Detector

Paste a LinkedIn post, get a 0–100 "AI-styled" score **plus the exact phrases and patterns that caused it**.
Explainability is the point: every signal is quoted and highlighted in the original text.

Everything runs in the browser. It's a static site with no backend, and post text never leaves your device.

> ⚠️ AI-text detection is unreliable. The score measures stylistic patterns common in LLM-written
> LinkedIn posts, not authorship. Humans write like this too, edited AI text slips through, and short
> posts (< ~80 words) are especially noisy. Don't use it to accuse anyone.

## How it works

1. **Heuristics (60% weight)** – regex detectors in `site/js/heuristics.js`; each hit adds weighted points:
   - stock hooks (`here's the thing`, `let that sink in`, `unpopular opinion`, `in today's fast-paced world`…)
   - AI-favoured buzzwords (`leveraged`, `spearheaded`, `delve`, `robust`, `seamless`, `game-changing`…)
   - "It's not X, it's Y" / "not just X, but Y" contrast framing
   - tricolon fragments (`Fluent, specific, wrong.` / `Fast. Cheap. Reliable.`)
   - short rhetorical-question reveals (`The result?`) and question-hook openers
   - colon set-up lines (`The test is cheap:`)
   - emoji/arrow bullets, decorative emoji, em-dash overuse, hashtag stuffing, "broetry" one-line paragraphs

   Points are squashed to 0–1 with `1 - exp(-points / 18)` (lightly normalised for long posts).
2. **Burstiness (10%)** – coefficient of variation of prose-sentence length (sentences of 4+ words; needs
   at least 5). Uniform lengths look AI-like. Short fragments are excluded because on LinkedIn they are an
   AI tic that *inflates* variance; the heuristic layer scores them instead.
3. **Perplexity (30%, optional)** – GPT-2 (MIT-licensed, 8-bit quantized, ~127 MB) runs locally via
   [transformers.js](https://github.com/huggingface/transformers.js). Low perplexity (predictable text) looks
   AI-like. The model downloads from Hugging Face on first use and is then cached by the browser. Token-surprisal
   spread is reported but not scored: emoji and hashtags spike surprisal, so it did not separate AI from human
   posts in testing. While the model loads, or if it's switched off, its weight is redistributed.

Thresholds are hand-set and not yet calibrated: ≥ 65 "Likely AI-styled", 35–65 "Mixed signals", < 35 "Likely human-styled".

## Evaluation

`npm run eval` scores the labelled posts in `eval/` and reports how well each signal separates AI from human
posts (AUC), how many posts the current thresholds get right, the misclassified posts, and suggested weights.
See [`eval/README.md`](eval/README.md) for how to add posts.

First results (24 AI-written posts, no human posts yet):

- Only 1 of 24 AI posts reaches "Likely AI-styled", and 14 land in "Mixed signals". The thresholds are too cautious.
- The 8 posts written to avoid AI tells score 7–37, so they pass as human. Style detection can't catch those.
- How often real human posts get wrongly flagged is unknown until human posts are added.

## Run locally

Any static file server works, for example:

```bash
npm run serve                      # or: python3 -m http.server 8000 -d site
```

Open http://localhost:8000 and paste a post. Opening `index.html` via `file://` won't work, because ES modules need HTTP.

## Tests

Plain Node (22+), no dependencies:

```bash
npm test
```

Unit tests for the detectors. The posts in `tests/fixtures.js` are style examples written by an AI, not real
human posts, so they're not used for evaluation.

## Deploy (GitHub Pages)

`.github/workflows/pages.yml` runs the tests and publishes `site/` on every push to `master`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Extending

Add phrases to `BUZZWORDS` / `HOOK_PHRASES`, or write a new `detect*` function returning findings and register
it in `DETECTORS` in `site/js/heuristics.js`. Add a test in `tests/heuristics.test.mjs`.
