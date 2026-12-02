import { useCallback, useEffect, useRef, useState } from "react";
import { PRACTICES, PRACTICE_BANK, emptyPracticeResponse, practiceEvidence, type PracticeKind, type PracticeResponse } from "../shared/banking-practice";
import { useModuleDraft } from "./use-module-draft";
import { api, uid } from "./api";
import { PracticeCheck } from "./PracticeCheck";
import "./banking-practice.css";
export function PracticeReview({detail}:{detail:any}){
  const kind:PracticeKind=detail.practice,p=PRACTICES[kind],response=detail.response??emptyPracticeResponse();
  return <div className="module-submission"><p>{detail.submittedAt?`Submitted ${new Date(detail.submittedAt).toLocaleString()}`:detail.draftAt?"Saved draft, not submitted":"Not started"}</p>{detail.evidence&&<p>{detail.evidence.correct}/{detail.evidence.total} correct · {detail.evidence.answered} answered</p>}{p.fields.map(f=><section className="practice-review-field" key={f.id}><strong>{f.label}</strong><p>{response.answers[f.id]||"No answer"}</p><small>Expected: {f.answer}</small></section>)}</div>;
}
export function BankingPractice({id,moduleNumber,onBack}:{id:string;moduleNumber?:number;onBack:()=>void}){
  const [post,setPost]=useState<any>(null),[response,setResponse]=useState<PracticeResponse>(emptyPracticeResponse),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const hydrated=useRef(false),confirmation=useRef(uid());
  const autosave=useModuleDraft<PracticeResponse>(`/api/class/posts/${id}/draft`);
  const load=useCallback(async()=>{try{const data=await api<any>(`/api/class/posts/${id}`,{cache:"no-store"});setPost(data);setError("");if(!hydrated.current){const draft=data.draft&&(!data.submission||data.draft.updatedAt>data.submission.createdAt)?data.draft:null;const saved=autosave.restore(data.studentId,draft?.response??data.submission?.response??emptyPracticeResponse(),draft?.updatedAt??data.submission?.createdAt??"");setResponse({answers:{...saved.answers}});hydrated.current=true;}}catch(e:any){setError(e.message);}},[id]);
  useEffect(()=>{void load();},[load]);
  const update=(key:string,value:string)=>{const next={answers:{...response.answers,[key]:value}};setResponse(next);autosave.change(next);};
  const submit=async()=>{if(busy)return;setBusy(true);setError("");try{await autosave.beforeSubmit();await api(`/api/class/posts/${id}/submit`,{method:"POST",body:JSON.stringify({response,idempotencyKey:confirmation.current})});autosave.submitted();confirmation.current=uid();hydrated.current=false;await load();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  const kind:PracticeKind=post?.spec?.practice??"direct_deposit",p=PRACTICES[kind];
  const evidence=practiceEvidence(kind,response);
  return <div className="class-section module-page bank-practice-module" onBlurCapture={()=>void autosave.flush()}>
    <header className="module-head"><button className="class-back" onClick={onBack}>← Modules</button><div className="eyebrow">Banking{moduleNumber?` · Module ${moduleNumber}`:""}</div><h2>{post?.title||"Banking practice"}</h2><p className="module-detail">{p.summary}</p></header>
    {error&&<div className="error" role="alert">{error}<button className="ghost" onClick={()=>void load()}>Try again</button></div>}
    {!post?<div className="panel" role="status">Loading your saved practice…</div>:<>
      <p className="module-autosave" role="status">{autosave.status||"Your work saves automatically. You may submit unfinished work."}</p>
      <section className="panel practice-task"><span className="eyebrow">Your task</span><h3>Set up a fictional paycheck</h3><p>{p.task}</p><p className="practice-privacy"><strong>Use the fictional information only.</strong> Never enter your real routing number, account number or signature here. This practice does not move money.</p></section>
      {post.submission&&<details className="panel practice-feedback"><summary>Submitted ✓ Review your work · {post.submission.evidence.correct}/{p.fields.length} correct</summary>{p.fields.map(f=><section key={f.id}><strong>{f.label}</strong><p>Your submitted answer: {post.submission.response.answers[f.id]||"No answer"}</p><p>Expected: {f.answer}</p></section>)}</details>}
      {kind==="direct_deposit"&&<section className="panel practice-reference"><h3>Alex’s fictional account</h3><dl><div><dt>Account owner</dt><dd>{PRACTICE_BANK.owner}</dd></div><div><dt>Bank</dt><dd>{PRACTICE_BANK.name}</dd></div><div><dt>Account type</dt><dd>Checking</dd></div></dl><PracticeCheck reference/><p className="small">This sample uses 000000000, an intentionally unusable routing number. Real checks can arrange the bottom numbers differently. Confirm direct-deposit details with your bank or its app.</p></section>}
      <section className="panel practice-form"><h3>Practice direct-deposit form</h3><div className="practice-fields">{p.fields.map(f=><div className="field" key={f.id}><label htmlFor={`practice-${f.id}`}>{f.label}</label>{f.options?<select id={`practice-${f.id}`} value={response.answers[f.id]??""} onChange={e=>update(f.id,e.target.value)}><option value="">Choose…</option>{f.options.map(v=><option key={v}>{v}</option>)}</select>:<input id={`practice-${f.id}`} autoComplete="off" type={f.type==="date"?"date":"text"} inputMode={f.type==="digits"?"numeric":f.type==="decimal"?"decimal":undefined} value={response.answers[f.id]??""} onChange={e=>update(f.id,e.target.value)}/>} {f.hint&&<p className="hint">{f.hint}</p>}</div>)}</div></section>

      <div className="module-action-bar practice-submit"><div><strong>{evidence.answered}/{p.fields.length} fields answered</strong><span>You can submit whatever you have and update it later.</span></div><button disabled={busy} onClick={submit}>{busy?"Submitting…":post.submission?"Update submission":"Submit practice"}</button></div>
    </>}
  </div>;
}
