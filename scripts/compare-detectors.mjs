// Compare detectors (GPT-2 perplexity, Binoculars with two model sizes, heuristics) on:
//   1. HC3 (Guo et al., 2023): human answers written before ChatGPT vs ChatGPT answers to the same
//      questions. Not LinkedIn, but real human text, so it shows which detector separates better.
//   2. The LinkedIn posts in eval/ (AI only until human posts are added).
//
//   npm run compare            # downloads HC3 subsets (CC-BY-SA-4.0) into eval/.cache on first run
//
// Scores are cached per detector + text in eval/.cache/detector-scores.json.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as transformers from "@huggingface/transformers";
import { loadBinocularsScorer } from "../site/js/binoculars.js";
import { loadPerplexityScorer } from "./lib/gpt2-perplexity.js";
import { runAll } from "../site/js/heuristics.js";
import { countWords } from "../site/js/stats.js";
import { heuristicScore } from "../site/js/scoring.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = join(ROOT, "eval", ".cache");
const SCORE_CACHE = join(CACHE_DIR, "detector-scores.json");
const HC3_SUBSETS = ["reddit_eli5", "finance", "open_qa"];
const PER_SUBSET = 40;
const MIN_WORDS = 50;
const MAX_WORDS = 250;

// --- Data ---------------------------------------------------------------------

// HC3 answers often lack a space after sentence-ending punctuation ("time.Small-cap"); fix it the
// same way for both classes so tokenisation artefacts don't leak the label.
const clean = (s) => s.replace(/([.!?])(?=[A-Z])/g, "$1 ").replace(/\s+/g, " ").trim();
const okLength = (s) => {
  const n = countWords(s);
  return n >= MIN_WORDS && n <= MAX_WORDS;
};

async function loadHc3() {
  mkdirSync(CACHE_DIR, { recursive: true });
  const texts = [];
  for (const subset of HC3_SUBSETS) {
    const file = join(CACHE_DIR, `hc3_${subset}.jsonl`);
    if (!existsSync(file)) {
      console.log(`Downloading HC3 ${subset}…`);
      const url = `https://huggingface.co/datasets/Hello-SimpleAI/HC3/resolve/main/${subset}.jsonl`;
      writeFileSync(file, await (await fetch(url)).text());
    }
    let taken = 0;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (taken >= PER_SUBSET) break;
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      const human = clean(row.human_answers?.[0] ?? "");
      const ai = clean(row.chatgpt_answers?.[0] ?? "");
      if (!okLength(human) || !okLength(ai)) continue;
      texts.push({ set: "hc3", subset, label: "human", text: human });
      texts.push({ set: "hc3", subset, label: "ai", text: ai });
      taken++;
    }
  }
  return texts;
}

function loadLinkedIn() {
  const texts = [];
  for (const base of ["data", "private"]) {
    for (const label of ["ai", "human"]) {
      const dir = join(ROOT, "eval", base, label);
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir).filter((x) => x.endsWith(".txt"))) {
        const text = readFileSync(join(dir, f), "utf8").trim();
        texts.push({ set: "linkedin", subset: f.split("-")[0], label, text, id: f });
      }
    }
  }
  return texts;
}

// --- Detectors ----------------------------------------------------------------
// Each returns an "AI-ness" number where higher = more AI-like, or null if unavailable.

const DETECTORS = {
  heuristics: async () => (text) => {
    const points = runAll(text).reduce((a, f) => a + f.weight, 0);
    return heuristicScore(points, countWords(text));
  },
  "gpt2-perplexity": async () => {
    const ppl = await loadPerplexityScorer(transformers);
    return async (text) => {
      const r = await ppl(text);
      return r.available ? -r.perplexity : null;
    };
  },
  "binoculars-135m": async () => {
    const b = await loadBinocularsScorer(transformers, { pair: "smollm2-135m" });
    return async (text) => {
      const r = await b(text);
      return r.available ? -r.score : null;
    };
  },
  "binoculars-360m": async () => {
    const b = await loadBinocularsScorer(transformers, { pair: "smollm2-360m" });
    return async (text) => {
      const r = await b(text);
      return r.available ? -r.score : null;
    };
  },
};

// --- Metrics ------------------------------------------------------------------

function auc(rows) {
  const ai = rows.filter((r) => r.label === "ai").map((r) => r.value);
  const hu = rows.filter((r) => r.label === "human").map((r) => r.value);
  if (!ai.length || !hu.length) return null;
  let wins = 0;
  for (const a of ai) for (const h of hu) wins += a > h ? 1 : a === h ? 0.5 : 0;
  return wins / (ai.length * hu.length);
}

/** Share of AI texts caught when the threshold is set so at most `fpr` of human texts are flagged. */
function tprAtFpr(rows, fpr) {
  const hu = rows.filter((r) => r.label === "human").map((r) => r.value).sort((a, b) => b - a);
  const ai = rows.filter((r) => r.label === "ai").map((r) => r.value);
  if (!ai.length || !hu.length) return null;
  const allowed = Math.floor(fpr * hu.length);
  const threshold = hu[allowed] ?? -Infinity; // flag strictly above the (allowed+1)-th highest human
  return { tpr: ai.filter((v) => v > threshold).length / ai.length, threshold };
}

const pct = (x) => (x === null || x === undefined ? "  n/a" : `${(100 * x).toFixed(0).padStart(4)}%`);

// --- Main ---------------------------------------------------------------------

const texts = [...(await loadHc3()), ...loadLinkedIn()];
const cache = existsSync(SCORE_CACHE) ? JSON.parse(readFileSync(SCORE_CACHE, "utf8")) : {};
const hash = (s) => createHash("sha1").update(s).digest("hex");

for (const [name, load] of Object.entries(DETECTORS)) {
  const todo = texts.filter((t) => !(`${name}:${hash(t.text)}` in cache));
  if (todo.length) {
    process.stdout.write(`${name}: scoring ${todo.length} texts… `);
    const t0 = Date.now();
    const score = await load();
    for (const t of todo) cache[`${name}:${hash(t.text)}`] = await score(t.text);
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
    writeFileSync(SCORE_CACHE, JSON.stringify(cache));
  }
}

const value = (name, t) => cache[`${name}:${hash(t.text)}`];
const hc3 = texts.filter((t) => t.set === "hc3");
const li = texts.filter((t) => t.set === "linkedin");
const liHuman = li.filter((t) => t.label === "human").length;

console.log(`\nHC3: ${hc3.length / 2} human vs ${hc3.length / 2} ChatGPT answers (${HC3_SUBSETS.join(", ")})`);
console.log("AUC: 50% = coin flip, 100% = perfect. Caught @5%: AI share caught when only 5% of humans are flagged.\n");
console.log(`${"detector".padEnd(18)}${"AUC".padStart(6)}${"caught@5%".padStart(11)}   ${HC3_SUBSETS.map((s) => s.padStart(11)).join("")}`);
const thresholds = {};
for (const name of Object.keys(DETECTORS)) {
  const rows = hc3.map((t) => ({ label: t.label, value: value(name, t) })).filter((r) => r.value !== null);
  const at5 = tprAtFpr(rows, 0.05);
  thresholds[name] = at5?.threshold;
  const per = HC3_SUBSETS.map((s) =>
    pct(auc(hc3.filter((t) => t.subset === s).map((t) => ({ label: t.label, value: value(name, t) })).filter((r) => r.value !== null))).padStart(11),
  ).join("");
  console.log(`${name.padEnd(18)}${pct(auc(rows)).padStart(6)}${pct(at5?.tpr).padStart(11)}   ${per}`);
}

console.log(`\nLinkedIn set: ${li.length - liHuman} AI posts, ${liHuman} human posts`);
if (liHuman) {
  for (const name of Object.keys(DETECTORS)) {
    const rows = li.map((t) => ({ label: t.label, value: value(name, t) })).filter((r) => r.value !== null);
    console.log(`  ${name.padEnd(18)} AUC ${pct(auc(rows))}`);
  }
}
console.log("Share of LinkedIn AI posts caught at the HC3 5%-false-alarm threshold:");
const groups = [...new Set(li.filter((t) => t.label === "ai").map((t) => t.subset))];
console.log(`  ${"detector".padEnd(18)}${"all".padStart(6)}${groups.map((g) => g.padStart(11)).join("")}`);
for (const name of Object.keys(DETECTORS)) {
  const caught = (ts) => {
    const vs = ts.map((t) => value(name, t)).filter((v) => v !== null);
    return vs.length ? vs.filter((v) => v > thresholds[name]).length / vs.length : null;
  };
  const ai = li.filter((t) => t.label === "ai");
  console.log(`  ${name.padEnd(18)}${pct(caught(ai)).padStart(6)}${groups.map((g) => pct(caught(ai.filter((t) => t.subset === g))).padStart(11)).join("")}`);
}
