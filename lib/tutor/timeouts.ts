export function notesTimeoutMs(
  value = process.env.STUDYGRAPH_NOTES_TIMEOUT_MINUTES,
) {
  const minutes = Number(value || 30);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180)
    throw new Error(
      "STUDYGRAPH_NOTES_TIMEOUT_MINUTES must be between 1 and 180.",
    );
  return Math.round(minutes * 60000);
}
