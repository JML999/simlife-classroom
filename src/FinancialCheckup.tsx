import { useCallback, useEffect, useRef, useState } from "react";
import { CHECKUP_FIELDS, checkupParts, emptyCheckup, type CheckupResponse } from "../shared/financial-checkup";
import { api, uid } from "./api";
import { useModuleDraft } from "./use-module-draft";
import "./financial-checkup.css";
export function CheckupReview({detail}:{detail:any}) {
  const r=detail.response??emptyCheckup();
  return <div className="module-submission"><p>{detail.submittedAt?`Submitted ${new Date(detail.submittedAt).toLocaleString()}`:detail.draftAt?"Saved draft, not submitted":"Not started"}</p><p>Student-recorded account review. {checkupParts(r)}/5 questions complete.</p>{CHECKUP_FIELDS.map(([key,label])=><div className="checkup-review-answer" key={key}><strong>{label}</strong><p>{r[key]||"No answer"}</p></div>)}</div>;
}
export function FinancialCheckup({id,moduleNumber,onBack}:{id:string;moduleNumber?:number;onBack:()=>void}){
  const [post,setPost]=useState<any>(null),[response,setResponse]=useState<CheckupResponse>(emptyCheckup);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const hydrated=useRef(false),confirmation=useRef(uid());
  const autosave=useModuleDraft<CheckupResponse>(`/api/class/posts/${id}/draft`);
  const load=useCallback(async()=>{
    try {const data=await api<any>(`/api/class/posts/${id}`,{cache:"no-store"});setPost(data);setError("");if(!hydrated.current){const draft=data.draft&&(!data.submission||data.draft.updatedAt>data.submission.createdAt)?data.draft:null;setResponse({...emptyCheckup(),...autosave.restore(data.studentId,draft?.response??data.submission?.response??emptyCheckup(),draft?.updatedAt??data.submission?.createdAt??"")});hydrated.current=true;}}
    catch(e:any){setError(e.message);}
  },[id]);
  useEffect(()=>{void load();},[load]);
  const update=(key:keyof CheckupResponse,value:string)=>{const next={...response,[key]:value};setResponse(next);autosave.change(next);};
  const submit=async()=>{if(busy)return;setBusy(true);setError("");try{await autosave.beforeSubmit();await api(`/api/class/posts/${id}/submit`,{method:"POST",body:JSON.stringify({response,idempotencyKey:confirmation.current})});autosave.submitted();confirmation.current=uid();hydrated.current=false;await load();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  const field=(key:keyof CheckupResponse,label:string,rows=3)=><div className="field" key={key}><label htmlFor={`checkup-${key}`}>{label}</label><textarea id={`checkup-${key}`} rows={rows} value={response[key]} onChange={e=>update(key,e.target.value)}/></div>;
  return <div className="class-section module-page checkup-module" onBlurCapture={()=>void autosave.flush()}>
    <header className="module-head"><button className="class-back" onClick={onBack}>← Modules</button><div className="eyebrow">Banking {moduleNumber?`· Module ${moduleNumber}`:""}</div><h2>My Financial Checkup</h2><p className="module-detail">Check payday and bills first. Then use your updated account to answer below.</p></header>
    {error&&<div className="error" role="alert">{error}<button className="ghost" onClick={()=>void load()}>Try again</button></div>}
    {!post?<div className="panel" role="status">Loading your saved checkup…</div>:<><p className="module-autosave" role="status">{autosave.status||"Your answers save automatically. Short answers are fine."}</p>
    {post.submission&&<div className="notice">Submitted ✓ You can keep editing and update your submission.</div>}
    <section className="panel checkup-intro"><span className="eyebrow">Before you begin</span><h3>Get your account current</h3><p>Confirm your paycheck arrived. Review your bills and due dates, make payments that are due, and ask your teacher about anything that looks wrong.</p><p>Find your balances and bills in Banking and Investing. Your work saves when you leave this module.</p></section>
    <section className="panel"><span className="eyebrow">Question 1</span><h3>Where is your money?</h3><p>Record each amount separately. Use the current value of investments, not what you originally spent.</p><div className="checkup-balance-fields">{CHECKUP_FIELDS.slice(0,4).map(([key,label])=><div className="field" key={key}><label htmlFor={`checkup-${key}`}>{label}</label><input id={`checkup-${key}`} inputMode="decimal" value={response[key]} onChange={e=>update(key,e.target.value)} placeholder="0.00"/></div>)}</div></section>
    <section className="panel"><span className="eyebrow">Question 2</span><h3>What bills are left?</h3>{field("bills",CHECKUP_FIELDS[4][1])}</section>
    <section className="panel"><span className="eyebrow">Question 3</span><h3>Your student loan</h3>{field("loan",CHECKUP_FIELDS[5][1])}</section>
    <section className="panel"><span className="eyebrow">Question 4</span><h3>A $300 emergency</h3><p>{CHECKUP_FIELDS[6][1]}</p><div className="field"><label htmlFor="checkup-emergency">Could you cover it?</label><select id="checkup-emergency" value={response.emergency} onChange={e=>update("emergency",e.target.value)}><option value="">Choose an answer…</option>{["Yes","No","Unsure"].map(v=><option key={v}>{v}</option>)}</select></div>{field("emergencyReason",CHECKUP_FIELDS[7][1])}</section>
    <section className="panel"><span className="eyebrow">Question 5</span><h3>Your next step</h3>{field("nextStep",CHECKUP_FIELDS[8][1])}</section>
    <div className="module-action-bar"><div><strong>{checkupParts(response)}/5 questions complete</strong><span>You can submit whatever you have. No minimum word count.</span></div><button disabled={busy} onClick={submit}>{busy?"Submitting…":post.submission?"Update submission":"Submit checkup"}</button></div></>}
  </div>;
}
