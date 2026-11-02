import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * RÉGRESSION : `GET /api/live/{liveId}` doit renvoyer `media` (photos + clip).
 *
 * Le serveur calculait `media` puis ne le renvoyait pas (`{ live, product }`),
 * d'où : une seule photo dans la galerie et « aucune vidéo sur ce produit »
 * alors que la vidéo existait dans `product_media`.
 */
const routePath = path.join(process.cwd(), "app", "api", "live", "[liveId]", "route.ts");
const source = readFileSync(routePath, "utf8");

test("le détail du live renvoie aussi les médias (photos + clip)", () => {
  assert.match(source, /getLiveDetail\(/, "la route doit utiliser getLiveDetail");
  assert.match(source, /media/i, "la réponse doit mentionner media");

  // Interdit la forme fautive : const { live, product } = await getLiveDetail(...)
  assert.doesNotMatch(
    source,
    /const\s*\{[^}]*\}\s*=\s*await\s+getLiveDetail/,
    "ne pas déstructurer getLiveDetail : cela supprimerait `media` de la réponse",
  );
});
