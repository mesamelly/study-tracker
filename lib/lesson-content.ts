/** Keep earlier written exercises accessible while short interactive checks lead practice. */
export function separateLessonExercises(markdown: string) {
  const match =
    /^## (?:Independent practice|Practice questions|Knowledge checks|Check your understanding)\s*$/im.exec(
      markdown,
    );
  if (!match || /^## /m.test(markdown.slice(match.index + match[0].length)))
    return { body: markdown, exercises: "" };
  return {
    body: markdown.slice(0, match.index).trimEnd(),
    exercises: markdown.slice(match.index),
  };
}
