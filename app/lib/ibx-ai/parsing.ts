/**
 * IBXpress – IBX AI : lecture des réponses du modèle (module PUR).
 *
 * Le modèle doit répondre un objet JSON unique. Il arrive qu'il l'entoure de
 * texte ou de balises Markdown : on extrait l'objet, sans jamais exécuter ce
 * qu'il contient. Aucune donnée du modèle n'est utilisée comme identifiant.
 */

export interface Classification {
  tool: string | null;
  args: Record<string, unknown>;
  answer: string | null;
}

/** Extrait le premier objet JSON valide d'un texte. */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Normalise la décision du modèle en classification exploitable. */
export function parseClassification(raw: string): Classification | null {
  const parsed = extractJsonObject(raw);
  if (!parsed) return null;

  const tool = typeof parsed.tool === "string" && parsed.tool.trim() ? parsed.tool.trim() : null;
  const answer =
    typeof parsed.answer === "string" && parsed.answer.trim() ? parsed.answer.trim() : null;

  return {
    tool,
    answer,
    args:
      parsed.args && typeof parsed.args === "object" && !Array.isArray(parsed.args)
        ? (parsed.args as Record<string, unknown>)
        : {},
  };
}
