import type { IbxTool, SessionContext } from "./types";
import {
  isAdminLevel,
  resolveAdminPermissions,
} from "../../delivery/adminPolicy";
import { HttpError } from "../../http";
import { read, selectOffers } from "../../appearance/service";
import {
  templates,
  preset,
  modes,
  type Kind,
  type Draft,
  type Campaign,
} from "../../appearance/model";
import {
  defaults,
  overlaps,
  inWindow,
  scene,
  fromZone,
  zoneInput,
  cue,
} from "../../appearance/score";
import { parse, unpack } from "../../appearance/validation";
import { finishes } from "../../appearance/art";

export async function canPrepare(db: SessionContext["supabase"], id: string) {
  const { data, error } = await db
    .from("admins")
    .select("level,permissions")
    .eq("user_id", id)
    .eq("is_active", true)
    .maybeSingle();
  return (
    !error &&
    !!data &&
    isAdminLevel(data.level) &&
    (data.level === "owner" ||
      resolveAdminPermissions(data.level, data.permissions ?? []).includes(
        "platform.manage",
      ))
  );
}
export const campaignPrompt = () =>
  " Aujourd'hui " +
  zoneInput(new Date().toISOString(), "Africa/Abidjan") +
  " à Abidjan. Pour réutiliser le dernier modèle et le style personnel validés, preferences=true. Pour consulter les dernières décisions, memory=true.  Pour les campagnes de plateforme, y compris planification, simulation et calendrier, utilise uniquement campaigns.prepare. kind et template parmi " +
  JSON.stringify(templates) +
  ". Pour un coffret surprise utilise popup/gift. selection parmi " +
  JSON.stringify(modes) +
  ". Pour modifier, préciser existing avec le titre exact. Convertis les jours en dates locales YYYY-MM-DDTHH:mm avec zone IANA. Pour plusieurs dates utilise dates. scene_texts contient les textes successifs, jamais de montant ou d’avantage inventé. Si le client demande une sélection IA, choisis les filtres et un terme de catégorie, fixed=true. Ne publie rien. Les campagnes de vendeur restent dans Ads.";
const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
function localDate(v: unknown, zone: string) {
  if (!v) return "";
  const input = String(v);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input))
    throw new HttpError(
      400,
      "Indiquez la date et l’heure locales dans le calendrier.",
    );
  const iso = fromZone(input, zone);
  if (zoneInput(iso, zone) !== input)
    throw new HttpError(400, "Date locale inexistante.");
  return iso;
}
export const campaignsTool: IbxTool = {
  name: "campaigns.prepare",
  label: "Préparer les campagnes",
  kind: "read",
  description:
    "Administration IBXpress. Proposer une ou plusieurs compositions, simulation, calendrier et produits réels. Seul le studio permet de publier.",
  fields: {
    kind: "string",
    template: "string",
    existing: "string",
    title: "string",
    subtitle: "string",
    finish: "string",
    category: "string",
    selection: "string",
    min: "number",
    max: "number",
    discount: "number",
    limit: "number",
    fixed: "boolean",
    scene_count: "number",
    scene_texts: "string_array",
    music: "boolean",
    start: "string",
    end: "string",
    dates: "string_array",
    zone: "string",
    calendar: "boolean",
    memory: "boolean",
    preferences: "boolean",
    asset: "string",
    audio: "string",
    priority: "number",
    slot: "string",
    duration_seconds: "number",
  },
  async run(ctx, v) {
    if (
      !ctx.canManageCampaigns ||
      !(await canPrepare(ctx.supabase, ctx.userId))
    )
      throw new HttpError(
        403,
        "Autorisation de gestion des campagnes requise.",
      );
    const db = ctx.supabase;
    if (v.memory || v.preferences) {
      const memory = read(
        await db
          .from("ibx_campaign_preferences")
          .select(
            "campaign_id,title,kind,finish,template,zone,created_at,enabled,starts,ends",
          )
          .eq("actor", ctx.userId)
          .order("created_at", { ascending: false })
          .limit(12),
      );
      if (v.memory) {
        const events = memory.map((x) => ({
          id: x.campaign_id,
          title: x.title,
        }));
        return {
          text:
            memory
              .map((x) =>
                [
                  x.title,
                  x.template,
                  x.finish,
                  x.enabled === "true" ? "Diffusion validée" : "Hors diffusion",
                  x.starts || "",
                  x.ends || "",
                ].join(" · "),
              )
              .join("\n") || "Aucune décision dans votre historique.",
          payload: { events },
        };
      }
      const preferred = memory.find((x) => !v.kind || x.kind === v.kind);
      if (preferred && !v.existing)
        v = {
          kind: preferred.kind,
          template: preferred.template,
          finish: preferred.finish,
          zone: preferred.zone,
          ...v,
        };
    }
    const rows = read(
      await db
        .from("ibx_campaigns")
        .select("*")
        .order("priority", { ascending: false }),
    ).map(unpack);
    const zone = String(v.zone || "Africa/Abidjan");
    try {
      new Intl.DateTimeFormat("fr", { timeZone: zone });
    } catch {
      throw new HttpError(400, "Fuseau horaire inconnu.");
    }
    const at = localDate(v.start, zone);
    const sim = at ? Date.parse(at) : Date.now();
    if (v.calendar) {
      const events = rows.map((r) => ({
        id: r.id,
        title: r.title,
        start: zoneInput(r.starts, zone),
        end: zoneInput(r.ends, zone),
        active: r.enabled && r.published && inWindow(r, sim),
        conflict: r.enabled && rows.some((q) => overlaps(r, q)),
      }));
      return {
        text:
          "Calendrier au " +
          zoneInput(new Date(sim).toISOString(), zone) +
          " · " +
          zone +
          "\n" +
          (events
            .slice(0, 25)
            .map(
              (x) =>
                x.title +
                " · " +
                (x.active ? "active" : "hors diffusion") +
                " " +
                x.start +
                " → " +
                x.end +
                (x.conflict ? " · conflit" : ""),
            )
            .join("\n") || "Aucune campagne."),
        payload: { events },
      };
    }
    const matches = v.existing
      ? rows.filter(
          (r) =>
            fold(r.title) === fold(String(v.existing)) || r.id === v.existing,
        )
      : [];
    if (v.existing && !matches.length && String(v.existing).length >= 3)
      matches.push(
        ...rows.filter((r) => fold(r.title).includes(fold(String(v.existing)))),
      );
    if (v.existing && matches.length !== 1)
      return {
        text: "Précisez un titre unique ou ouvrez la campagne dans le calendrier.",
      };
    const old = matches[0];
    const kind = (old?.kind || v.kind || "popup") as Kind;
    if (!Object.hasOwn(templates, kind))
      throw new HttpError(400, "Famille inconnue.");
    const template = String(
      v.template || old?.template || Object.keys(templates[kind])[0],
    );
    if (!Object.hasOwn(templates[kind], template))
      throw new HttpError(400, "Modèle inconnu.");
    const d: Draft = old ? { ...old } : preset(kind, template);
    if (old) {
      delete (d as Partial<Campaign>).id;
      delete (d as Partial<Campaign>).revision;
    }
    d.enabled = false;
    d.published = false;
    if (old && template !== old.template) {
      const design = preset(kind, template);
      Object.assign(d, {
        template,
        finish: design.finish,
        color: design.color,
        accent: design.accent,
        studio: undefined,
      });
    }
    for (const k of [
      "min",
      "max",
      "discount",
      "limit",
      "priority",
      "title",
      "subtitle",
      "slot",
    ] as const)
      if (v[k] !== undefined) Object.assign(d, { [k]: v[k] });
    if (v.finish && Object.hasOwn(finishes, String(v.finish)))
      d.finish = v.finish as Draft["finish"];
    if (
      v.selection &&
      Object.hasOwn(modes, String(v.selection)) &&
      v.selection !== "manual"
    ) {
      d.mode = v.selection as Draft["mode"];
      d.ids = [];
    } else if (v.category && d.mode === "manual") {
      d.mode = "discount";
      d.ids = [];
    }
    if (v.duration_seconds && kind === "launch")
      d.duration = Number(v.duration_seconds) * 1000;
    const plan = structuredClone(d.studio || defaults(d));
    plan.zone = zone;
    d.studio = plan;
    if (v.scene_count || v.scene_texts) {
      const n = Math.max(
        1,
        Math.min(
          24,
          Number(v.scene_count || (v.scene_texts as string[])?.length),
        ),
      );
      const tail = kind === "popup" && n > 2 ? plan.scenes.slice(-2) : [];
      const frames = Array.from(
        { length: n - tail.length },
        (_, i) =>
          plan.scenes.slice(0, plan.scenes.length - tail.length)[i] ||
          scene("ibx" + i, "product", 1300, "zoom"),
      );
      plan.scenes = [...frames, ...tail].map((f, i) => ({
        ...f,
        id: "ai" + i,
        text: String(
          (v.scene_texts as string[] | undefined)?.[i] || f.text,
        ).slice(0, 150),
      }));
      plan.layers = plan.layers.filter((l) => !l.scene);
    }
    if (kind === "launch") {
      const size = Math.floor(d.duration / plan.scenes.length);
      plan.scenes.forEach(
        (f, i) =>
          (f.ms =
            i === 0 ? d.duration - size * (plan.scenes.length - 1) : size),
      );
    }
    if (v.music !== undefined)
      plan.music = cue(v.music ? "velours" : "", 12000, 16);
    if (v.asset || v.audio) {
      const assets = read(
        await db.from("ibx_assets").select("id,name,kind").limit(500),
      );
      for (const k of ["asset", "audio"]) {
        if (!v[k]) continue;
        const item = assets.find(
          (x) =>
            (x.kind === "audio") === (k === "audio") &&
            fold(x.name).includes(fold(String(v[k]))),
        );
        if (!item)
          throw new HttpError(
            400,
            "Ressource introuvable dans la médiathèque.",
          );
        if (k === "asset") d.image = item.id;
        else plan.music.src = item.id;
      }
    }
    if (v.category) {
      const key = fold(String(v.category));
      const options = read(
        await db.from("ibx_offers").select("category").limit(1000),
      );
      const hit = options.find(
        (p) => p.category && fold(p.category).includes(key),
      );
      d.category = hit?.category || String(v.category);
    }
    const dates = (
      Array.isArray(v.dates) && v.dates.length ? v.dates : [v.start]
    ).slice(0, 8);
    const drafts = dates.map((date, i) => {
      const starts = localDate(date, zone) || d.starts;
      const first = localDate(dates[0], zone);
      const end = localDate(v.end, zone);
      const ends =
        end && first
          ? new Date(
              Date.parse(end) + Date.parse(starts) - Date.parse(first),
            ).toISOString()
          : end || d.ends;
      return parse({ ...d, starts, ends });
    });
    const products = await selectOffers(db, drafts[0]);
    if (v.fixed && products.length)
      for (const draft of drafts) {
        draft.mode = "manual";
        draft.ids = products.map((p) => p.id);
      }
    const conflicts = drafts.flatMap((p, i) =>
      [
        ...rows,
        ...drafts
          .slice(0, i)
          .map((x) => ({ ...x, enabled: true, published: true })),
      ]
        .filter((r) => overlaps(p, r))
        .map((x) => x.title),
    );
    const text = [
      drafts.length +
        " proposition(s) de brouillon · " +
        d.title +
        " · " +
        plan.scenes.length +
        " scène(s)",
      ...drafts.map(
        (x) =>
          (zoneInput(x.starts, zone) || "Début libre") +
          " → " +
          (zoneInput(x.ends, zone) || "Fin à préciser") +
          " · " +
          zone,
      ),
      ...products.map((p) => p.name + " · " + p.price + " FCFA"),
      !products.length && ["widget", "popup"].includes(kind)
        ? "Aucun article éligible actuellement. Ajustez les filtres."
        : "",
      conflicts.length ? "Conflits possibles avec " + conflicts.join(", ") : "",
      old
        ? "La modification est préparée en copie. La campagne source reste inchangée."
        : "",
      "Vous pouvez simuler avant l’enregistrement. La diffusion exige votre confirmation dans le studio.",
    ]
      .filter(Boolean)
      .join("\n");
    return { text, payload: { campaignProposals: drafts, conflicts } };
  },
};
