/** Shared framing for browser responses and the tutor's stdio protocol. */
export class JsonStreamError extends Error {
  constructor(
    readonly reason: "invalid" | "incomplete" | "disconnected",
    source: string,
  ) {
    super(`${source} was interrupted or returned an incomplete message.`);
    this.name = "JsonStreamError";
  }
}

/** Some providers report their own decoder failure as an ordinary error. */
export function isJsonStreamError(error: unknown): boolean {
  return (
    error instanceof JsonStreamError ||
    (error instanceof Error &&
      /^(?:Unterminated string in JSON|Unexpected end of JSON input)/.test(
        error.message,
      ))
  );
}

export async function* readJsonLines(
  chunks: AsyncIterable<Uint8Array>,
  source: string,
): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let buffer = "";
  const parse = (line: string, final: boolean) => {
    try {
      return JSON.parse(line);
    } catch {
      // Do not echo source text, protocol data, or a partial model response.
      throw new JsonStreamError(final ? "incomplete" : "invalid", source);
    }
  };
  for await (const chunk of chunks) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.trim()) yield parse(line, false);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) yield parse(buffer, true);
}
