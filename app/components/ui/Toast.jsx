"use client";

/**
 * IBXpress – Notifications d'action (toasts).
 *
 * Confirme visuellement qu'une action a réellement abouti : « Produit ajouté »,
 * « Produit modifié », « Produit supprimé »… Aucun message n'est affiché si le
 * serveur a refusé l'opération : dans ce cas, c'est l'erreur réelle qui apparaît.
 *
 * Usage :
 *   const { notify, toasts } = useToast();
 *   notify("Produit ajouté.", "success");
 *   return (<> … {toasts} </>);
 */

import { useCallback, useState } from "react";

const DURATION_MS = 4000;

const STYLES = {
  success: {
    icon: "check_circle",
    className: "bg-green-50 border-green-200 text-green-800",
    iconClass: "text-green-600",
  },
  error: {
    icon: "error",
    className: "bg-red-50 border-red-200 text-red-800",
    iconClass: "text-red-600",
  },
  info: {
    icon: "info",
    className: "bg-blue-50 border-blue-200 text-blue-800",
    iconClass: "text-blue-600",
  },
};

export function useToast() {
  const [items, setItems] = useState([]);

  const notify = useCallback((message, kind = "success") => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setItems((current) => [...current, { id, message, kind }]);
    setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, DURATION_MS);
  }, []);

  const toasts = (
    <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2 pointer-events-none">
      {items.map((item) => {
        const style = STYLES[item.kind] ?? STYLES.info;
        return (
          <div
            key={item.id}
            role="status"
            className={`flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg min-w-[240px] max-w-sm ${style.className}`}
          >
            <span className={`material-icons text-xl ${style.iconClass}`}>{style.icon}</span>
            <span className="text-sm font-semibold">{item.message}</span>
          </div>
        );
      })}
    </div>
  );

  return { notify, toasts };
}
