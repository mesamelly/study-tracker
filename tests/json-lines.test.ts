import test from "node:test";
import assert from "node:assert/strict";
import { JsonStreamError, readJsonLines } from "../lib/json-lines";
import { streamNotes } from "../lib/notes-stream";

async function* chunks(text: string, size = 1) {
  const bytes = new TextEncoder().encode(text);
  for (let start = 0; start < bytes.length; start += size)
    yield bytes.subarray(start, start + size);
}
async function collect(text: string, size?: number) {
  const records = [];
  for await (const record of readJsonLines(chunks(text, size), "Test stream"))
    records.push(record);
  return records;
}
test("JSON lines survive byte splits inside UTF-8, escapes, and large annotations", async () => {
  const record = {
    type: "annotation",
    text: 'α → ∇ 🧠 $x$ \\n \n "'.repeat(6000),
  };
  const wire = "\r\n" + JSON.stringify(record) + "\r\n";
  assert.ok(wire.length > 65536);
  for (const size of [1, 7, 25653, 65536])
    assert.deepEqual(await collect(wire, size), [record]);
});
test("a complete final record without a newline is accepted", async () => {
  assert.deepEqual(await collect('{"value":1}\n\n{"value":2}', 3), [
    { value: 1 },
    { value: 2 },
  ]);
});
test("an interrupted 25653-character JSON record never exposes raw content or a syntax error", async () => {
  const wire = JSON.stringify({ text: "private-fixture-".repeat(4000) });
  await assert.rejects(
    collect(wire.slice(0, 25653), 4096),
    (error: unknown) => {
      assert.ok(error instanceof JsonStreamError);
      assert.equal(error.reason, "incomplete");
      assert.doesNotMatch(error.message, /private-fixture|Unterminated string/);
      return true;
    },
  );
});
test("malformed complete JSON is rejected rather than silently repaired", async () => {
  await assert.rejects(
    collect('{"text":"broken\n'),
    (error: unknown) =>
      error instanceof JsonStreamError && error.reason === "invalid",
  );
});
test("completed events are yielded before a following malformed record", async () => {
  const iterator = readJsonLines(
    chunks('{"type":"done"}\ninvalid\n', 100),
    "Test stream",
  );
  assert.deepEqual((await iterator.next()).value, { type: "done" });
  await iterator.return(undefined);
});

function mockResponse(t: any, wire: string) {
  let canceled = false;
  const iterator = chunks(wire, 37);
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          async pull(controller) {
            const part = await iterator.next();
            if (part.done) controller.close();
            else controller.enqueue(part.value);
          },
          cancel() {
            canceled = true;
          },
        }),
      ),
  );
  return () => canceled;
}
test("the browser notes consumer handles a large fragmented preview and final result", async (t) => {
  const markdown = "A connected explanation with ∇ and $x$. ".repeat(3000);
  const canceled = mockResponse(
    t,
    JSON.stringify({ type: "draft", markdown }) +
      "\n" +
      JSON.stringify({ type: "done", markdown }) +
      "\n" +
      "unread remainder".repeat(1000),
  );
  const events: any[] = [];
  assert.equal(
    await streamNotes(
      "/test",
      {},
      (event) => events.push(event),
      new AbortController().signal,
    ),
    markdown,
  );
  assert.deepEqual(
    events.map((event) => event.type),
    ["draft", "done"],
  );
  assert.ok(canceled(), "release the reader after the completion record");
});
test("an interrupted browser response explains how to resume saved slides", async (t) => {
  mockResponse(
    t,
    '{"type":"status","text":"Saved earlier batch"}\n{"type":"annotation","markdown":"unfinished',
  );
  const events: any[] = [];
  await assert.rejects(
    streamNotes(
      "/test",
      {},
      (event) => events.push(event),
      new AbortController().signal,
    ),
    /Completed slide annotations.*saved.*remaining slides/,
  );
  assert.deepEqual(
    events.map((event) => event.type),
    ["status"],
  );
});
test("a clean EOF without a completion event is not treated as success", async (t) => {
  mockResponse(t, '{"type":"annotation","saved":true}\n');
  await assert.rejects(
    streamNotes("/test", {}, () => {}, new AbortController().signal),
    /connection was interrupted/,
  );
});
test("server errors and user cancellation retain their meaning", async (t) => {
  mockResponse(t, '{"type":"error","error":"Course not found"}\n');
  await assert.rejects(
    streamNotes("/test", {}, () => {}, new AbortController().signal),
    /Course not found/,
  );
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    streamNotes("/test", {}, () => {}, abort.signal),
    { name: "AbortError" },
  );
});
