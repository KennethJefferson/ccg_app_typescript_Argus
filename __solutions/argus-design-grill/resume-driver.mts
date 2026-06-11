// resume-driver.ts — replay-based state advance for the argus-design-grill run.
// The Windows-Update crash left state as durable artifacts only (oplog seed, panelist
// JSONs, 55 raw responses). This driver replays them through the skill's OWN kernel
// (tree-state.ts) every invocation — branch status is only ever written by applyRuling.
//
//   node <tsx> resume-driver.ts attach   → seed → validate/verify/attach panels →
//                                          apply any existing rulings → write tree.json +
//                                          judge prompts for chunks still lacking rulings
//   node <tsx> resume-driver.ts apply    → same replay; prints post-apply frontier
//
// Phases are appended here as the grill advances (round 2 / spawned children).

import { readFileSync, writeFileSync, existsSync, readdirSync } from "fs";
import { join } from "path";

const LIB = "file:///C:/Users/Tony%20Baloney/.claude/skills/grill-team-CCworkflow/lib";
const { TreeState } = await import(`${LIB}/tree-state.ts`);
const { getProfile } = await import(`${LIB}/budget.ts`);
const { buildDigest, chunkFrontier, estimateTokens } = await import(`${LIB}/judge-batch.ts`);
const { loadSchema, validateAgainstSchema } = await import(`${LIB}/schema-validate.ts`);
const { verifyAnswerCitations } = await import(`${LIB}/citation-verify.ts`);
const { validateRulingBatch } = await import(`${LIB}/ruling-validate.ts`);

const GRILL = "E:/Workspace.Dev.ClaudeCode.Brainstorming/CreatingADashboard/__solutions/argus-design-grill";
const SKILL = "C:/Users/Tony Baloney/.claude/skills/grill-team-CCworkflow";
const SNAPSHOT_ROOT = join(GRILL, "evidence", "snapshot");
const MODE = "standard";
const SUBJECT = "argus-dashboard-design";

// Each phase: a panel dir whose answers are attached, then its rulings applied in chunk order.
const PHASES = [
  { name: "phase1", panelDir: join(GRILL, "rounds", "level-00") },
];

const cmd = process.argv[2] ?? "attach";
const profile = getProfile(MODE);
const answerSchema = loadSchema("interview-answer");

// --- seed from the oplog's seed op (pristine, survives tree.json rewrites) ---
const oplog = readFileSync(join(GRILL, "oplog.jsonl"), "utf8")
  .split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
const seedOp = oplog.find(o => o.op === "seed");
if (!seedOp) throw new Error("no seed op in oplog.jsonl");
const tree = new TreeState(MODE, SUBJECT, profile);
tree.seed(seedOp.specs);

const report: any = { cmd, phases: [], schema_failures: [], dropped_claims: [], frontier: [], judge_prompts: [] };

const judgeTemplate = readFileSync(join(SKILL, "prompts", "judge.md"), "utf8");
const evidenceText = readFileSync(join(GRILL, "evidence", "DESIGN.numbered.txt"), "utf8");

function stripFences(s: string): string {
  const t = s.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(t);
  return m ? m[1] : t;
}

for (const phase of PHASES) {
  const ph: any = { name: phase.name, attached: 0, files: 0, chunks: [] };

  // 1. attach: validate + citation-verify every panelist file in this phase's dir
  const byBranch = new Map<string, any[]>();
  for (const f of readdirSync(phase.panelDir).filter(f => /^B\d+-[a-z]+\.json$/.test(f))) {
    ph.files++;
    let ans: any;
    try { ans = JSON.parse(readFileSync(join(phase.panelDir, f), "utf8")); }
    catch (e: any) { report.schema_failures.push({ file: f, error: `json_parse: ${e.message}` }); continue; }
    const v = validateAgainstSchema(ans, answerSchema);
    if (!v.ok) { report.schema_failures.push({ file: f, error: v.errors.slice(0, 3).join("; ") }); continue; }
    const cite = verifyAnswerCitations(SNAPSHOT_ROOT, ans);
    if (cite.dropped.length) report.dropped_claims.push({ file: f, kept: cite.valid_claims.length, dropped: cite.dropped.length });
    ans.claims = cite.valid_claims;
    if (!byBranch.has(ans.question_id)) byBranch.set(ans.question_id, []);
    byBranch.get(ans.question_id)!.push(ans);
  }
  for (const [id, answers] of byBranch) {
    if (tree.get(id)) { tree.attachPanel(id, answers); ph.attached++; }
    else report.schema_failures.push({ file: `(branch ${id})`, error: "unknown branch id" });
  }

  // 2. chunk the open frontier and apply this phase's rulings where present
  const frontier = tree.frontier();
  const chunks = chunkFrontier(frontier, profile);
  chunks.forEach((chunk: any[], i: number) => {
    const n = i + 1;
    const ids = chunk.map(b => b.id);
    const respFile = join(GRILL, "raw", `rulings-${phase.name}-chunk${n}-response.md`);
    const promptFile = join(GRILL, "rounds", `judge-${phase.name}-chunk${n}-prompt.md`);
    const c: any = { chunk: n, ids, hasResponse: existsSync(respFile) };

    if (c.hasResponse) {
      const raw = stripFences(readFileSync(respFile, "utf8"));
      const outcome = validateRulingBatch(raw, ids);
      if (outcome.ok) {
        for (const r of outcome.rulings) {
          const res = tree.applyRuling(r.question_id, r);
          if (!res.ok) c.apply_error = `${r.question_id}: ${res.error}`;
        }
        c.applied = outcome.rulings.map((r: any) => `${r.question_id}=${r.status}`);
      } else {
        c.invalid = { reason: outcome.reason, errors: (outcome as any).errors?.slice(0, 3) };
      }
    } else {
      const digests = chunk.map(b => buildDigest(b)).join("\n\n");
      const prompt = judgeTemplate.replace("{{digests}}", digests).replace("{{evidence}}", evidenceText);
      writeFileSync(promptFile, prompt, "utf8");
      c.promptFile = promptFile;
      c.prompt_tokens_est = estimateTokens(prompt);
      report.judge_prompts.push(promptFile);
    }
    ph.chunks.push(c);
  });
  report.phases.push(ph);
}

report.frontier = tree.frontier().map((b: any) => `${b.id}(d${b.depth},r${b.rounds})`);
report.statuses = tree.all().map((b: any) => `${b.id}=${b.status}`);
report.terminated = tree.terminated();
writeFileSync(join(GRILL, "tree.json"), JSON.stringify(tree.toJSON(), null, 2), "utf8");
process.stdout.write(JSON.stringify(report, null, 2));
