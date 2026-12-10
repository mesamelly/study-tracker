export function isUncertainty(value: string) {
  return /^(?:i['’]?m (?:not sure|unsure)|i (?:don['’]?t|do not) know|not sure|unsure|skip)[.!?]?$/i.test(
    value.trim(),
  );
}

/** The app supplies a separate uncertainty action; it is never an answer key. */
export function removeUncertaintyOptions<
  T extends { options: string[]; correctOptions: number[] },
>(question: T): T {
  const indices = question.options
    .map((option, index) => (isUncertainty(option) ? -1 : index))
    .filter((index) => index >= 0);
  if (indices.length === question.options.length) return question;
  if (question.correctOptions.some((index) => !indices.includes(index)))
    throw new Error("Uncertainty cannot be a correct answer option.");
  return {
    ...question,
    options: indices.map((index) => question.options[index]),
    correctOptions: question.correctOptions.map((index) =>
      indices.indexOf(index),
    ),
  };
}
