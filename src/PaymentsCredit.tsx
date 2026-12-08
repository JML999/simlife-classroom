import { PAYMENT_SCENARIO as s, PRACTICES, type PracticeResponse } from "../shared/banking-practice";
import { money } from "./api";

export function PaymentsCredit({response,onAnswer}:{response:PracticeResponse;onAnswer:(id:string,value:string)=>void}) {
  return <>
    <section className="panel payment-scenario" aria-labelledby="payment-scenario-title">
      <span className="eyebrow">One fictional account</span>
      <h3 id="payment-scenario-title">Alex’s week before payday</h3>
      <div className="payment-available"><span>Available balance today</span><strong>{money(s.availableCents)}</strong></div>
      <p>Neither bill below has been paid or deducted from this balance. Alex gets paid on <strong>{s.payday}</strong>, after both bills are due.</p>
      <table className="payment-bills"><caption>Upcoming payments</caption><thead><tr><th scope="col">Bill</th><th scope="col">Due</th><th scope="col">Amount</th></tr></thead><tbody><tr><th scope="row">Car payment</th><td>Wednesday</td><td>{money(s.carCents)}</td></tr><tr><th scope="row">Utility bill</th><td>Thursday</td><td>{money(s.utilityCents)}</td></tr></tbody></table>
      <p><strong>The decision:</strong> Alex wants {money(s.shoesCents)} shoes. Then an essential {money(s.repairCents)} tire repair comes up.</p>
      <p className="payment-formula">Safe to spend = available balance − upcoming bills − any cushion you keep.</p>
      <p className="small">Safe to spend is your budget calculation. The bank’s available balance does not automatically reserve money for all future bills.</p>
    </section>
    <details className="panel payment-reminders"><summary>Quick reminders: shortfalls and credit</summary>
      <h4>If you cannot cover a payment</h4><p>Pause optional purchases and consider emergency savings for essentials. Contact the company before the due date to ask about an extension, a different due date, a payment plan, or hardship help. Approval is not guaranteed. Ask about fees, interest, and credit reporting; get any agreement in writing.</p>
      <p>“My bill is due Wednesday, but I get paid Friday. I can pay $___ now and the rest Friday. What options are available?”</p>
      <p>A temporary timing problem is different from being short every month. An ongoing gap needs changes to income, expenses, or an affordable payment arrangement.</p>
      <h4>Credit basics</h4><p>A credit score helps lenders estimate whether you will repay borrowed money. Paying credit accounts on time and keeping card balances low relative to their limits can help. A higher score may help you qualify for borrowing and lower rates.</p>
      <p>A card is borrowing, so make a repayment plan. If you have an eligible purchase grace period and are not carrying a balance, paying the full statement balance by its due date can avoid purchase interest. Cash advances generally accrue interest immediately.</p>
      <p>Overdrawing checking does not ordinarily directly lower a credit score. Unpaid overdraft debt sent to collections can affect credit. Checking-account reports are separate from credit reports.</p>
      <p className="small">Learn more: <a href="https://www.consumerfinance.gov/ask-cfpb/what-should-i-do-if-i-cant-make-my-car-payments-en-849/" target="_blank" rel="noreferrer">Payment options</a> · <a href="https://www.consumerfinance.gov/consumer-tools/credit-reports-and-scores/understand-your-credit-score/" target="_blank" rel="noreferrer">Credit scores</a> · <a href="https://www.consumerfinance.gov/ask-cfpb/what-is-a-grace-period-for-a-credit-card-en-47/" target="_blank" rel="noreferrer">Credit-card interest</a></p>
    </details>
    <section className="panel practice-definitions"><h3>Six quick questions</h3><p>Choose one answer for each. You may use a calculator.</p>{PRACTICES.payments_credit.fields.map((f,index)=>index>=4?<fieldset className="payment-answer-group" key={f.id}><legend>{index+1}. {f.label}</legend>{f.options?.map(v=><label className="payment-answer-option" key={v}><input type="radio" name={`practice-${f.id}`} value={v} checked={response.answers[f.id]===v} onChange={()=>onAnswer(f.id,v)}/><span>{v}</span></label>)}</fieldset>:<div className="field" key={f.id}><label htmlFor={`practice-${f.id}`}>{index+1}. {f.label}</label><select id={`practice-${f.id}`} value={response.answers[f.id]??""} onChange={e=>onAnswer(f.id,e.target.value)}><option value="">Choose…</option>{f.options?.map(v=><option key={v}>{v}</option>)}</select></div>)}</section>
  </>;
}
