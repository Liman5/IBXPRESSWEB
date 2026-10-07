/**
 * IBXpress – Livraison : reprise de l'adresse définie par l'acheteur (§6, §7).
 *
 * Une expédition créée par le vendeur doit hériter de la POSITION exacte et du
 * PAYS enregistrés par l'acheteur — sans jamais réécrire le texte de l'adresse,
 * et sans écraser une valeur transmise explicitement.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { completeDropoffFromAddress, toCoordinate } from "../../app/lib/delivery/missionMappers";

/** Adresse typique enregistrée par un acheteur (Togo). */
const ADDRESS = { lat: 6.3234968, lng: 1.226614, country: "TG" };

/** Dropoff tel que l'envoyait le panneau vendeur : sans coordonnées. */
const FROM_PANEL = {
  address: "Lomé",
  city: "Lomé",
  countryCode: "TG",
  countryProvided: false,
  lat: null,
  lng: null,
  instructions: null,
  contactName: null,
  contactPhone: null,
};

test("la position exacte de l'acheteur complète une expédition sans coordonnées", () => {
  const dropoff = completeDropoffFromAddress(FROM_PANEL, ADDRESS);

  assert.equal(dropoff.lat, 6.3234968);
  assert.equal(dropoff.lng, 1.226614);
  // Le texte saisi par l'acheteur reste intact.
  assert.equal(dropoff.address, "Lomé");
  assert.equal(dropoff.city, "Lomé");
});

test("une coordonnée transmise explicitement n'est jamais écrasée", () => {
  const dropoff = completeDropoffFromAddress(
    { ...FROM_PANEL, lat: 6.1, lng: 1.1 },
    ADDRESS,
  );

  assert.equal(dropoff.lat, 6.1);
  assert.equal(dropoff.lng, 1.1);
});

test("la latitude 0 est une coordonnée valide (jamais remplacée)", () => {
  const dropoff = completeDropoffFromAddress({ ...FROM_PANEL, lat: 0 }, ADDRESS);

  assert.equal(dropoff.lat, 0);
  assert.equal(dropoff.lng, 1.226614);
});

test("le pays de l'adresse s'applique seulement s'il n'a pas été fourni", () => {
  const fromAddress = completeDropoffFromAddress(
    { ...FROM_PANEL, countryCode: "TG", countryProvided: false },
    { ...ADDRESS, country: "BJ" },
  );
  assert.equal(fromAddress.countryCode, "BJ");

  const explicit = completeDropoffFromAddress(
    { ...FROM_PANEL, countryCode: "GH", countryProvided: true },
    { ...ADDRESS, country: "BJ" },
  );
  assert.equal(explicit.countryCode, "GH");
});

test("un pays d'adresse illisible ne remplace pas la valeur reçue", () => {
  const dropoff = completeDropoffFromAddress(FROM_PANEL, {
    lat: null,
    lng: null,
    country: "Togo",
  });

  assert.equal(dropoff.countryCode, "TG");
});

test("sans adresse enregistrée, rien n'est inventé", () => {
  const dropoff = completeDropoffFromAddress(FROM_PANEL, null);

  assert.equal(dropoff.lat, null);
  assert.equal(dropoff.lng, null);
  assert.equal(dropoff.address, "Lomé");
  assert.equal(dropoff.countryCode, "TG");
});

test("une position absente (null) n'est jamais convertie en 0", () => {
  // `Number(null)` vaut 0 : sans garde, une position non mesurée deviendrait
  // une coordonnée (0, 0), c'est-à-dire un point au large du golfe de Guinée.
  assert.equal(toCoordinate(null), null);
  assert.equal(toCoordinate(undefined), null);
  assert.equal(toCoordinate(""), null);
  assert.equal(toCoordinate("   "), null);
  assert.equal(toCoordinate("abc"), null);
  assert.equal(toCoordinate(Number.NaN), null);
  assert.equal(toCoordinate({ lat: 6 }), null);

  // Les vraies valeurs passent, y compris 0 et les NUMERIC renvoyés en texte.
  assert.equal(toCoordinate(0), 0);
  assert.equal(toCoordinate(-0.5), -0.5);
  assert.equal(toCoordinate("6.3234968"), 6.3234968);
});

test("une adresse à position nulle (0,0) est traitée comme sans position", () => {
  const dropoff = completeDropoffFromAddress(FROM_PANEL, {
    lat: 0,
    lng: 0,
    country: "TG",
  });

  assert.equal(dropoff.lat, null);
  assert.equal(dropoff.lng, null);
});
