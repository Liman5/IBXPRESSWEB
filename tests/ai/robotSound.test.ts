/**
 * IBXpress – IBX AI : le son du robot.
 *
 * Ces tests protègent trois choses :
 *   * le son est ACTIVÉ par défaut, et seul un refus explicite le coupe ;
 *   * les notes sont courtes, audibles et discrètes (volume bas) ;
 *   * hors navigateur (ou audio refusé), rien n'est joué et RIEN NE CASSE.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ROBOT_SOUND_TONES,
  ROBOT_SOUND_VOLUME,
  playRobotSound,
  readSoundEnabled,
  setSoundEnabled,
  soundEnabledFrom,
} from "../../app/lib/ai/robotSound";

describe("préférence de son", () => {
  it("le son est ACTIVÉ par défaut", () => {
    assert.equal(soundEnabledFrom(undefined), true);
    assert.equal(soundEnabledFrom(null), true);
    assert.equal(soundEnabledFrom(""), true);
  });

  it("un refus explicite coupe le son", () => {
    for (const value of ["0", "false", "FALSE", "off", "no", "non", "disabled", "mute", "muet"]) {
      assert.equal(soundEnabledFrom(value), false, `« ${value} » doit couper le son`);
    }
  });

  it("les écritures habituelles l'activent", () => {
    for (const value of ["1", "true", " TRUE ", "oui", "on"]) {
      assert.equal(soundEnabledFrom(value), true);
    }
  });

  it("hors navigateur, la lecture reste prudente (activé) et l'écriture ne casse pas", () => {
    assert.equal(readSoundEnabled(), true);
    assert.equal(setSoundEnabled(false), false);
    assert.equal(setSoundEnabled(true), true);
    assert.equal(setSoundEnabled("0"), false);
  });
});

describe("notes jouées", () => {
  it("le RÉVEIL monte, la MISE EN VEILLE descend", () => {
    const wake = ROBOT_SOUND_TONES.wake.map((tone) => tone.freq);
    const sleep = ROBOT_SOUND_TONES.sleep.map((tone) => tone.freq);

    assert.ok(wake[1] > wake[0], "deux notes montantes");
    assert.ok(sleep[1] < sleep[0], "deux notes descendantes");
  });

  it("les notes sont courtes, dans le spectre audible, et bien placées", () => {
    for (const kind of ["wake", "sleep"] as const) {
      for (const tone of ROBOT_SOUND_TONES[kind]) {
        assert.ok(tone.freq > 100 && tone.freq < 4000, `fréquence plausible : ${tone.freq}`);
        assert.ok(tone.durationMs >= 40 && tone.durationMs <= 400, "ni clic sec, ni nappe");
        assert.ok(tone.atMs >= 0 && tone.atMs < 500, "enchaînement immédiat");
      }
    }
  });

  it("le volume correspond au niveau retenu pour les haut-parleurs du portable", () => {
    assert.ok(ROBOT_SOUND_VOLUME > 0);
    assert.equal(ROBOT_SOUND_VOLUME, 0.35, "niveau documenté dans robotSound, son désactivable");
  });
});

describe("lecture effective", () => {
  it("sans AudioContext, rien n'est joué et aucune exception ne remonte", () => {
    // En environnement Node, `window` n'existe pas : l'audio est simplement absent.
    assert.equal(playRobotSound("wake"), false);
    assert.equal(playRobotSound("sleep"), false);
  });

  it("un type de son inconnu est refusé", () => {
    assert.equal(playRobotSound("musique" as unknown as "wake"), false);
  });
});
