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
  scope_mode: product ? "products" : "",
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
  const [shopQuery, searchShop] = useState("");
  const [adminGoods, setAdminGoods] = useState<{shop:string; products:any[]} | null>(null);
  const [catalogError, setCatalogError] = useState("");
  useEffect(() => {
    let active = true;
    setAdminGoods(null); setCatalogError("");
    if (admin && open && form.seller_id)
      request("benefits?view=coupon_catalog&shop="+encodeURIComponent(form.seller_id))
        .then(value => { if(active) setAdminGoods({shop:form.seller_id,products:value.products||[]}); })
        .catch(e=>{if(active)setCatalogError(e.message);});
    return ()=>{active=false;};
  },[admin,open,form.seller_id]);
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
  const goods: any[] = admin ? (adminGoods?.shop === form.seller_id ? adminGoods?.products || [] : []) : d?.products || [],
    list: any[] = coins ? d?.offers || [] : admin&&showArchived ? d?.archivedPromos||[] : d?.promos || [];
  const ids: string[] = form.product_ids;
  const validScope = (!admin || !!form.seller_id && adminGoods?.shop === form.seller_id) &&
    (form.scope_mode === "all" ? goods.length > 0 :
    form.scope_mode === "category" ? goods.some(p=>p.category===form.category) :
    form.scope_mode === "products" ? ids.length > 0 && ids.length <= 100 && ids.every(id=>goods.some(p=>p.id===id)) : false);
  const setScope = (scope_mode:string, category="", product_ids:string[]=[]) =>
    set((previous:any)=>({...previous,scope_mode,category,product_ids}));
  const filteredGoods = goods.filter(p=>String(p.name||"").toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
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
            scope_mode: x.product_ids?.length ? "products" : x.category ? "category" : "all",
            targets: (x.targets || []).join(", "),
            ...(copy ? { id: undefined, code: "", is_active: false } : {}),
          }
        : empty(coins ? product : ""),
    );
    fix(!!x?.fixed);
    brand(x?.issuer === "event" ? "event" : "platform");
    edit(true);
    say("");
    search(""); searchShop("");
  }
  async function commit(action: string, x = payload) {
    if (busy) return;
    if(action!=="pause" && !validScope) {
      say("Choisissez la boutique et les produits concernés, ou toute la boutique explicitement.");
      return;
    }
    if (
      action === "publish" &&
      coins &&
      (!preview?.rows ||
        !(await ask(
          "Confirmer la participation ? Si le programme est ouvert, les remises sont financées par votre boutique dans la limite de " +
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
          ? d?.funded?"Participation enregistrée · financement vendeur.":"Participation enregistrée · financement inactif."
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
              ? "Consultez les coupons des vendeurs. Les coupons IBXpress restent en brouillon tant que leur financement est inactif."
              : coins
                ? "Participation volontaire · budget plafonné"
                : "Créez les coupons de votre boutique. Les clients les découvrent dans le Centre de coupons."}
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
          {coins ? "Préparer une offre" : admin ? "Préparer un coupon IBXpress" : "Créer un coupon pour ma boutique"}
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
              <Label style={heavy}>Boutique partenaire {form.seller_id?"sélectionnée":"à sélectionner"}</Label>
              <Field label="Rechercher une boutique" value={shopQuery} onChange={searchShop}/>
              <Box style={{gap:6}}>
                {(d?.shops||[]).filter((shop:any)=>String(shop.shop_name || "").toLocaleLowerCase().includes(shopQuery.trim().toLocaleLowerCase())).slice(0,30).map((shop:any)=>(
                  <Btn key={shop.id} tone={shop.id===form.seller_id?"#a34408":"#594637"}
                    disabled={!!form.id && form.seller_id!==shop.id}
                    onPress={()=>{set((p:any)=>({...p,seller_id:shop.id,scope_mode:"",category:"",product_ids:[]}));search("");}}>
                    {shop.id===form.seller_id?"✓ ":""}{shop.shop_name || "Boutique"}
                  </Btn>
                ))}
              </Box>
              {form.seller_id&&adminGoods?.shop!==form.seller_id&&<Label>{catalogError||"Chargement des produits de la boutique..."}</Label>}
              {!d?.shops?.length&&<Label>Aucune boutique partenaire disponible.</Label>}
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
          {field("start_on", "Date de début (AAAA-MM-JJ, vide : immédiat)")}
          {field("end_date", "Date de fin incluse (AAAA-MM-JJ, vide : sans fin)")}
          {(!admin || form.seller_id) && (
            <Box style={{...card,gap:10,backgroundColor:"#fffaf3"}}>
              <Label style={heavy}>Sur quels produits ?</Label>
              <Label>Choisissez précisément où cette offre s’applique.</Label>
              <Box style={row}>
                {[["all","Toute la boutique"],["category","Une catégorie"],["products","Produits choisis"]].map(([value,label])=>(
                  <Btn key={value} tone={form.scope_mode===value?"#9e3a06":"#594637"} onPress={()=>setScope(value)}>{form.scope_mode===value?"✓ ":""}{label}</Btn>
                ))}
              </Box>
              {form.scope_mode==="category"&&(
                <Box style={{gap:6}}>
                  <Label>Sélectionnez une catégorie de cette boutique.</Label>
                  {[...new Set<string>(goods.map(p=>p.category).filter(Boolean))].map(c=>(
                    <Btn key={c} tone={form.category===c?"#9e3a06":"#594637"} onPress={()=>setScope("category",c)}>{form.category===c?"✓ ":""}{c}</Btn>
                  ))}
                </Box>
              )}
              {form.scope_mode==="products"&&(
                <Box style={{gap:8}}>
                  <Field label="Rechercher par nom de produit" value={q} onChange={search}/>
                  <Label style={heavy}>{ids.length} sélectionné(s) / 100 maximum</Label>
                  <Box style={{gap:5}}>
                    {filteredGoods.slice(0,40).map(p=>(
                      <Tap key={p.id} title={(ids.includes(p.id)?"Retirer ":"Sélectionner ")+p.name} disabled={!ids.includes(p.id)&&ids.length>=100}
                        onPress={()=>set((previous:any)=>({...previous,category:"",scope_mode:"products",product_ids:previous.product_ids.includes(p.id)?previous.product_ids.filter((id:string)=>id!==p.id):[...previous.product_ids,p.id]}))}
                        style={{...row,justifyContent:"space-between",alignItems:"center",backgroundColor:ids.includes(p.id)?"#ffdf9e":"white",borderWidth:1,borderColor:ids.includes(p.id)?"#d87a0e":"#e6d4bd",borderRadius:10,padding:12}}>
                        <Label lines={2} style={{flex:1,fontWeight:ids.includes(p.id)?"800":"500"}}>{ids.includes(p.id)?"✓ ":"□ "}{p.name}</Label>
                        <Label>{fmt(p.price)}</Label>
                      </Tap>
                    ))}
                  </Box>
                  {filteredGoods.length>40&&<Label>Affinez la recherche pour retrouver d’autres produits.</Label>}
                  {!filteredGoods.length&&<Label>Aucun produit correspondant.</Label>}
                  {!!ids.length&&<Label>{goods.filter(p=>ids.includes(p.id)).map(p=>p.name).join(" · ")}</Label>}
                </Box>
              )}
              {form.scope_mode==="all"&&<Label>Ce choix applique l’offre à tous les produits de cette boutique, selon les autres conditions.</Label>}
              {!validScope&&<Label style={{color:"#9c3009"}}>Sélection requise : les produits ne seront pas choisis automatiquement.</Label>}
            </Box>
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
                    {["Code privé", "Visible dans Coupons", "Public ciblé"][i]}
                  </Btn>
                ))}
              </Box>
              <Label>{form.visibility==="public"?"Les clients pourront récolter ce coupon dans leur Centre de coupons lorsqu’il est publié.":form.visibility==="private"?"Le coupon est communiqué par son code, sans apparition dans le catalogue public.":"Réservé aux comptes explicitement autorisés."}</Label>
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
                  shop: admin ? (d?.shops||[]).find((s:any)=>s.id===form.seller_id)?.shop_name || "Boutique" : "Ma boutique",
                  scope: form.scope_mode==="products" ? ids.length+" produit(s)" : form.scope_mode==="category" ? form.category || "Catégorie à choisir" : form.scope_mode==="all" ? "Toute la boutique" : "Produits à choisir",
                  status: "Aperçu",
                }}
              />
              <Label style={heavy}>
                {bound > 0
                  ? "Budget maximal · " + fmt(bound)
                  : "Budget maximal indéterminé"}
              </Label>
              {(admin||(!d?.advanced&&(fixed||!!Number(form.cap)))) && (
                <Label>
                  Ce type exige un financement validé. Ce coupon restera en brouillon, invisible pour les clients.
                </Label>
              )}
            </>
          )}
          {coins && (
            <Box style={{ ...card, backgroundColor: "#fff5d9" }}>
              <Label style={heavy}>Simulation vendeur</Label>
              <Label>
                Hypothèse de financement vendeur, commission sur le prix remisé.
                {d?.funded?"Le programme réel est ouvert.":"Les pièces restent inactives."}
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
            <Btn disabled={busy || !validScope} onPress={() => commit("draft")}>
              Enregistrer le brouillon
            </Btn>
            {(((!fixed && !Number(form.cap)||d?.advanced) && !admin) || coins) && (
              <Btn
                tone="#09623f"
                disabled={busy || !validScope || (coins && !preview?.rows)}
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
              {!coins&&<Label style={{fontWeight:"700"}}>{x.shop||"Boutique"} · {x.issuer==="seller"?"Coupon du vendeur":x.issuer==="event"?"Coupon événementiel":"Coupon IBXpress"}</Label>}
              <Label>
                {x.code || ""} {x.fixed ? fmt(x.fixed) : x.discount + " %"} ·{" "}
                {x.scope}
              </Label>
              {!coins&&Array.isArray(x.product_names)&&x.product_names.length>0&&
                <Label>Produits : {x.product_names.join(" · ")}{x.product_ids?.length>x.product_names.length?" · …":""}</Label>}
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
