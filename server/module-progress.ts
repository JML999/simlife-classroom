import {bankDetailsFor} from "./bank-details.js";
import { cleanPractice, practiceKind } from "./banking-practice.js";
import { practiceEvidence } from "../shared/banking-practice.js";
import { cleanBankingResponse, bankingEvidence } from "./banking-basics.js";
import { cleanCheckup } from "./financial-checkup.js";
import { checkupParts } from "../shared/financial-checkup.js";
import { loadDirectory } from "./quotes.js";
import { educationState } from "./education.js";
import { bondMissionState, bondAnswerEvidence, cleanBondResponse } from "./bonds.js";
/**
 * Per-student module progress for the teacher dashboard.
 *
 * Two views, CodeWorld-style:
 *   moduleProgress(classId)   — roster columns: how many modules each student
 *                               has started / submitted.
 *   studentModuleDetail(id)   — the profile drawer: one row per module with a
 *                               collapsed summary (submitted? N/M parts) plus
 *                               the granular evidence for the expanded view
 *                               (sort ticker grid, mission goals + write-up).
 *
 * Status meanings:
 *   not_started — nothing recorded (no draft, no submission, no mission signal)
 *   in_progress — sort draft saved, or some mission goal already met
 *   submitted   — at least one sort submission, or a mission submission
 *
 * Drafts count as "started" but never as "submitted" — only an explicit
 * Submit does (same rule the student side follows).
 */

import { q, one } from "./db.js";
import { classModuleCatalog, hiddenClassModuleKeys } from "./class-modules.js";
import { getActivity, attemptsFor, draftFor, answerKeyFor } from "./sorting.js";
import { collegeDraftFor, collegePartsDone, collegePartsTotal, collegeResponseVersion } from "./college.js";
import { getClassPost, portfolioMissionState, etfMissionState, latestClassPostSubmission } from "./class-posts.js";

export type ModuleStatus = "not_started" | "in_progress" | "submitted";

export interface ModuleSummary {
  key: string;
  kind: "sort" | "post";
  id: string;
  moduleNumber: number;
  title: string;
  container?: "investing" | "college" | "banking";
  status: ModuleStatus;
  partsDone: number;
  partsTotal: number;
  partsLabel: "placed" | "correct" | "goals" | "answers" | "sections";
  detail?: Record<string, any>;
}

interface StudentRef { id: string; classId: string | null }

async function studentsIn(classId: string | null): Promise<StudentRef[]> {
  return classId
    ? q<any>(`SELECT id, class_id AS classId FROM users WHERE role = 'student' AND class_id = ? ORDER BY name`, [classId])
    : q<any>(`SELECT id, class_id AS classId FROM users WHERE role = 'student' ORDER BY name`);
}

/** Modules the students of this class actually see (hidden ones excluded). */
async function visibleCatalog(classId: string | null) {
  const [catalog, hidden] = await Promise.all([classModuleCatalog(classId), hiddenClassModuleKeys(classId)]);
  return catalog.filter((m) => !hidden.has(m.key));
}

function missionGoalsMet(checks: Record<string, boolean>): number {
  return Object.values(checks).filter(Boolean).length;
}

/**
 * Roster feed: started / completed counts per student across visible modules.
 * Batched: two grouped queries for sorts, one for missions, and live mission
 * state only for students who have not submitted (the ledger read per student).
 */
async function progressForGroup(classId: string | null, students: StudentRef[]): Promise<{
  modules: { key: string; title: string; moduleNumber: number; kind: string }[];
  students: Record<string, { assigned: number; started: number; completed: number }>;
}> {
  const modules = await visibleCatalog(classId);
  const out: Record<string, { assigned: number; started: number; completed: number }> = {};
  for (const s of students) out[s.id] = { assigned: modules.length, started: 0, completed: 0 };

  const sortIds = modules.filter((m) => m.kind === "sort").map((m) => m.id);
  const postIds = modules.filter((m) => m.kind === "post").map((m) => m.id);

  const submittedSorts: Record<string, Set<string>> = {}; // userId -> activityIds
  const draftedSorts: Record<string, Set<string>> = {};
  const submittedPosts: Record<string, Set<string>> = {};
  const earlierPosts: Record<string, Set<string>> = {};
  const draftedPosts: Record<string, Set<string>> = {};

  if (sortIds.length) {
    const marks = sortIds.map(() => "?").join(",");
    const subs = await q<{ activity_id: string; user_id: string }>(
      `SELECT DISTINCT activity_id, user_id FROM sort_submissions WHERE activity_id IN (${marks})`, sortIds,
    );
    const drafts = await q<{ activity_id: string; user_id: string }>(
      `SELECT DISTINCT activity_id, user_id FROM sort_drafts WHERE activity_id IN (${marks})`, sortIds,
    );
    for (const r of subs) (submittedSorts[r.user_id] ??= new Set()).add(r.activity_id);
    for (const r of drafts) (draftedSorts[r.user_id] ??= new Set()).add(r.activity_id);
  }
  if (postIds.length) {
    const marks = postIds.map(() => "?").join(",");
    const subs = await q<{ post_id: string; user_id: string; response: string; kind: string; spec: string }>(
      `SELECT s.post_id, s.user_id, s.response, p.kind, p.spec FROM class_post_submissions s JOIN class_posts p ON p.id = s.post_id WHERE s.post_id IN (${marks})`, postIds,
    );
    const drafts = await q<{post_id:string;user_id:string}>(`SELECT post_id,user_id FROM class_post_drafts WHERE post_id IN (${marks})`,postIds);
    for (const r of drafts) (draftedPosts[r.user_id] ??= new Set()).add(r.post_id);
    for (const r of subs) {
      (earlierPosts[r.user_id] ??= new Set()).add(r.post_id);
      if (r.kind === "college_pathways" && JSON.parse(r.response).version !== collegeResponseVersion({ spec: JSON.parse(r.spec || "{}") })) continue;
      (submittedPosts[r.user_id] ??= new Set()).add(r.post_id);
    }
  }

  // Progress needs only presence of current stocks/funds, not a full priced
  // portfolio or cost basis for each student and each assignment. One grouped
  // ledger read covers the roster, including partial/full exits and rebuys.
  const heldKinds = new Map<string, Set<string>>();
  if (students.length && modules.some(m => m.kind === "post" && ["portfolio_mission","etf_mission","bond_mission"].includes(m.postKind || ""))) {
    const marks=students.map(()=>"?").join(",");
    const held=await q<{user_id:string;ticker:string}>(`SELECT a.user_id,l.ticker FROM ledger l JOIN accounts a ON a.id=l.account_id
      WHERE a.user_id IN (${marks}) AND l.ticker IS NOT NULL AND l.kind IN ('buy','sell')
      GROUP BY a.user_id,l.ticker HAVING SUM(l.qty_micro)>0`,students.map(s=>s.id));
    const directory=new Map(loadDirectory().map(s=>[s.ticker,s]));
    for(const row of held){
      const security=directory.get(row.ticker);if(!security)continue;
      const kinds=heldKinds.get(row.user_id)??new Set<string>();
      kinds.add(security.kind);
      if(security.kind==="ETF" && security.assetClass==="BOND")kinds.add("BOND");
      heldKinds.set(row.user_id,kinds);
    }
  }
  const liveMissionStarted: Record<string, Set<string>> = {};
  for(const mod of modules.filter(m=>m.kind==="post")){
    for(const student of students){
      if(submittedPosts[student.id]?.has(mod.id))continue;
      const kinds=heldKinds.get(student.id);
      const started=draftedPosts[student.id]?.has(mod.id)
        || (mod.postKind==="college_pathways" && earlierPosts[student.id]?.has(mod.id))
        || (mod.postKind==="portfolio_mission" && kinds?.has("STOCK"))
        || (mod.postKind==="etf_mission" && kinds?.has("ETF"))
        || (mod.postKind==="bond_mission" && kinds?.has("BOND"));
      if(started)(liveMissionStarted[student.id]??=new Set()).add(mod.id);
    }
  }

  const mark = (userId: string, submitted: boolean) => {
    const row = out[userId];
    if (!row) return;
    row.started += 1;
    if (submitted) row.completed += 1;
  };

  for (const s of students) {
    for (const id of sortIds) {
      const sub = submittedSorts[s.id]?.has(id);
      const draft = draftedSorts[s.id]?.has(id);
      if (sub || draft) mark(s.id, !!sub);
    }
    for (const id of postIds) {
      const sub = submittedPosts[s.id]?.has(id);
      const live = liveMissionStarted[s.id]?.has(id);
      if (sub || live) mark(s.id, !!sub);
    }
  }

  return {
    modules: modules.map((m) => ({ key: m.key, title: m.title, moduleNumber: m.moduleNumber, kind: m.kind })),
    students: out,
  };
}

export async function moduleProgress(classId: string | null): Promise<{
  modules: { key: string; title: string; moduleNumber: number; kind: string }[];
  students: Record<string, { assigned: number; started: number; completed: number }>;
}> {
  const students = await studentsIn(classId);
  if (classId) return progressForGroup(classId, students);

  // “All students” still respects each student's own period visibility. A
  // global catalog would over-count modules hidden from one class and miss
  // modules published only to another, so calculate once per class group.
  const groups = new Map<string | null, StudentRef[]>();
  for (const student of students) {
    const group = groups.get(student.classId) ?? [];
    group.push(student); groups.set(student.classId, group);
  }
  const allModules = new Map<string, { key: string; title: string; moduleNumber: number; kind: string }>();
  const progress: Record<string, { assigned: number; started: number; completed: number }> = {};
  for (const [groupClassId, groupStudents] of groups) {
    const group = await progressForGroup(groupClassId, groupStudents);
    for (const module of group.modules) allModules.set(module.key, module);
    Object.assign(progress, group.students);
  }
  return {
    modules: [...allModules.values()].sort((a, b) => a.moduleNumber - b.moduleNumber || a.key.localeCompare(b.key)),
    students: progress,
  };
}

/** Drawer feed: one summary row per module for one student, detail included. */
export async function studentModuleDetail(userId: string): Promise<ModuleSummary[]> {
  const user = await one<{ class_id: string | null }>(`SELECT class_id FROM users WHERE id = ?`, [userId]);
  const modules = await visibleCatalog(user?.class_id ?? null);
  const out: ModuleSummary[] = [];

  for (const mod of modules) {
    if (mod.kind === "sort") {
      const act = await getActivity(mod.id);
      if (!act) continue;
      const attempts = await attemptsFor(act.id, userId);
      const draft = attempts.length ? null : await draftFor(act.id, userId);
      const best = attempts.reduce((b: any, r: any) => (!b || r.correct_count > b.correct_count ? r : b), null);
      const total = act.tokens.length;
      const draftPlaced = draft ? Object.keys(draft.placements).length : 0;
      const status: ModuleStatus = attempts.length ? "submitted" : draft ? "in_progress" : "not_started";
      out.push({
        key: mod.key, kind: "sort", id: mod.id, moduleNumber: mod.moduleNumber, title: mod.title,
        status,
        partsDone: attempts.length && best ? best.correct_count : draftPlaced,
        partsTotal: total,
        partsLabel: attempts.length ? "correct" : "placed",
        detail: {
          attempts: attempts.length,
          lastAt: attempts.length ? attempts[0].created_at : null, // attemptsFor orders DESC
          bestCorrect: best ? best.correct_count : null,
          answerKey: answerKeyFor(act),
          bestPlacements: best ? JSON.parse(best.placements) : null,
          tokens: act.tokens.map((t: any) => String(t.ticker)),
          hasDraft: !!draft,
          draftPlaced,
        },
      });
    } else {
      const post = await getClassPost(mod.id);
      if (!post) continue;
      const submission = await latestClassPostSubmission(post.id, userId);
      const draft = await collegeDraftFor(post.id, userId);
      if (post.kind === "presentation_investing") {
        const draft=await collegeDraftFor(post.id,userId),response=submission?.response??draft?.response??{allocations:[]};
        const allocated=(response.allocations||[]).reduce((sum:number,p:any)=>sum+p.cents,0);
        out.push({...mod,status:submission?"submitted":draft?"in_progress":"not_started",partsDone:Math.min(500,allocated/100),partsTotal:500,partsLabel:"answers",detail:{missionKind:"presentation_investing",submittedAt:submission?.createdAt??null,draftAt:draft?.updatedAt??null,response,evidence:submission?.evidence}});
        continue;
      }
      if (post.kind === "banking_practice") {
        const response=submission?.response??draft?.response??null;
        const evidence=submission?.evidence??practiceEvidence(practiceKind(post),cleanPractice(post,response),practiceKind(post)==="direct_deposit"?await bankDetailsFor(userId):undefined);
        out.push({...mod,status:submission?"submitted":draft?"in_progress":"not_started",partsDone:evidence.answered,partsTotal:evidence.total,partsLabel:"answers",detail:{missionKind:"banking_practice",practice:practiceKind(post),submittedAt:submission?.createdAt??null,draftAt:draft?.updatedAt??null,response,evidence:submission?.evidence}});continue;
      }
      if (post.kind === "banking_basics") {
        const response = submission?.response ?? draft?.response ?? null;
        const evidence = submission?.evidence ?? bankingEvidence(cleanBankingResponse(response));
        out.push({...mod,status:submission?"submitted":draft?"in_progress":"not_started",partsDone:evidence.answered,partsTotal:5,partsLabel:"answers",detail:{missionKind:"banking_basics",submittedAt:submission?.createdAt??null,draftAt:draft?.updatedAt??null,response,evidence:submission?.evidence}});
        continue;
      }
      if (post.kind === "financial_checkup") {
        const response = submission?.response ?? draft?.response ?? null;
        out.push({...mod,status:submission?"submitted":draft?"in_progress":"not_started",partsDone:checkupParts(cleanCheckup(response)),partsTotal:5,partsLabel:"answers",detail:{missionKind:"financial_checkup",submittedAt:submission?.createdAt??null,draftAt:draft?.updatedAt??null,response,evidence:submission?.evidence}});
        continue;
      }
      if (post.kind === "bond_mission") {
        const live = await bondMissionState(post,userId);
        const response = submission?.response ?? draft?.response ?? null;
        const evidence = submission?.evidence ?? bondAnswerEvidence(cleanBondResponse(response),live);
        out.push({ key:mod.key,kind:"post",id:mod.id,moduleNumber:mod.moduleNumber,container:"investing",title:mod.title,
          status:submission?"submitted":draft||live.met?"in_progress":"not_started",partsDone:evidence.answered+Number(evidence.selectedHeld)+Number(evidence.explained),partsTotal:7,partsLabel:"answers",
          detail:{missionKind:"bond_mission",submittedAt:submission?.createdAt??null,draftAt:draft?.updatedAt??null,response,evidence,liveBonds:live.bonds} });
        continue;
      }
      if (post.kind === "college_pathways") {
        const currentSubmission = submission?.response?.version === collegeResponseVersion(post) ? submission : null;
        const response = currentSubmission?.response ?? draft?.response ?? submission?.response ?? null;
        out.push({ key: mod.key, kind: "post", id: mod.id, moduleNumber: mod.moduleNumber, container: "college", title: mod.title,
          status: currentSubmission ? "submitted" : draft || submission ? "in_progress" : "not_started", partsDone: response?.version === collegeResponseVersion(post) ? collegePartsDone(response) : 0, partsTotal: collegeResponseVersion(post) === 4 ? 2 : 5, partsLabel: "sections",
          detail: { missionKind: "college_pathways", submittedAt: currentSubmission?.createdAt ?? null, earlierSubmittedAt: submission && !currentSubmission ? submission.createdAt : null, draftAt: draft?.updatedAt ?? null, response, ...(collegeResponseVersion(post) === 4 ? { education: await educationState(userId) } : {}) } });
        continue;
      }
      if (post.kind === "etf_mission") {
        const state = await etfMissionState(post, userId);
        const saved = submission?.evidence ?? state;
        out.push({
          key: mod.key, kind: "post", id: mod.id, moduleNumber: mod.moduleNumber, title: mod.title,
          status: submission ? "submitted" : draft || state.etfs.length ? "in_progress" : "not_started",
          partsDone: Math.min(saved.qualifyingEtfs?.length ?? 0, 2), partsTotal: 2, partsLabel: "goals",
          detail: { missionKind: "etf_mission", submittedAt: submission?.createdAt ?? null,
            heldEtfs: saved.etfs, qualifyingEtfs: saved.qualifyingEtfs, liveEtfs: state.etfs, response: submission?.response ?? draft?.response ?? null, draftAt: draft?.updatedAt ?? null },
        });
        continue;
      }
      const state = await portfolioMissionState(post, userId);
      const evidence = submission?.evidence ?? null;
      const response = submission?.response ?? draft?.response ?? null;
      const checks = {
        companies: evidence?.checks?.companies ?? state.checks.companies,
        sectors: evidence?.checks?.sectors ?? state.checks.sectors,
      };
      const counts = evidence?.counts ?? state.counts;
      const goalsTotal = Object.keys(state.checks).length;
      const goalsDone = missionGoalsMet(checks);
      const status: ModuleStatus = submission ? "submitted" : draft || state.counts.companies > 0 ? "in_progress" : "not_started";
      out.push({
        key: mod.key, kind: "post", id: mod.id, moduleNumber: mod.moduleNumber, title: mod.title,
        status,
        partsDone: goalsDone, partsTotal: goalsTotal, partsLabel: "goals",
        detail: {
          submittedAt: submission?.createdAt ?? null, draftAt: draft?.updatedAt ?? null,
          checks, counts,
          targets: state.targets,
          liveChecks: state.checks,
          liveCounts: state.counts,
          picks: response?.picks ?? null,
          reflection: response?.reflection ?? null,
        },
      });
    }
  }
  return out;
}
