import {
  createServiceClient,
  requireAdmin,
} from "../../../../lib/supabaseServer";
import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../../lib/http";
import {
  configuredTemplates,
  validateTemplateOverrides,
} from "../../../../lib/banners/studio";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = createServiceClient();
    const { data, error } = await db
      .from("banner_settings")
      .select("studio_templates,studio_policy")
      .eq("id", 1)
      .maybeSingle();
    return error
      ? jsonError(503, "La configuration du studio nécessite la migration 142.")
      : jsonOk({policy:data?.studio_policy, templates: configuredTemplates(data?.studio_templates) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const db = createServiceClient();
    const draft = await readJsonBody(request);
    const policy=draft.policy as {hero?:string;extra?:{name:string;url:string}[];futureDays?:number;minDays?:number}|undefined
    const valid=(url:string)=>url.startsWith((process.env.CLOUDFLARE_R2_PUBLIC_URL||"").replace(/\/$/,"")+"/")&&url.startsWith("https://")&&/\.(webp|png|jpg|jpeg)$/i.test(url)
    if(policy&&((policy.hero&&!valid(policy.hero))||!Array.isArray(policy.extra)||policy.extra.length>48||policy.extra.some(e=>!valid(e.url)||!e.name||e.name.length>60)||![policy.minDays,policy.futureDays].every(n=>Number.isInteger(n)&&Number(n)>=0&&Number(n)<=365)||!policy.minDays||policy.minDays>90))return jsonError(400,"Vérifiez les durées et les URL R2.")
    const overrides = validateTemplateOverrides(draft.templates);
    if (!Object.keys(overrides).length)
      return jsonError(400, "Configuration de modèles invalide.");
    const { error } = await db
      .from("banner_settings")
      .upsert({ id: 1, studio_templates: overrides,...(policy?{studio_policy:{hero:policy.hero,minDays:policy.minDays,futureDays:policy.futureDays,extra:policy.extra!.map(({name,url},i)=>({id:"admin"+i,name,url,family:"Collection"}))}}:{}), updated_by: admin.id });
    if (error) return jsonError(503, "Configuration du studio indisponible.");
    return jsonOk({ templates: configuredTemplates(overrides) });
  } catch (error) {
    return handleApiError(error);
  }
}
