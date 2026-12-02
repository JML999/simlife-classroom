export type PracticeKind = "direct_deposit";
export const PRACTICE_BANK = {name:"Classroom Practice Bank",owner:"Alex Student",routing:"000000000",account:"0042001357",checkNumber:"0104",type:"checking"};
export interface PracticeField { id:string; label:string; type?:"date"|"decimal"|"digits"; options?:string[]; answer:string; hint?:string }
export const PRACTICES:Record<PracticeKind,{id:string;title:string;summary:string;task:string;fields:PracticeField[]}> = {
 direct_deposit:{id:"cpost_direct_deposit_v1",title:"Direct Deposit & Account Numbers",summary:"Find the numbers. Fill out a short practice direct-deposit form.",task:"Use Alex Student’s fictional account below. Enter its routing number, account number and account type, then answer one true/false question.",fields:[
  {id:"routing",label:"Routing number",type:"digits",answer:PRACTICE_BANK.routing,hint:"Copy all nine digits from the fictional reference."},
  {id:"account",label:"Account number",type:"digits",answer:PRACTICE_BANK.account,hint:"Keep the zeros at the beginning."},
  {id:"type",label:"Account type",options:["Checking","Savings"],answer:"Checking"},
  {id:"debit",label:"True or false: Your debit-card number is the same as your bank account number.",options:["True","False"],answer:"False"},
 ]},

};
export type PracticeResponse = {answers:Record<string,string>};
export const emptyPracticeResponse=():PracticeResponse=>({answers:{}});
const plain=(s:string)=>s.toLowerCase().trim().replace(/[^a-z0-9]/g,"");
export function practiceCorrect(kind:PracticeKind,id:string,value:string){
 const field=PRACTICES[kind].fields.find(f=>f.id===id);if(!field||!value.trim())return false;
 if(id==="routing"||id==="account")return value.replace(/\s/g,"")===field.answer;
 return plain(value)===plain(field.answer);
}
export function practiceEvidence(kind:PracticeKind,response:PracticeResponse){const fields=PRACTICES[kind].fields;return {answered:fields.filter(f=>!!response.answers[f.id]?.trim()).length,correct:fields.filter(f=>practiceCorrect(kind,f.id,response.answers[f.id]??"")).length,total:fields.length};}
