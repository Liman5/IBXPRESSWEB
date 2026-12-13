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
      .select("studio_templates")
      .eq("id", 1)
      .maybeSingle();
    return error
      ? jsonError(503, "La configuration du studio nécessite la migration 142.")
      : jsonOk({ templates: configuredTemplates(data?.studio_templates) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const db = createServiceClient();
    const draft = await readJsonBody(request);
    const overrides = validateTemplateOverrides(draft.templates);
    if (!Object.keys(overrides).length)
      return jsonError(400, "Configuration de modèles invalide.");
    const { error } = await db
      .from("banner_settings")
      .upsert({ id: 1, studio_templates: overrides, updated_by: admin.id });
    if (error) return jsonError(503, "Configuration du studio indisponible.");
    return jsonOk({ templates: configuredTemplates(overrides) });
  } catch (error) {
    return handleApiError(error);
  }
}
