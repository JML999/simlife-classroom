import "./env.js";
import os from "node:os";
import path from "node:path";
import { before, test } from "node:test";
import assert from "node:assert/strict";
process.env.SIMLIFE_DB_PATH=path.join(os.tmpdir(),`simlife-checkup-${process.pid}.db`);
delete process.env.SIMLIFE_DATABASE_URL;
const db=await import("./db.js"),checkup=await import("./financial-checkup.js"),posts=await import("./class-posts.js"),modules=await import("./class-modules.js"),progress=await import("./module-progress.js"),drafts=await import("./module-drafts.js"),shared=await import("../shared/financial-checkup.js");
const post=async()=>(await posts.getClassPost(shared.CHECKUP_POST_ID))!;
before(async()=>{await db.initSchema();for(const c of ["checkup-class","other"])await db.run(`INSERT INTO classes(id,name,join_code,created_at) VALUES (?,?,?,?)`,[c,c,c,db.nowIso()]);for(const [id,role]of [["checkup-a","student"],["checkup-b","student"],["checkup-teacher","teacher"]])await db.run(`INSERT INTO users(id,name,role,class_id,created_at) VALUES (?,?,?,'checkup-class',?)`,[id,id,role,db.nowIso()]);await checkup.ensureFinancialCheckup();});
test("checkup is a Banking module and boot preserves teacher visibility and edits",async()=>{
 const m=(await modules.classModuleCatalog("checkup-class")).find(x=>x.id===shared.CHECKUP_POST_ID)!;assert.equal(m.container,"banking");assert.equal(m.moduleNumber,1);
 await db.run(`UPDATE class_posts SET summary='Teacher wording',status='archived' WHERE id=?`,[m.id]);await checkup.ensureFinancialCheckup();assert.equal((await post()).summary,"Teacher wording");assert.equal((await post()).status,"archived");await db.run(`UPDATE class_posts SET status='published' WHERE id=?`,[m.id]);
});
test("partial drafts and blank submissions work, zero amounts count, no financial records change",async()=>{
 const p=await post();await drafts.saveModuleDraft(p,"checkup-a",{checking:"0",savings:"0",brokerageCash:"0",investments:"0",bills:"No unpaid bills"});let detail=(await progress.studentModuleDetail("checkup-a"))[0];assert.equal(detail.status,"in_progress");assert.equal(detail.partsDone,2);assert.equal(detail.container,"banking");
 const before=await db.one<any>(`SELECT COUNT(*) AS n FROM bank_journal`);
 await checkup.submitCheckup({post:p,userId:"checkup-a",response:{},idempotencyKey:"checkup-blank"});detail=(await progress.studentModuleDetail("checkup-a"))[0];assert.equal(detail.status,"submitted");assert.equal(detail.partsDone,0);assert.equal(await db.one(`SELECT * FROM class_post_drafts WHERE post_id=? AND user_id='checkup-a'`,[p.id]),undefined);assert.deepEqual(await db.one(`SELECT COUNT(*) AS n FROM bank_journal`),before);
 assert.equal((await progress.moduleProgress("checkup-class")).students["checkup-a"].completed,1);
});
test("saved answers remain fixed, updates keep history and retries are scoped",async()=>{
 const p=await post(),response={...shared.emptyCheckup(),checking:"125",loan:"No student loan",emergency:"Unsure",emergencyReason:"Need to check the next bill"};
 await checkup.submitCheckup({post:p,userId:"checkup-b",response,idempotencyKey:"checkup-original"});
 await drafts.saveModuleDraft(p,"checkup-b",{...response,checking:"500"});assert.equal((await posts.latestClassPostSubmission(p.id,"checkup-b")).response.checking,"125");
 const retry=await checkup.submitCheckup({post:p,userId:"checkup-b",response,idempotencyKey:"checkup-original"});assert.equal(retry.deduped,true);
 await assert.rejects(checkup.submitCheckup({post:p,userId:"checkup-a",response,idempotencyKey:"checkup-original"}));
 await checkup.submitCheckup({post:p,userId:"checkup-b",response:{...response,checking:"500"},idempotencyKey:"checkup-update"});assert.equal((await db.one<any>(`SELECT COUNT(*) AS n FROM class_post_submissions WHERE user_id='checkup-b'`))!.n,2);
});
test("hidden, wrong-class, teacher and archived access is denied, malformed answers rejected",async()=>{
 const p=await post();await assert.rejects(drafts.saveModuleDraft(p,"checkup-teacher",{}));await assert.rejects(drafts.saveModuleDraft({...p,classId:"other"},"checkup-a",{}));await assert.rejects(drafts.saveModuleDraft({...p,status:"archived"},"checkup-a",{}));
 await modules.replaceHiddenClassModules("checkup-class",[modules.classModuleKey("post",p.id)]);await assert.rejects(checkup.submitCheckup({post:p,userId:"checkup-a",response:{}}));assert.equal((await progress.studentModuleDetail("checkup-a")).length,0);await modules.replaceHiddenClassModules("checkup-class",[]);
 assert.throws(()=>checkup.cleanCheckup({checking:123}));assert.throws(()=>checkup.cleanCheckup({emergency:"Definitely"}));
});
