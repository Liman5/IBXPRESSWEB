"use client";
import React, { useState, useEffect } from "react";
import {
  Box,
  Label,
  Tap,
  Field,
  Rail,
  Art,
  request,
  ask,
  useUser,
  usePage,
} from "./marketKit";
import { Btn, card, row, heavy, fmt, Ticket } from "./Benefits";
import { notifyAdminResult } from "../admin/AdminSaveFeedback";
const empty = (product = "") => ({
  label: "",
  description: "",
  discount: "",
  code: "",
  cap: "",
  min_order: "",
  max_uses: "",
  max_uses_per_buyer: "1",
  start_on: "",
  end_date: "",
  budget: "",
  fixed: "",
  visibility: "private",
  targets: "",
  stack: false,
  category: "",
  product_ids: product ? [product] : [],
});
export function SellerBenefits({ product = "", admin = false }: any) {
  const uid = useUser(),
    [d, load] = useState<any>(),
    [form, set] = useState<any>(empty(product)),
    [coins, mode] = useState(!!product),
    [open, edit] = useState(!!product),
    [stamp, refresh] = useState(0),
    [busy, wait] = useState(false),
    [msg, say] = useState(""),
    [q, search] = useState(""),
    [fixed, fix] = useState(false),
    [preview, quote] = useState<any>(),
    [issuer, brand] = useState("platform"), [showArchived,setArchived]=useState(false);
  const view = admin ? "manage" : "seller";
  usePage(() => {
    let live = true;
    load(null);
    if (uid)
      request("benefits?view=" + view)
        .then((x) => {
          if (live) load(x);
        })
        .catch((e) => {
          if (live) say(e.message);
        });
    return () => {
      live = false;
    };
  }, [uid, stamp, view]);
  function change(k: string, v: any) {
    set({ ...form, [k]: v });
  }
  const payload = {
    ...form,
    coins,
    fixed: fixed ? form.fixed : "",
    admin,
    issuer,
  };
  useEffect(() => {
    if (!coins || !open) return;
    let live = true;
    quote(null);
    const t = setTimeout(
      () =>
        request("benefits", { op: "estimate", offer: payload })
          .then((x) => {
            if (live) quote(x);
          })
          .catch((e) => {
            if (live) quote({ error: e.message });
          }),
      400,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [form, coins, open]);
  const goods: any[] = d?.products || [],
    list: any[] = coins ? d?.offers || [] : admin&&showArchived ? d?.archivedPromos||[] : d?.promos || [];
  const ids: string[] = form.product_ids;
  const field = (
    key: string,
    label: string,
    numeric = false,
    multi = false,
  ) => (
    <Field
      label={label}
      numeric={numeric}
      multi={multi}
      value={form[key]}
      onChange={(v: string) => change(key, v)}
    />
  );
  function start(x: any, copy = false) {
    set(
      x
        ? {
            ...empty(),
            ...x,
            targets: (x.targets || []).join(", "),
            ...(copy ? { id: undefined, code: "", is_active: false } : {}),
          }
        : empty(coins ? product : ""),
    );
    fix(!!x?.fixed);
    brand(x?.issuer === "event" ? "event" : "platform");
    edit(true);
    say("");
    search("");
  }
  async function commit(action: string, x = payload) {
    if (busy) return;
    if (
      action === "publish" &&
      coins &&
      (!preview?.rows ||
        !(await ask(
          "Confirmer cette participation volontaire ? Aucun débit. Budget maximal de " +
            fmt(Number(form.budget)) +
            ".",
        )))
    )
      return;
    if (
      action !== "draft" &&
      !(coins && action === "publish") &&
      !(await ask(
        action === "pause"
          ? "Suspendre pour les prochaines commandes ?"
          : "Confirmer cette publication et ses conditions ?",
      ))
    )
      return;
    wait(true);
    say("");
    try {
      await request(coins || admin ? "benefits" : "seller/promos", {
        op: admin ? "manage" : "offer",
        marketing: true,
        offer: { ...x, admin, coins },
        action,
        confirm: true,
      });
      refresh((i) => i + 1);
      if(admin)notifyAdminResult(action==="pause"?"Coupon suspendu.":"Coupon enregistré.");
      edit(false);
      say(
        coins
          ? "Participation enregistrée · financement inactif."
          : "Coupon enregistré.",
      );
    } catch (e: any) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  async function archiveCoupon(x:any,restore=false){
    if(busy||!await ask(restore?"Restaurer ce coupon dans la liste ?":"Archiver ce coupon expiré ? Son historique est conservé."))return;
    wait(true);say("");
    try{
      await request("benefits",{op:"archive_coupon",id:x.id,restore,confirm:true});
      refresh(i=>i+1);const message=restore?"Coupon restauré.":"Coupon archivé.";say(message);notifyAdminResult(message);
    }catch(e:any){say(e.message);notifyAdminResult(e.message,false);}finally{wait(false);}
  }
  const bound = Number(fixed ? form.fixed : form.cap) * Number(form.max_uses);
  return (
    <Box style={{ ...card, gap: 13 }}>
      <Box style={row}>
        <Box style={{ flex: 1, gap: 4 }}>
          <Label style={heavy}>
            {coins ? "IBX Coins" : "Coupons et promotions"}
          </Label>
          <Label>
            {admin
              ? "Pilotage de la marketplace"
              : coins
                ? "Participation volontaire · aucun débit"
                : "Gérez les avantages de votre boutique"}
          </Label>
        </Box>
        <Art name={coins ? "pile" : "coupons"} size={68} active={false} />
      </Box>
      {!admin && (
        <Box style={row}>
          {[false, true].map((v) => (
            <Btn
              key={String(v)}
              tone={coins === v ? "#a53706" : "#514231"}
              onPress={() => {
                mode(v);
                edit(false);
                say("");
              }}
            >
              {v ? "IBX Coins" : "Coupons"}
            </Btn>
          ))}
        </Box>
      )}
      {d && !open && (
        <Btn tone="#9d3707" onPress={() => start(null)}>
          {coins ? "Préparer une offre" : "Créer un coupon"}
        </Btn>
      )}
      {open && (
        <Box style={{ gap: 11 }}>
          {field("label", coins ? "Nom de l’offre" : "Nom du coupon")}
          {field("description", "Description et conditions", false, true)}
          {admin && (
            <>
              <Box style={row}>
                {["platform", "event"].map((v) => (
                  <Btn
                    key={v}
                    tone={issuer === v ? "#a34408" : "#403129"}
                    onPress={() => brand(v)}
                  >
                    {v === "platform" ? "IBXpress" : "Événement"}
                  </Btn>
                ))}
              </Box>
              {field("seller_id", "Identifiant boutique partenaire")}
            </>
          )}
          {!coins && (
            <>
              {field(
                "code",
                "Code personnalisé ou vide pour génération automatique",
              )}
              <Box style={row}>
                {[false, true].map((v) => (
                  <Btn
                    key={String(v)}
                    tone={fixed === v ? "#a34408" : "#403129"}
                    onPress={() => fix(v)}
                  >
                    {v ? "Montant fixe" : "Pourcentage"}
                  </Btn>
                ))}
              </Box>
            </>
          )}
          {fixed ? (
            field("fixed", "Réduction fixe (FCFA)", true)
          ) : (
            <>
              {field("discount", "Réduction maximale (%)", true)}
              {field(
                "cap",
                coins ? "Plafond en FCFA" : "Plafond en FCFA (optionnel)",
                true,
              )}
            </>
          )}
          {coins
            ? field("budget", "Budget total vendeur (FCFA)", true)
            : field("min_order", "Minimum d’achat en FCFA", true)}
          {field("max_uses", "Nombre maximal de ventes", true)}
          {!coins &&
            field("max_uses_per_buyer", "Utilisations par client", true)}
          {field("start_on", "Début UTC · AAAA-MM-JJ")}
          {field("end_date", "Fin incluse UTC · AAAA-MM-JJ")}
          {!admin && (
            <>
              <Label style={{ fontWeight: "800" }}>
                Produits ·{" "}
                {ids.length
                  ? ids.length + " sélectionné(s)"
                  : form.category || "Toute la boutique"}
              </Label>
              <Rail>
                <Btn
                  onPress={() =>
                    set({ ...form, category: "", product_ids: [] })
                  }
                >
                  Toute la boutique
                </Btn>
                {[...new Set(goods.map((p) => p.category).filter(Boolean))].map(
                  (c) => (
                    <Btn
                      key={c}
                      tone={form.category === c ? "#9e3a06" : "#594637"}
                      onPress={() =>
                        set({ ...form, category: c, product_ids: [] })
                      }
                    >
                      {c}
                    </Btn>
                  ),
                )}
              </Rail>
              <Field
                label="Rechercher dans mes produits"
                value={q}
                onChange={search}
              />
              <Rail>
                {goods
                  .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
                  .map((p) => (
                    <Tap
                      key={p.id}
                      onPress={() =>
                        set({
                          ...form,
                          category: "",
                          product_ids: ids.includes(p.id)
                            ? ids.filter((id) => id !== p.id)
                            : [...ids, p.id],
                        })
                      }
                      style={{
                        width: 138,
                        backgroundColor: ids.includes(p.id)
                          ? "#ffdc85"
                          : "#fff7ed",
                        padding: 10,
                        borderRadius: 12,
                      }}
                    >
                      <Label lines={2}>{p.name}</Label>
                      <Label style={{ fontWeight: "800" }}>
                        {fmt(p.price)}
                      </Label>
                    </Tap>
                  ))}
              </Rail>
            </>
          )}
          {!coins && (
            <>
              <Box style={row}>
                {["private", "public", "targeted"].map((v, i) => (
                  <Btn
                    key={v}
                    tone={form.visibility === v ? "#9e3a06" : "#594637"}
                    onPress={() => change("visibility", v)}
                  >
                    {["Privé", "Public", "Ciblé"][i]}
                  </Btn>
                ))}
              </Box>
              {form.visibility === "targeted" &&
                field(
                  "targets",
                  "Identifiants clients séparés par des virgules",
                )}
              <Btn tone="#564232" onPress={() => change("stack", !form.stack)}>
                {form.stack
                  ? "Compatible avec les prix promotionnels"
                  : "Hors produits déjà en promotion"}
              </Btn>
              <Ticket
                c={{
                  ...form,
                  discount: form.discount || "—",
                  fixed: fixed && form.fixed,
                  code: form.code || "Code automatique",
                  shop: d?.shop || "Boutique",
                  scope: ids.length
                    ? ids.length + " produit(s)"
                    : form.category,
                  status: "Aperçu",
                }}
              />
              <Label style={heavy}>
                {bound > 0
                  ? "Budget maximal · " + fmt(bound)
                  : "Budget maximal indéterminé"}
              </Label>
              {(fixed || !!Number(form.cap) || admin) && (
                <Label>
                  Financement à valider. Enregistrement en brouillon uniquement.
                </Label>
              )}
            </>
          )}
          {coins && (
            <Box style={{ ...card, backgroundColor: "#fff5d9" }}>
              <Label style={heavy}>Simulation vendeur</Label>
              <Label>
                Hypothèse de financement vendeur, commission sur le prix remisé.
                Les pièces restent inactives.
              </Label>
              {preview?.error && <Label>{preview.error}</Label>}
              {preview?.rows?.map((x: any) => (
                <Label key={x.id}>
                  {x.name} · {fmt(x.price)} − {fmt(x.max)} · commission{" "}
                  {preview.rate} % ({fmt(x.fee)}) · net {fmt(x.net)}
                </Label>
              ))}
              {preview?.rows && (
                <Label style={heavy}>
                  Budget engagé au maximum · {fmt(preview.budget)}
                </Label>
              )}
            </Box>
          )}
          <Box style={row}>
            <Btn disabled={busy} onPress={() => commit("draft")}>
              Brouillon
            </Btn>
            {((!fixed && !Number(form.cap) && !admin) || coins) && (
              <Btn
                tone="#09623f"
                disabled={busy || (coins && !preview?.rows)}
                onPress={() => commit("publish")}
              >
                {coins ? "Confirmer la participation" : "Publier"}
              </Btn>
            )}
            <Btn tone="#674939" onPress={() => edit(false)}>
              Fermer
            </Btn>
          </Box>
        </Box>
      )}
      {!!msg && (
        <Label style={{ fontWeight: "700", color: "#a43f06" }}>{msg}</Label>
      )}
      {!open && d && (
        <>
          {admin&&!coins&&<Box style={row}><Btn tone={!showArchived?"#9d3707":"#514231"} onPress={()=>setArchived(false)}>Coupons ({d.promos?.length||0})</Btn><Btn tone={showArchived?"#9d3707":"#514231"} onPress={()=>setArchived(true)}>Archives ({d.archivedPromos?.length||0})</Btn></Box>}
          <Label style={heavy}>
            {list.length} offre(s) ·{" "}
            {
              list.filter((x) => (coins ? x.is_active : x.status === "Actif"))
                .length
            }{" "}
            active(s)
          </Label>
          {list.map((x) => (
            <Box key={x.id} style={{ ...card, backgroundColor: "#fff9ef" }}>
              <Label style={heavy}>
                {x.label} · {x.status}
              </Label>
              <Label>
                {x.code || ""} {x.fixed ? fmt(x.fixed) : x.discount + " %"} ·{" "}
                {x.scope}
              </Label>
              <Label>
                {coins
                  ? "Budget prévu " +
                    fmt(x.budget) +
                    " · consommé " +
                    fmt(x.spent)
                  : x.collected + " récoltes"}{" "}
                · {x.used} utilisations
              </Label>
              <Label>
                Ventes {coins ? "en attente" : fmt(x.revenue)} · remises{" "}
                {fmt(x.savings)}
              </Label>
              {x.preview && (
                <Label style={{ fontSize: 12, color: "#67523c" }}>
                  Aperçu de notification · aucun envoi — {x.preview.title} ·{" "}
                  {x.preview.body}
                </Label>
              )}
              {x.end_date && <Label>Fin le {x.end_date}</Label>}
              {!coins && (
                <Label>
                  {x.visibility === "targeted"
                    ? "Ciblé"
                    : x.visibility === "public"
                      ? "Public"
                      : "Privé"}{" "}
                  ·{" "}
                  {x.max_uses
                    ? "limite " + x.max_uses + " ventes"
                    : "sans limite globale"}
                </Label>
              )}
              <Box style={row}>
                {admin&&!coins&&x.status==="Expiré"&&<Btn tone="#665236" disabled={busy} onPress={()=>archiveCoupon(x,showArchived)}>{showArchived?"Restaurer":"Archiver"}</Btn>}
                {!showArchived && !x.live_id && (!admin || x.issuer !== "seller") && (
                  <>
                    {!x.locked && <Btn onPress={() => start(x)}>Modifier</Btn>}
                    <Btn tone="#665236" onPress={() => start(x, true)}>
                      Dupliquer
                    </Btn>
                  </>
                )}
                {!showArchived && x.is_active && !x.live_id && (
                  <Btn
                    tone="#942510"
                    disabled={busy}
                    onPress={() => commit("pause", x)}
                  >
                    Suspendre
                  </Btn>
                )}
              </Box>
            </Box>
          ))}
        </>
      )}
    </Box>
  );
}
