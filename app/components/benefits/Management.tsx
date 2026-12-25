"use client";
import React, { useEffect, useState } from "react";
import { MiniRow, defaults, Btn, card, row, heavy } from "./Benefits";
import { Box, Field, Label, request } from "./marketKit";
import { SellerBenefits } from "./SellerBenefits";
export function Management({ assets, standalone = false }: any) {
  const cards = !!assets;
  const [data, set] = useState<any>(),
    [notice, say] = useState(""),
    [busy, wait] = useState(false);
  const [trial, inputs] = useState({ balance: "", coupon: "", deal: "" }),
    [sim, show] = useState<any>();
  async function simulate() {
    show(null);
    try {
      show(
        await request("benefits", {
          op: "simulate",
          rules: data.rules,
          ...trial,
        }),
      );
    } catch (e: any) {
      say(e.message);
    }
  }
  const view = cards ? "cards" : "settings";
  async function refresh() {
    try {
      const current = await request("benefits?view=" + view);
      set(current);
    } catch (e: any) {
      say(e.message);
    }
  }
  useEffect(() => {
    if (standalone) void refresh();
  }, [standalone, view]);
  async function save() {
    if (
      busy ||
      !confirm(
        cards
          ? "Publier les mini-cartes selon leurs dates ?"
          : "Enregistrer ces paramètres en simulation uniquement ?",
      )
    )
      return;
    wait(true);
    try {
      await request("benefits", {
        op: view,
        version: data.version,
        value: cards ? data.cards : data.rules,
        confirm: true,
      });
      say("Enregistrement effectué.");
      await refresh();
    } catch (e: any) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  function change(k: string, v: any) {
    show(null);
    set({ ...data, rules: { ...data.rules, [k]: v } });
  }
  const panel = (
    <>
      {data && (
        <Box style={card}>
          {cards ? (
            <>
              <Label style={heavy}>Aperçu mobile · cartes activées</Label>
              <MiniRow
                preview
                cards={data.cards
                  .filter((x: any) => x.enabled)
                  .sort((a: any, b: any) => a.rank - b.rank)
                  .map((c: any) => ({
                    ...c,
                    src: assets.find((a: any) => a.id === c.image)?.url,
                  }))}
              />
              {data.cards.map((c: any, i: number) => {
                const patch = (k: string, v: any) =>
                  set({
                    ...data,
                    cards: data.cards.map((x: any, j: number) =>
                      i === j ? { ...x, [k]: v } : x,
                    ),
                  });
                return (
                  <Box key={c.kind} style={card}>
                    <b>{defaults.find((x) => x.kind === c.kind)?.title}</b>
                    <Box style={row}>
                      {[
                        ["title", "Titre"],
                        ["color", "Fond"],
                        ["ink", "Texte"],
                        ["rank", "Ordre"],
                        ["starts", "Début UTC"],
                        ["ends", "Fin UTC"],
                      ].map(([k, t]) => (
                        <label key={k}>
                          {t}
                          <input
                            style={{
                              display: "block",
                              maxWidth: 205,
                              color: "#35200b",
                              background: "white",
                              padding: 5,
                            }}
                            type={
                              k === "color" || k === "ink"
                                ? "color"
                                : k === "rank"
                                  ? "number"
                                  : k === "title"
                                    ? "text"
                                    : "datetime-local"
                            }
                            value={c[k]}
                            onChange={(e) =>
                              patch(
                                k,
                                k === "rank"
                                  ? Number(e.target.value)
                                  : e.target.value,
                              )
                            }
                          />
                        </label>
                      ))}
                      <label>
                        Image de la médiathèque
                        <select
                          value={c.image}
                          onChange={(e) => patch("image", e.target.value)}
                        >
                          <option value="">Visuel d’origine</option>
                          {assets
                            .filter((a: any) => a.kind !== "audio")
                            .map((a: any) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Animation
                        <select
                          value={c.motion}
                          onChange={(e) => patch("motion", e.target.value)}
                        >
                          {["float", "spin", "reveal", "still"].map((x, j) => (
                            <option key={x} value={x}>
                              {
                                [
                                  "Flottement",
                                  "Rotation",
                                  "Révélation",
                                  "Statique",
                                ][j]
                              }
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Destination
                        <select
                          value={c.destination}
                          onChange={(e) => patch("destination", e.target.value)}
                        >
                          {defaults.map((x) => (
                            <option key={x.kind} value={x.kind}>
                              {x.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={c.enabled}
                          onChange={(e) => patch("enabled", e.target.checked)}
                        />{" "}
                        Active
                      </label>
                      <Btn
                        onPress={() =>
                          set({
                            ...data,
                            cards: data.cards.map((x: any, j: number) =>
                              i === j
                                ? defaults.find((d) => d.kind === c.kind)
                                : x,
                            ),
                          })
                        }
                      >
                        Restaurer
                      </Btn>
                    </Box>
                  </Box>
                );
              })}
            </>
          ) : (
            <>
              <Label style={heavy}>IBX Coins · simulation</Label>
              <Label>
                Ces paramètres ne donnent lieu à aucune émission de pièces ni à
                aucun débit.
              </Label>
              {[
                ["unit", "Valeur de 1 000 pièces en FCFA"],
                [
                  "week",
                  "Sept récompenses quotidiennes, séparées par des virgules",
                ],
                ["maximum", "Solde maximal"],
                ["expiry", "Expiration en jours"],
                ["budget", "Budget plateforme en FCFA"],
                ["limit", "Plafond par achat en FCFA"],
                ["share", "Part financée par la plateforme, de 0 à 100 %"],
                ["missions", "Missions proposées, une par ligne"],
              ].map(([k, t]) => (
                <Field
                  key={k}
                  label={t}
                  value={data.rules[k]}
                  multi={k === "missions"}
                  onChange={(v: string) => change(k, v)}
                />
              ))}
              <label>
                Priorité simulée sur le prix catalogue remisé
                <select
                  value={data.rules.priority || "coupon"}
                  onChange={(e) => change("priority", e.target.value)}
                >
                  <option value="coupon">
                    Coupon puis affiliation sur net
                  </option>
                  <option value="coins">Pièces puis affiliation sur net</option>
                  <option value="best">
                    Meilleur avantage unique puis affiliation
                  </option>
                </select>
              </label>
              <Label>
                Part vendeur {100 - Number(data.rules.share || 0)} % · aucun
                cumul pièces et coupon
              </Label>
              <Label style={heavy}>Tester le financement</Label>
              <label>
                Premier produit disponible de la participation
                <select
                  value={trial.deal}
                  onChange={(e) => {
                    show(null);
                    inputs({ ...trial, deal: e.target.value });
                  }}
                >
                  <option value="">Choisir une offre</option>
                  {data.offers.map((x: any) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                numeric
                label="Solde fictif en pièces"
                value={trial.balance}
                onChange={(balance: string) => {
                  show(null);
                  inputs({ ...trial, balance });
                }}
              />
              <Field
                numeric
                label="Remise coupon simulée en FCFA"
                value={trial.coupon}
                onChange={(coupon: string) => {
                  show(null);
                  inputs({ ...trial, coupon });
                }}
              />
              <Btn disabled={!trial.deal} onPress={simulate}>
                Comparer sans engager de budget
              </Btn>
              {sim && (
                <Label>
                  Simulation · {sim.name} · {sim.price} FCFA − {sim.discount}{" "}
                  FCFA = {sim.final} FCFA · {sim.coins} pièces · vendeur{" "}
                  {sim.sellerCost} FCFA · IBXpress {sim.platformCost} FCFA
                </Label>
              )}
              <Label style={heavy}>Participations et contrôles</Label>
              {data.anomalies?.map((x: any) => (
                <Label key={x.subject}>
                  À examiner · {x.reason} · {x.subject}
                </Label>
              ))}
              {data.offers.map((x: any) => (
                <Label key={x.id}>
                  {x.label} · {x.status} · {x.scope} · budget {x.budget} FCFA
                </Label>
              ))}
              {data.events.map((x: any) => (
                <Label key={x.id}>
                  {x.created_at.slice(0, 16)} · {x.action} · {x.actor}
                </Label>
              ))}
            </>
          )}
          <Btn disabled={busy} onPress={save}>
            {cards ? "Valider les mini-cartes" : "Enregistrer la simulation"}
          </Btn>
          {!cards && !standalone && <SellerBenefits admin />}
        </Box>
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  );
  const frameStyle = {background:"#fff9ee",color:"#302015",padding:15,borderRadius:16,margin:"12px 0"};
  const title = cards ? "Mini-cartes du profil · Campaign Studio" : "IBX Coins et centre de coupons";
  if (standalone) {
    return <section style={frameStyle} aria-label={title}>
      {cards && <h2 style={{fontWeight:800,fontSize:19,marginBottom:12}}>{title}</h2>}
      {!data && !notice && <p role="status">Chargement des paramètres…</p>}
      {!data && notice && <Btn onPress={refresh}>Réessayer</Btn>}
      {panel}
    </section>;
  }
  return (
    <details onToggle={e=>{if(e.currentTarget.open&&!data)void refresh();}} style={frameStyle}>
      <summary style={{fontWeight:800,cursor:"pointer"}}>{title}</summary>
      {panel}
    </details>
  );
}
