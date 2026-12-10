/**
 * Which sentence a full quota reads (BUG-082): the "full" one while the org uses exactly what its plan
 * gives, the "over" one, which names the use, when it uses more (a plan made smaller, an override removed).
 */
export function fullQuotaKey<Full extends string, Over extends string>(quota: { used: number; max: number }, full: Full, over: Over): Full | Over {
  return quota.used > quota.max ? over : full;
}
