"use client";
import { useEffect, useState } from "react";
import { usePlan, days, flags, choices, clock, type Settings } from "../../lib/delivery/workPlan";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import { sendNetwork } from "./DeliveryHub";
export default function Plan({ reload }: { reload: () => unknown }) {
  const {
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
  } = usePlan();
  const [advanced,openAdvanced]=useState(false),[schedule,openSchedule]=useState(false);
  const [date, set] = useState("");
  useEffect(() => {
    void deliveryApiFetch<Settings>("/api/delivery/network?role=hours").then((r) =>
      r.ok ? load(r.data) : note(r.error),
    );
  }, []);
  return (
    <section className="max-w-2xl space-y-4 rounded-2xl border p-5 bg-white [&_button]:p-2 [&_button]:rounded-xl [&_button]:border [&_input]:p-2 [&_input]:border [&_input]:rounded-lg">
      <h2 className="text-xl font-bold">Mes disponibilités</h2>
      {ready && (
        <>
          <label>
            <input type="checkbox" checked={enabled} disabled={busy} onChange={async e=>{
 const value=e.target.checked;lock(true);
 try{
 const r=await deliveryApiFetch("/api/delivery/drivers/me",{method:"PATCH",body:JSON.stringify({isAvailable:value})});
 if(r.ok){toggle(value);reload()}else note(r.error);
 }finally{lock(false)}
 }} /> {enabled?"Vous êtes disponible":"Vous êtes indisponible"}
          </label>
          <div className="flex gap-2"><button onClick={()=>openSchedule(!schedule)}>Mes horaires de travail</button><button onClick={()=>openAdvanced(!advanced)}>Préférences de livraison</button></div>
 {schedule&&<label><input type="checkbox" checked={h.automatic} onChange={()=>patch({automatic:!h.automatic})}/> Planning automatique</label>}
 {advanced&&<><div className="flex flex-wrap gap-2">
            {choices.map((x) => (
              <button
                className={duration === x ? "bg-slate-900 text-white" : ""}
                key={x}
                onClick={() => setDuration(x)}
              >
                {x ? x + " h" : h.automatic ? "Planning" : "Manuel"}
              </button>
            ))}
          </div>
          <p>Une durée remplace les horaires jusqu’à son échéance. Les congés restent prioritaires.</p>
          {(Object.keys(flags).filter(k=>k!=="automatic") as (keyof typeof flags)[]).map((k) => (
            <label key={k} className="block">
              <input type="checkbox" checked={h[k]} onChange={() => patch({ [k]: !h[k] })} /> {flags[k]}
            </label>
          ))}
          <label>
            Colis simultanés souhaités{" "}
            <input
              type="number"
              min={1}
              max={50}
              value={h.capacity}
              onChange={(e) => patch({ capacity: Number(e.target.value) })}
            />
          </label>
          </>}
          {schedule&&h.automatic && (
            <>
              <div>
                Fuseau <input value={h.zone} onChange={(e) => patch({ zone: e.target.value })} />
              </div>
              {keys.map((d) => {
                const list = rows(d);
                return (
                  <div className="flex gap-3 flex-wrap items-center border-t pt-2" key={d}>
                    <b>{typeof d === "number" ? days[d - 1] : d}</b>
                    {!list.some((x) => x.b) && "Repos"}
                    {list.map(
                      (x, i) =>
                        x.b > 0 && (
                          <div key={i}>
                            {(["a", "b"] as const).map((k) => (
                              <input
                                key={k + x[k]}
                                aria-label={k === "a" ? "Début" : "Fin"}
                                type="time" className="w-28"
                                defaultValue={clock(x[k])}
                                onBlur={(e) => {
                                  const v = e.target.value;
                                  if (!/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v)) {
                                    e.target.value = clock(x[k]);
                                    note("Heure invalide");
                                    return;
                                  }
                                  change(
                                    d,
                                    list.map((y) =>
                                      x === y
                                        ? { ...y, [k]: Number(v.slice(0, 2)) * 60 + Number(v.slice(-2)) }
                                        : y,
                                    ),
                                  );
                                }}
                              />
                            ))}
                            <button
                              onClick={() =>
                                change(
                                  d,
                                  list.filter((y) => y !== x),
                                )
                              }
                            >
                              −
                            </button>
                          </div>
                        ),
                    )}
                    <button
                      onClick={() =>
                        change(d, [...list.filter((x) => x.b), { day: d, a: 480, b: 1080 }])
                      }
                    >
                      + Créneau
                    </button>
                    {typeof d === "string" && <button onClick={() => change(d, [])}>Retirer</button>}
                  </div>
                );
              })}
              <button onClick={copy}>Copier lundi du mardi au vendredi</button>
              <div>
                <input type="date" value={date} onChange={(e) => set(e.target.value)} />
                <button disabled={!date} onClick={() => change(date, [{ day: date, a: 0, b: 0 }])}>
                  Ajouter une exception
                </button>
              </div>
            </>
          )}
          {advanced&&<div>
            Mes congés{" "}
            {(["leave_from", "leave_to"] as const).map((k) => (
              <input
                key={k}
                type="date"
                value={h[k] || ""}
                onChange={(e) => patch({ [k]: e.target.value || null })}
              />
            ))}
          </div>}
          {(advanced||schedule)&&<button
            className="bg-orange-600 text-white w-full"
            disabled={busy}
            onClick={async () => {
              lock(true);
              const r = await sendNetwork(body);
              lock(false);
              note(r.ok ? "Disponibilités enregistrées" : r.error);
              if (r.ok) reload();
            }}
          >
            Enregistrer mes disponibilités
          </button>}
        </>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
