// render-report.mts — produce grill-report.md from the kernel's own renderer, off the
// replayed tree (round 1, all 13 branches ruled contested). Coverage section is sourced
// from 55's coverage-skeptic if present, else marked not-run (the run paused before Phase F).

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

const LIB = "file:///C:/Users/Tony%20Baloney/.claude/skills/grill-team-CCworkflow/lib";
const { renderReport } = await import(`${LIB}/report-render.ts`);

const GRILL = "E:/Workspace.Dev.ClaudeCode.Brainstorming/CreatingADashboard/__solutions/argus-design-grill";
const tree = JSON.parse(readFileSync(join(GRILL, "tree.json"), "utf8"));
const manifest = JSON.parse(readFileSync(join(GRILL, "evidence", "coverage-manifest.json"), "utf8"));
const covFile = join(GRILL, "raw", "coverage-skeptic-response.md");
const coverage_gaps = existsSync(covFile)
  ? readFileSync(covFile, "utf8")
  : "_Coverage audit (Phase F) not run — the grill was paused after round 1 by user request. "
    + "All 13 branches carry a round-1 55 ruling (status: contested); none reached a final resolved/won't-fix verdict. "
    + "See grill-report-narrative.md for the human-readable synthesis._";

const run_manifest = {
  mode: tree.mode,
  subject: tree.subject,
  branches_total: tree.branches.length,
  rulings_applied: tree.branches.filter((b: any) => b.ruling).length,
  judge_model: "55 / codex-gpt-5.5 (external, via PI team-bridge)",
  bridge_run_id: "01KTR9EKNY4ZCBCAHZG9XCFHE7",
  fifty_five_calls: 4,
  panel_personas: ["architect", "skeptic", "scout", "implementer (cost/build branches)"],
  rounds_completed: 1,
  paused: "after round 1, by user request (no-budget-limits; chose to stop and consolidate a deliverable)",
  note: "12 panelist files were improvised-shape and mechanically normalized (originals: rounds/level-00/*.orig.json; log: rounds/normalization-log.json). Run reconstructed from durable artifacts after a Windows-Update crash mid-run.",
};

const md = renderReport(tree, { manifest, coverage_gaps, run_manifest });
writeFileSync(join(GRILL, "grill-report.md"), md, "utf8");
process.stdout.write(`grill-report.md written: ${md.length} chars, ${tree.branches.filter((b:any)=>b.ruling).length}/${tree.branches.length} branches ruled\n`);
