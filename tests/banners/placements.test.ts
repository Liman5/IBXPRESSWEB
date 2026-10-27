/**
 * IBXpress – EMPLACEMENTS de la régie : liens vers les pages et formats.
 *
 * Ces tests verrouillent deux choses qui ont réellement manqué :
 *   * la page « category » doit être ACCEPTÉE (avant, elle retombait
 *     silencieusement sur « home » : aucune bannière de catégorie possible) ;
 *   * `sectionPlacement` / `displayHeight` doivent être écrits en base, et le
 *     lien emplacement → page doit correspondre à celui du SQL
 *     (`banner_campaigns_tick`), sinon une campagne payée reste invisible.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { mapPlacementRow, savePlacement } from "../../app/lib/banners/bannerService";
import {
  BANNER_PLACEMENTS,
  PLACEMENT_TO_SECTION,
} from "../../app/lib/pages/sectionTypes";

/** Faux client : capture la ligne réellement écrite, sans toucher à la base. */
function fakeClient(capture: { row?: Record<string, unknown> }) {
  return {
    from: () => ({
      upsert: (row: Record<string, unknown>) => {
        capture.row = row;
        return {
          select: () => ({ maybeSingle: async () => ({ data: row, error: null }) }),
        };
      },
    }),
  };
}

const BASE = { code: "TEST_BANNER", label: "Test", width: 1200, height: 300 };

test("savePlacement : la page Catégories est enfin acceptée", async () => {
  const capture: { row?: Record<string, unknown> } = {};
  await savePlacement(fakeClient(capture) as never, { ...BASE, page: "category" });
  assert.equal(capture.row?.page, "category");

  // Une page inconnue retombe sur l'accueil (jamais de valeur inventée).
  const fallback: { row?: Record<string, unknown> } = {};
  await savePlacement(fakeClient(fallback) as never, { ...BASE, page: "n_importe_quoi" });
  assert.equal(fallback.row?.page, "home");
});

test("savePlacement : écrit où la bannière s'affiche et sa taille", async () => {
  const capture: { row?: Record<string, unknown> } = {};
  await savePlacement(fakeClient(capture) as never, {
    ...BASE,
    sectionPlacement: "mid",
    displayHeight: 180,
  });
  assert.equal(capture.row?.section_placement, "mid");
  assert.equal(capture.row?.display_height, 180);

  // Un emplacement de page inconnu n'est pas écrit de force.
  const unknown: { row?: Record<string, unknown> } = {};
  await savePlacement(fakeClient(unknown) as never, { ...BASE, sectionPlacement: "nope" });
  assert.equal(unknown.row?.section_placement, null);

  // La taille est bornée (120 à 520 px) : une valeur aberrante est corrigée.
  const clamped: { row?: Record<string, unknown> } = {};
  await savePlacement(fakeClient(clamped) as never, { ...BASE, displayHeight: 9999 });
  assert.equal(clamped.row?.display_height, 520);
});

test("mapPlacementRow : les colonnes optionnelles ne deviennent jamais NaN", () => {
  const row = mapPlacementRow({
    code: "CATEGORY_BANNER",
    label: "Catégories — Bannière principale",
    page: "category",
    width: 1200,
    height: 250,
    section_placement: "top",
    display_height: 200,
  });
  assert.equal(row.sectionPlacement, "top");
  assert.equal(row.displayHeight, 200);
  assert.equal(row.page, "category");

  // Colonnes absentes (migration 87 non exécutée) : null, pas NaN ni 0.
  const legacy = mapPlacementRow({ code: "HOME_HERO", label: "Accueil", width: 1200, height: 400 });
  assert.equal(legacy.sectionPlacement, null);
  assert.equal(legacy.displayHeight, null);
});

test("le lien emplacement → page correspond au code SQL", () => {
  const mapping = PLACEMENT_TO_SECTION as Record<string, string>;
  // Chaque emplacement de la régie pointe vers un emplacement de page CONNU.
  const validSections = new Set<string>(BANNER_PLACEMENTS);
  for (const [code, section] of Object.entries(mapping)) {
    assert.ok(validSections.has(section), `${code} pointe vers une section inconnue : ${section}`);
  }
  // Les codes réellement créés par les migrations 82 et 87 sont tous liés.
  for (const code of [
    "HOME_HERO",
    "HOME_SECONDARY",
    "PRODUCT_BANNER",
    "SHOP_BANNER",
    "MOBILE_HERO",
    "CATEGORY_BANNER",
    "CATEGORY_INLINE",
  ]) {
    assert.ok(mapping[code], `${code} n'est lié à aucune section de page`);
  }
});
