export const CHECKUP_POST_ID = "cpost_financial_checkup_v1";
export const CHECKUP_FIELDS = [
  ["checking", "Checking balance ($)"], ["savings", "Savings balance ($)"],
  ["brokerageCash", "Brokerage cash ($)"], ["investments", "Current investment value ($)"],
  ["bills", "Which bills are unpaid? Record the total still owed and the next due date. If none, write ‘No unpaid bills.’"],
  ["loan", "What is your student loan balance and regular monthly payment? If none, write ‘No student loan.’"],
  ["emergency", "Could you cover a $300 emergency from checking and savings after reserving money for your next bill due before payday?"],
  ["emergencyReason", "Briefly explain your answer."],
  ["nextStep", "What is one change you should make before your next payday, and why?"],
] as const;
export type CheckupResponse = Record<(typeof CHECKUP_FIELDS)[number][0], string>;
export const emptyCheckup = () => Object.fromEntries(CHECKUP_FIELDS.map(([key]) => [key, ""])) as CheckupResponse;
export function checkupParts(r: Partial<CheckupResponse>) {
  return [CHECKUP_FIELDS.slice(0,4).every(([k])=>!!r[k]?.trim()),!!r.bills?.trim(),!!r.loan?.trim(),!!r.emergency?.trim()&&!!r.emergencyReason?.trim(),!!r.nextStep?.trim()].filter(Boolean).length;
}
