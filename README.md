# AI Post Detector

Paste a LinkedIn post, get a 0–100 "AI-styled" score **plus the exact phrases and patterns that caused it**.
Explainability is the point: every signal is quoted and highlighted in the original text.

Everything runs in the browser and post text never leaves your device, unless you ask the optional **AI judge**
(Llama 3.3 70B on Cloudflare Workers AI, see [`worker/`](worker/README.md)). Its opinion is shown separately and never
changes the score.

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
3. **Binoculars model check (30%, optional)** – [Binoculars](https://arxiv.org/abs/2401.12070) (Hans et al.,
   2024) with two small open models, SmolLM2-135M base and instruct (8-bit, ~275 MB together), running
   locally via [transformers.js](https://github.com/huggingface/transformers.js). It divides the text's
   perplexity by the cross-perplexity between the two models, which cancels out how predictable a topic
   naturally is. A score below ~0.80 looks AI-like and ~0.90 and above looks human-like. The models download
   from Hugging Face on first use and are then cached by the browser. While they load, or if the check is
   switched off, its weight is redistributed.

   The page offers two model-check options, each with a short "how it works / how long it takes" guide:
   - **Off**: patterns and sentence length only. Instant.
   - **In your browser** (default): SmolLM2-135M as above. A ~275 MB download the first time, then 1–2 s per post.

Thresholds are hand-set and not yet calibrated: ≥ 65 "Likely AI-styled", 35–65 "Mixed signals", < 35 "Likely human-styled".

## Evaluation

`npm run eval` scores the labelled posts in `eval/` and reports how well each signal separates AI from human
posts (AUC), how many posts the current thresholds get right, the misclassified posts, and suggested weights.
See [`eval/README.md`](eval/README.md) for how to add posts.

Results so far (24 AI-written posts, no human LinkedIn posts yet):

- No AI post reaches "Likely AI-styled", and 9 land in "Mixed signals". The thresholds are too cautious.
- The 8 posts written to avoid AI tells pass as human on every signal.
- How often real human posts get wrongly flagged is unknown until human posts are added.

### Detector comparison (`npm run compare`)

Compares GPT-2 perplexity, Binoculars with SmolLM2-135M and -360M, and the heuristics. It uses
[HC3](https://huggingface.co/datasets/Hello-SimpleAI/HC3) (CC-BY-SA-4.0, downloaded into the git-ignored
cache): 120 human answers written before ChatGPT and ChatGPT answers to the same questions. It also scores
the LinkedIn AI posts. AUC means how well a detector separates the two groups: 50% is a coin flip, 100% is perfect.

| Detector | HC3 AUC | LinkedIn AI posts caught* | Download |
|---|---|---|---|
| Heuristics | 51% | n/a** | none |
| GPT-2 perplexity | 99% | 4% | 127 MB |
| Binoculars, SmolLM2-135M | 100% | 21% | 273 MB |
| Binoculars, SmolLM2-360M | 99% | 29% | 728 MB |

\* Share flagged at the threshold where only 5% of HC3 human answers are flagged.
\** The heuristics look for LinkedIn patterns that HC3's answers don't have, so they can't be judged on HC3.

HC3 is too easy to rank the model detectors, but the LinkedIn posts show the difference. GPT-2 rated real
human text almost as AI-like as the AI posts (0.63 vs 0.68 on its 0–1 scale), so it was raising every score
rather than telling posts apart. Binoculars gives human text 0.19 and the AI posts 0.33. The site uses
Binoculars-135M: nearly as good as 360M at about a third of the download. No model signal catches the
"humanized" posts.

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
