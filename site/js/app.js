import { analyze } from "./scoring.js";
import { loadPerplexityScorer } from "./perplexity.js";
import { explain, SIGNAL_INFO, STAT_INFO } from "./explanations.js";

const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let scorerPromise = null;
let runId = 0;

function getScorer() {
  scorerPromise ??= import(TRANSFORMERS_URL)
    .then((transformers) =>
      loadPerplexityScorer(transformers, {
        onProgress: (p) => {
          if (p.status === "progress" && p.file?.endsWith(".onnx")) {
            setStatus(`Downloading GPT-2 (one time, ~127 MB): ${Math.round(p.progress)}%`);
          }
        },
      }),
    )
    .catch((err) => {
      scorerPromise = null;
      throw err;
    });
  return scorerPromise;
}

function setStatus(html) {
  $("status").innerHTML = html;
}

function highlight(text, findings) {
  let html = "";
  let pos = 0;
  for (const f of findings) {
    if (f.start < pos) continue; // sorted by start; skip overlaps
    html += esc(text.slice(pos, f.start));
    const cls = f.weight >= 3 ? "strong" : "";
    const tip = `${f.label} (+${f.weight})\n${explain(f.detector)}`;
    html += `<mark class="${cls}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${esc(text.slice(f.start, f.end))}</mark>`;
    pos = f.end;
  }
  return html + esc(text.slice(pos));
}

function stat(title, value, note) {
  return `<div class="stat"><span class="muted">${esc(title)}</span><b>${esc(value)}</b><span class="muted">${esc(note || "")}</span></div>`;
}

function render(text, r) {
  $("out").hidden = false;
  $("score").textContent = `${Math.round(r.score)}%`;
  $("verdict").textContent = r.verdict;
  $("meta").textContent = `${r.word_count} words · confidence: ${r.confidence} · ${r.heuristic_points} heuristic points`;
  $("barfill").style.width = `${r.score}%`;
  $("caveat").textContent = r.caveat;
  $("components").innerHTML = Object.entries(r.components)
    .map(([k, v]) => stat(k, `${v.score}%`, `weight ${Math.round(v.weight * 100)}%`))
    .join("");

  $("post").innerHTML = highlight(text, r.findings);
  $("findings").innerHTML = r.findings
    .map(
      (f) =>
        `<tr><td>${esc(f.label)}</td><td><q>${esc(f.quote)}</q></td>` +
        `<td class="muted">${esc(explain(f.detector))}</td><td>+${f.weight}</td></tr>`,
    )
    .join("");
  $("nofindings").hidden = r.findings.length > 0;

  const b = r.statistics.burstiness;
  const p = r.statistics.perplexity;
  let s = b.available
    ? stat("Sentence-length variation (CV)", b.coefficient_of_variation, `mean ${b.mean_sentence_length} words; low = uniform = AI-like`)
    : stat("Sentence-length variation", "n/a", b.reason);
  s += p.available
    ? stat("GPT-2 perplexity", p.perplexity, "low = predictable = AI-like") +
      stat("Token surprisal spread", p.token_surprisal_std, "informational only, not scored")
    : stat("GPT-2 perplexity", "n/a", p.reason);
  $("stats").innerHTML = s;
}

async function run() {
  const text = $("text").value;
  if (!text.trim()) return;
  const id = ++runId;
  const useLm = $("lm").checked;

  // Heuristics are instant; show them right away and refine once perplexity is ready.
  const pending = useLm
    ? { available: false, reason: "Computing…" }
    : { available: false, reason: "Disabled (tick the GPT-2 option)" };
  render(text, analyze(text, pending));
  if (!useLm) return setStatus("");

  $("go").disabled = true;
  setStatus("Loading GPT-2…");
  try {
    const perplexity = await getScorer();
    setStatus("Computing perplexity…");
    const ppl = await perplexity(text);
    if (id === runId) render(text, analyze(text, ppl));
    setStatus("");
  } catch (err) {
    console.error(err);
    if (id === runId) render(text, analyze(text, { available: false, reason: "GPT-2 failed to load" }));
    setStatus(`<span class="err">GPT-2 unavailable: ${esc(err.message || err)}</span>`);
  } finally {
    $("go").disabled = false;
  }
}

function renderGlossary() {
  const signals = Object.values(SIGNAL_INFO)
    .map(
      (s) =>
        `<dt>${esc(s.name)}</dt><dd>${esc(s.meaning)}<br><span class="muted">Example: <q>${esc(s.example)}</q></span></dd>`,
    )
    .join("");
  const stats = STAT_INFO.map((s) => `<dt>${esc(s.name)}</dt><dd>${esc(s.meaning)}</dd>`).join("");
  $("glossary-signals").innerHTML = signals;
  $("glossary-stats").innerHTML = stats;
}

renderGlossary();
$("go").addEventListener("click", run);
$("text").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run();
});
