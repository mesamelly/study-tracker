import { JsonStreamError, readJsonLines } from "./json-lines";

/** Consume complete NDJSON records, even across split UTF-8/network chunks. */
export async function streamNotes(
  endpoint: string,
  payload: unknown,
  onEvent: (event: any) => void,
  signal: AbortSignal,
) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok)
    throw new Error(
      (await response.json()).error || "Lesson generation failed",
    );
  if (!response.body) throw new Error("The lesson stream is unavailable");
  const reader = response.body.getReader();
  async function* chunks() {
    while (true) {
      let part;
      try {
        part = await reader.read();
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof TypeError)
          throw new JsonStreamError("disconnected", "The lesson connection");
        throw error;
      }
      if (part.done) return;
      yield part.value;
    }
  }
  try {
    for await (const event of readJsonLines(
      chunks(),
      "The lesson connection",
    )) {
      signal.throwIfAborted();
      if (event.type === "error") throw new Error(event.error);
      onEvent(event);
      if (event.type === "done") return event.markdown as string;
    }
    throw new JsonStreamError("disconnected", "The lesson connection");
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof JsonStreamError)
      throw new Error(
        "The lesson connection was interrupted. Completed slide annotations and your previous notes are saved. Annotate remaining slides again to resume.",
      );
    throw error;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
