import {bankDetailsFor} from "./bank-details.js";
import { PRACTICES, practiceEvidence, type PracticeKind, type PracticeResponse } from "../shared/banking-practice.js";
import { ClassPostError, type ClassPost } from "./class-posts.js";
import { classModuleKey, hiddenClassModuleKeys } from "./class-modules.js";
import { one, run, withTx, newId, nowIso } from "./db.js";
export async function ensureBankingPractice(){
  const prior=await one<{created_at:string}>(`SELECT created_at FROM class_posts WHERE id='cpost_banking_basics_v1'`);
  const start=Math.max(Date.now(),prior?new Date(prior.created_at).getTime()+1:0);
  for(const [index,kind]of (["direct_deposit","bank_statement","payments_credit","overdrafts"] as PracticeKind[]).entries()){
    const p=PRACTICES[kind];
    await run(`INSERT INTO class_posts(id,kind,class_id,title,summary,body,spec,hero_url,status,created_at) VALUES (?,'banking_practice',NULL,?,?,?,?,?,'published',?) ON CONFLICT(id) DO NOTHING`,[p.id,p.title,p.summary,p.task,JSON.stringify({practice:kind}),`/module-art/${kind}.svg`,new Date(start+index).toISOString()]);
  }
  await run(`UPDATE class_posts SET title=?,summary=?,body=? WHERE id=? AND title='Direct Deposit & Account Numbers' AND summary='Find the numbers. Fill out a short practice direct-deposit form.'`,[PRACTICES.direct_deposit.title,PRACTICES.direct_deposit.summary,PRACTICES.direct_deposit.task,PRACTICES.direct_deposit.id]);
}
export function practiceKind(post:ClassPost):PracticeKind{
  const kind=post.spec.practice;
  if(post.kind!=="banking_practice"||!["direct_deposit","bank_statement","payments_credit","overdrafts"].includes(kind))throw new ClassPostError("INVALID_INPUT","Unknown practice assignment.");
  return kind;
}
export function cleanPractice(post:ClassPost,value:any):PracticeResponse{
  const answers=Object.fromEntries(PRACTICES[practiceKind(post)].fields.map(field=>{
    const raw=value?.answers?.[field.id];if(raw!=null&&typeof raw!=="string")throw new ClassPostError("INVALID_INPUT","Answers must be text.");
    const answer=String(raw??"").trim();if(answer.length>6000)throw new ClassPostError("INVALID_INPUT","This answer is too long to save.");
    if(answer&&field.options&&!field.options.includes(answer))throw new ClassPostError("INVALID_INPUT","Choose a listed answer.");return [field.id,answer];
  }));return {answers};
}
async function access(post:ClassPost,userId:string){
  const user=await one<any>(`SELECT role,class_id FROM users WHERE id=?`,[userId]);
  if(!user||user.role!=="student"||post.kind!=="banking_practice"||post.status!=="published"||(post.classId&&post.classId!==user.class_id)||(await hiddenClassModuleKeys(user.class_id)).has(classModuleKey("post",post.id)))throw new ClassPostError("NOT_FOUND","Assignment not found.");
}
export async function savePracticeDraft(post:ClassPost,userId:string,value:any){
  await access(post,userId);const response=cleanPractice(post,value),updatedAt=nowIso();
  await run(`INSERT INTO class_post_drafts (post_id,user_id,response,updated_at) VALUES (?,?,?,?) ON CONFLICT(post_id,user_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at`,[post.id,userId,JSON.stringify(response),updatedAt]);return {response,updatedAt};
}
export async function submitBankingPractice(opts:{post:ClassPost;userId:string;response:any;idempotencyKey?:string}){
  await access(opts.post,opts.userId);const response=cleanPractice(opts.post,opts.response);
  return withTx(async t=>{
    await t.one(`SELECT id FROM users WHERE id=?${t.dialect==="pg"?" FOR UPDATE":""}`,[opts.userId]);
    if(opts.idempotencyKey){const prior=await t.one<any>(`SELECT post_id,user_id,response,created_at FROM class_post_submissions WHERE idempotency_key=?`,[opts.idempotencyKey]);if(prior){if(prior.post_id!==opts.post.id||prior.user_id!==opts.userId||prior.response!==JSON.stringify(response))throw new ClassPostError("INVALID_INPUT","This confirmation was used for different work.");return {submittedAt:prior.created_at,deduped:true};}}
    const bankDetails=practiceKind(opts.post)==="direct_deposit"?await bankDetailsFor(opts.userId,t):undefined;
    const submittedAt=nowIso();
    await t.run(`INSERT INTO class_post_submissions (id,post_id,user_id,response,evidence,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?)`,[newId("csub"),opts.post.id,opts.userId,JSON.stringify(response),JSON.stringify({...practiceEvidence(practiceKind(opts.post),response,bankDetails),bankDetails,recordedAt:submittedAt}),opts.idempotencyKey??null,submittedAt]);
    await t.run(`DELETE FROM class_post_drafts WHERE post_id=? AND user_id=?`,[opts.post.id,opts.userId]);return {submittedAt,deduped:false};
  });
}
