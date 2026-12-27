/** #58 money: monthly upkeep and treasury-funded festivals; no coin is minted. */

/** Monthly upkeep = building value × yearly share / 12, integer pfennig. */
export function monthlyUpkeep(buildValuePfennig: number, yearlyShare: number): number {
  return Math.floor(buildValuePfennig * yearlyShare / 12);
}

/** Festival funding requires actual treasury reserve; insufficient funds reject. */
export function canPayFestival(treasuryPfennig: number, costPfennig: number): boolean {
  return treasuryPfennig >= costPfennig;
}
