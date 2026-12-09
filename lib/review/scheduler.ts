export function scheduleReview(
  previousDays: number | undefined,
  correctness: number,
  independent: boolean,
  date = new Date(),
) {
  if (!independent || correctness < 0.8) return null;
  const days = previousDays ? Math.min(60, previousDays * 2) : 2;
  return {
    intervalDays: days,
    nextReview: new Date(date.getTime() + days * 86400000).toISOString(),
  };
}
export function misconceptionTransition(
  status: string,
  action: string,
  supportedIndependentRetest = false,
) {
  if (action === "address" && status === "Identified") return "Addressed";
  if (action === "retest" && status === "Addressed") return "Retested";
  if (
    action === "resolve" &&
    supportedIndependentRetest &&
    ["Retested", "Addressed"].includes(status)
  )
    return "Resolved";
  if (action === "reopen") return "Identified";
  return status;
}
