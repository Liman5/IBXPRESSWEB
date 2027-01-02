"use client";
import { useEffect, useState } from "react";
import { request } from "./Links";
import AffiliateTest from "./AffiliateTest";
import { affiliateEstimate } from "../../lib/affiliate";
import s from "./board.module.css";

const money = n => Number(n || 0).toLocaleString("fr-FR") + " FCFA";

const termsTemplate = preproduction => [
  "1. Participation : l’affilié doit disposer d’un compte IBXpress et accepter les conditions du programme. L’adhésion est soumise au mode d’admission choisi par l’administration.",
  "2. Attribution : seules les ventes éligibles issues d’un lien d’affiliation valide peuvent ouvrir droit à une commission. Le dernier clic éligible dans la période d’attribution prévaut. Les achats de sa propre boutique et les produits exclus ne sont pas éligibles.",
  "3. Commission : la rémunération est calculée sur la part partageable de la commission IBXpress, selon les taux et plafonds du programme applicables à la vente, et non sur le prix total du produit. Les achats protégés en FCFA sont concernés.",
  "4. Validation : la livraison effective, la fin de la protection de l’acheteur et le délai de validation applicable sont nécessaires. Une commande annulée, remboursée ou litigieuse peut entraîner une annulation ou un ajustement de la commission.",
  preproduction ? "5. Comptabilisation : les commissions de préproduction sont non retirables et séparées du portefeuille. Aucun paiement ni revenu réel n’est garanti." : "5. Versement : seules les commissions validées et effectivement créditées au portefeuille peuvent être utilisées ou retirées selon les règles du portefeuille. Aucun revenu n’est garanti.",
  "6. Respect du programme : les clics artificiels, l’auto-affiliation, les abus et les présentations trompeuses sont interdits. IBXpress peut examiner les adhésions et suspendre l’accès en cas de manquement. Une modification du texte des conditions nécessite une nouvelle acceptation."
].join("\n\n");

function NumberField({rule, label, note, max, min=0, decimal=false, optional=false, r, update}) {
  return <label>{label}
    <input type="number" min={min} max={max} step={decimal ? .01 : 1} required={!optional}
      value={r[rule]} onChange={e=>update(rule,e.target.value==="" ? "" : +e.target.value)}/>
    <small className={s.help}>{note}</small>
  </label>;
}

export default function Rules({data,run,identity}) {
  const [r,set]=useState(()=>({
    ...data.rules, categories:data.rules.categories || [], products:data.rules.products || [], excluded:data.rules.excluded || []
  }));
  const [categoryMode,categoryModeSet]=useState(r.categories.length?"selected":"all");
  const [productMode,productModeSet]=useState(r.products.length?"selected":"all");
  const [target,targetSet]=useState(r.products.length ? "products" : "excluded");
  const [query,querySet]=useState("");
  const [filter,filterSet]=useState("");
  const [page,pageSet]=useState(0);
  const [catalog,catalogSet]=useState(null);
  const [known,knownSet]=useState({});
  const [error,errorSet]=useState("");
  const [loading,loadingSet]=useState(true);
  const [retry,retrySet]=useState(0);
  const [categorySearch,categorySearchSet]=useState("");
  const update=(k,v)=>set(prev=>({...prev,[k]:v}));
  useEffect(()=>{
    let live=true;
    loadingSet(true); errorSet("");
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({admin:"1",catalog:"1",search:query,category:filter,page:String(page)});
      request("?"+params).then(result=>{
        if(!live)return;
        if(!Array.isArray(result.items)||!Array.isArray(result.categories))throw new Error("Catalogue indisponible.");
        catalogSet(result);
        knownSet(prev=>({...prev,...Object.fromEntries([...(result.stored||[]),...result.items].map(p=>[p.id,p]))}));
      }).catch(e=>{if(live)errorSet(e.message);}).finally(()=>{if(live)loadingSet(false);});
    },180);
    return ()=>{live=false;clearTimeout(timer);};
  },[query,filter,page,retry]);

  const categories=[...new Map([...(catalog?.categories||[]),...r.categories.filter(c=>!(catalog?.categories||[]).some(x=>x.value===c)).map(c=>({value:c,label:c}))].map(c=>[c.value,c])).values()];
  const label=(id)=>categories.find(c=>c.value===id)?.label||id;
  const choose=(k,id)=>set(prev=>({
    ...prev,[k]:prev[k].includes(id)?prev[k].filter(v=>v!==id):prev[k].length<120?[...prev[k],id]:prev[k]
  }));
  const selectedCount=categoryMode==="selected"?r.categories.length:0;
  const invalid=(categoryMode==="selected"&&!r.categories.length)||(productMode==="selected"&&!r.products.length) ||
    (r.enabled&&r.terms.trim().length<20) || ["rate_cap","share","window_days","delay_days"].some(k=>r[k]==="") ||
    (r.starts&&r.ends&&Date.parse(r.starts)>=Date.parse(r.ends));
  const [sale,setSale]=useState("100000");
  const gross=Math.max(0,Math.min(1000000000,Math.trunc(Number(sale)||0)));
  const preproduction=data.preproduction===true;
  const [saleCategory,setSaleCategory]=useState("");
  const configured=data.commissionPolicy;
  const actualRate=configured?(configured.category_bps[saleCategory]??configured.default_bps)/100:Number(data.realRate ?? data.rate)||0;
  const base=Math.min(actualRate,Number(r.rate_cap)||0);
  const fee=affiliateEstimate(gross,actualRate,0,0).referenceFee;
  const amounts=affiliateEstimate(gross,base,Number(r.share)||0,Number(r.ceiling)||0);
  const productRows=(k)=><div className={s.chips}>
    {r[k].map(id=><button type="button" className={s.chip} key={id} onClick={()=>choose(k,id)}
      aria-label={"Retirer "+(known[id]?.name||"le produit "+id.slice(0,8))}>{known[id]?.name||"Produit "+id.slice(0,8)} ×</button>)}
  </div>;
  return <form className={s.rules} onSubmit={e=>{
    e.preventDefault();
    if(invalid)return;
    const next={...r,ceiling:Number(r.ceiling)||0,categories:categoryMode==="selected"?r.categories:[],products:productMode==="selected"?r.products:[]};
    if(confirm("Enregistrer ces règles pour les prochaines ventes ? "+(next.enabled?"Le programme sera ouvert.":"Le programme restera fermé.")))run({op:"rules",...next,confirm:true});
  }}>
    {!preproduction&&<AffiliateTest admin identity={identity} filters={{categories:categoryMode==="selected"?r.categories:[],products:productMode==="selected"?r.products:[],excluded:r.excluded,window_days:r.window_days||7,delay_days:r.delay_days===""?7:r.delay_days,ceiling:r.ceiling||0,invalidSelection:(categoryMode==="selected"&&!r.categories.length)||(productMode==="selected"&&!r.products.length)}}/>}
    <section>
      <h3>1. Participation</h3>
      <div className={s.bar}>
        <label><input type="checkbox" checked={!!r.enabled} onChange={()=>update("enabled",!r.enabled)}/> Ouvrir le programme</label>
        <label><input type="checkbox" checked={!!r.auto_accept} onChange={()=>update("auto_accept",!r.auto_accept)}/> Admission automatique</label>
      </div>
      <p className={s.help}>L’inscription comme acheteur ne rend pas affilié : chacun choisit de rejoindre le programme et accepte les conditions. Si l’admission automatique est désactivée, valide les candidatures.</p>
      <div className={s.bar}><b>Conditions de participation</b>
        <button type="button" onClick={()=>{if(!r.terms.trim()||confirm("Remplacer le texte actuel par le modèle proposé ?"))update("terms",termsTemplate(preproduction));}}>Insérer les conditions proposées</button>
      </div>
      <p className={s.help}>Modèle prêt à relire et adapter. Il ne sera enregistré qu’avec ta validation. Toute modification des conditions impose une nouvelle acceptation.</p>
      <textarea aria-label="Conditions approuvées pour la participation" rows={7} maxLength={6000} value={r.terms}
        placeholder="Insère le modèle proposé, puis adapte-le si nécessaire." onChange={e=>update("terms",e.target.value)}/>
      {r.enabled&&r.terms.trim().length<20&&<p role="alert">Ajoute les conditions avant d’ouvrir le programme.</p>}
    </section>
    <section>
      <h3>2. Catégories et produits autorisés</h3>
      <p>Choisis les catégories entières que les affiliés peuvent promouvoir. Inutile de sélectionner chaque produit : les nouveaux produits de ces catégories suivront aussi cette règle.</p>
      <div className={s.bar}>
        <label><input type="radio" name="affiliate-category-mode" checked={categoryMode==="all"} onChange={()=>categoryModeSet("all")}/> Toutes les catégories</label>
        <label><input type="radio" name="affiliate-category-mode" checked={categoryMode==="selected"} onChange={()=>categoryModeSet("selected")}/> Choisir les catégories</label>
      </div>
      {categoryMode==="selected"&&<>
        <input aria-label="Rechercher une catégorie" placeholder="Rechercher une catégorie" value={categorySearch} onChange={e=>categorySearchSet(e.target.value)}/>
        <div className={s.bar}><b>{selectedCount} sélectionnée(s) sur {categories.length}</b>
          <button type="button" onClick={()=>update("categories",[])}>Tout désélectionner</button></div>
        <div className={s.categoryChecks}>
          {categories.filter(c=>c.label.toLocaleLowerCase("fr").includes(categorySearch.toLocaleLowerCase("fr"))).map(c=><label key={c.value}>
            <input type="checkbox" checked={r.categories.includes(c.value)} disabled={!r.categories.includes(c.value)&&r.categories.length>=120} onChange={()=>choose("categories",c.value)}/> {c.label}
          </label>)}
        </div>
        {r.categories.length>0&&<p className={s.help}>{r.categories.map(label).join(", ")}</p>}
        {!r.categories.length&&<p role="alert">Sélectionne au moins une catégorie.</p>}
      </>}
      <details open={productMode==="selected"||r.excluded.length>0?true:undefined}>
        <summary>Options avancées : limiter ou exclure certains produits</summary>
        <p>Les exclusions ont toujours la priorité. Une liste de produits précis limite les catégories choisies à ces seuls articles.</p>
        <div className={s.bar}>
          <label><input type="radio" name="affiliate-product-mode" checked={productMode==="all"} onChange={()=>{productModeSet("all");targetSet("excluded");}}/> Tous les produits des catégories choisies</label>
          <label><input type="radio" name="affiliate-product-mode" checked={productMode==="selected"} onChange={()=>{productModeSet("selected");targetSet("products");}}/> Uniquement des produits précis</label>
        </div>
        {productMode==="selected"&&<><b>Produits autorisés ({r.products.length}/120)</b>{productRows("products")}
          {!r.products.length&&<p role="alert">Sélectionne au moins un produit ou choisis tous les produits.</p>}</>}
        <b>Produits exclus ({r.excluded.length}/120)</b>{productRows("excluded")}
        {productMode==="selected"&&<div className={s.bar}>
          <button type="button" aria-pressed={target==="products"} onClick={()=>targetSet("products")}>Choisir les produits autorisés</button>
          <button type="button" aria-pressed={target==="excluded"} onClick={()=>targetSet("excluded")}>Choisir les exclusions</button>
        </div>}
        <div className={s.bar}>
          <input aria-label="Rechercher dans le catalogue" placeholder="Nom du produit" value={query} onChange={e=>{querySet(e.target.value);pageSet(0);}}/>
          <select aria-label="Filtrer par catégorie" value={filter} onChange={e=>{filterSet(e.target.value);pageSet(0);}}><option value="">Toutes les catégories</option>
            {categories.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <p><b>{target==="products"?"Coche les articles autorisés":"Coche les articles à exclure"}</b></p>
        {loading&&<p role="status">Chargement du catalogue…</p>}
        {error&&<p role="alert">{error} <button type="button" onClick={()=>retrySet(n=>n+1)}>Réessayer</button></p>}
        {!loading&&!error&&<>
          <div className={s.productChecks}>
            {(catalog?.items||[]).map(p=><label key={p.id}>
              <input type="checkbox" checked={r[target].includes(p.id)} disabled={!r[target].includes(p.id)&&r[target].length>=120} onChange={()=>choose(target,p.id)}/>
              <span>{p.name} <small>{label(p.category)} · {money(p.price)}{p.is_active===false?" · Inactif":""}</small></span>
            </label>)}
            {!catalog?.items?.length&&<p>Aucun produit trouvé.</p>}
          </div>
          <div className={s.bar}>
            <button type="button" disabled={!page} onClick={()=>pageSet(n=>n-1)}>Précédent</button>
            <span>Page {page+1} / {Math.max(1,Math.ceil((catalog?.total||0)/(catalog?.limit||30)))}</span>
            <button type="button" disabled={(page+1)*(catalog?.limit||30)>=(catalog?.total||0)} onClick={()=>pageSet(n=>n+1)}>Suivant</button>
          </div>
        </>}
      </details>
      {error&&categoryMode==="selected"&&<p role="alert">Le catalogue n’a pas pu être chargé ; les choix déjà enregistrés sont conservés.</p>}
    </section>
    <section>
      <h3>3. Commission et délai de validation</h3>
      {!preproduction&&actualRate===0&&<p role="status" className={s.notice}>La commission actuelle de la plateforme est de 0 %. Même si le programme est ouvert, aucune vente ne génère de commission d’affiliation tant que ce taux reste à zéro. La configuration de l’affiliation ne modifie pas le taux prélevé sur les ventes.</p>}
      {preproduction&&<p role="status" className={s.notice}>Préproduction : les commissions suivent les commandes protégées et les règles ci-dessous. Elles sont comptabilisées séparément et non retirables. La part est limitée à la commission effective de la catégorie sélectionnée.</p>}
      <div className={s.grid}>
        <NumberField rule="share" label="Part de la commission attribuée à l’affilié (%)" note="Sur la commission partageable IBXpress, pas sur le prix de vente." max={100} decimal r={r} update={update}/>
        <NumberField rule="window_days" label="Validité du lien après le clic (jours)" note="Période pendant laquelle la vente peut être attribuée à l’affilié." min={1} max={90} r={r} update={update}/>
        <NumberField rule="delay_days" label="Attente supplémentaire après livraison (jours)" note="0 = aucune attente supplémentaire ; la protection de l’acheteur doit tout de même être terminée. Ce n’est pas un versement automatique." max={180} r={r} update={update}/>
      </div>
      <section className={s.summary}><h3>Répartition d’une vente</h3>
      <label>Catégorie de la vente<select value={saleCategory} onChange={e=>setSaleCategory(e.target.value)}><option value="">Taux global</option>{categories.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
      <label>Montant après remises, hors livraison (FCFA)<input type="number" min="0" max="1000000000" step="1" value={sale} onChange={e=>setSale(e.target.value)}/></label>
      <div className={s.bar}>
       <b>Vendeur (taux réel) {money(gross-fee)}</b><b>Commission réelle {money(fee)} · {actualRate} %</b>
       <b>Base partageable {money(amounts.referenceFee)} · {base} %</b>
       <b>Affilié {money(amounts.potential)} · {Number(r.share)||0} % de la base</b><b>Reste IBXpress après la part affiliée {money(fee-amounts.potential)}</b>
       {Number(r.ceiling)>0&&<span>Plafond par ligne : {money(r.ceiling)}</span>}</div>
       <p>{preproduction?"Estimation non retirable, sans modification des sommes réelles du vendeur ni d’IBXpress.":"Estimation avant retours. La part affiliée est prélevée sur la commission."} Le montant final dépend du prix payé après remises et des remboursements.</p>
       <button type="button" onClick={()=>update("window_days",30)}>Dernier clic valide par produit · 30 jours</button>
      </section>
      <details>
        <summary>Plafonds et période du programme</summary>
        <div className={s.grid}>
          <NumberField rule="rate_cap" label="Taux de commission partageable maximal (%)" note="Plafond de la commission effectivement prélevée sur le produit. Avec un taux réel de 10 % et une part de 40 %, le gain maximal est de 4 % du montant payé." max={50} decimal r={r} update={update}/>
          <NumberField rule="ceiling" label="Commission maximale par ligne (FCFA)" note="0 = aucun plafond supplémentaire." max={1000000000} optional r={r} update={update}/>
          {["starts","ends"].map(k=><label key={k}>{k==="starts"?"Début":"Fin"} (UTC, facultatif)
            <input type="datetime-local" value={r[k]?new Date(r[k]).toISOString().slice(0,16):""} onChange={e=>update(k,e.target.value?e.target.value+"Z":null)}/>
          </label>)}
        </div>
      </details>
    </section>
    <div className={s.summary}><b>Résumé :</b> {categoryMode==="all"?"Toutes les catégories":r.categories.length+" catégorie(s)"}, {productMode==="all"?"tous leurs produits":r.products.length+" produit(s) précis"}, {r.excluded.length} exclusion(s). Statut : {r.enabled?"ouvert":"fermé"}.</div>
    <button type="submit" disabled={!!invalid}>Enregistrer les règles</button>
  </form>;
}
