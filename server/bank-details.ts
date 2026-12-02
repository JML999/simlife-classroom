import {randomInt} from 'node:crypto';
import {withTx,nowIso,type Tx} from './db.js';
import {ClassPostError} from './class-posts.js';
import type {SimBankDetails} from '../shared/bank-details.js';
/** Classroom-only identifiers. The routing placeholder cannot route real payments. */
export async function bankDetailsFor(userId:string,tx?:Tx):Promise<SimBankDetails>{
 const read=async(t:Tx)=>{
  const user=await t.one<{name:string;role:string}>(`SELECT name,role FROM users WHERE id=?${t.dialect==='pg'?' FOR UPDATE':''}`,[userId]);
  if(!user||user.role!=='student')throw new ClassPostError('NOT_FOUND','Student account not found.');
  let row=await t.one<{routing_number:string;account_number:string}>(`SELECT routing_number,account_number FROM simulated_bank_details WHERE user_id=?`,[userId]);
  for(let attempt=0;!row&&attempt<16;attempt++){
   const account='00'+String(randomInt(100000000)).padStart(8,'0');
   await t.run(`INSERT INTO simulated_bank_details(user_id,routing_number,account_number,created_at) VALUES (?,'000000000',?,?) ON CONFLICT DO NOTHING`,[userId,account,nowIso()]);
   row=await t.one(`SELECT routing_number,account_number FROM simulated_bank_details WHERE user_id=?`,[userId]);
  }
  if(!row)throw new Error('Could not assign classroom account details. Please try again.');
  return {bankName:'SimLife Classroom Bank',ownerName:user.name,accountType:'Checking' as const,routingNumber:row.routing_number,accountNumber:row.account_number,simulated:true as const};
 };return tx?read(tx):withTx(read);
}
