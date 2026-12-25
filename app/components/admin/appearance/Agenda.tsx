import React, { useState } from "react";
import {
  sections,
  type Campaign,
  type Kind,
} from "../../../lib/appearance/model";
import { faults } from "../../../lib/appearance/checks";
import {
  zoneInput,
  fromZone,
  inWindow,
  overlaps,
  assetPath,
} from "../../../lib/appearance/score";
import w from "./work.module.css";
const names = [
  "Actives",
  "Planifiées",
  "Brouillons",
  "Expirées",
  "À corriger",
  "Suspendues",
];
export const guides = {
  launch: "Accueillez les visiteurs en plein écran au démarrage.",
  popup: "Présentez une sélection interactive avec accès au panier.",
  festive: "Habillez les bords et les zones de la boutique.",
  widget: "Insérez un carrousel commercial entre deux sections.",
};
export function Agenda({
  rows,
  open,
  when,
  simulate,
  zone,
  calendar,
  start,
  hidden, showHidden, toggleHidden, hide,
}: {
  rows: Campaign[];
  open: (c: Campaign) => void;
  when: string;
  simulate: (v: string) => void;
  zone: string;
  calendar: boolean;
  start: (k: Kind) => void;
  hidden: string[];
  showHidden: boolean;
  toggleHidden: () => void;
  hide: (id: string, hidden: boolean) => void;
}) {
  const [filter, show] = useState(-1);
  const now = when ? Date.parse(when) : Date.now();
  // Never hide a live or future enabled campaign, even when simulating a different date.
  const removable = (c: Campaign) => !c.enabled || (!!c.ends && Date.parse(c.ends) <= Date.now());
  const archived = (c: Campaign) => removable(c) && hidden.includes(c.id);
  const sorted = rows.filter(c => showHidden || !archived(c)).sort(
    (a, b) => a.starts.localeCompare(b.starts) || b.priority - a.priority,
  );
  const status = (v: Campaign) =>
    faults(v).length || (v.enabled && rows.some((x) => overlaps(v, x)))
      ? 4
      : !v.published
        ? 2
        : v.ends && Date.parse(v.ends) <= now
          ? 3
          : !v.enabled
            ? 5
            : inWindow(v, now)
              ? 0
              : 1;
  const date = zoneInput(new Date(now).toISOString(), zone);
  const [year, m] = date.split("-").map(Number);
  const first = new Date(Date.UTC(year, m - 1, 1)),
    offset = (first.getUTCDay() + 6) % 7;
  const move = (n: number) =>
    simulate(
      fromZone(
        new Date(Date.UTC(year, m - 1 + n, 1)).toISOString().slice(0, 10) +
          "T" +
          date.slice(-5),
        zone,
      ),
    );
  return (
    <article>
      <div className={w.stats}>
        {names.map((v, i) => (
          <button
            key={v}
            aria-pressed={filter === i}
            onClick={() => show(i === filter ? -1 : i)}
          >
            <b>{sorted.filter((x) => status(x) === i).length}</b>
            {v}
          </button>
        ))}
      </div>
      {!calendar && (
        <div className={w.tiles}>
          {(Object.keys(guides) as Kind[]).map((k, i) => (
            <button key={k} onClick={() => start(k)}>
              <img
                alt=""
                src={assetPath(k, ["shopper", "gift", "christmas", "black"][i])}
              />
              <b>{sections[k]}</b>
              {guides[k]}
            </button>
          ))}
        </div>
      )}
      {calendar && (
        <>
          <div className={w.tools}>
            <button onClick={() => move(-1)}>‹</button>
            <h3>
              {first.toLocaleString("fr", {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
            </h3>
            <button onClick={() => move(1)}>›</button>
            <button onClick={() => simulate("")}>Aujourd’hui</button>
            <label>
              Simulation · {zone}
              <input
                type="datetime-local"
                value={date}
                onChange={(e) => simulate(fromZone(e.target.value, zone))}
              />
            </label>
          </div>
          <div className={w.month}>
            {["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map((n) => (
              <b key={n}>{n}</b>
            ))}
            {Array.from({ length: 42 }, (_, i) => {
              const day = new Date(first.getTime() + (i - offset) * 86400000)
                  .toISOString()
                  .slice(0, 10),
                v = fromZone(day + "T" + date.slice(-5), zone);
              const active = sorted.filter(
                (x) => x.enabled && x.published && inWindow(x, Date.parse(v)),
              );
              return (
                <button
                  key={day}
                  title={active.map((x) => x.title).join(", ")}
                  aria-pressed={day === date.slice(0, 10)}
                  onClick={() => {
                    simulate(v);
                    show(0);
                  }}
                >
                  {day.slice(-2)}
                  <em>{active.length || "·"}</em>
                </button>
              );
            })}
          </div>
          <p>
            Chaque case indique le nombre de campagnes activées à l’heure
            choisie. Les priorités et la rotation déterminent l’ordre de
            passage.
          </p>
        </>
      )}
      <p>Retirer une ancienne campagne masque son entrée dans ce calendrier et cette vue sur cet appareil, sans annuler sa programmation ni supprimer ses versions. Pour arrêter une campagne active ou planifiée, ouvrez-la et désactivez-la.</p>
      <button aria-pressed={showHidden} onClick={toggleHidden}>{showHidden ? "Masquer les campagnes retirées" : "Afficher les campagnes retirées"} ({rows.filter(archived).length})</button>
      <h3>{filter !== -1 ? names[filter] : "Prochaines publications"}</h3>
      {sorted
        .filter((x) => status(x) === (filter === -1 ? 1 : filter))
        .map((x) => (
          <div key={x.id}><button className={w.entry} onClick={() => open(x)}>
            {x.title} · {sections[x.kind]} ·{" "}
            {zoneInput(x.starts, zone).replace("T", " ") || "Sans début"} →{" "}
            {zoneInput(x.ends, zone).replace("T", " ") || "Sans fin"}
          </button>{removable(x) && <button onClick={() => hide(x.id, !archived(x))}>{archived(x) ? "Restaurer dans le calendrier" : "Retirer du calendrier"}</button>}</div>
        ))}
      {!sorted.some((x) => status(x) === (filter === -1 ? 1 : filter)) && (
        <p>Aucune campagne dans cette vue.</p>
      )}
    </article>
  );
}
