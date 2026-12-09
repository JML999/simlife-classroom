export type PracticeKind = "direct_deposit" | "bank_statement" | "payments_credit" | "overdrafts";
export const PRACTICE_BANK = {name:"Classroom Practice Bank",owner:"Alex Student",routing:"000000000",account:"0042001357",checkNumber:"0104",type:"checking"};
export interface PracticeField { id:string; label:string; type?:"date"|"decimal"|"digits"; options?:string[]; answer:string; hint?:string }
export const PRACTICE_STATEMENT = {
 bank:"Classroom Practice Bank", owner:"Alex Student", period:"November 1–30, 2026",
 beginningCents:10000, depositsCents:45000, withdrawalsCents:20000, endingCents:35000,
 transactions:[
  {date:"Nov 7",description:"Paycheck — direct deposit",inCents:45000,outCents:0,balanceCents:55000},
  {date:"Nov 12",description:"Grocery store — debit card",inCents:0,outCents:7500,balanceCents:47500},
  {date:"Nov 20",description:"Utility bill — electronic payment",inCents:0,outCents:12500,balanceCents:35000},
 ],
};
export const PAYMENT_SCENARIO = {
 owner:"Alex Student", availableCents:50000, carCents:28600, utilityCents:7500,
 shoesCents:16000, repairCents:10000, payday:"Friday",
};
export const OVERDRAFT_SCENARIO = { owner:"Alex Student", availableCents:8000, paymentCents:9500, fictionalFeeCents:2000 };
export const PRACTICES:Record<PracticeKind,{id:string;title:string;summary:string;task:string;fields:PracticeField[]}> = {
 direct_deposit:{id:"cpost_direct_deposit_v1",title:"Direct Deposit Slip",summary:"Use your SimLife bank details to fill out a direct-deposit slip.",task:"Open Banking and expand Routing & account numbers. Use your simulated checking-account details to complete this slip, then answer two quick definition questions.",fields:[
  {id:"routing",label:"Routing number",type:"digits",answer:PRACTICE_BANK.routing,hint:"Find this in Banking → Routing & account numbers."},
  {id:"account",label:"Account number",type:"digits",answer:PRACTICE_BANK.account,hint:"Keep the zeros at the beginning."},
  {id:"type",label:"Account type",options:["Checking","Savings"],answer:"Checking"},
  {id:"routingMeaning",label:"What does a routing number identify?",options:["The bank","Your debit card"],answer:"The bank"},
  {id:"accountMeaning",label:"True or false: Your account number identifies your individual account at the bank.",options:["True","False"],answer:"True"},
 ]},
 bank_statement:{id:"cpost_bank_statement_v1",title:"Reading a Bank Statement",summary:"Read a short bank statement. Identify money in, money out, and the ending balance.",task:"Use Alex’s fictional statement below to answer three questions. The totals and ending balance are shown on the statement; you do not need to calculate them.",fields:[
  {id:"moneyIn",label:"How much money came into the account during this statement period?",options:["$100.00","$200.00","$450.00"],answer:"$450.00"},
  {id:"moneyOut",label:"How much money went out during this statement period?",options:["$75.00","$200.00","$350.00"],answer:"$200.00"},
  {id:"endingBalance",label:"What was the ending balance?",type:"decimal",answer:"350.00",hint:"Find the ending balance on the statement. Enter dollars, for example 350.00."},
 ]},
 payments_credit:{id:"cpost_payments_credit_v1",title:"Managing Payments & Credit Basics",summary:"Plan for bills, handle a shortfall, and learn what helps build credit.",task:"Use Alex’s account example to answer six quick questions. The bills have not been deducted yet. No separate calendar or bank statement is needed.",fields:[
  {id:"reserve",label:"How much should Alex set aside for the car payment and utility bill?",options:["$286.00","$361.00","$500.00"],answer:"$361.00"},
  {id:"remaining",label:"How much remains after setting aside money for both bills?",options:["$139.00","$214.00","$361.00"],answer:"$139.00"},
  {id:"shoes",label:"Can Alex buy the $160 shoes and still cover both bills?",options:["Yes","No"],answer:"No"},
  {id:"repair",label:"Alex skips the shoes. After reserving the bills and paying for a $100 tire repair, how much remains?",options:["$39.00","$139.00","$239.00"],answer:"$39.00"},
  {id:"shortfall",label:"In a different week, Alex is short on a bill due before payday. What is the best first step?",options:["Contact the company before the deadline and ask about payment options","Ignore the bill until the company calls","Assume paying part automatically extends the deadline"],answer:"Contact the company before the deadline and ask about payment options"},
  {id:"creditHabit",label:"Which habit helps build a positive credit history?",options:["Pay loan and credit-card payments on time and keep card balances low","Use the entire credit limit every month","Ignore credit-card bills when money is short"],answer:"Pay loan and credit-card payments on time and keep card balances low"},
 ]},
 overdrafts:{id:"cpost_overdrafts_v1",title:"Overdrafts & Bank Fees",summary:"Compare a covered overdraft with a declined payment and learn how to avoid fees.",task:"Read Alex’s fictional $80 account example, then answer four quick questions. You may use a calculator.",fields:[
  {id:"shortfall",label:"Alex has $80 available and a $95 bill payment. How much is Alex short before any fee?",options:["$5.00","$15.00","$95.00"],answer:"$15.00"},
  {id:"overdraft",label:"Which situation is an overdraft?",options:["The bank declines a payment and does not send the money","The bank pays a transaction even though the account does not have enough funds","The bank refunds a purchase"],answer:"The bank pays a transaction even though the account does not have enough funds"},
  {id:"declined",label:"If the bank declines Alex’s $95 bill payment, what should Alex remember?",options:["The bill is now paid","The bank has given Alex $95","The bill is still unpaid; Alex should contact the biller about payment options"],answer:"The bill is still unpaid; Alex should contact the biller about payment options"},
  {id:"prevention",label:"Which plan can help Alex avoid overdrafts?",options:["Spend the entire balance without checking upcoming bills","Ignore low-balance notices","Use low-balance alerts, plan for upcoming payments, and keep a cushion when possible"],answer:"Use low-balance alerts, plan for upcoming payments, and keep a cushion when possible"},
 ]},
};
export type PracticeResponse = {answers:Record<string,string>};
export const emptyPracticeResponse=():PracticeResponse=>({answers:{}});
const plain=(s:string)=>s.toLowerCase().trim().replace(/[^a-z0-9]/g,"");
export interface ExpectedBankNumbers {routingNumber:string;accountNumber:string}
export function practiceCorrect(kind:PracticeKind,id:string,value:string,bank?:ExpectedBankNumbers){
 const field=PRACTICES[kind].fields.find(f=>f.id===id);if(!field||!value.trim())return false;
 if(kind==="bank_statement"&&id==="endingBalance"){
  const amount=value.trim().replace(/^\$\s*/,"").replace(/,/g,"");
  return /^\d+(?:\.\d{1,2})?$/.test(amount)&&Number(amount)===PRACTICE_STATEMENT.endingCents/100;
 }
 if(id==="routing"||id==="account")return value.replace(/\s/g,"")===(bank?(id==="routing"?bank.routingNumber:bank.accountNumber):field.answer);
 return plain(value)===plain(field.answer);
}
export function practiceEvidence(kind:PracticeKind,response:PracticeResponse,bank?:ExpectedBankNumbers){const fields=PRACTICES[kind].fields;return {answered:fields.filter(f=>!!response.answers[f.id]?.trim()).length,correct:fields.filter(f=>practiceCorrect(kind,f.id,response.answers[f.id]??"",bank)).length,total:fields.length};}
