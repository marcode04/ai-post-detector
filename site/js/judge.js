// Client for the optional "AI judge" (worker/ on Cloudflare Workers AI).

// Set after deploying the Worker; empty hides the AI judge panel.
export const JUDGE_URL = "https://ai-post-detector-judge.marcode0402.workers.dev";

const TIMEOUT_MS = 60_000;

export async function askJudge(text) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${JUDGE_URL}/judge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: ctrl.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `AI judge error (HTTP ${res.status})`);
    return body;
  } catch (err) {
    if (err.name === "AbortError") throw new Error("The AI judge didn't answer in time. Try again.");
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
