import { CHECKUP_FIELDS, CHECKUP_POST_ID, checkupParts, type CheckupResponse } from "../shared/financial-checkup.js";
import { ClassPostError, type ClassPost } from "./class-posts.js";
import { classModuleKey, hiddenClassModuleKeys } from "./class-modules.js";
import { one, run, withTx, newId, nowIso } from "./db.js";
export async function ensureFinancialCheckup() {
  await run(`INSERT INTO class_posts (id,kind,class_id,title,summary,body,spec,hero_url,status,created_at) VALUES (?,'financial_checkup',NULL,?,?,?,'{}','/module-art/financial-checkup.svg','published',?) ON CONFLICT(id) DO NOTHING`, [CHECKUP_POST_ID,"My Financial Checkup","Confirm payday, review your bills and take stock of your finances.","Update your account first. Use your balances after payday and bill payments to answer five short questions. You can save or submit whatever you have.",nowIso()]);
}
export function cleanCheckup(value: any): CheckupResponse {
  const entries=CHECKUP_FIELDS.map(([key])=>{
    const v=value?.[key];
    if(v!=null&&typeof v!=="string") throw new ClassPostError("INVALID_INPUT","Answers must be text.");
    const answer=String(v??"").trim();
    if(answer.length>6000) throw new ClassPostError("INVALID_INPUT","This answer is too long to save.");
    if(key==="emergency"&&answer&&!["Yes","No","Unsure"].includes(answer))throw new ClassPostError("INVALID_INPUT","Choose Yes, No or Unsure.");
    return [key,answer];
  });
  return Object.fromEntries(entries) as CheckupResponse;
}
async function access(post:ClassPost,userId:string){
  const user=await one<any>(`SELECT role,class_id FROM users WHERE id=?`,[userId]);
  if(!user||user.role!=="student"||post.kind!=="financial_checkup"||post.status!=="published"||(post.classId&&post.classId!==user.class_id)||(await hiddenClassModuleKeys(user.class_id)).has(classModuleKey("post",post.id)))throw new ClassPostError("NOT_FOUND","Assignment not found.");
}
export async function saveCheckupDraft(post:ClassPost,userId:string,value:any){
  await access(post,userId);const response=cleanCheckup(value),updatedAt=nowIso();
  await run(`INSERT INTO class_post_drafts (post_id,user_id,response,updated_at) VALUES (?,?,?,?) ON CONFLICT(post_id,user_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at`,[post.id,userId,JSON.stringify(response),updatedAt]);return {response,updatedAt};
}
export async function submitCheckup(opts:{post:ClassPost;userId:string;response:any;idempotencyKey?:string}){
  await access(opts.post,opts.userId);const response=cleanCheckup(opts.response);
  return withTx(async t=>{
    await t.one(`SELECT id FROM users WHERE id=?${t.dialect==="pg"?" FOR UPDATE":""}`,[opts.userId]);
    if(opts.idempotencyKey){const prior=await t.one<any>(`SELECT post_id,user_id,response,created_at FROM class_post_submissions WHERE idempotency_key=?`,[opts.idempotencyKey]);if(prior){if(prior.post_id!==opts.post.id||prior.user_id!==opts.userId||prior.response!==JSON.stringify(response))throw new ClassPostError("INVALID_INPUT","This confirmation was used for different work.");return {submittedAt:prior.created_at,deduped:true};}}
    const submittedAt=nowIso();
    await t.run(`INSERT INTO class_post_submissions (id,post_id,user_id,response,evidence,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?)`,[newId("csub"),opts.post.id,opts.userId,JSON.stringify(response),JSON.stringify({partsDone:checkupParts(response),partsTotal:5,recordedAt:submittedAt,source:"student-recorded account review"}),opts.idempotencyKey??null,submittedAt]);
    await t.run(`DELETE FROM class_post_drafts WHERE post_id=? AND user_id=?`,[opts.post.id,opts.userId]);return {submittedAt,deduped:false};
  });
}
