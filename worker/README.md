# AI judge (Cloudflare Worker)

Backs the optional "AI judge opinion" panel on https://marcode04.github.io/ai-post-detector/.

`POST /judge {"text": "..."}` sends the post to **Llama 3.3 70B on Cloudflare Workers AI** and returns
`{ai_likelihood, verdict, summary, reasons: [{quote, explanation, points_to}], model, seconds}`.
The opinion is shown separately on the page and never changes the detector's score.

- **Quotes are verified:** reasons whose quote can't be found in the post are dropped (`dropped_reasons`).
- **Field order:** the JSON schema puts reasons before the verdict and the number, so the model gives its evidence
  before deciding. Asking for the number first made it answer 0% almost every time.
- **Limits:** 5 requests a minute per visitor and 20 a minute overall (Workers rate-limit bindings), 4,000 characters
  per post, and only the site's origin and localhost are accepted.
- **Cost:** about 70 neurons a check, so the free 10,000 neurons a day cover about 140 checks. On the Workers Paid plan,
  extra checks cost about $0.0008 each.
- **Privacy:** the text is sent to Workers AI for that one request; the Worker doesn't store or log it.

## Results so far

| Posts | Judge's result |
|---|---|
| Typical AI-style LinkedIn posts | mostly "likely AI" (60–80%) |
| AI posts written to avoid AI tells | "likely human" (20–40%) |
| Real human texts (HC3 Reddit answers) | mostly "likely human" (20–40%) |

So it recognises the typical AI style, but not careful AI writing, which is why it's only a second opinion.

## Deploy

```bash
cd worker
npm install
npx wrangler login     # once
npx wrangler deploy
```

Then set `JUDGE_URL` in `site/js/judge.js` to the printed `*.workers.dev` address.
Logic lives in `src/judge.js` (tested in `tests/judge.test.mjs`); `src/index.js` handles HTTP, CORS and limits.
