import { useCallback, useEffect, useRef, useState } from "react";
import { PRACTICES, emptyPracticeResponse, practiceEvidence, type PracticeKind, type PracticeResponse } from "../shared/banking-practice";
import { useModuleDraft } from "./use-module-draft";
import { api, uid } from "./api";
import type {SimBankDetails} from "../shared/bank-details";
import "./banking-practice.css";
export function PracticeReview({detail}:{detail:any}){
  const kind:PracticeKind=detail.practice,p=PRACTICES[kind],response=detail.response??emptyPracticeResponse();
  return <div className="module-submission"><p>{detail.submittedAt?`Submitted ${new Date(detail.submittedAt).toLocaleString()}`:detail.draftAt?"Saved draft, not submitted":"Not started"}</p>{detail.evidence&&<p>{detail.evidence.correct}/{detail.evidence.total} correct · {detail.evidence.answered} answered</p>}{p.fields.map(f=><section className="practice-review-field" key={f.id}><strong>{f.label}</strong><p>{response.answers[f.id]||"No answer"}</p><small>Expected: {f.id==="routing"?detail.evidence?.bankDetails?.routingNumber??"Your simulated routing number":f.id==="account"?detail.evidence?.bankDetails?.accountNumber??"Your simulated account number":f.answer}</small></section>)}</div>;
}
export function BankingPractice({id,moduleNumber,onBack}:{id:string;moduleNumber?:number;onBack:()=>void}){
  const [bankDetails,setBankDetails]=useState<SimBankDetails|null>(null);
  const [post,setPost]=useState<any>(null),[response,setResponse]=useState<PracticeResponse>(emptyPracticeResponse),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const hydrated=useRef(false),confirmation=useRef(uid());
  const autosave=useModuleDraft<PracticeResponse>(`/api/class/posts/${id}/draft`);
  const load=useCallback(async()=>{try{const [data,details]=await Promise.all([api<any>(`/api/class/posts/${id}`,{cache:"no-store"}),api<SimBankDetails>("/api/bank/details",{cache:"no-store"})]);setPost(data);setBankDetails(details);setError("");if(!hydrated.current){const draft=data.draft&&(!data.submission||data.draft.updatedAt>data.submission.createdAt)?data.draft:null;const saved=autosave.restore(data.studentId,draft?.response??data.submission?.response??emptyPracticeResponse(),draft?.updatedAt??data.submission?.createdAt??"");setResponse({answers:{...saved.answers}});hydrated.current=true;}}catch(e:any){setError(e.message);}},[id]);
  useEffect(()=>{void load();},[load]);
  const update=(key:string,value:string)=>{const next={answers:{...response.answers,[key]:value}};setResponse(next);autosave.change(next);};
  const submit=async()=>{if(busy)return;setBusy(true);setError("");try{await autosave.beforeSubmit();await api(`/api/class/posts/${id}/submit`,{method:"POST",body:JSON.stringify({response,idempotencyKey:confirmation.current})});autosave.submitted();confirmation.current=uid();hydrated.current=false;await load();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  const kind:PracticeKind=post?.spec?.practice??"direct_deposit",p=PRACTICES[kind];
  const evidence=practiceEvidence(kind,response,bankDetails??undefined);
  return <div className="class-section module-page bank-practice-module" onBlurCapture={()=>void autosave.flush()}>
    <header className="module-head"><button className="class-back" onClick={onBack}>← Modules</button><div className="eyebrow">Banking{moduleNumber?` · Module ${moduleNumber}`:""}</div><h2>{post?.title||"Banking practice"}</h2><p className="module-detail">{p.summary}</p></header>
    {error&&<div className="error" role="alert">{error}<button className="ghost" onClick={()=>void load()}>Try again</button></div>}
    {!post?<div className="panel" role="status">Loading your saved practice…</div>:<>
      <p className="module-autosave" role="status">{autosave.status||"Your work saves automatically. You may submit unfinished work."}</p>
      <section className="panel practice-task"><span className="eyebrow">Your task</span><h3>Complete your direct-deposit slip</h3><p>{p.task}</p><p className="practice-privacy"><strong>Use the fictional information only.</strong> Never enter real bank details here. This practice does not move money.</p></section>
      {post.submission&&<details className="panel practice-feedback"><summary>Submitted ✓ Review your work · {post.submission.evidence.correct}/{p.fields.length} correct</summary>{p.fields.map(f=><section key={f.id}><strong>{f.label}</strong><p>Your submitted answer: {post.submission.response.answers[f.id]||"No answer"}</p><p>Expected: {f.id==="routing"?post.submission.evidence.bankDetails?.routingNumber??"Your simulated routing number":f.id==="account"?post.submission.evidence.bankDetails?.accountNumber??"Your simulated account number":f.answer}</p></section>)}</details>}
      <section className="panel practice-form"><span className="eyebrow">Direct-deposit slip</span><h3>Your simulated checking account</h3><div className="deposit-slip-identity"><div><span>Employee / account holder</span><strong>{bankDetails?.ownerName}</strong></div><div><span>Bank</span><strong>{bankDetails?.bankName}</strong></div></div><p>Find your numbers in <strong>Banking → Routing & account numbers</strong>. Your work saves when you leave this page.</p><div className="practice-fields">{p.fields.slice(0,3).map(f=><div className="field" key={f.id}><label htmlFor={`practice-${f.id}`}>{f.label}</label>{f.options?<select id={`practice-${f.id}`} value={response.answers[f.id]??""} onChange={e=>update(f.id,e.target.value)}><option value="">Choose…</option>{f.options.map(v=><option key={v}>{v}</option>)}</select>:<input id={`practice-${f.id}`} type="text" inputMode="numeric" autoComplete="off" value={response.answers[f.id]??""} onChange={e=>update(f.id,e.target.value)}/>}<p className="hint">{f.hint}</p></div>)}</div><p className="small">Classroom practice only. Submitting this slip does not change your payday or move money.</p></section>
      <section className="panel practice-definitions"><h3>Two quick questions</h3>{p.fields.slice(3).map(f=><div className="field" key={f.id}><label htmlFor={`practice-${f.id}`}>{f.label}</label><select id={`practice-${f.id}`} value={response.answers[f.id]??""} onChange={e=>update(f.id,e.target.value)}><option value="">Choose…</option>{f.options?.map(v=><option key={v}>{v}</option>)}</select></div>)}</section>
      <div className="module-action-bar practice-submit"><div><strong>{evidence.answered}/{p.fields.length} fields answered</strong><span>You can submit whatever you have and update it later.</span></div><button disabled={busy} onClick={submit}>{busy?"Submitting…":post.submission?"Update submission":"Submit practice"}</button></div>
    </>}
  </div>;
}
