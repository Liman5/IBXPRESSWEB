import { check } from "./validation";
// Only plain PCM or consecutive Layer III frames. Remove ID3 containers before publishing.
export async function audioUpload(file: File) {
  check(file.size > 40 && file.size <= 4000000, "Son limité à 4 Mo.");
  const b = Buffer.from(await file.arrayBuffer());
  if (["audio/wav", "audio/x-wav", "audio/wave"].includes(file.type)) {
    check(
      b.length >= 44 &&
        b.toString("ascii", 0, 4) === "RIFF" &&
        b.toString("ascii", 8, 16) === "WAVEfmt " &&
        b.readUInt32LE(16) === 16 &&
        b.readUInt16LE(20) === 1 &&
        b.readUInt16LE(34) === 16 &&
        [1, 2].includes(b.readUInt16LE(22)) &&
        b.toString("ascii", 36, 40) === "data" &&
        b.readUInt32LE(40) === b.length - 44 &&
        b.readUInt32LE(4) === b.length - 8 &&
        b.readUInt32LE(24) >= 8000 &&
        b.readUInt32LE(24) <= 96000 &&
        b.length - 44 <= 180 * b.readUInt32LE(24) * 2 * b.readUInt16LE(22),
      "Utilisez un WAV PCM 16 bits simple ou un MP3.",
    );
    return { data: b, width: 1, height: 1, mime: "audio/wav", ext: "wav" };
  }
  check(file.type === "audio/mpeg", "Utilisez un MP3 ou un WAV.");
  let p = 0;
  if (b.toString("ascii", 0, 3) === "ID3") {
    p = 10;
    for (let i = 6; i < 10; i++) p += (b[i] & 127) * 128 ** (9 - i);
  }
  const start = p;
  let frames = 0,
    seconds = 0;
  while (p + 4 <= b.length) {
    if (b.length - p === 128 && b.toString("ascii", p, p + 3) === "TAG") break;
    const v = (b[p + 1] >> 3) & 3;
    const rate =
      [44100, 48000, 32000][(b[p + 2] >> 2) & 3] /
      (v === 3 ? 1 : v === 2 ? 2 : 4);
    const kb = (
      v === 3
        ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
    )[b[p + 2] >> 4];
    check(
      b[p] === 255 && (b[p + 1] & 230) === 226 && v !== 1 && kb && rate,
      "MP3 illisible ou tronqué.",
    );
    p +=
      Math.floor(((v === 3 ? 144000 : 72000) * kb) / rate) +
      ((b[p + 2] >> 1) & 1);
    seconds += (v === 3 ? 1152 : 576) / rate;
    frames++;
  }
  check(
    p <= b.length && frames >= 3 && seconds <= 180,
    "Fichier son incomplet ou supérieur à 3 minutes.",
  );
  return {
    data: b.subarray(start, p),
    width: 1,
    height: 1,
    mime: "audio/mpeg",
    ext: "mp3",
  };
}
