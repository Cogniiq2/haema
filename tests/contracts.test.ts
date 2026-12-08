// The canonical ElevenLabs contract must describe exactly what the backend does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build, DEFS, ELEVENLABS_SCHEMA_RULES as RULES } from "../scripts/build-tool-contracts";
import { TOOLS } from "../src/lib/server/tools";

type J = Record<string, any>;
const file = JSON.parse(readFileSync(new URL("../integrations/elevenlabs/server-tools.json", import.meta.url), "utf8")) as J;
/** action_id values are random per run; number them by first appearance. */
const normalise = (v: unknown) => {
  const seen = new Map<string, string>();
  return JSON.parse(JSON.stringify(v).replace(/act_[0-9a-f]{12}/g, (m) => m === "act_000000000000" ? m : seen.get(m) ?? (seen.set(m, `act_#${seen.size + 1}`), seen.get(m)!)));
};

test("contract file lists exactly the 13 implemented tools", () => {
  assert.deepEqual(file.tools.map((t: J) => t.name).sort(), Object.keys(TOOLS).sort());
  assert.equal(file.tools.length, 13);
  assert.equal(DEFS.length, 13);
});

test("every example in the contract file is reproduced by the implementation", () => {
  const fresh = build() as J;
  assert.deepEqual(normalise(file.verification_scenario), normalise(fresh.verification_scenario));
  assert.deepEqual(normalise(file.tools), normalise(fresh.tools));
});

test("every tool documents a verified success and failure example and a complete definition", () => {
  for (const t of file.tools as J[]) {
    assert.equal(t.examples.success.response.ok, true, t.name);
    assert.equal(t.examples.failure.response.ok, false, t.name);
    assert.equal(t.method, "POST");
    assert.equal(t.url, `{{HAEMA_DEMO_BASE_URL}}/api/tools/${t.name}`);
    for (const k of ["description", "confirmation", "idempotency", "agent_after_success", "agent_after_failure"]) assert.ok(String(t[k]).length > 3, `${t.name}.${k}`);
    // Failure examples use only documented codes.
    const code = t.examples.failure.response.error.code as string;
    assert.ok(code === "UNAUTHORIZED" || code in t.error_codes, `${t.name}: ${code} is not documented`);
    // The conversation id is always platform-filled, never an agent parameter.
    const body = t.elevenlabs_tool_config.api_schema.request_body_schema;
    const conv = body.properties.conversation_id;
    assert.deepEqual(conv, { type: "string", dynamic_variable: "system__conversation_id" }, t.name);
    assert.ok(body.required.includes("conversation_id"));
    // Example requests use only declared parameters.
    const declared = new Set(t.parameters.map((p: J) => p.name));
    for (const ex of [t.examples.success, t.examples.failure]) for (const k of Object.keys(ex.request)) assert.ok(declared.has(k), `${t.name}: undeclared parameter ${k}`);
    if (t.name === "register_new_donor") assert.deepEqual(Object.keys(body.properties), ["conversation_id"], "registration accepts no personal data");
  }
});

test("the documented scenario contains the pinned fixtures and a committed booking, reschedule and cancellation", () => {
  const step = (id: string) => (file.verification_scenario as J[]).find((s) => s.id === id)!.response as J;
  assert.equal(step("s03").count, 0);
  assert.deepEqual(step("s05").alternatives_same_day.map((s: J) => `${s.center} ${s.time}`), ["leipzig-gohlis-arkaden 16:30", "leipzig-connewitz 17:15"]);
  assert.equal(step("s13").result, "booked");
  assert.equal(step("s14").replayed, true);
  assert.equal(step("s20").result, "rescheduled");
  assert.equal(step("s20").appointment.reference, step("s13").appointment.reference);
  assert.equal(step("s20").appointment.time, "14:15");
  assert.equal(step("s24").result, "cancelled");
});

test("every elevenlabs_tool_config satisfies the official webhook tool schema rules", () => {
  const names = new Set<string>();
  for (const t of file.tools as J[]) {
    const c = t.elevenlabs_tool_config, a = c.api_schema, b = a.request_body_schema;
    assert.deepEqual(Object.keys(c).sort(), ["api_schema", "description", "execution_mode", "interruption_mode", "name", "response_timeout_secs", "tool_error_handling_mode", "type"], t.name);
    assert.equal(c.type, "webhook");
    assert.match(c.name, new RegExp(RULES.name_pattern)); assert.ok(!names.has(c.name)); names.add(c.name);
    assert.ok(c.description.length > 20 && c.description.length < 1000, t.name);
    assert.ok(Number.isInteger(c.response_timeout_secs) && c.response_timeout_secs >= RULES.response_timeout_secs.min && c.response_timeout_secs <= RULES.response_timeout_secs.max);
    assert.ok(RULES.execution_mode.includes(c.execution_mode));
    assert.ok(RULES.tool_error_handling_mode.includes(c.tool_error_handling_mode)); assert.equal(c.tool_error_handling_mode, "passthrough");
    assert.ok(RULES.interruption_mode.includes(c.interruption_mode));
    for (const dep of RULES.deprecated_fields) assert.ok(!(dep in c), `${t.name} uses deprecated ${dep}`);
    // POST needs a request body schema; content type JSON; URL is the per-tool route.
    assert.equal(a.method, "POST"); assert.equal(a.content_type, "application/json");
    assert.equal(a.url, `{{HAEMA_DEMO_BASE_URL}}/api/tools/${t.name}`);
    assert.deepEqual(a.request_headers, { Authorization: { secret_id: "{{HAEMA_TOOL_SECRET_ID}}" } }, "token only via workspace secret");
    assert.equal(b.type, "object"); assert.ok(b.description);
    for (const r of b.required) assert.ok(r in b.properties, `${t.name}: required ${r} not declared`);
    for (const [k, p] of Object.entries(b.properties as Record<string, J>)) {
      assert.ok(RULES.literal_types.includes(p.type), `${t.name}.${k} type`);
      // Exactly one value source per literal property.
      const sources = RULES.literal_value_sources.filter((s) => s in p);
      assert.equal(sources.length, 1, `${t.name}.${k} must have exactly one of ${RULES.literal_value_sources.join("/")}`);
      if (k === "conversation_id") assert.equal(p.dynamic_variable, "system__conversation_id");
      else assert.ok(typeof p.description === "string" && p.description.length > 3);
    }
  }
  assert.equal(names.size, 13);
});
