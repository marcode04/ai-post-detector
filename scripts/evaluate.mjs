// Evaluate the detector on labelled posts and suggest weights / thresholds.
//
//   npm run eval                 # all signals, GPT-2 included (cached in eval/.cache)
//   npm run eval -- --no-lm      # heuristics + burstiness only
//   npm run eval -- --verbose    # list every post, not just the misclassified ones
//
// Posts are plain .txt files, one post per file, in:
//   eval/data/{ai,human}/        committed (only text you are allowed to publish)
//   eval/private/{ai,human}/     git-ignored (other people's posts, your drafts, ...)

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { runAll } from "../site/js/heuristics.js";
import { burstiness, countWords } from "../site/js/stats.js";
import { combineScore, heuristicScore, THRESHOLDS, WEIGHTS } from "../site/js/scoring.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EVAL = join(ROOT, "eval");
const CACHE_FILE = join(EVAL, ".cache", "perplexity.json");
const LABELS = ["ai", "human"];
const MIN_PER_CLASS_FOR_TUNING = 15;

const args = new Set(process.argv.slice(2));
const useLm = !args.has("--no-lm");
const verbose = args.has("--verbose");

// --- Data ---------------------------------------------------------------------

function loadPosts() {
  const posts = [];
  for (const base of ["data", "private"]) {
    for (const label of LABELS) {
      const dir = join(EVAL, base, label);
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir).filter((f) => f.endsWith(".txt")).sort()) {
        const file = join(dir, name);
        const text = readFileSync(file, "utf8").trim();
        if (text) posts.push({ id: relative(EVAL, file), label, text });
      }
    }
  }
  return posts;
}

async function addPerplexity(posts) {
  const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, "utf8")) : {};
  const todo = posts.filter((p) => !(hash(p.text) in cache));
  if (todo.length) {
    console.log(`Computing GPT-2 perplexity for ${todo.length} post(s)…`);
    const transformers = await import("@huggingface/transformers");
    const { loadPerplexityScorer } = await import("../site/js/perplexity.js");
    const perplexity = await loadPerplexityScorer(transformers);
    for (const p of todo) cache[hash(p.text)] = await perplexity(p.text);
    mkdirSync(dirname(CACHE_FILE), { recursive: true });
    writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1));
  }
  for (const p of posts) p.perplexity = cache[hash(p.text)];
}

const hash = (text) => createHash("sha1").update(text).digest("hex");

function features(post) {
  const words = countWords(post.text);
  const findings = runAll(post.text);
  const points = findings.reduce((a, f) => a + f.weight, 0);
  const burst = burstiness(post.text);
  const components = { heuristics: heuristicScore(points, words) };
  if (burst.available) components.burstiness = burst.ai_likeness;
  if (post.perplexity?.available) components.perplexity = post.perplexity.ai_likeness;
  return { ...post, words, findings, points, components };
}

// --- Metrics ------------------------------------------------------------------

/** Probability that a random AI post outscores a random human post (ROC AUC). */
function auc(pairs) {
  const ai = pairs.filter((p) => p.label === "ai").map((p) => p.value);
  const human = pairs.filter((p) => p.label === "human").map((p) => p.value);
  if (!ai.length || !human.length) return null;
  let wins = 0;
  for (const a of ai) for (const h of human) wins += a > h ? 1 : a === h ? 0.5 : 0;
  return wins / (ai.length * human.length);
}

function confusion(rows, threshold) {
  const c = { tp: 0, fn: 0, fp: 0, tn: 0 };
  for (const r of rows) {
    const flagged = r.score >= threshold;
    if (r.label === "ai") flagged ? c.tp++ : c.fn++;
    else flagged ? c.fp++ : c.tn++;
  }
  const recall = c.tp + c.fn ? c.tp / (c.tp + c.fn) : null; // AI posts caught
  const specificity = c.tn + c.fp ? c.tn / (c.tn + c.fp) : null; // human posts left alone
  const balanced = recall !== null && specificity !== null ? (recall + specificity) / 2 : null;
  return { ...c, recall, specificity, balanced };
}

function bestThreshold(rows) {
  let best = { balanced: -1 };
  for (let t = 5; t <= 95; t += 1) {
    const c = confusion(rows, t);
    // Prefer higher thresholds on ties: wrongly flagging a human is the worse error.
    if (c.balanced !== null && c.balanced >= best.balanced) best = { threshold: t, ...c };
  }
  return best;
}

function tuneWeights(rows) {
  // Only search over signals that exist in this run (e.g. no perplexity with --no-lm).
  const present = Object.keys(WEIGHTS).filter((k) => rows.some((r) => k in r.components));
  const results = [];
  const step = 5;
  const search = (i, remaining, acc) => {
    if (i === present.length - 1) return evaluate({ ...acc, [present[i]]: remaining / 100 });
    for (let w = 0; w <= remaining; w += step) search(i + 1, remaining - w, { ...acc, [present[i]]: w / 100 });
  };
  const evaluate = (weights) => {
    const scored = rows.map((r) => ({ label: r.label, score: combineScore(r.components, weights) }));
    const value = auc(scored.map((s) => ({ label: s.label, value: s.score })));
    results.push({ weights, auc: value, ...bestThreshold(scored) });
  };
  search(0, 100, {});
  return results.sort((a, b) => b.auc - a.auc || b.balanced - a.balanced)[0];
}

// --- Report -------------------------------------------------------------------

const pct = (x) => (x === null || x === undefined ? "n/a" : `${(100 * x).toFixed(0)}%`);
const num = (x, d = 2) => (x === null || x === undefined ? "n/a" : x.toFixed(d));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function preview(text) {
  const oneLine = text.replace(/\s+/g, " ");
  return oneLine.length > 70 ? `${oneLine.slice(0, 67)}…` : oneLine;
}

async function main() {
  const posts = loadPosts();
  const counts = Object.fromEntries(LABELS.map((l) => [l, posts.filter((p) => p.label === l).length]));
  console.log(`Loaded ${posts.length} posts: ${counts.ai} AI, ${counts.human} human\n`);
  if (!posts.length) return console.log("No posts found. See eval/README.md.");

  if (useLm) await addPerplexity(posts);
  const rows = posts.map(features).map((r) => ({ ...r, score: combineScore(r.components) }));

  console.log("Signals (mean AI-likeness per class, and AUC: 50% = coin flip, 100% = perfect separation)");
  const signals = {
    heuristics: (r) => r.components.heuristics,
    burstiness: (r) => r.components.burstiness,
    perplexity: (r) => r.components.perplexity,
    "raw GPT-2 perplexity (lower = AI)": (r) => (r.perplexity?.available ? -r.perplexity.perplexity : undefined),
    "combined score": (r) => r.score / 100,
  };
  for (const [name, get] of Object.entries(signals)) {
    const pairs = rows.map((r) => ({ label: r.label, value: get(r) })).filter((p) => p.value !== undefined);
    const by = (l) => mean(pairs.filter((p) => p.label === l).map((p) => p.value));
    const means = name.startsWith("raw") ? "" : `  AI ${num(by("ai"))}  human ${num(by("human"))}`;
    console.log(`  ${name.padEnd(34)} n=${String(pairs.length).padEnd(4)} AUC ${pct(auc(pairs)).padEnd(5)}${means}`);
  }

  const current = confusion(rows, THRESHOLDS.ai);
  console.log(`\nCurrent setup: weights ${JSON.stringify(WEIGHTS)}, "Likely AI" at score >= ${THRESHOLDS.ai}`);
  console.log(`  AI posts caught:        ${current.tp}/${current.tp + current.fn} (${pct(current.recall)})`);
  console.log(`  Human posts left alone: ${current.tn}/${current.tn + current.fp} (${pct(current.specificity)})`);
  const mixed = rows.filter((r) => r.score >= THRESHOLDS.mixed && r.score < THRESHOLDS.ai).length;
  console.log(`  "Mixed signals" band:   ${mixed} post(s)`);

  if (Math.min(counts.ai, counts.human) >= MIN_PER_CLASS_FOR_TUNING) {
    const best = tuneWeights(rows);
    console.log(`\nSuggested (grid search, ${posts.length} posts; check it isn't overfitting before applying):`);
    console.log(`  weights ${JSON.stringify(best.weights)}  AUC ${pct(best.auc)}`);
    console.log(`  threshold ${best.threshold}: AI caught ${pct(best.recall)}, humans left alone ${pct(best.specificity)}`);
  } else {
    console.log(`\nWeight tuning needs at least ${MIN_PER_CLASS_FOR_TUNING} posts per class. See eval/README.md.`);
  }

  const wrong = rows.filter((r) => (r.label === "ai") !== r.score >= THRESHOLDS.ai);
  const list = verbose ? rows : wrong;
  console.log(`\n${verbose ? "All posts" : `Misclassified at threshold ${THRESHOLDS.ai}`} (${list.length}):`);
  for (const r of list.sort((a, b) => a.label.localeCompare(b.label) || b.score - a.score)) {
    const ppl = r.perplexity?.available ? ` ppl ${r.perplexity.perplexity}` : "";
    const top = r.findings.slice(0, 4).map((f) => f.quote.slice(0, 25)).join(" | ");
    console.log(`  [${r.label.padEnd(5)}] ${r.score.toFixed(0).padStart(3)}${ppl.padEnd(11)} ${r.id}`);
    console.log(`          ${preview(r.text)}${top ? `\n          signals: ${top}` : ""}`);
  }
}

await main();
