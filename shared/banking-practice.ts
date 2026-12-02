export type PracticeKind = "direct_deposit";
export const PRACTICE_BANK = {name:"Classroom Practice Bank",owner:"Alex Student",routing:"000000000",account:"0042001357",checkNumber:"0104",type:"checking"};
export interface PracticeField { id:string; label:string; type?:"date"|"decimal"|"digits"; options?:string[]; answer:string; hint?:string }
export const PRACTICES:Record<PracticeKind,{id:string;title:string;summary:string;task:string;fields:PracticeField[]}> = {
 direct_deposit:{id:"cpost_direct_deposit_v1",title:"Direct Deposit Slip",summary:"Use your SimLife bank details to fill out a direct-deposit slip.",task:"Open Banking and expand Routing & account numbers. Use your simulated checking-account details to complete this slip, then answer two quick definition questions.",fields:[
  {id:"routing",label:"Routing number",type:"digits",answer:PRACTICE_BANK.routing,hint:"Find this in Banking → Routing & account numbers."},
  {id:"account",label:"Account number",type:"digits",answer:PRACTICE_BANK.account,hint:"Keep the zeros at the beginning."},
  {id:"type",label:"Account type",options:["Checking","Savings"],answer:"Checking"},
  {id:"routingMeaning",label:"What does a routing number identify?",options:["The bank","Your debit card"],answer:"The bank"},
  {id:"accountMeaning",label:"True or false: Your account number identifies your individual account at the bank.",options:["True","False"],answer:"True"},
 ]},

};
export type PracticeResponse = {answers:Record<string,string>};
export const emptyPracticeResponse=():PracticeResponse=>({answers:{}});
const plain=(s:string)=>s.toLowerCase().trim().replace(/[^a-z0-9]/g,"");
export interface ExpectedBankNumbers {routingNumber:string;accountNumber:string}
export function practiceCorrect(kind:PracticeKind,id:string,value:string,bank?:ExpectedBankNumbers){
 const field=PRACTICES[kind].fields.find(f=>f.id===id);if(!field||!value.trim())return false;
 if(id==="routing"||id==="account")return value.replace(/\s/g,"")===(bank?(id==="routing"?bank.routingNumber:bank.accountNumber):field.answer);
 return plain(value)===plain(field.answer);
}
export function practiceEvidence(kind:PracticeKind,response:PracticeResponse,bank?:ExpectedBankNumbers){const fields=PRACTICES[kind].fields;return {answered:fields.filter(f=>!!response.answers[f.id]?.trim()).length,correct:fields.filter(f=>practiceCorrect(kind,f.id,response.answers[f.id]??"",bank)).length,total:fields.length};}
