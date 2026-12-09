import { OVERDRAFT_SCENARIO as s, PRACTICES, type PracticeResponse } from "../shared/banking-practice";
import { money } from "./api";

export function OverdraftPractice({response,onAnswer}:{response:PracticeResponse;onAnswer:(id:string,value:string)=>void}) {
  const shortfall=s.paymentCents-s.availableCents;
  return <>
    <section className="panel overdraft-scenario" aria-labelledby="overdraft-example-title">
      <span className="eyebrow">Fictional example</span><h3 id="overdraft-example-title">Alex has {money(s.availableCents)} available</h3>
      <p>A {money(s.paymentCents)} bill payment is about to leave checking. Nothing else is pending. The account is <strong>{money(shortfall)} short</strong>.</p>
      <div className="overdraft-outcomes"><section><h4>If the bank pays it</h4><p>The payment goes through, but Alex’s balance becomes <strong>−{money(shortfall)}</strong> before any fee. This is an <strong>overdraft</strong>: Alex owes the bank the shortfall.</p></section><section><h4>If the bank declines it</h4><p>No money is sent for this payment. The balance stays <strong>{money(s.availableCents)}</strong>, before any other charges, but the <strong>bill remains unpaid</strong>.</p></section></div>
      <div className="overdraft-fee-example"><h4>A fee can make the problem bigger</h4><p><strong>Made-up classroom fee: {money(s.fictionalFeeCents)}.</strong> If this bank pays the bill and charges that fee, the balance becomes <strong>−{money(shortfall+s.fictionalFeeCents)}</strong>. Alex would need {money(shortfall+s.fictionalFeeCents)} to return to zero.</p><p className="small">This fee is fictional. Some accounts charge no overdraft fee. Actual fees and coverage depend on the account and transaction.</p></div>
    </section>
    <details className="panel payment-reminders"><summary>Quick reminders: avoiding and handling fees</summary>
      <p>Check available funds and upcoming payments, set low-balance alerts, and keep a cushion when possible. Alerts help you notice a problem; they do not add money or guarantee a payment will be covered.</p>
      <p>For ATM withdrawals and one-time debit-card purchases, banks generally need your opt-in before charging an overdraft fee for paying the transaction. Checks and recurring electronic payments follow different rules. Opting out does not remove every possible fee.</p>
      <p>A declined payment may still lead to a biller’s late or returned-payment fee. Contact the biller if a payment fails. If your bank charged a fee you do not understand, ask what happened and whether a waiver is available; a waiver is not guaranteed.</p>
      <p className="small"><a href="https://www.consumerfinance.gov/ask-cfpb/what-can-i-do-if-my-bank-charged-me-a-fee-for-overdrawing-my-account-en-1037/" target="_blank" rel="noreferrer">CFPB: Overdraft fees and your options</a></p>
    </details>
    <section className="panel practice-definitions"><h3>Four quick questions</h3>{PRACTICES.overdrafts.fields.map((f,index)=>index===0?<div className="field" key={f.id}><label htmlFor={`practice-${f.id}`}>{index+1}. {f.label}</label><select id={`practice-${f.id}`} value={response.answers[f.id]??""} onChange={e=>onAnswer(f.id,e.target.value)}><option value="">Choose…</option>{f.options?.map(v=><option key={v}>{v}</option>)}</select></div>:<fieldset className="payment-answer-group" key={f.id}><legend>{index+1}. {f.label}</legend>{f.options?.map(v=><label className="payment-answer-option" key={v}><input type="radio" name={`practice-${f.id}`} value={v} checked={response.answers[f.id]===v} onChange={()=>onAnswer(f.id,v)}/><span>{v}</span></label>)}</fieldset>)}</section>
  </>;
}
