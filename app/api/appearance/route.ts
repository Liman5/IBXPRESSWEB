import { createServiceClient } from "../../lib/supabaseServer";
import {
  handleApiError,
  jsonOk,
  readJsonBody,
  HttpError,
} from "../../lib/http";
import { pages, live, type Page } from "../../lib/appearance/model";
import {
  check,
  uuid,
  unpack,
  verifyLines,
} from "../../lib/appearance/validation";
import { feed, schedule, selectOffers } from "../../lib/appearance/service";

export const dynamic = "force-dynamic";
function target(req: Request) {
  const page = new URL(req.url).searchParams.get("page");
  check(page && Object.hasOwn(pages, page));
  return page as Page;
}
export async function GET(req: Request) {
  try {
    const page = target(req);
    const launch =
      page === "home" && new URL(req.url).searchParams.get("launch") === "1";
    const campaigns = await feed(createServiceClient(), page, launch);
    const response = jsonOk({ campaigns, now: Date.now() });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const page = target(req);
    const body = await readJsonBody(req);
    check(uuid(body.id) && Number.isInteger(body.revision));
    const db = createServiceClient();
    const { data, error } = await schedule(db, page)
      .eq("id", body.id)
      .eq("revision", body.revision)
      .maybeSingle();
    if (error || !data)
      throw new HttpError(409, "Cette campagne a changé ou pris fin.");
    const c = unpack(data);
    const lines = verifyLines(body.lines, await selectOffers(db, c), c.kind);
    if (!live(c, Date.now())) throw new HttpError(409, "Campagne terminée.");
    return jsonOk({ lines });
  } catch (e) {
    return handleApiError(e);
  }
}
