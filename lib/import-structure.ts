/** Filename and folder suggestions are provisional and editable before ingestion. */
export function proposedLecture(input: string) {
  const parts = input.replace(/\\/g, "/").split("/").filter(Boolean);
  const filename = (parts.pop() || input).replace(/\.[^.]+$/, "");
  const pattern = /^(?:lec(?:ture)?[\s_-]*)?(\d{1,2})(?:[\s_:-]+(.+))?$/i;
  const parent = [...parts].reverse().find((part) => pattern.test(part));
  const match =
    filename.match(pattern) || (parent ? parent.match(pattern) : null);
  if (match) {
    const description = (match[2] || "")
      .replace(/[_-]/g, " ")
      .replace(/\b20\d\d\b|\(\d+\)/g, "")
      .trim();
    return {
      title: `Lecture ${Number(match[1])}${description ? ": " + description : ""}`,
      position: Number(match[1]),
    };
  }
  if (/caption|transcript/i.test(filename))
    return { title: "Unassigned transcripts", position: 990 };
  if (/review|exam|final|midterm/i.test(filename))
    return { title: "Examination and review materials", position: 900 };
  if (/\bhw\d|problem|assignment/i.test(filename))
    return { title: "Problem sets", position: 800 };
  return { title: filename.replace(/[_-]/g, " "), position: 500 };
}
