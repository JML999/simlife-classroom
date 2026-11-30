export const BANKING_BASICS_POST_ID = "cpost_banking_basics_v1";
export const BANKING_QUESTIONS = [
  {id:"checking",type:"True or false",prompt:"Checking accounts are commonly used for everyday spending and paying bills.",options:["True","False"],answer:0,explanation:"Checking is commonly used for regular spending and paying bills."},
  {id:"savings",type:"Multiple choice",prompt:"Which account is generally better for setting aside emergency money?",options:["Checking","Savings"],answer:1,explanation:"Savings helps you set money aside for an emergency or a future goal."},
  {id:"debit",type:"True or false",prompt:"A debit card lets you borrow money that you repay later.",options:["True","False"],answer:1,explanation:"A debit card generally uses money in your checking account."},
  {id:"credit",type:"Multiple choice",prompt:"When you use a credit card, you are:",options:["Spending money directly from savings","Borrowing money you must repay"],answer:1,explanation:"Credit means borrowing. You must repay what you charge."},
  {id:"apr",type:"True or false",prompt:"Your credit card charges 30% APR. If you carry a balance, interest can make your purchases cost much more, even if you stop using the card.",options:["True","False"],answer:0,explanation:"True. APR is a yearly borrowing rate. A $1,000 balance at 30% APR costs roughly $25 in interest for one month, before payments or new purchases. Actual interest often uses daily balances."},
] as const;
export type BankingResponse = {answers:Record<string,string>};
export const emptyBankingResponse = ():BankingResponse => ({answers:{}});
export const bankingAnswered = (r:BankingResponse) => BANKING_QUESTIONS.filter(q=>r.answers[q.id]!==undefined&&r.answers[q.id]!=="").length;
