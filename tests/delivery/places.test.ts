/**
 * IBXpress – Livraison : suggestions d'adresse (Places API) (§3).
 *
 * Vérifie les deux APIs Google utilisées séparément :
 *   - Places API (New)    → application mobile ;
 *   - Places API (legacy) → site web.
 *
 * Les tests utilisent des charges utiles réelles (dont les refus 403
 * « PERMISSION_DENIED » et « REQUEST_DENIED — enable Billing » observés sur le
 * projet) : aucune requête réseau n'est émise, aucune clé n'est utilisée.
 */

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { GoogleMapsProvider } from "../../app/lib/delivery/maps/googleMapsProvider";
import {
  buildCatalogCitySuggestions,
  buildSavedAddressSuggestions,
  describePlacesFailure,
  mergeSuggestions,
  normalizeText,
  parseLegacyPlaceDetails,
  parseLegacyPredictions,
  parsePlacesNewDetails,
  parsePlacesNewSuggestions,
  PLACES_MIN_QUERY_LENGTH,
} from "../../app/lib/delivery/maps/places";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Remplace `fetch` et enregistre les URL appelées. */
function stubFetch(handler: (url: string, init?: RequestInit) => { status: number; body: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init });
    const { status, body } = handler(url, init);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

describe("suggestions d'adresse – Places API (New) (§3)", () => {
  it("extrait les prédictions d'une réponse valide", () => {
    const suggestions = parsePlacesNewSuggestions({
      suggestions: [
        {
          placePrediction: {
            placeId: "ChIJ_new_1",
            structuredFormat: {
              mainText: { text: "Quartier Bè" },
              secondaryText: { text: "Lomé, Togo" },
            },
          },
        },
        { placePrediction: { placeId: "", structuredFormat: { mainText: { text: "Vide" } } } },
        { queryPrediction: { text: { text: "pas un lieu" } } },
      ],
    });

    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0]?.id, "ChIJ_new_1");
    assert.equal(suggestions[0]?.primary, "Quartier Bè");
    assert.equal(suggestions[0]?.secondary, "Lomé, Togo");
    assert.equal(suggestions[0]?.source, "places_new");
  });

  it("décompose l'adresse d'un lieu (rue, ville, région, pays, code postal)", () => {
    const details = parsePlacesNewDetails({
      formattedAddress: "12 Rue du Marché, Lomé, Togo",
      location: { latitude: 6.131944, longitude: 1.222778 },
      addressComponents: [
        { longText: "12", shortText: "12", types: ["street_number"] },
        { longText: "Rue du Marché", shortText: "Rue du Marché", types: ["route"] },
        { longText: "Lomé", shortText: "Lomé", types: ["locality"] },
        { longText: "Maritime", shortText: "Maritime", types: ["administrative_area_level_1"] },
        { longText: "Togo", shortText: "TG", types: ["country"] },
        { longText: "1000", shortText: "1000", types: ["postal_code"] },
      ],
    });

    assert.ok(details);
    assert.equal(details.formattedAddress, "12 Rue du Marché, Lomé, Togo");
    assert.equal(details.lat, 6.131944);
    assert.equal(details.precision, "rooftop");
    assert.equal(details.parts.street, "12 Rue du Marché");
    assert.equal(details.parts.city, "Lomé");
    assert.equal(details.parts.state, "Maritime");
    assert.equal(details.parts.country, "TG");
    assert.equal(details.parts.postalCode, "1000");
  });

  it("refuse un lieu sans coordonnées plutôt que d'inventer une position", () => {
    assert.equal(parsePlacesNewDetails({ formattedAddress: "Quelque part" }), null);
  });
});

describe("suggestions d'adresse – Places API (legacy) (§3)", () => {
  it("extrait les prédictions d'une réponse OK", () => {
    const suggestions = parseLegacyPredictions({
      status: "OK",
      predictions: [
        {
          place_id: "ChIJ_legacy_1",
          description: "Quartier Bè, Lomé, Togo",
          structured_formatting: {
            main_text: "Quartier Bè",
            secondary_text: "Lomé, Togo",
          },
        },
      ],
    });

    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0]?.id, "ChIJ_legacy_1");
    assert.equal(suggestions[0]?.primary, "Quartier Bè");
    assert.equal(suggestions[0]?.source, "places");
  });

  it("ne renvoie rien sur ZERO_RESULTS ni sur un refus", () => {
    assert.deepEqual(parseLegacyPredictions({ status: "ZERO_RESULTS" }), []);
    assert.deepEqual(
      parseLegacyPredictions({ status: "REQUEST_DENIED", error_message: "You must enable Billing" }),
      [],
    );
  });

  it("décompose l'adresse d'un lieu avec les noms courts", () => {
    const details = parseLegacyPlaceDetails({
      status: "OK",
      result: {
        formatted_address: "12 Rue du Marché, Lomé, Togo",
        geometry: { location: { lat: 6.131944, lng: 1.222778 } },
        address_components: [
          { long_name: "12", short_name: "12", types: ["street_number"] },
          { long_name: "Rue du Marché", short_name: "Rue du Marché", types: ["route"] },
          { long_name: "Lomé", short_name: "Lomé", types: ["locality"] },
          { long_name: "Togo", short_name: "TG", types: ["country"] },
        ],
      },
    });

    assert.ok(details);
    assert.equal(details.parts.street, "12 Rue du Marché");
    assert.equal(details.parts.city, "Lomé");
    assert.equal(details.parts.country, "TG");
    assert.equal(details.precision, "rooftop");
  });
});

describe("suggestions internes (repli sans Google) (§3)", () => {
  const CITIES = [
    { id: "c1", name: "Lomé", countryCode: "TG", region: "Maritime", zoneCode: "TG-MARITIME" },
    { id: "c2", name: "Kara", countryCode: "TG", region: "Kara", zoneCode: "TG-KARA" },
    { id: "c3", name: "Cotonou", countryCode: "BJ", region: null, zoneCode: null },
  ];

  it("compare sans tenir compte des accents ni de la casse", () => {
    assert.equal(normalizeText("Bè"), "be");
    assert.equal(normalizeText("LOMÉ"), "lome");
  });

  it("trouve une ville desservie même saisie sans accent", () => {
    const found = buildCatalogCitySuggestions(CITIES, "lome", "TG");
    assert.equal(found.length, 1);
    assert.equal(found[0]?.primary, "Lomé");
    assert.equal(found[0]?.source, "catalog_city");
    assert.equal(found[0]?.id, "city:c1");
  });

  it("respecte les villes du pays demandé et cherche aussi dans la région", () => {
    assert.deepEqual(buildCatalogCitySuggestions(CITIES, "cotonou", "TG"), []);
    assert.equal(buildCatalogCitySuggestions(CITIES, "maritime", "TG")[0]?.primary, "Lomé");
  });

  it("ne propose rien pour une saisie vide", () => {
    assert.deepEqual(buildCatalogCitySuggestions(CITIES, "   ", "TG"), []);
  });

  it("propose les adresses du compte avec leurs coordonnées", () => {
    const found = buildSavedAddressSuggestions(
      [
        {
          id: "a1",
          label: "Domicile",
          street: "Rue 12, Bè",
          city: "Lomé",
          country: "TG",
          formatted_address: null,
          lat: 6.13,
          lng: 1.22,
        },
        {
          id: "a2",
          label: "Bureau",
          street: "Boulevard du 13 Janvier",
          city: "Lomé",
          country: "TG",
          formatted_address: null,
          lat: null,
          lng: null,
        },
      ],
      "rue 12",
    );

    assert.equal(found.length, 1);
    assert.equal(found[0]?.id, "address:a1");
    assert.equal(found[0]?.lat, 6.13);
    assert.equal(found[0]?.source, "saved_address");
  });

  it("fusionne les sources sans doublon visible", () => {
    const merged = mergeSuggestions(
      [{ id: "g1", primary: "Quartier Bè", secondary: "Lomé, Togo", source: "places_new", lat: null, lng: null }],
      [
        { id: "a1", primary: "quartier be", secondary: "lome, togo", source: "saved_address", lat: 6.13, lng: 1.22 },
        { id: "city:c1", primary: "Lomé", secondary: "Maritime, TG", source: "catalog_city", lat: null, lng: null },
      ],
    );

    assert.deepEqual(
      merged.map((item) => item.id),
      ["g1", "city:c1"],
    );
  });
});

describe("message de refus Google (jamais de clé exposée)", () => {
  it("résume un refus de Places API (New)", () => {
    const message = describePlacesFailure(
      {
        error: {
          code: 403,
          status: "PERMISSION_DENIED",
          message:
            "Requests to this API places.googleapis.com method google.maps.places.v1.Places.AutocompletePlaces are blocked.",
        },
      },
      403,
    );

    assert.match(message, /PERMISSION_DENIED/);
    assert.match(message, /blocked/);
    assert.ok(message.length <= 200, "message trop long");
  });

  it("résume un refus de Places API (legacy)", () => {
    const message = describePlacesFailure(
      { status: "REQUEST_DENIED", error_message: "You must enable Billing on the Google Cloud Project" },
      200,
    );

    assert.match(message, /REQUEST_DENIED/);
    assert.match(message, /enable Billing/);
  });
});

describe("fournisseur Google – choix de l'API selon la plateforme (§3)", () => {
  const NEW_RESPONSE = {
    suggestions: [
      {
        placePrediction: {
          placeId: "ChIJ_new_1",
          structuredFormat: { mainText: { text: "Quartier Bè" }, secondaryText: { text: "Lomé, Togo" } },
        },
      },
    ],
  };

  const LEGACY_RESPONSE = {
    status: "OK",
    predictions: [
      {
        place_id: "ChIJ_legacy_1",
        description: "Quartier Bè, Lomé, Togo",
        structured_formatting: { main_text: "Quartier Bè", secondary_text: "Lomé, Togo" },
      },
    ],
  };

  it("interroge Places API (New) pour le mobile", async () => {
    const calls = stubFetch(() => ({ status: 200, body: NEW_RESPONSE }));
    const provider = new GoogleMapsProvider("cle-de-test");

    const suggestions = await provider.suggestPlaces("Quartier", "TG", "mobile");

    assert.equal(calls.length, 1);
    assert.match(calls[0]!.url, /places\.googleapis\.com\/v1\/places:autocomplete/);
    assert.equal(suggestions?.[0]?.source, "places_new");
    assert.equal(suggestions?.[0]?.id, "ChIJ_new_1");
  });

  it("interroge Places API (legacy) pour le web", async () => {
    const calls = stubFetch(() => ({ status: 200, body: LEGACY_RESPONSE }));
    const provider = new GoogleMapsProvider("cle-de-test");

    const suggestions = await provider.suggestPlaces("Quartier", "TG", "web");

    assert.equal(calls.length, 1);
    assert.match(calls[0]!.url, /maps\.googleapis\.com\/maps\/api\/place\/autocomplete\/json/);
    assert.match(calls[0]!.url, /components=country%3Atg/);
    assert.equal(suggestions?.[0]?.source, "places");
  });

  it("renvoie null quand Google refuse (repli interne côté API)", async () => {
    stubFetch(() => ({
      status: 403,
      body: { error: { status: "PERMISSION_DENIED", message: "API not enabled" } },
    }));
    const provider = new GoogleMapsProvider("cle-de-test");

    assert.equal(await provider.suggestPlaces("Quartier", "TG", "mobile"), null);
  });

  it("renvoie null quand l'API legacy répond REQUEST_DENIED en HTTP 200", async () => {
    stubFetch(() => ({
      status: 200,
      body: { status: "REQUEST_DENIED", error_message: "You must enable Billing" },
    }));
    const provider = new GoogleMapsProvider("cle-de-test");

    assert.equal(await provider.suggestPlaces("Quartier", "TG", "web"), null);
  });

  it("n'appelle rien pour une saisie trop courte, et rien sans clé", async () => {
    const calls = stubFetch(() => ({ status: 200, body: NEW_RESPONSE }));
    const provider = new GoogleMapsProvider("cle-de-test");

    assert.deepEqual(await provider.suggestPlaces("Lo", "TG", "web"), []);
    assert.equal(calls.length, 0);
    assert.equal(PLACES_MIN_QUERY_LENGTH, 3);

    const unconfigured = new GoogleMapsProvider("");
    assert.equal(await unconfigured.suggestPlaces("Quartier", "TG", "web"), null);
    assert.equal(calls.length, 0);
  });

  it("résout les détails d'un lieu selon la plateforme", async () => {
    stubFetch(() => ({
      status: 200,
      body: {
        formattedAddress: "12 Rue du Marché, Lomé, Togo",
        location: { latitude: 6.13, longitude: 1.22 },
        addressComponents: [
          { longText: "Rue du Marché", shortText: "Rue du Marché", types: ["route"] },
          { longText: "Lomé", shortText: "Lomé", types: ["locality"] },
        ],
      },
    }));
    const provider = new GoogleMapsProvider("cle-de-test");

    const details = await provider.placeDetails("ChIJ_new_1", "mobile");

    assert.ok(details);
    assert.equal(details.lat, 6.13);
    assert.equal(details.parts.city, "Lomé");
    assert.equal(details.precision, "street");
  });
});
