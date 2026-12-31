"use client";
import React, { useEffect, useState } from "react";
import { MiniRow, defaults, Btn, card, row, heavy } from "./Benefits";
import { Box, Field, Label, request } from "./marketKit";
import { SellerBenefits } from "./SellerBenefits";
import { notifyAdminResult } from "../admin/AdminSaveFeedback";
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
    say("");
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
  async function save(testEnabled?:boolean) {
    if (
      busy ||
      !confirm(
        cards
          ? "Publier les mini-cartes selon leurs dates ?"
          : testEnabled===true ? "Activer les récoltes de test sur votre compte uniquement ? Aucun argent réel." : testEnabled===false ? "Arrêter le mode test sur votre compte ?" : "Enregistrer les paramètres de test ?",
      )
    )
      return;
    wait(true);
    try {
      await request("benefits", {
        op: view,
        version: data.version,
        value: cards ? data.cards : data.rules,
        ...(testEnabled===undefined?{}:{testEnabled}),
        confirm: true,
      });
      await refresh();
      const message=testEnabled===true?"Mode test activé sur votre compte. Ouvrez IBX Coins.":testEnabled===false?"Mode test arrêté.":"Enregistrement effectué.";say(message);notifyAdminResult(message);
    } catch (e: any) {
      say(e.message);notifyAdminResult(e.message,false);
    } finally {
      wait(false);
    }
  }
  async function resetTest(){
    if(busy||!confirm("Effacer uniquement votre solde et l'historique fictifs pour pouvoir refaire un test aujourd'hui ? Aucun mouvement réel ne sera touché."))return;
    wait(true);
    try{await request("benefits",{op:"test_reset",confirm:true});await refresh();say("Récolte de test réinitialisée.");notifyAdminResult("Récolte de test réinitialisée. Vous pouvez recommencer.");
    }catch(e:any){say(e.message);notifyAdminResult(e.message,false);}finally{wait(false);}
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
              <h2 style={{fontSize:22,fontWeight:800}}>IBX Coins</h2>
              {data.summary && <Box style={card}>
                <Label style={heavy}>Programme réel · {data.summary.approved&&!data.summary.paused?"Ouvert":"Fermé"} · {data.summary.zone}</Label>
                {data.summary.approved&&data.summary.revision!=null&&<><Box style={row}>{(data.summary.week||[]).map((n:number,i:number)=><Box key={i} style={{flex:"1 1 100px"}}><Field numeric label={"Jour "+(i+1)+" · réel"} value={String(n)} onChange={(v:string)=>set({...data,summary:{...data.summary,week:data.summary.week.map((z:number,j:number)=>j===i?Number(v):z)}})}/></Box>)}</Box>
              {[false,true].map(stop=><Btn key={String(stop)} disabled={busy} onPress={async()=>{
                if(!confirm(stop?"Suspendre les prochaines collectes ?":"Appliquer les sept récompenses sur le budget déjà approuvé ?"))return;
                wait(true);try{await request("benefits",{op:"cycle_config",stop,expected:data.summary.revision,rewards:data.summary.week,confirm:true});await refresh();say("Programme mis à jour.")}catch(e:any){say(e.message)}finally{wait(false)}
              }}>{stop?"Suspendre les collectes":"Enregistrer et ouvrir les collectes"}</Btn>)}</>}
              <Label>Cycle de 7 jours · {data.summary.week?.join(" / ") || "Non configuré"}</Label>
                <Label>{data.summary.participants} participants · {data.summary.distributed} distribuées · {data.summary.usedCoins} utilisées · {data.summary.expired} expirées</Label>
                <Label>Financement des réductions · Vendeurs {data.summary.seller} F · IBXpress {data.summary.platform} F</Label>
                <Label>1 000 pièces = {data.summary.unit??"—"} F · Plafond du solde {data.summary.maximum??"—"} · Limite par commande {data.summary.per_order??"—"} F</Label>
              </Box>}
              <Box style={{...card,backgroundColor:data.testEnabled?"#e6f8e9":"#fff7db"}}>
                <Label style={heavy}>{data.testEnabled ? "Mode test actif sur mon compte" : "Mode test arrêté"}</Label>
                <Label>Les pièces de test sont fictives : elles ne débitent aucun budget et ne réduisent pas le montant des commandes réelles. Elles sont réservées à ce compte administrateur.</Label>
                <Label>1. Réglez les récompenses. 2. Activez le mode test. 3. Ouvrez IBX Coins dans l’application avec le même compte.</Label>
                <Btn onPress={()=>set({...data,rules:{unit:"1000",week:"10,20,30,40,50,60,70",maximum:"10000",expiry:"60",budget:"100000",limit:"1000",share:"50",priority:"coupon",missions:"Récolter mes pièces chaque jour",...Object.fromEntries(Object.entries(data.rules).filter(([,v])=>v!==""&&v!==undefined))}})}>Compléter avec des exemples de test</Btn>
              </Box>
              <Label style={heavy}>Récompense quotidienne (pièces)</Label>
              <Box style={row}>{Array.from({length:7},(_,i)=>"Jour "+(i+1)).map((day,i)=>{
                const amounts=String(data.rules.week||"").split(",");
                return <Box key={day} style={{flex:"1 1 110px",minWidth:95}}><Field numeric label={day} value={amounts[i]||""} onChange={(v:string)=>{
                  const next=Array.from({length:7},(_,j)=>amounts[j]||"0");next[i]=v;change("week",next.join(","));
                }}/></Box>
              })}</Box>
              <Field numeric label="Nombre maximum de pièces sur le compte" value={data.rules.maximum} onChange={(v:string)=>change("maximum",v)}/>
              <Field numeric label="Nombre de jours avant expiration (1 à 365)" value={data.rules.expiry} onChange={(v:string)=>change("expiry",v)}/>
              <Box style={row}>
                <Btn disabled={busy} tone="#167046" onPress={()=>save(true)}>{data.testEnabled?"Mettre à jour le mode test":"Activer le mode test"}</Btn>
                {data.testEnabled&&<><Btn disabled={busy} tone="#665236" onPress={resetTest}>Refaire un test aujourd’hui</Btn><Btn disabled={busy} tone="#8f3521" onPress={()=>save(false)}>Arrêter le mode test</Btn></>}
              </Box>
              <details style={{...card}}><summary style={{fontWeight:800,cursor:"pointer"}}>Options avancées · valeur et financement (facultatif)</summary>
              <Label>Ces paramètres servent uniquement à estimer les économies. Ils ne lancent aucune dépense.</Label>
              {[
                ["unit","Valeur de 1 000 pièces en FCFA"],
                ["budget","Budget de test de la plateforme en FCFA"],
                ["limit","Réduction maximale par achat en FCFA"],
                ["share","Part payée par IBXpress en % (le reste par le vendeur)"],
              ].map(([k,t])=><Field numeric key={k} label={t} value={data.rules[k]} onChange={(v:string)=>change(k,v)}/>)}
              <Label style={heavy}>Lorsque les deux réductions sont disponibles</Label>
              <select aria-label="Avantage à privilégier" value={data.rules.priority||"coupon"} onChange={e=>change("priority",e.target.value)}>
                <option value="coupon">Privilégier le coupon</option>
                <option value="coins">Privilégier les pièces</option>
                <option value="best">Choisir la plus grande réduction</option>
              </select>
              <Label>Une seule réduction par achat. L'affiliation est calculée après réduction.</Label>
              <Label style={heavy}>Suggestions de missions (information uniquement)</Label>
              <Label>La récolte quotidienne est la seule mission qui attribue des pièces de test actuellement.</Label>
              <Box style={row}>{["Récolter mes pièces chaque jour","Découvrir les offres participantes","Consulter mes avantages"].map(m=><Btn key={m} onPress={()=>{
                const list=String(data.rules.missions||"").split("\n").filter(Boolean);
                change("missions",list.includes(m)?list.filter(x=>x!==m).join("\n"):[...list,m].join("\n"));
              }}>{String(data.rules.missions||"").split("\n").includes(m)?"✓ ":"＋ "}{m}</Btn>)}</Box>
              <Field multi label="Autres suggestions (facultatif)" value={data.rules.missions} onChange={(v:string)=>change("missions",v)}/>
              {data.offers.length>0&&<><Label style={heavy}>Comparer une offre réelle avec un budget fictif</Label>
              <select aria-label="Offre à comparer" value={trial.deal} onChange={e=>{show(null);inputs({...trial,deal:e.target.value});}}><option value="">Choisir une offre participante</option>
              {data.offers.map((x:any)=><option key={x.id} value={x.id}>{x.label}</option>)}</select>
              <Field numeric label="Pièces fictives disponibles" value={trial.balance} onChange={(balance:string)=>{show(null);inputs({...trial,balance});}}/>
              <Field numeric label="Réduction coupon de test en FCFA" value={trial.coupon} onChange={(coupon:string)=>{show(null);inputs({...trial,coupon});}}/>
              <Btn disabled={!trial.deal} onPress={simulate}>Comparer les économies</Btn>
              {sim&&<Label>{sim.name} : {sim.price} FCFA − {sim.discount} FCFA = {sim.final} FCFA (test uniquement)</Label>}</>}
              </details>
                            <details style={card}><summary style={{fontWeight:800,cursor:"pointer"}}>Participations et historique (facultatif)</summary>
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
              </details>
            </>
          )}
          <Btn disabled={busy} onPress={()=>save()}>
            {cards ? "Valider les mini-cartes" : "Enregistrer les paramètres"}
          </Btn>
          {!cards && !standalone && <SellerBenefits admin />}
        </Box>
      )}
      {notice && <><p role="status">{notice}</p>{!cards&&<Btn onPress={refresh}>Actualiser les paramètres</Btn>}</>}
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
