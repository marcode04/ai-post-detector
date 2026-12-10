import { analyze } from "./scoring.js";
import { loadBinocularsScorer, MODEL_PAIRS } from "./binoculars.js";
import { explain, JUDGE_GUIDE, MODE_GUIDE, SIGNAL_INFO, STAT_INFO } from "./explanations.js";
import { askJudge, JUDGE_URL } from "./judge.js";

const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
const PAIR = "smollm2-135m";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let scorerPromise = null;
let runId = 0;

function getScorer() {
  // Two models download in parallel; report combined progress over their weight files.
  const files = new Map();
  scorerPromise ??= import(TRANSFORMERS_URL)
    .then((transformers) =>
      loadBinocularsScorer(transformers, {
        pair: PAIR,
        onProgress: (p) => {
          if (p.status !== "progress" || !/\.onnx(_data)?$/.test(p.file ?? "")) return;
          files.set(`${p.name}/${p.file}`, p);
          const loaded = [...files.values()].reduce((a, f) => a + f.loaded, 0);
          const total = [...files.values()].reduce((a, f) => a + f.total, 0);
          const mb = MODEL_PAIRS[PAIR].downloadMb;
          setStatus(`Downloading models (one time, ~${mb} MB): ${Math.round((100 * loaded) / total)}%`);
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
  const m = r.statistics.binoculars;
  let s = b.available
    ? stat("Sentence-length variation (CV)", b.coefficient_of_variation, `mean ${b.mean_sentence_length} words; low = uniform = AI-like`)
    : stat("Sentence-length variation", "n/a", b.reason);
  s += m.available
    ? stat(
        "Binoculars score",
        m.score,
        `below ~${m.ai_like_at.toFixed(2)} = AI-like, ~${m.human_like_at.toFixed(2)} and above = human-like · ${m.pair}`,
      )
    : stat("Binoculars score", "n/a", m.reason);
  $("stats").innerHTML = s;
}

const mode = () => document.querySelector('input[name="mode"]:checked').value;

async function run() {
  const text = $("text").value;
  if (!text.trim()) return;
  const id = ++runId;
  const selected = mode();
  resetJudge();

  // Heuristics are instant; show them right away and refine once the model check is ready.
  const pending =
    selected === "off" ? { available: false, reason: "Model check is off" } : { available: false, reason: "Computing…" };
  render(text, analyze(text, pending));
  if (selected === "off") return setStatus("");

  $("go").disabled = true;
  try {
    setStatus("Loading models…");
    const binoculars = await getScorer();
    setStatus("Running model check…");
    const result = await binoculars(text);
    if (id === runId) render(text, analyze(text, result));
    setStatus("");
  } catch (err) {
    console.error(err);
    if (id === runId) render(text, analyze(text, { available: false, reason: "Model check failed" }));
    setStatus(`<span class="err">Model check unavailable: ${esc(err.message || err)}</span>`);
  } finally {
    $("go").disabled = false;
  }
}

function renderGuide() {
  const guide = MODE_GUIDE[mode()];
  $("guide").innerHTML = `<p><b>How it works:</b> ${esc(guide.how)}</p><p><b>How long it takes:</b> ${esc(guide.time)}</p>`;
}

function setupModes() {
  for (const r of document.querySelectorAll('input[name="mode"]')) r.addEventListener("change", renderGuide);
  renderGuide();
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

const VERDICTS = { likely_ai: "Likely AI-written", unclear: "Unclear", likely_human: "Likely human-written" };

function resetJudge() {
  $("judge-out").hidden = true;
  $("judge-status").textContent = "";
}

async function runJudge() {
  const text = $("text").value;
  if (!text.trim()) return;
  $("judge-go").disabled = true;
  $("judge-out").hidden = true;
  $("judge-status").textContent = "Asking the AI judge…";
  try {
    const r = await askJudge(text);
    $("judge-verdict").textContent = `${VERDICTS[r.verdict] ?? r.verdict} – ${r.ai_likelihood}% likely AI, in the judge's opinion`;
    $("judge-summary").textContent = r.summary;
    $("judge-reasons").innerHTML = r.reasons.length
      ? r.reasons
          .map((x) => `<tr><td><q>${esc(x.quote)}</q></td><td>${esc(x.explanation)}</td><td>${x.points_to === "human" ? "human" : "AI"}</td></tr>`)
          .join("")
      : `<tr><td colspan="3" class="muted">The judge gave no quotes that could be found in the post.</td></tr>`;
    const dropped = r.dropped_reasons ? ` · ${r.dropped_reasons} reason(s) hidden because their quote isn't in the post` : "";
    $("judge-meta").textContent = `${r.model.replace("@cf/", "")} · ${r.seconds.toFixed(1)} s${dropped}`;
    $("judge-out").hidden = false;
    $("judge-status").textContent = "";
  } catch (err) {
    console.error(err);
    $("judge-status").innerHTML = `<span class="err">${esc(err.message || err)}</span>`;
  } finally {
    $("judge-go").disabled = false;
  }
}

function setupJudge() {
  if (!JUDGE_URL) return; // not deployed: keep the panel hidden
  $("judge-card").hidden = false;
  $("judge-guide").innerHTML =
    `<p><b>How it works:</b> ${esc(JUDGE_GUIDE.how)}</p><p><b>How long it takes:</b> ${esc(JUDGE_GUIDE.time)}</p>`;
  $("judge-go").addEventListener("click", runJudge);
}

renderGlossary();
setupModes();
setupJudge();
$("go").addEventListener("click", run);
$("text").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run();
});
