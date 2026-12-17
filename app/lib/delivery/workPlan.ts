import { useState } from "react";
export const days = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
export type Span = { day: number | string; a: number; b: number };
export const clock = (n: number) =>
  [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, "0")).join(":");
export const choices = [0, 2, 4, 8, 12, 24];
export const flags = {
  automatic: "Suivre mon planning chaque semaine",
  urgent: "Urgences des partenaires hors horaires",
  calls: "Partager mon numéro avec mes partenaires",
  tours: "Recevoir des tournées",
};
export const initial = {
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lome",
  automatic: false,
  urgent: false,
  calls: false,
  capacity: 1,
  tours: false,
  slots: days.slice(0, 5).map((_, i) => ({ day: i + 1, a: 480, b: 1080 })) as Span[],
  exceptions: [] as Span[],
  leave_from: null as string | null,
  leave_to: null as string | null,
  until_at: null as string | null,
};
export type Settings = { enabled: boolean; hours: typeof initial | null };
export function usePlan() {
  const [h, set] = useState(initial),
    [enabled, toggle] = useState(false),
    [duration, setDuration] = useState(0),
    [ready, show] = useState(false),
    [message, note] = useState("Chargement…"),
    [busy, lock] = useState(false);
  const patch = (v: Partial<typeof initial>) => set((p) => ({ ...p, ...v }));
  const load = (s: Settings) => {
    toggle(s.enabled);
    set(s.hours ?? initial);
    show(true);
    note(
      s.hours?.until_at
        ? "Dernière échéance · " + new Date(s.hours.until_at).toLocaleString("fr-FR")
        : "",
    );
  };
  const keys = [...days.map((_, i) => i + 1), ...new Set(h.exceptions.map((i) => i.day))];
  function change(day: number | string, items: Span[]) {
    const k = typeof day === "number" ? "slots" : "exceptions";
    patch({ [k]: [...h[k].filter((x) => x.day !== day), ...items] });
  }
  function rows(day: number | string) {
    return [...h.slots, ...h.exceptions].filter((x) => x.day === day);
  }
  const copy = () =>
    patch({
      slots: [
        ...h.slots.filter((x) => Number(x.day) > 5),
        ...days.slice(0, 5).flatMap((_, i) => rows(1).map((x) => ({ ...x, day: i + 1 }))),
      ],
    });
  const body = { action: "hours", hours: h, enabled, duration };
  return {
    h,
    patch,
    enabled,
    toggle,
    duration,
    setDuration,
    ready,
    message,
    note,
    busy,
    lock,
    load,
    keys,
    rows,
    change,
    copy,
    body,
  };
}
