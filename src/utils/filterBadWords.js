// Liste locale de mots interdits (à adapter)
const BAD_WORDS = ["con", "merde", "putain", "abruti", "idiot", "nul"];

export function filterBadWords(text) {
  let filtered = text;
  BAD_WORDS.forEach(word => {
    const regex = new RegExp(`\\b${word}\\b`, "gi");
    filtered = filtered.replace(regex, "***");
  });
  return filtered;
}
