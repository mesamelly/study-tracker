function escaped(text: string, at: number) {
  let slashes = 0;
  while (at > 0 && text[--at] === "\\") slashes++;
  return slashes % 2 === 1;
}

function closing(text: string, marker: string, start: number) {
  let at = text.indexOf(marker, start);
  while (at >= 0 && escaped(text, at))
    at = text.indexOf(marker, at + marker.length);
  return at;
}

/** Accept model-style TeX delimiters without changing stored Markdown or code. */
export function normalizeMath(markdown: string, pipeToken?: string) {
  if (
    !markdown.includes("\\(") &&
    !markdown.includes("\\[") &&
    !markdown.includes("$")
  )
    return markdown;
  let output = "";
  const protectPipes = (math: string) =>
    pipeToken ? math.replaceAll("|", pipeToken) : math;
  // Continuation indentation belongs to Markdown's list container. Removing it
  // closes the list's math block and can swallow the following prose as TeX.
  const displayBlock = (math: string, indentation: string) =>
    math.includes("\n")
      ? "$$" + protectPipes(math) + "$$"
      : "$$\n" +
        indentation +
        protectPipes(math.trim()) +
        "\n" +
        indentation +
        "$$";
  let at = 0;
  while (at < markdown.length) {
    const character = markdown[at];
    if (character === "`" || character === "~") {
      let end = at + 1;
      while (markdown[end] === character) end++;
      const marker = markdown.slice(at, end);
      const lineStart = markdown.lastIndexOf("\n", at - 1) + 1;
      if (
        marker.length >= 3 &&
        /^ {0,3}$/.test(markdown.slice(lineStart, at))
      ) {
        const lineEnd = markdown.indexOf("\n", end);
        const fence = new RegExp(
          "^ {0,3}" +
            character +
            "{" +
            marker.length +
            ",}[ \\t]*(?:\\r?\\n|$)",
          "gm",
        );
        fence.lastIndex = lineEnd < 0 ? markdown.length : lineEnd + 1;
        const match = lineEnd < 0 ? null : fence.exec(markdown);
        const stop = match ? match.index + match[0].length : markdown.length;
        output += markdown.slice(at, stop);
        at = stop;
        continue;
      }
      if (character === "`") {
        let stop = markdown.indexOf(marker, end);
        while (
          stop >= 0 &&
          (markdown[stop - 1] === "`" || markdown[stop + marker.length] === "`")
        )
          stop = markdown.indexOf(marker, stop + marker.length);
        if (stop >= 0) {
          output += markdown.slice(at, stop + marker.length);
          at = stop + marker.length;
          continue;
        }
      }
    }
    if (character === "$" && !escaped(markdown, at)) {
      const marker = markdown[at + 1] === "$" ? "$$" : "$";
      const stop = closing(markdown, marker, at + marker.length);
      if (stop >= 0) {
        const lineStart = markdown.lastIndexOf("\n", at - 1) + 1;
        const nextLine = markdown.indexOf("\n", stop + marker.length);
        const end = nextLine < 0 ? markdown.length : nextLine;
        const standalone =
          marker === "$$" &&
          /^[ \t]*$/.test(markdown.slice(lineStart, at)) &&
          /^[ \t\r]*$/.test(markdown.slice(stop + marker.length, end));
        output += standalone
          ? displayBlock(
              markdown.slice(at + 2, stop),
              markdown.slice(lineStart, at),
            )
          : marker +
            protectPipes(markdown.slice(at + marker.length, stop)) +
            marker;
        at = stop + marker.length;
        continue;
      }
    }
    if (
      character === "\\" &&
      !escaped(markdown, at) &&
      (markdown[at + 1] === "(" || markdown[at + 1] === "[")
    ) {
      const display = markdown[at + 1] === "[";
      const stop = closing(markdown, display ? "\\]" : "\\)", at + 2);
      if (stop >= 0) {
        const math = markdown.slice(at + 2, stop);
        if (math.trim()) {
          const lineStart = markdown.lastIndexOf("\n", at - 1) + 1;
          const nextLine = markdown.indexOf("\n", stop + 2);
          const end = nextLine < 0 ? markdown.length : nextLine;
          const standalone =
            /^[ \t]*$/.test(markdown.slice(lineStart, at)) &&
            /^[ \t\r]*$/.test(markdown.slice(stop + 2, end));
          output += display
            ? standalone
              ? displayBlock(math, markdown.slice(lineStart, at))
              : "\n\n$$\n" + protectPipes(math.trim()) + "\n$$\n\n"
            : "$" + protectPipes(math.trim()) + "$";
          at = stop + 2;
          continue;
        }
      }
    }
    output += character;
    at++;
  }
  return output;
}

export function mathPipeToken(markdown: string) {
  let token = "STUDYGRAPHMATHPIPE";
  while (markdown.includes(token)) token += "X";
  return token;
}

type SyntaxNode = { type: string; value?: string; children?: SyntaxNode[] };

/** Restore formula bars after table parsing and before KaTeX sees the formula. */
export function restoreMathPipes({ token }: { token: string }) {
  return (tree: SyntaxNode) => {
    const visit = (node: SyntaxNode) => {
      if (typeof node.value === "string")
        node.value = node.value.replaceAll(token, "|");
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}
