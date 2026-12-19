// Contrôle structurel préalable au stockage privé. Ne constitue pas un antivirus.
export function documentSignature(bytes: Uint8Array, mime: string) {
  if (!bytes.length || bytes.length > 4194304) return false;
  const data = Buffer.from(bytes);
  if (mime === "application/pdf") {
    const pdf = data.toString("latin1");
    return (
      /^%PDF-[12]\.\d/.test(pdf) &&
      /%%EOF\s*$/.test(pdf) &&
      /\/Type\s*\/Page\b/.test(pdf) &&
      !/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|Encrypt|XFA|ObjStm|SubmitForm|URI)\b|#[0-9A-F]{2}/i.test(
        pdf,
      )
    );
  }
  if (
    mime !== "video/mp4" ||
    data.length < 32 ||
    data.toString("ascii", 4, 8) !== "ftyp" ||
    !["mp41", "mp42", "isom", "iso2", "avc1"].includes(
      data.toString("ascii", 8, 12),
    )
  )
    return false;
  const types = new Set<string>();
  for (let i = 0, count = 0; i < data.length;) {
    if (data.length - i < 8 || ++count > 4096) return false;
    const length = data.readUInt32BE(i);
    if (length < 8 || length > data.length - i) return false;
    const type = data.toString("latin1", i + 4, i + 8);
    if (
      ![
        "ftyp",
        "moov",
        "mdat",
        "free",
        "skip",
        "moof",
        "wide",
        "sidx",
      ].includes(type)
    )
      return false;
    if (length > 8) types.add(type);
    i += length;
  }
  return types.has("moov") && types.has("mdat");
}
