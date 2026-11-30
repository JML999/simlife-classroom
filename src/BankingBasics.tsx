import { useCallback, useEffect, useRef, useState } from "react";
import { BANKING_QUESTIONS, bankingAnswered, emptyBankingResponse, type BankingResponse } from "../shared/banking-basics";
import { useModuleDraft } from "./use-module-draft";
import { api, uid } from "./api";
import "./banking-basics.css";
export function BankingBasicsReview({detail}:{detail:any}) {
  const response:BankingResponse=detail.response??emptyBankingResponse();
  return <div className="module-submission banking-review"><p>{detail.submittedAt?`Submitted ${new Date(detail.submittedAt).toLocaleString()}`:detail.draftAt?"Saved draft, not submitted":"Not started"}</p>{detail.evidence&&<p>{detail.evidence.correct}/5 correct · {detail.evidence.answered}/5 answered</p>}{BANKING_QUESTIONS.map(q=><section key={q.id}><strong>{q.prompt}</strong><p>{response.answers?.[q.id]!==""&&response.answers?.[q.id]!==undefined?q.options[Number(response.answers[q.id])]||"No answer":"No answer"}</p><p className="small">Answer: {q.options[q.answer]}</p></section>)}</div>;
}
export function BankingBasics({id,moduleNumber,onBack}:{id:string;moduleNumber?:number;onBack:()=>void}){
  const [post,setPost]=useState<any>(null),[response,setResponse]=useState<BankingResponse>(emptyBankingResponse),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const hydrated=useRef(false),confirmation=useRef(uid());
  const autosave=useModuleDraft<BankingResponse>(`/api/class/posts/${id}/draft`);
  const load=useCallback(async()=>{try{const data=await api<any>(`/api/class/posts/${id}`,{cache:"no-store"});setPost(data);setError("");if(!hydrated.current){const draft=data.draft&&(!data.submission||data.draft.updatedAt>data.submission.createdAt)?data.draft:null;const saved=autosave.restore(data.studentId,draft?.response??data.submission?.response??emptyBankingResponse(),draft?.updatedAt??data.submission?.createdAt??"");setResponse({answers:{...saved.answers}});hydrated.current=true;}}catch(e:any){setError(e.message);}},[id]);
  useEffect(()=>{void load();},[load]);
  const update=(key:string,value:string)=>{const next={answers:{...response.answers,[key]:value}};setResponse(next);autosave.change(next);};
  const submit=async()=>{if(busy)return;setBusy(true);setError("");try{await autosave.beforeSubmit();await api(`/api/class/posts/${id}/submit`,{method:"POST",body:JSON.stringify({response,idempotencyKey:confirmation.current})});autosave.submitted();confirmation.current=uid();hydrated.current=false;await load();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  return <div className="class-section module-page banking-basics-module" onBlurCapture={()=>void autosave.flush()}>
    <header className="module-head"><button className="class-back" onClick={onBack}>← Modules</button><div className="eyebrow">Banking{moduleNumber?` · Module ${moduleNumber}`:""}</div><h2>Banking Basics</h2><p className="module-detail">Five quick questions. Choose an answer. No written explanations.</p></header>
    {error&&<div className="error" role="alert">{error} <button className="ghost" onClick={()=>void load()}>Try again</button></div>}
    {!post?<div className="panel" role="status">Loading your saved answers…</div>:<><p className="module-autosave" role="status">{autosave.status||"Your answers save automatically. You can submit whatever you have."}</p>
      {post.submission&&<details className="panel banking-feedback"><summary>Submitted ✓ Review your answers · {post.submission.evidence.correct}/5 correct</summary><div>{BANKING_QUESTIONS.map(q=><section key={q.id}><strong>{q.prompt}</strong><p>Your submitted answer: {post.submission.response.answers[q.id]!==""&&post.submission.response.answers[q.id]!==undefined?q.options[Number(post.submission.response.answers[q.id])]||"No answer":"No answer"}</p><p>{q.explanation}</p></section>)}</div></details>}
      {BANKING_QUESTIONS.map((q,index)=><fieldset className="panel banking-question" key={q.id}><legend><span className="eyebrow">Question {index+1} · {q.type}</span><span className="banking-question-title">{q.prompt}</span></legend><div className="banking-options">{q.options.map((option,i)=><label className={response.answers[q.id]===String(i)?"selected":""} key={i}><input type="radio" name={`banking-${id}-${q.id}`} value={String(i)} checked={response.answers[q.id]===String(i)} onChange={()=>update(q.id,String(i))}/><span>{option}</span></label>)}</div></fieldset>)}
      <div className="module-action-bar banking-submit"><div><strong>{bankingAnswered(response)}/5 answered</strong><span>You can submit unfinished work and update it later.</span></div><button disabled={busy} onClick={submit}>{busy?"Submitting…":post.submission?"Update submission":"Submit module"}</button></div>
    </>}
  </div>;
}
