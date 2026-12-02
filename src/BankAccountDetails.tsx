import {useState} from 'react';
import {api} from './api';
import type {SimBankDetails} from '../shared/bank-details';
import './bank-account-details.css';
export function BankAccountDetails(){
 const [details,setDetails]=useState<SimBankDetails|null>(null),[error,setError]=useState(''),[shown,setShown]=useState(false),[notice,setNotice]=useState('');
 const load=async()=>{try{setDetails(await api<SimBankDetails>('/api/bank/details',{cache:'no-store'}));setError('');}catch(e:any){setError(e.message);}};
 const copy=async(value:string)=>{try{await navigator.clipboard.writeText(value);setNotice('Copied');}catch{setNotice('Select and copy the number shown.');}};
 return <details className="account-details" onToggle={e=>{if(!e.currentTarget.open)setShown(false);else if(!details&&!error)void load();}}><summary><strong>Routing & account numbers</strong><span>Checking account details</span></summary>
 <div className="account-details-body">{error?<p role="alert">{error} <button className="ghost" onClick={()=>void load()}>Try again</button></p>:!details?<p role="status">Loading account details…</p>:<>
  <dl><div><dt>Account holder</dt><dd>{details.ownerName}</dd></div><div><dt>Bank</dt><dd>{details.bankName}</dd></div><div><dt>Account type</dt><dd>{details.accountType}</dd></div></dl>
  <div className="account-number-row"><div><span>Routing number</span><strong data-testid="routing-number">{details.routingNumber}</strong></div><button className="ghost" onClick={()=>void copy(details.routingNumber)}>Copy routing number</button></div>
  <div className="account-number-row"><div><span>Account number</span><strong data-testid="account-number">{shown?details.accountNumber:`••••••${details.accountNumber.slice(-4)}`}</strong></div><div className="row"><button className="ghost" aria-pressed={shown} onClick={()=>setShown(!shown)}>{shown?'Hide account number':'Show account number'}</button>{shown&&<button className="ghost" onClick={()=>void copy(details.accountNumber)}>Copy account number</button>}</div></div>
  <p className="small">Simulated classroom account details. Use these for SimLife assignments only; they cannot receive real payments.</p><p className="small" role="status">{notice}</p>
 </>}</div></details>;
}
