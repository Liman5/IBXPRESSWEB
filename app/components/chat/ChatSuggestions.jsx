"use client";

import { buildChatSuggestions } from "../../lib/chat/suggestions";

/**
 * Suggestions de réponses, sous le fil.
 *
 * Un clic REMPLIT le champ de saisie — rien n'est envoyé automatiquement : la
 * personne relit, modifie si besoin, puis envoie. Les propositions viennent du
 * contexte du fil (côté, produit, facture déjà envoyée), jamais d'un service
 * externe (voir `buildChatSuggestions`).
 */
export default function ChatSuggestions({ context, onPick, disabled = false }) {
  const suggestions = buildChatSuggestions(context);
  if (suggestions.length === 0) return null;

  return (
    <div className="flex gap-2 px-3 pt-2 pb-1 overflow-x-auto">
      {suggestions.map((suggestion) => (
        <button
          key={suggestion.id}
          type="button"
          disabled={disabled}
          onClick={() => onPick?.(suggestion.text)}
          title={suggestion.text}
          className={`shrink-0 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors disabled:opacity-50 ${
            suggestion.kind === "deal"
              ? "border-orange-300 text-orange-600 bg-orange-50 hover:bg-orange-100"
              : "border-gray-200 text-gray-600 bg-white hover:bg-gray-50"
          }`}
        >
          {suggestion.label}
        </button>
      ))}
    </div>
  );
}
