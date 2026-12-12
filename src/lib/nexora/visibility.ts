/** Mirrors the database rule. The SQL functions remain the authority. */
export function isListedForCustomers(business: { active: boolean; status: string }) {
  return business.active && business.status === "approved";
}
