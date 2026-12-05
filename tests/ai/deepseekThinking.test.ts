import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deepseekThinkingFor } from "../../app/lib/ai/providers/deepseek";

describe("coupure du raisonnement DeepSeek", () => {
  it("la famille V4 reçoit thinking: disabled", () => {
    assert.deepEqual(deepseekThinkingFor("deepseek-flash"), { type: "disabled" });
    assert.deepEqual(deepseekThinkingFor("deepseek-v4-flash"), { type: "disabled" });
    assert.deepEqual(deepseekThinkingFor("DEEPSEEK-V4-PRO"), { type: "disabled" });
  });

  it("les anciens noms et les valeurs absentes ne reçoivent rien", () => {
    assert.equal(deepseekThinkingFor("deepseek-chat"), null);
    assert.equal(deepseekThinkingFor("deepseek-reasoner"), null);
    assert.equal(deepseekThinkingFor(""), null);
    assert.equal(deepseekThinkingFor(undefined), null);
  });
});
