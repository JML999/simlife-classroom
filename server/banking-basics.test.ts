import "./env.js";
import os from "node:os";
import path from "node:path";
import {before,test} from "node:test";
import assert from "node:assert/strict";
process.env.SIMLIFE_DB_PATH=path.join(os.tmpdir(),`simlife-banking-basics-${process.pid}.db`);
delete process.env.SIMLIFE_DATABASE_URL;
const db=await import("./db.js"),basics=await import("./banking-basics.js"),posts=await import("./class-posts.js"),catalog=await import("./class-modules.js"),progress=await import("./module-progress.js"),drafts=await import("./module-drafts.js"),shared=await import("../shared/banking-basics.js");
const post=async()=>(await posts.getClassPost(shared.BANKING_BASICS_POST_ID))!;
before(async()=>{await db.initSchema();for(const id of ["basics-class","other-class"])await db.run(`INSERT INTO classes(id,name,join_code,created_at) VALUES (?,?,?,?)`,[id,id,id,db.nowIso()]);for(const [id,role]of [["basics-a","student"],["basics-b","student"],["basics-teacher","teacher"]])await db.run(`INSERT INTO users(id,name,role,class_id,created_at) VALUES (?,?,?,'basics-class',?)`,[id,id,role,db.nowIso()]);await(await import('./financial-checkup.js')).ensureFinancialCheckup();await basics.ensureBankingBasics();});
test('Banking Basics follows checkup and boot preserves teacher settings',async()=>{
 const modules=await catalog.classModuleCatalog('basics-class'),m=modules.find(m=>m.id===shared.BANKING_BASICS_POST_ID)!;assert.equal(m.container,'banking');assert.equal(m.moduleNumber,2);
 await db.run(`UPDATE class_posts SET status='archived',summary='Teacher wording' WHERE id=?`,[m.id]);await basics.ensureBankingBasics();assert.equal((await post()).status,'archived');assert.equal((await post()).summary,'Teacher wording');await db.run(`UPDATE class_posts SET status='published' WHERE id=?`,[m.id]);
});
test('partial drafts restore and blank submissions succeed without account mutations',async()=>{
 const p=await post();await drafts.saveModuleDraft(p,'basics-a',{answers:{checking:'0'}});const detail=(await progress.studentModuleDetail('basics-a')).find(m=>m.id===p.id)!;assert.equal(detail.status,'in_progress');assert.equal(detail.partsDone,1);assert.equal(detail.detail?.response.answers.checking,'0');
 const before=await db.one(`SELECT COUNT(*) AS n FROM bank_journal`);await basics.submitBankingBasics({post:p,userId:'basics-a',response:{},idempotencyKey:'basics-blank'});const saved=await posts.latestClassPostSubmission(p.id,'basics-a');assert.equal(saved.evidence.answered,0);assert.equal(saved.evidence.correct,0);assert.equal((await progress.moduleProgress('basics-class')).students['basics-a'].completed,1);assert.equal(await db.one(`SELECT post_id FROM class_post_drafts WHERE post_id=? AND user_id='basics-a'`,[p.id]),undefined);assert.deepEqual(await db.one(`SELECT COUNT(*) AS n FROM bank_journal`),before);
});
test('server scores correct and incorrect answers, freezes evidence and scopes retries',async()=>{
 const p=await post(),response={answers:Object.fromEntries(shared.BANKING_QUESTIONS.map(q=>[q.id,String(q.answer)]))};await basics.submitBankingBasics({post:p,userId:'basics-b',response:{...response,correct:0},idempotencyKey:'basics-full'});const saved=await posts.latestClassPostSubmission(p.id,'basics-b');assert.equal(saved.evidence.correct,5);assert.equal(saved.evidence.answered,5);
 const wrong={answers:{...response.answers,apr:'1'}};await drafts.saveModuleDraft(p,'basics-b',wrong);assert.equal((await posts.latestClassPostSubmission(p.id,'basics-b')).evidence.correct,5);assert.equal((await basics.submitBankingBasics({post:p,userId:'basics-b',response,idempotencyKey:'basics-full'})).deduped,true);
 await assert.rejects(basics.submitBankingBasics({post:p,userId:'basics-a',response,idempotencyKey:'basics-full'}));await assert.rejects(basics.submitBankingBasics({post:p,userId:'basics-b',response:wrong,idempotencyKey:'basics-full'}));await basics.submitBankingBasics({post:p,userId:'basics-b',response:wrong,idempotencyKey:'basics-revision'});assert.equal((await db.one<any>(`SELECT COUNT(*) AS n FROM class_post_submissions WHERE user_id='basics-b'`))!.n,2);assert.equal(basics.bankingEvidence(basics.cleanBankingResponse(wrong)).correct,4);
});
test('invalid choices and hidden, wrong-class, teacher or unpublished access are rejected',async()=>{
 const p=await post();assert.throws(()=>basics.cleanBankingResponse({answers:{checking:'8'}}));assert.throws(()=>basics.cleanBankingResponse({answers:{apr:true}}));await assert.rejects(drafts.saveModuleDraft(p,'basics-teacher',{}));await assert.rejects(drafts.saveModuleDraft({...p,classId:'other-class'},'basics-a',{}));await assert.rejects(basics.submitBankingBasics({post:{...p,status:'draft'},userId:'basics-a',response:{}}));await catalog.replaceHiddenClassModules('basics-class',[catalog.classModuleKey('post',p.id)]);await assert.rejects(drafts.saveModuleDraft(p,'basics-a',{}));assert.equal((await progress.studentModuleDetail('basics-a')).some(m=>m.id===p.id),false);
});
