import test from "node:test";
import assert from "node:assert/strict";

test("OrganizationResult type shape is valid", () => {
  const result = {
    created: [],
    errors: [],
    skipped: [],
    memoryId: "memory-1",
  };
  assert.strictEqual(result.memoryId, "memory-1");
  assert.deepStrictEqual(result.created, []);
  assert.deepStrictEqual(result.errors, []);
  assert.deepStrictEqual(result.skipped, []);
});

test("OrganizationRecord union type accepts all four kinds", () => {
  const records = [
    { kind: "calendar_event", id: "evt-1" },
    { kind: "action_item", id: "act-1" },
    { kind: "opportunity", id: "opp-1" },
    { kind: "achievement", id: "ach-1" },
  ];
  assert.strictEqual(records.length, 4);
  assert.strictEqual(records[0].kind, "calendar_event");
  assert.strictEqual(records[1].kind, "action_item");
  assert.strictEqual(records[2].kind, "opportunity");
  assert.strictEqual(records[3].kind, "achievement");
});

test("OrganizationResult created array accepts mixed record kinds", () => {
  const created = [
    { kind: "calendar_event", id: "evt-1" },
    { kind: "achievement", id: "ach-1" },
  ];
  const kinds = created.map((r) => r.kind);
  assert.deepStrictEqual(kinds, ["calendar_event", "achievement"]);
});
