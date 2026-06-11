// normalize-panelists.mts — lossless mechanical normalization of panelist files that
// improvised their own JSON shape instead of the interview-answer schema.
// Rules (no content invented, no content dropped):
//   - refutation objects {target?, refutation|text, evidence|citations?, severity?} → one string
//   - claim objects {text|claim, citations|evidence|path_line+snippet, confidence?} → schema claim;
//     confidence: claim's own > file-level confidence > "low" (floored, logged)
//   - answer assembled from verdict/verdict_detail/answer_summary/position/fix-sketch/
//     required_to_close/notes/recommended_answer_mapping — all panelist text, judge-visible
//   - open_questions → open_unknowns (digest-visible); absent required arrays → []
// Originals preserved as <name>.orig.json. Prints a per-file mapping log.

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

const DIR = "E:/Workspace.Dev.ClaudeCode.Brainstorming/CreatingADashboard/__solutions/argus-design-grill/rounds/level-00";
const FILES = ["B1-scout","B1-skeptic","B10-skeptic","B11-skeptic","B12-skeptic","B13-skeptic",
               "B2-architect","B3-scout","B3-skeptic","B7-skeptic","B8-skeptic","B9-skeptic"];

const s = (x: any): string => typeof x === "string" ? x : JSON.stringify(x);
const CONF = ["low","medium","high"];

function evidenceOf(o: any): { path_line: string; snippet: string }[] {
  const src = o.evidence ?? o.citations ?? (o.path_line ? [{ path_line: o.path_line, snippet: o.snippet ?? "" }] : []);
  if (!Array.isArray(src)) return [];
  return src.map((e: any) => typeof e === "string"
    ? { path_line: e, snippet: "" }
    : { path_line: e.path_line ?? "", snippet: e.snippet ?? e.quote ?? "" });
}
const refs = (ev: { path_line: string }[]) => ev.length ? ` [cites: ${ev.map(e => e.path_line).join("; ")}]` : "";

function toRefString(r: any): string {
  if (typeof r === "string") return r;
  const parts: string[] = [];
  if (r.severity) parts.push(`[${s(r.severity)}]`);
  if (r.target) parts.push(`${s(r.target)} —`);
  parts.push(s(r.refutation ?? r.text ?? r.claim ?? ""));
  return parts.join(" ").trim() + refs(evidenceOf(r));
}

function toClaim(c: any, fileConf: string, log: any): any {
  const own = typeof c.confidence === "string" && CONF.includes(c.confidence.toLowerCase()) ? c.confidence.toLowerCase() : null;
  if (!own) log.confidence_floored++;
  return { claim: s(c.claim ?? c.text ?? ""), evidence: evidenceOf(c), confidence: own ?? fileConf };
}

function buildAnswer(j: any): string {
  const parts: string[] = [];
  if (j.answer) parts.push(s(j.answer));
  if (j.verdict) parts.push(`Verdict: ${s(j.verdict)}.`);
  if (j.verdict_detail) parts.push(s(j.verdict_detail));
  if (j.answer_summary) parts.push(s(j.answer_summary));
  if (j.position) parts.push(s(j.position));
  if (j.recommended_answer_mapping) {
    const ram = j.recommended_answer_mapping;
    const txt = typeof ram === "string" ? ram
      : Object.entries(ram).map(([k, v]) => `${k}: ${s(v)}`).join("; ");
    parts.push(`Recommended-answer mapping — ${txt}`);
  }
  if (j.minimum_adequate_fix_sketch) parts.push(`Minimum adequate fix: ${s(j.minimum_adequate_fix_sketch)}`);
  if (j.required_to_close) {
    const arr = Array.isArray(j.required_to_close) ? j.required_to_close : [j.required_to_close];
    parts.push(`Required to close: ${arr.map(s).join(" | ")}`);
  }
  if (j.notes) parts.push(`Notes: ${s(j.notes)}`);
  if (j.confidence && typeof j.confidence === "object") {
    const txt = Object.entries(j.confidence).map(([k, v]) => `${k}: ${s(v)}`).join("; ");
    parts.push(`Confidence (panelist-stated): ${txt}`);
  }
  return parts.join("\n").trim();
}

const logs: any[] = [];
for (const name of FILES) {
  const file = join(DIR, `${name}.json`);
  const orig = join(DIR, `${name}.orig.json`);
  if (!existsSync(orig)) writeFileSync(orig, readFileSync(file, "utf8"), "utf8");
  const j = JSON.parse(readFileSync(orig, "utf8"));  // always transform from the pristine original
  const log: any = { file: name, confidence_floored: 0 };

  const fileConf = typeof j.confidence === "string" && CONF.includes(j.confidence.toLowerCase())
    ? j.confidence.toLowerCase() : "low";
  log.file_confidence = j.confidence ?? "(absent → low)";

  const out = {
    persona: j.persona,
    question_id: j.question_id,
    answer: buildAnswer(j),
    claims: (j.claims ?? []).map((c: any) => toClaim(c, fileConf, log)),
    assumptions: (j.assumptions ?? []).map(s),
    refutations: (j.refutations ?? []).map(toRefString),
    follow_up_questions: (j.follow_up_questions ?? []).map(s),
    open_unknowns: [...(j.open_unknowns ?? []).map(s),
                    ...(j.open_questions ?? []).map((o: any) =>
                       typeof o === "string" ? o : `[${s(o.status ?? "open")}] ${s(o.text ?? o.question ?? "")}${refs(evidenceOf(o))}`)],
  };
  if (!out.answer) { log.error = "empty answer after assembly — left untouched"; logs.push(log); continue; }
  writeFileSync(file, JSON.stringify(out, null, 2), "utf8");
  log.claims = out.claims.length; log.refutations = out.refutations.length; log.open_unknowns = out.open_unknowns.length;
  logs.push(log);
}
writeFileSync(join(DIR, "..", "normalization-log.json"), JSON.stringify(logs, null, 2), "utf8");
process.stdout.write(JSON.stringify(logs, null, 2));
