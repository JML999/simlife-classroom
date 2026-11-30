import { BANKING_QUESTIONS, BANKING_BASICS_POST_ID, bankingAnswered, type BankingResponse } from "../shared/banking-basics.js";
import { ClassPostError, type ClassPost } from "./class-posts.js";
import { classModuleKey, hiddenClassModuleKeys } from "./class-modules.js";
import { one, run, withTx, newId, nowIso } from "./db.js";
export async function ensureBankingBasics() {
  const checkup = await one<{created_at:string}>(`SELECT created_at FROM class_posts WHERE id='cpost_financial_checkup_v1'`);
  const createdAt = new Date(Math.max(Date.now(), checkup ? new Date(checkup.created_at).getTime()+1 : 0)).toISOString();
  await run(`INSERT INTO class_posts (id,kind,class_id,title,summary,body,spec,hero_url,status,created_at) VALUES (?,'banking_basics',NULL,?,?,?,'{}','/module-art/banking-basics.svg','published',?) ON CONFLICT(id) DO NOTHING`, [BANKING_BASICS_POST_ID,"Banking Basics","Checking, savings, debit, credit and APR. Five quick questions.","Choose an answer for each question. No written explanations. Your work saves automatically, and you can submit unfinished work.",createdAt]);
}
export function cleanBankingResponse(value:any):BankingResponse {
  const answers=Object.fromEntries(BANKING_QUESTIONS.map(q=>{
    const raw=value?.answers?.[q.id];
    if(raw!=null&&typeof raw!=="string")throw new ClassPostError("INVALID_INPUT","Choose a listed answer.");
    const answer=String(raw??"").trim();
    if(answer&&!q.options.some((_,i)=>String(i)===answer))throw new ClassPostError("INVALID_INPUT","Choose a listed answer.");
    return [q.id,answer];
  }));
  return {answers};
}
export function bankingEvidence(response:BankingResponse){return {answered:bankingAnswered(response),correct:BANKING_QUESTIONS.filter(q=>response.answers[q.id]===String(q.answer)).length,questionTotal:BANKING_QUESTIONS.length};}
async function access(post:ClassPost,userId:string){
  const user=await one<any>(`SELECT role,class_id FROM users WHERE id=?`,[userId]);
  if(!user||user.role!=="student"||post.kind!=="banking_basics"||post.status!=="published"||(post.classId&&post.classId!==user.class_id)||(await hiddenClassModuleKeys(user.class_id)).has(classModuleKey("post",post.id)))throw new ClassPostError("NOT_FOUND","Assignment not found.");
}
export async function saveBankingDraft(post:ClassPost,userId:string,value:any){
  await access(post,userId);const response=cleanBankingResponse(value),updatedAt=nowIso();
  await run(`INSERT INTO class_post_drafts (post_id,user_id,response,updated_at) VALUES (?,?,?,?) ON CONFLICT(post_id,user_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at`,[post.id,userId,JSON.stringify(response),updatedAt]);return {response,updatedAt};
}
export async function submitBankingBasics(opts:{post:ClassPost;userId:string;response:any;idempotencyKey?:string}){
  await access(opts.post,opts.userId);const response=cleanBankingResponse(opts.response);
  return withTx(async t=>{
    await t.one(`SELECT id FROM users WHERE id=?${t.dialect==="pg"?" FOR UPDATE":""}`,[opts.userId]);
    if(opts.idempotencyKey){const prior=await t.one<any>(`SELECT post_id,user_id,response,created_at FROM class_post_submissions WHERE idempotency_key=?`,[opts.idempotencyKey]);if(prior){if(prior.post_id!==opts.post.id||prior.user_id!==opts.userId||prior.response!==JSON.stringify(response))throw new ClassPostError("INVALID_INPUT","This confirmation was used for different work.");return {submittedAt:prior.created_at,deduped:true};}}
    const submittedAt=nowIso();
    await t.run(`INSERT INTO class_post_submissions (id,post_id,user_id,response,evidence,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?)`,[newId("csub"),opts.post.id,opts.userId,JSON.stringify(response),JSON.stringify({...bankingEvidence(response),recordedAt:submittedAt}),opts.idempotencyKey??null,submittedAt]);
    await t.run(`DELETE FROM class_post_drafts WHERE post_id=? AND user_id=?`,[opts.post.id,opts.userId]);return {submittedAt,deduped:false};
  });
}
