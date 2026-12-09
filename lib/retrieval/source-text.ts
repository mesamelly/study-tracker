/** Remove embedded equation-editor payloads from AI context, never source files. */
export function learningText(text: string) {
  return text.replace(
    /<\s*latexit\b[^>]*>[\s\S]*?<\s*\/\s*latexit\s*>/gi,
    "\n",
  );
}

export type InventoryPage = {
  pageId: string;
  page: number;
  name: string;
  text: string;
  part?: number;
  parts?: number;
};

/** Bound each AI request while retaining every page and every transcript passage. */
export function inventoryBatches(pages: InventoryPage[], budget = 160000) {
  if (budget < 1000) throw new Error("The source batch budget is too small");
  const batches: InventoryPage[][] = [];
  let batch: InventoryPage[] = [];
  let size = 2;
  for (const page of pages) {
    const text = learningText(page.text);
    // Leave space for JSON escaping, citations, and other pages in the packet.
    const headerSize = JSON.stringify({
      ...page,
      text: "",
      part: 1,
      parts: text.length,
    }).length;
    // A control character can require six JSON characters (for example, \\u0000).
    const fragmentSize = Math.floor((budget - headerSize - 4) / 6);
    if (fragmentSize < 1)
      throw new Error("Source metadata exceeds the batch budget");
    const parts = Math.max(1, Math.ceil(text.length / fragmentSize));
    for (let part = 0; part < parts; part++) {
      const fragment = {
        ...page,
        text: text.slice(part * fragmentSize, (part + 1) * fragmentSize),
        ...(parts > 1 ? { part: part + 1, parts } : {}),
      };
      const length = JSON.stringify(fragment).length + 1;
      if (batch.length && size + length > budget) {
        batches.push(batch);
        batch = [];
        size = 2;
      }
      batch.push(fragment);
      size += length;
    }
  }
  if (batch.length) batches.push(batch);
  return batches;
}
