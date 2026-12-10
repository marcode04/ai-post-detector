// Cloudflare Worker: "AI judge" opinion for the AI Post Detector, using Workers AI.
// POST /judge {"text": "..."} -> {ai_likelihood, verdict, summary, reasons[], model}
// The text is sent to Workers AI for this request only; the Worker doesn't store or log it.

import { buildRequest, cleanResult, extractOutput, MAX_CHARS, MODEL } from "./judge.js";

const ALLOWED_ORIGINS = ["https://marcode04.github.io", "http://localhost:8000", "http://127.0.0.1:8000"];

function cors(request) {
  const origin = request.headers.get("Origin");
  return ALLOWED_ORIGINS.includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
      }
    : {};
}

const json = (body, status, headers) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

export default {
  async fetch(request, env) {
    const headers = cors(request);
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (pathname === "/" && request.method === "GET") return json({ status: "ok", model: MODEL }, 200, headers);
    if (pathname !== "/judge" || request.method !== "POST") return json({ error: "Not found" }, 404, headers);
    // Only the site may call it, so others can't spend the free daily allowance.
    if (!headers["Access-Control-Allow-Origin"]) return json({ error: "Origin not allowed" }, 403, headers);

    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const [perClient, overall] = await Promise.all([
      env.PER_CLIENT_LIMIT.limit({ key: ip }),
      env.OVERALL_LIMIT.limit({ key: "all" }),
    ]);
    if (!perClient.success || !overall.success) {
      return json({ error: "Too many requests – please wait a minute and try again." }, 429, headers);
    }

    let text;
    try {
      ({ text } = await request.json());
    } catch {
      return json({ error: "Expected JSON body {\"text\": \"...\"}" }, 400, headers);
    }
    if (typeof text !== "string" || !text.trim()) return json({ error: "Empty text" }, 400, headers);
    if (text.length > MAX_CHARS) return json({ error: `Text too long (max ${MAX_CHARS} characters)` }, 413, headers);

    try {
      const t0 = Date.now();
      const out = await env.AI.run(MODEL, buildRequest(text));
      const result = cleanResult(extractOutput(out), text);
      return json({ ...result, seconds: (Date.now() - t0) / 1000 }, 200, headers);
    } catch (err) {
      const msg = String(err?.message ?? err);
      // Workers AI fails with a quota error once the free daily allocation is used up.
      const quota = /neuron|quota|limit|4006/i.test(msg);
      return json(
        { error: quota ? "The free daily limit is used up – try again tomorrow." : "The AI judge failed – try again." },
        quota ? 429 : 502,
        headers,
      );
    }
  },
};
