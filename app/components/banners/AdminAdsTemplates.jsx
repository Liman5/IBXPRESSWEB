"use client";
import { useEffect, useState } from "react";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { FAMILIES, studioSvg } from "../../lib/banners/studio";

export default function AdminAdsTemplates() {
  const [policy,configure]=useState({hero:"",minDays:1,futureDays:90,extra:[]});
  const [templates, setTemplates] = useState([]);
  const [status, setStatus] = useState("Chargement des modèles…");
  const [busy, setBusy] = useState(false);
  const [family, setFamily] = useState(FAMILIES[0]);
  async function request(method, templates) {
    const token = await getAccessToken();
    const response = await fetch("/api/admin/banners/studio", {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(templates ? { body: JSON.stringify({ templates,policy }) } : {}),
    });
    const json = await response.json();
    if (!response.ok || !json.ok)
      throw new Error(json.error || "Modèles indisponibles.");
    if(method==="GET")configure(p=>({...p,...json.data.policy}));return json.data.templates;
  }
  useEffect(() => {
    let active = true;
    request("GET")
      .then((entries) => {
        if (active) {
          setTemplates(entries);
          setStatus("");
        }
      })
      .catch((error) => {
        if (active) setStatus(error.message);
      });
    return () => {
      active = false;
    };
  }, []);
  function change(id, patch) {
    setTemplates((list) =>
      list.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }
  async function save() {
    setBusy(true);
    try {
      setTemplates(
        await request(
          "PUT",
          Object.fromEntries(templates.map((entry) => [entry.id, entry])),
        ),
      );
      setStatus("Modèles enregistrés.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-lg font-bold">Modèles IBXpress Ads</h2>
      <details className="my-3"><summary>Illustrations, accueil et réservations</summary>
      {["hero","minDays","futureDays"].map((k,i)=><label key={k} className="block my-2">{["Bannière d’accueil · URL R2","Durée minimale en jours","Horizon de réservation en jours"][i]}<input className="block border rounded p-2 w-full" type={i?"number":"url"} value={policy[k]||""} onChange={e=>configure({...policy,[k]:i?Number(e.target.value):e.target.value})}/></label>)}
      {policy.extra.map((a,i)=><div key={i}>{["name","url"].map(k=><input key={k} className="border p-2" placeholder={k==="url"?"URL R2":"Nom"} value={a[k]} onChange={e=>configure({...policy,extra:policy.extra.map((b,j)=>i===j?{...b,[k]:e.target.value}:b)})}/>)}<button type="button" onClick={()=>configure({...policy,extra:policy.extra.filter((_,j)=>i!==j)})}>Retirer</button></div>)}
      <button type="button" onClick={()=>configure({...policy,extra:[...policy.extra,{name:"",url:""}]})}>Ajouter un élément</button></details>
      {status && (
        <p role="status" className="my-2 text-sm text-slate-700">
          {status}
        </p>
      )}
      <label className="block text-sm font-semibold">
        Famille
        <select
          className="ml-2 rounded-lg border p-2"
          value={family}
          onChange={(e) => setFamily(e.target.value)}
        >
          {FAMILIES.map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </label>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {templates
          .filter((item) => item.family === family)
          .map((item) => (
            <article key={item.id} className="grid gap-2 rounded-xl border p-2">
              <div
                className="[&>svg]:h-auto [&>svg]:w-full"
                dangerouslySetInnerHTML={{
                  __html: studioSvg(
                    {
                      ...item,
                      templateId: item.id,
                      title: item.name,
                      subtitle: item.family,
                      offer: "",
                      cta: "Découvrir",
                    },
                    [],
                    320,
                    155,
                  ),
                }}
              />
              <strong>
                {item.id} · {item.name}
              </strong>
              <label className="text-sm">
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={(e) =>
                    change(item.id, { enabled: e.target.checked })
                  }
                />{" "}
                Actif
              </label>
              <label className="text-sm">
                Ordre{" "}
                <input
                  type="number"
                  min={0}
                  max={999}
                  className="w-20 rounded border p-1"
                  value={item.order}
                  onChange={(e) =>
                    change(item.id, { order: Number(e.target.value) })
                  }
                />
              </label>
              <div className="grid grid-cols-3 gap-2">
                {["background", "accent", "ink"].map((key, i) => (
                  <label key={key} className="text-xs">
                    {["Fond", "Accent", "Texte"][i]}
                    <input
                      type="color"
                      className="block w-full"
                      value={item[key]}
                      onChange={(e) =>
                        change(item.id, { [key]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
            </article>
          ))}
      </div>
      {templates.length > 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="mt-4 rounded-lg bg-orange-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : "Enregistrer le catalogue"}
        </button>
      )}
    </section>
  );
}
