/** A whole number of minutes in the largest unit that divides it: "15 minutes", "2 hours", "1 day" (common.duration*). */
export function durationLabel(t: (key: "durationMinutes" | "durationHours" | "durationDays", values: { n: number }) => string, minutes: number) {
  if (minutes > 0 && minutes % 1440 === 0) return t("durationDays", { n: minutes / 1440 });
  if (minutes > 0 && minutes % 60 === 0) return t("durationHours", { n: minutes / 60 });
  return t("durationMinutes", { n: minutes });
}
