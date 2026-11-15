import test from "node:test";
import assert from "node:assert/strict";

/**
 * SIMULATIONS D'ÉCHEC DU FOURNISSEUR (aucun appel réseau réel).
 *
 * Objectif métier : la mission doit rester UTILISABLE.
 *   * le service lève une erreur typée (jamais une exception brute) ;
 *   * il n'y a AUCUNE relance automatique (quota protégé, pas de boucle) ;
 *   * le repli « tracé direct » et les liens Google Maps restent disponibles.
 */

process.env.MAP_PROVIDER = "osm";
process.env.ORS_API_KEY = "cle-de-test-pour-simulation";

const { fetchRoute, MapUpstreamError } = await import("../../app/lib/maps/orsClient");
const { MAP_ERRORS } = await import("../../app/lib/maps/types");
const { buildStraightLineRoute } = await import("../../app/lib/delivery/maps/fallbackRoute");
const { resolveMapLink } = await import("../../app/lib/maps/deepLink");

const ORIGIN = { lat: 6.1319, lng: 1.2228 };
const DEST = { lat: 6.1725, lng: 1.2314 };

interface CallLog {
  count: number;
}

function mockFetch(status: number, body: unknown, headers: Record<string, string> = {}): CallLog {
  const log: CallLog = { count: 0 };
  globalThis.fetch = (async () => {
    log.count += 1;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  }) as unknown as typeof fetch;
  return log;
}

function mockTimeout(): CallLog {
  const log: CallLog = { count: 0 };
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    log.count += 1;
    /* Reproduit l'abandon piloté par AbortController du client. */
    return await new Promise<Response>((_resolve, reject) => {
      const signal = init.signal as AbortSignal | undefined;
      const abort = () => {
        const error = new Error("The operation was aborted.");
        error.name = "AbortError";
        reject(error);
      };
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort, { once: true });
    });
  }) as unknown as typeof fetch;
  return log;
}

test("403 du fournisseur : erreur typée FORBIDDEN, un seul appel, pas de relance", async () => {
  const log = mockFetch(403, { error: "Access to this API has been disallowed" });

  await assert.rejects(
    () => fetchRoute(ORIGIN, DEST),
    (error: unknown) => {
      assert.ok(error instanceof MapUpstreamError);
      assert.equal(error.code, MAP_ERRORS.FORBIDDEN);
      assert.equal(error.status, 403);
      return true;
    },
  );

  assert.equal(log.count, 1, "aucune relance automatique");
});

test("429 du fournisseur : erreur QUOTA exploitable par l'interface", async () => {
  const log = mockFetch(429, { error: "Rate limit exceeded" }, { "retry-after": "42" });

  await assert.rejects(
    () => fetchRoute(ORIGIN, DEST),
    (error: unknown) => {
      assert.ok(error instanceof MapUpstreamError);
      assert.equal(error.code, MAP_ERRORS.QUOTA);
      assert.equal(error.retryAfterSeconds, 42);
      return true;
    },
  );

  assert.equal(log.count, 1);
});

test("timeout du fournisseur : erreur TIMEOUT (jamais un blocage silencieux)", async () => {
  const log = mockTimeout();

  await assert.rejects(
    () => fetchRoute(ORIGIN, DEST),
    (error: unknown) => {
      assert.ok(error instanceof MapUpstreamError);
      assert.equal(error.code, MAP_ERRORS.TIMEOUT);
      return true;
    },
  );

  assert.equal(log.count, 1);
});

test("en cas d'échec, la mission garde un tracé de repli ET un lien Google Maps", async () => {
  /* Repli géométrique : c'est ce que l'API mission renvoie quand le fournisseur échoue. */
  const fallback = buildStraightLineRoute(ORIGIN, DEST, "dropoff");
  assert.ok(fallback);
  assert.ok(fallback!.points.length >= 2);

  /* Boutons « Ouvrir dans Google Maps » : indépendants du fournisseur d'itinéraire. */
  const driverLink = resolveMapLink({ audience: "driver_delivery", customer: DEST });
  assert.ok(driverLink.url && driverLink.url.startsWith("https://www.google.com/maps/dir/?api=1&"));

  const trackingLink = resolveMapLink({ audience: "customer_tracking", driver: DEST });
  assert.equal(trackingLink.kind, "search");
  assert.equal(trackingLink.stale, true);
});

test("le message d'erreur ne contient jamais la clé ni l'URL du fournisseur", async () => {
  mockFetch(403, { error: "Access to this API has been disallowed" });

  try {
    await fetchRoute(ORIGIN, DEST);
    assert.fail("une erreur était attendue");
  } catch (error) {
    const text = `${(error as Error).message} ${JSON.stringify(error)}`;
    assert.equal(text.includes("cle-de-test-pour-simulation"), false, "la clé ne doit pas fuiter");
    assert.equal(text.includes("api.heigit.org"), false, "l'URL interne ne doit pas fuiter");
  }
});
