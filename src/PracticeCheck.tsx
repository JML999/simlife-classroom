import { PRACTICE_BANK } from "../shared/banking-practice";
/** Fictional, clearly marked form. No live banking identifiers or transactions. */
export function PracticeCheck({answers={},reference=false}:{answers?:Record<string,string>;reference?:boolean}){
 return <div className="practice-check" aria-label={reference?"Fictional check reference":"Your practice check preview"}>
  <div className="practice-check-warning">FOR CLASS PRACTICE ONLY · NOT VALID FOR PAYMENT</div>
  <div className="practice-check-top"><strong>{PRACTICE_BANK.owner}</strong><span>Check {PRACTICE_BANK.checkNumber}</span></div>
  <div className="practice-check-date"><span>Date</span><b>{answers.date||"________________"}</b></div>
  <div className="practice-check-payee"><span>Pay to the order of</span><b>{answers.payee||"________________________"}</b><strong>$ {answers.amount||"________"}</strong></div>
  <div className="practice-check-words">{answers.words||"________________________________________________"}<span>Dollars</span></div>
  <strong className="practice-check-bank">{PRACTICE_BANK.name}</strong>
  <div className="practice-check-bottom"><div><span>Memo</span><b>{answers.memo||"________________"}</b></div><div><span>Signature</span><b>{answers.signature||"________________"}</b></div></div>
  <div className="practice-check-numbers"><div><b>{PRACTICE_BANK.routing}</b><span>Routing number</span></div><div><b>{PRACTICE_BANK.account}</b><span>Account number</span></div><div><b>{PRACTICE_BANK.checkNumber}</b><span>Check number</span></div></div>
 </div>;
}
