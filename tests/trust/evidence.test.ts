import { test } from "node:test";
import assert from "node:assert/strict";
import { documentSignature } from "../../app/lib/trust/evidence";
test("Pièce privée, format, taille et contenu actif", () => {
  const pdf = (extra = "") =>
    Buffer.from("%PDF-1.7\n/Type /Page\n" + extra + "\n%%EOF");
  assert(documentSignature(pdf(), "application/pdf"));
  for (const x of ["/JavaScript", "/OpenAction", "/EmbeddedFile", "/J#53"])
    assert(!documentSignature(pdf(x), "application/pdf"));
  assert(!documentSignature(pdf(), "video/mp4"));
  assert(!documentSignature(Buffer.alloc(4194305), "application/pdf"));
  const mp4 = Buffer.concat(
    ["ftypisom", "moovdata", "mdatdata"].map((x) =>
      Buffer.concat([Buffer.from([0, 0, 0, 12]), Buffer.from(x)]),
    ),
  );
  assert(documentSignature(mp4, "video/mp4"));
  assert(!documentSignature(mp4.subarray(0, -1), "video/mp4"));
});
