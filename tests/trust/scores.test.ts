import { test } from "node:test";
import assert from "node:assert/strict";
import { recommendations } from "../../app/lib/trust/scores";
import { initial } from "../../app/lib/trust/settings";
test("Recommandation, échantillon minimum, avis vérifiés et disponibilité", () => {
  const people = ["a", "b", "c"].map((id) => ({ id, available: id !== "c" }));
  const observations = people.flatMap(({ id }) =>
    Array.from({ length: id === "a" ? 9 : 10 }, (_, i) => ({
      driver: id,
      observation: {
        id: id + i,
        status: "completed" as const,
        kept: true,
        safe: true,
        onTime: true,
        verifiedStars: 5,
      },
    })),
  );
  const result = recommendations(people, observations, initial);
  assert.deepEqual(
    result.map((r) => [r.id, r.confidence]),
    [
      ["b", 100],
      ["a", null],
      ["c", 100],
    ],
  );
});
