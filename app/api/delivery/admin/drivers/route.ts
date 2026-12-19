/**
 * IBXpress – Livraison : administration des livreurs (§8 étape 7, §30).
 *
 * GET : liste des dossiers livreurs, filtrable par statut, avec le nombre de
 *       documents et ce qu'il reste à fournir.
 *
 * Accès strictement réservé à l'administration IBXpress (vérifiée côté serveur).
 */

import { getQueryParam, handleApiError, jsonOk } from "../../../../lib/http";
import { assertDbOk, createServiceClient, requireDriverReviewer } from "../../../../lib/supabaseServer";
import { missingRequiredDocuments } from "../../../../lib/delivery/driverDocuments";
import { mapDriverRow } from "../../../../lib/delivery/driverMappers";
import type { DbRow } from "../../../../lib/delivery/mappers";
import { isDriverStatus } from "../../../../lib/delivery/driverWorkflow";
import { DRIVER_STATUS } from "../../../../lib/delivery/constants";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireDriverReviewer(request);
    const statusFilter = getQueryParam(request, "status");

    const supabase = createServiceClient();

    let query = supabase
      .from("delivery_drivers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);

    if (statusFilter && isDriverStatus(statusFilter)) {
      query = query.eq("status", statusFilter);
    }

    const driversRes = await query;
    assertDbOk(driversRes.error, "delivery_drivers");

    const rows = (driversRes.data ?? []) as DbRow[];
    const driverIds = rows.map((row) => String(row.id));

    const docsRes = driverIds.length
      ? await supabase
          .from("driver_documents")
          .select("driver_id, doc_type, status, expires_at")
          .in("driver_id", driverIds)
      : null;
    assertDbOk(docsRes?.error, "driver_documents");

    const documentRows = (docsRes?.data ?? []) as Array<{
      driver_id: string;
      doc_type: string;
      expires_at: string | null;
      status: string;
    }>;

    const docsByDriver = new Map<string, { docType: string; status: string; expiresAt: string | null }[]>();
    for (const row of documentRows) {
      const key = String(row.driver_id);
      const list = docsByDriver.get(key) ?? [];
      list.push({ docType: String(row.doc_type), status: String(row.status), expiresAt: row.expires_at });
      docsByDriver.set(key, list);
    }

    const countsRes = await supabase.from("delivery_drivers").select("status");
    assertDbOk(countsRes.error, "delivery_drivers");

    const counts: Record<string, number> = {};
    for (const status of Object.values(DRIVER_STATUS)) counts[status] = 0;

    const countRows = (countsRes.data ?? []) as Array<{ status: string }>;
    for (const row of countRows) {
      const status = String(row.status);
      counts[status] = (counts[status] ?? 0) + 1;
    }

    const drivers = rows.map((row) => {
      const driver = mapDriverRow(row);
      const documents = docsByDriver.get(driver.id) ?? [];
      return {
        driver,
        documentsCount: documents.length,
        pendingDocumentsCount: documents.filter((document) => document.status === "pending").length,
        missingDocuments: missingRequiredDocuments(documents),
      };
    });

    return jsonOk({ drivers, counts });
  } catch (error) {
    return handleApiError(error);
  }
}
