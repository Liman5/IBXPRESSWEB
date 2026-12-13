/** Read one complete Server-Sent Event at a time, including fragmented UTF-8. */
export async function* eventData(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  const boundary = /\r?\n\r?\n/;
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let match: RegExpExecArray | null;
      while ((match = boundary.exec(pending))) {
        const frame = pending.slice(0, match.index);
        pending = pending.slice(match.index + match[0].length);
        const data = frame.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");
        if (data) yield data;
      }
      if (pending.length>256_000) throw new Error("Événement fournisseur trop volumineux.");
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(()=>undefined);
    reader.releaseLock();
  }
}
