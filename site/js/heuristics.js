// Rule-based detectors for AI-typical LinkedIn writing patterns.
//
// Every detector returns findings that carry the exact character span from the
// input text, so the UI can quote and highlight *why* a post scored high.

const APOS = "['\u2019]";
const WC = "[\\p{L}\\p{N}_]"; // Unicode word character
const WCH = "[\\p{L}\\p{N}_'\u2019-]"; // word character incl. apostrophes / hyphens
const B = `(?<!${WC})`; // word boundary (start)
const E = `(?!${WC})`; // word boundary (end)
const START = "(?:^|(?<=[.!?]\\s))[ \\t]*"; // start of a line or sentence (use with "m" flag)

function finding(detector, label, weight, text, start, end) {
  return { detector, label, weight, start, end, quote: text.slice(start, end) };
}

function overlaps(s, e, spans) {
  return spans.some(([a, b]) => !(e <= a || s >= b));
}

function* matches(rx, text) {
  rx.lastIndex = 0;
  for (const m of text.matchAll(rx)) yield m;
}

// --- Vocabulary -------------------------------------------------------------

export const BUZZWORDS = [
  "leverage", "leveraged", "leveraging", "spearheaded", "spearheading", "delve", "delving",
  "robust", "seamless", "seamlessly", "game-changing", "game changer", "game-changer",
  "transformative", "unlock", "unlocking", "unleash", "elevate", "elevating", "empower",
  "empowering", "synergy", "synergies", "holistic", "paradigm shift", "cutting-edge",
  "groundbreaking", "pivotal", "tapestry", "navigate the complexities", "ever-evolving",
  "landscape", "realm", "foster", "fostering", "harness", "harnessing", "streamline",
  "actionable insights", "deep dive", "thought leadership", "north star", "double down",
  "resonate", "resonates", "invaluable", "meticulous", "meticulously", "testament",
];

export const HOOK_PHRASES = [
  "here's the thing", "let that sink in", "unpopular opinion", "hot take",
  "in today's fast-paced world", "in today's digital age", "in today's world",
  "i'm humbled", "i am humbled", "humbled and honored", "thrilled to announce",
  "excited to announce", "i'm excited to share", "i am excited to share",
  "here's what i learned", "here's why", "here's how", "the truth is",
  "read that again", "stop scrolling", "agree?", "thoughts?", "what do you think?",
  "this is your sign", "the bottom line", "at the end of the day",
  "it's not rocket science", "the secret sauce", "buckle up", "spoiler alert", "plot twist",
];

const BUZZWORD_WEIGHT = 1.5;
const HOOK_WEIGHT = 4.0;

function phraseRegex(phrase) {
  // Escape regex syntax, and let a plain ' also match the typographic ’.
  const body = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("'", APOS);
  const tail = /[\p{L}\p{N}]$/u.test(phrase) ? E : "";
  return new RegExp(`${B}${body}${tail}`, "giu");
}

const byLengthDesc = (a, b) => b.length - a.length;
const BUZZ_RES = [...BUZZWORDS].sort(byLengthDesc).map(phraseRegex);
const HOOK_RES = [...HOOK_PHRASES].sort(byLengthDesc).map(phraseRegex);

export function detectPhrases(text) {
  const out = [];
  const taken = [];
  const groups = [
    [HOOK_RES, "hook_phrase", "Stock LinkedIn hook phrase", HOOK_WEIGHT],
    [BUZZ_RES, "buzzword", "AI-favoured buzzword", BUZZWORD_WEIGHT],
  ];
  // Hooks first and longer phrases first, so the most specific match wins.
  for (const [regexes, detector, label, weight] of groups) {
    for (const rx of regexes) {
      for (const m of matches(rx, text)) {
        const s = m.index, e = m.index + m[0].length;
        if (!overlaps(s, e, taken)) {
          taken.push([s, e]);
          out.push(finding(detector, label, weight, text, s, e));
        }
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// --- Structural patterns ----------------------------------------------------

const NOT_X_BUT_Y = [
  // "It's not X, it's Y" / "This isn't X. It's Y."
  new RegExp(
    `${B}(?:it|this|that)(?:${APOS}s not|\\s+is not|\\s+isn${APOS}t|\\s+wasn${APOS}t|\\s+was not)\\s+` +
      `[^.!?\\n]{1,60}?[.,;:\u2014\u2013-]\\s*(?:it|this|that|they)(?:${APOS}s|${APOS}re| is| are| was)${E}`,
    "giu",
  ),
  // "X isn't about Y. It's about Z."
  new RegExp(
    `${B}${WC}+\\s+(?:isn${APOS}t|is not|aren${APOS}t|are not)\\s+about\\s+[^.!?\\n]{1,50}?[.,;\u2014]\\s*` +
      `(?:it|they)(?:${APOS}s|${APOS}re| is| are)\\s+about${E}`,
    "giu",
  ),
  // "not just X, but Y"
  new RegExp(`${B}not (?:just|only|merely) [^.!?\\n]{1,50}?,?\\s+but(?: also)?${E}`, "giu"),
];

export function detectNotXButY(text) {
  const out = [];
  const seen = [];
  for (const rx of NOT_X_BUT_Y) {
    for (const m of matches(rx, text)) {
      const s = m.index, e = m.index + m[0].length;
      if (overlaps(s, e, seen)) continue;
      seen.push([s, e]);
      out.push(finding("not_x_but_y", "\"It's not X, it's Y\" contrast framing", 4.0, text, s, e));
    }
  }
  return out;
}

const WORD = `[A-Za-z]${WCH}*`;
const ITEM = `${WORD}(?: ${WORD})?`;
// "Fluent, specific, wrong."
const TRICOLON_COMMA = new RegExp(`${START}(${ITEM}, ${ITEM}, (?:and |or )?${ITEM}\\.)(?=\\s|$)`, "gmud");
// "Fast. Cheap. Reliable."
const TRICOLON_STACCATO = new RegExp(
  `${START}([A-Z]${WCH}*\\.[ \\t]+[A-Z]${WCH}*\\.[ \\t]+[A-Z]${WCH}*\\.)(?=\\s|$)`,
  "gmud",
);

export function detectTricolon(text) {
  const out = [];
  for (const rx of [TRICOLON_COMMA, TRICOLON_STACCATO]) {
    for (const m of matches(rx, text)) {
      const [s, e] = m.indices[1];
      out.push(finding("tricolon", "Punchy three-part fragment", 3.0, text, s, e));
    }
  }
  return out;
}

// Short question (<= 5 words) used as a reveal: "The result?" / "Why does this matter?"
const SHORT_Q = new RegExp(`${START}((?:${WCH}+[ \\t]+){0,4}${WCH}+\\?)`, "gmud");

function hasAnswerAfter(text, pos) {
  // A reveal question is followed by more prose, not just emoji / hashtags.
  return /[A-Za-z]/.test(text.slice(pos).replace(/#[\p{L}\p{N}_]+/gu, ""));
}

export function detectRhetoricalQuestions(text) {
  const out = [];
  const lead = text.length - text.trimStart().length;
  const firstLine = text.slice(lead).split("\n", 1)[0].trimEnd();
  if (firstLine.endsWith("?") && hasAnswerAfter(text, lead + firstLine.length)) {
    out.push(finding("rhetorical_hook", "Opens with a rhetorical-question hook", 3.0,
      text, lead, lead + firstLine.length));
  }
  for (const m of matches(SHORT_Q, text)) {
    const [s, e] = m.indices[1];
    if (!hasAnswerAfter(text, e)) continue; // a closing question is an engagement ask, not a reveal
    if (overlaps(s, e, out.map((f) => [f.start, f.end]))) continue;
    out.push(finding("rhetorical_hook", "Short rhetorical question used as a reveal", 2.5, text, s, e));
  }
  return out;
}

// Short lead-in ending in a colon that sets up a reveal: "The test is cheap:"
const COLON_REVEAL = new RegExp(`${START}([A-Z][^.!?:\\n]{2,45}:)(?!\\d)(?=[ \\t]*\\S|[ \\t]*$)`, "gmud");
const COLON_EXCLUDE = /^(?:note|ps|p\.s|edit|update|source|link|tl;?dr|via|cc)\b/i;

export function detectColonReveal(text) {
  const out = [];
  for (const m of matches(COLON_REVEAL, text)) {
    const lead = m[1];
    if (COLON_EXCLUDE.test(lead) || lead.trim().split(/\s+/).length > 7) continue;
    const [s, e] = m.indices[1];
    out.push(finding("colon_reveal", "Colon set-up line before a reveal", 2.0, text, s, e));
  }
  return out;
}

const EMOJI = "[\\u{1F300}-\\u{1FAFF}\\u2600-\\u27BF\\u2B50\\u2B06]\\uFE0F?";
const LINE_EMOJI = new RegExp(`^[ \\t]*(${EMOJI}|\u2192|->)`, "gmud");
const ANY_EMOJI = new RegExp(EMOJI, "gu");

export function detectDecorativeEmoji(text) {
  const out = [];
  for (const m of matches(LINE_EMOJI, text)) {
    const [s, e] = m.indices[1];
    out.push(finding("emoji_bullet", "Emoji / arrow used as a bullet", 1.5, text, s, e));
  }
  const bulletStarts = new Set(out.map((f) => f.start));
  const inline = [...matches(ANY_EMOJI, text)].filter((m) => !bulletStarts.has(m.index));
  if (inline.length >= 3) {
    for (const m of inline) {
      out.push(finding("emoji_decor", "Decorative emoji", 0.5, text, m.index, m.index + m[0].length));
    }
  }
  return out;
}

export function detectEmDash(text) {
  const hits = [...text.matchAll(/\u2014/g)];
  if (hits.length < 2) return [];
  return hits.map((m) => finding("em_dash", "Em dash (heavily over-used by LLMs)", 1.0, text, m.index, m.index + 1));
}

const HASHTAG = new RegExp(`(?<!${WC})#${WC}+`, "gu");

export function detectHashtags(text) {
  const hits = [...matches(HASHTAG, text)];
  if (hits.length < 3) return [];
  return hits.map((m) => finding("hashtag", "Hashtag stuffing", 0.5, text, m.index, m.index + m[0].length));
}

// Many one-sentence paragraphs separated by blank lines ("broetry").
export function detectBroetry(text) {
  const paras = [...text.matchAll(/[^\n]*\S[^\n]*(?:\n[^\n]*\S[^\n]*)*/g)].map((m) => [m.index, m.index + m[0].length]);
  if (paras.length < 5) return [];
  const oneLiners = paras.filter(([s, e]) => {
    const p = text.slice(s, e);
    return !p.includes("\n") && (p.match(/[.!?](?:\s|$)/g) || []).length <= 1 && p.trim().split(/\s+/).length <= 18;
  });
  if (oneLiners.length / paras.length < 0.6) return [];
  const [s, e] = oneLiners[0];
  const label = `Broetry: ${oneLiners.length}/${paras.length} paragraphs are single short lines`;
  return [finding("broetry", label, 3.0, text, s, e)];
}

export const DETECTORS = [
  detectPhrases,
  detectNotXButY,
  detectTricolon,
  detectRhetoricalQuestions,
  detectColonReveal,
  detectDecorativeEmoji,
  detectEmDash,
  detectHashtags,
  detectBroetry,
];

const REVEAL_DETECTORS = new Set(["rhetorical_hook", "colon_reveal"]);

export function runAll(text) {
  let findings = DETECTORS.flatMap((det) => det(text));
  // Don't double-count a stock hook ("Unpopular opinion:", "Agree?") as a reveal pattern too.
  const hooks = findings.filter((f) => f.detector === "hook_phrase").map((f) => [f.start, f.end]);
  findings = findings.filter((f) => !REVEAL_DETECTORS.has(f.detector) || !overlaps(f.start, f.end, hooks));
  return findings.sort((a, b) => a.start - b.start || b.end - a.end);
}
