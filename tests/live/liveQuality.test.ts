import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  availableQualities,
  clampMaxVideoHeight,
  clampQuality,
  DEFAULT_MAX_VIDEO_HEIGHT,
  qualityAdvisory,
  qualityResolution,
} from "../../app/lib/live/quality";

describe("clampMaxVideoHeight", () => {
  it("utilise 1080 par défaut (valeur absente ou illisible)", () => {
    assert.equal(clampMaxVideoHeight(undefined), DEFAULT_MAX_VIDEO_HEIGHT);
    assert.equal(clampMaxVideoHeight("abc"), DEFAULT_MAX_VIDEO_HEIGHT);
    assert.equal(clampMaxVideoHeight(null), DEFAULT_MAX_VIDEO_HEIGHT);
  });

  it("borne entre 360 et 2160", () => {
    assert.equal(clampMaxVideoHeight(120), 360);
    assert.equal(clampMaxVideoHeight(9999), 2160);
    assert.equal(clampMaxVideoHeight("720"), 720);
  });
});

describe("availableQualities", () => {
  it("ne propose jamais plus que le plafond", () => {
    assert.deepEqual(availableQualities(1080), ["360p", "720p", "1080p"]);
    assert.deepEqual(availableQualities(720), ["360p", "720p"]);
    assert.deepEqual(availableQualities(360), ["360p"]);
  });

  it("ajoute 2K et 4K seulement si le serveur l'autorise", () => {
    assert.deepEqual(availableQualities(1440), ["360p", "720p", "1080p", "1440p"]);
    assert.deepEqual(availableQualities(2160), [
      "360p",
      "720p",
      "1080p",
      "1440p",
      "2160p",
    ]);
  });
});

describe("clampQuality", () => {
  it("ramène une qualité trop haute au maximum autorisé", () => {
    assert.equal(clampQuality("2160p", 1080), "1080p");
    assert.equal(clampQuality("1080p", 720), "720p");
  });

  it("conserve une qualité autorisée", () => {
    assert.equal(clampQuality("720p", 1080), "720p");
    assert.equal(clampQuality("360p", 2160), "360p");
  });
});

describe("qualityResolution", () => {
  it("donne des dimensions cohérentes", () => {
    assert.deepEqual(qualityResolution("360p"), { width: 640, height: 360, frameRate: 24 });
    assert.deepEqual(qualityResolution("720p"), { width: 1280, height: 720, frameRate: 30 });
    assert.deepEqual(qualityResolution("1080p"), { width: 1920, height: 1080, frameRate: 30 });
    assert.deepEqual(qualityResolution("2160p"), { width: 3840, height: 2160, frameRate: 30 });
  });
});

describe("qualityAdvisory", () => {
  it("n'affiche aucun conseil en 360/720/1080", () => {
    assert.equal(qualityAdvisory("360p"), null);
    assert.equal(qualityAdvisory("720p"), null);
    assert.equal(qualityAdvisory("1080p"), null);
  });

  it("avertit pour la 2K et la 4K", () => {
    assert.match(String(qualityAdvisory("1440p")), /2K/);
    assert.match(String(qualityAdvisory("2160p")), /4K/);
  });
});
