// End-to-end check against a running server (see README → Tests). Passwords: view-pass / admin-pass.
import { mkdirSync } from "node:fs"; mkdirSync(process.env.SHOT_DIR || "./test-results", { recursive: true });
import { createRequire } from "node:module"; import { readdirSync, readFileSync, statSync } from "node:fs"; import { join } from "node:path";
const { chromium } = createRequire((process.env.PWROOT || process.cwd()) + "/")("playwright");
const S = process.env.SHOT_DIR || "./test-results", base = process.env.BASE_URL || "http://localhost:3100", TOKEN = process.env.HAEMA_TOOL_TOKEN;
// Test isolation: this suite writes scripted bookings and evidence. It must only
// ever run against a local server that uses its own throw-away database.
// Port 3000 is the live demo (scripts/start.sh) and is always refused.
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) || new URL(base).port === "3000" || process.env.HAEMA_E2E_CONFIRM_TEST_DB !== "1") {
  console.error("Refusing to run: BASE_URL must be a local test server (not port 3000) started with its own HAEMA_DB_PATH, and HAEMA_E2E_CONFIRM_TEST_DB=1 must be set.");
  process.exit(2);
}
let pass = 0, fail = 0;
const ok = (c, name, extra = "") => { c ? pass++ : fail++; console.log(`${c ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const tool = async (name, body, headers = {}) => (await fetch(`${base}/api/tools/${name}`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) })).json();

// ── Security ──
for (const path of ["/", "/demo", "/admin"]) { const r = await fetch(base + path, { redirect: "manual" }); ok(r.status === 307 && r.headers.get("location").includes("/login"), `unauthenticated ${path} redirects to login`); }
for (const path of ["/api/dashboard", "/api/status"]) ok((await fetch(base + path)).status === 401, `unauthenticated ${path} → 401`);
ok((await fetch(base + "/api/voice/signed-url", { method: "POST" })).status === 401, "unauthenticated signed-url → 401");
ok((await fetch(base + "/api/admin/reset", { method: "POST" })).status === 401, "unauthenticated admin reset → 401");
ok((await fetch(base + "/api/dashboard", { headers: { cookie: "hd_session=eyJyIjoiYWRtaW4iLCJleHAiOjk5OTk5OTk5OTk5OTl9.forged" } })).status === 401, "forged session cookie rejected");
ok((await fetch(base + "/api/tools/get_centers", { method: "POST" })).status === 401, "tool endpoint without bearer → 401");
ok((await fetch(base + "/api/tools/get_centers", { method: "POST", headers: { Authorization: "Bearer wrong-token-wrong-token-wrong" } })).status === 401, "tool endpoint with wrong bearer → 401");
ok((await fetch(base + "/api/tools/get_centers", { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: "{bad" })).status === 400, "invalid JSON → 400");
const loginHtml = await (await fetch(base + "/login")).text();
ok(!/Junghans|Bernotat|Täuscher/.test(loginHtml), "login page contains no attendee names");
const hdr = (await fetch(base + "/login")).headers;
ok(hdr.get("x-robots-tag")?.includes("noindex") && hdr.get("content-security-policy")?.includes("frame-ancestors 'none'"), "noindex + CSP headers present");
// secrets / names absent from client bundles
let leaked = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|css|json|html)$/.test(f)) { const t = readFileSync(p, "utf8"); for (const needle of [TOKEN, process.env.SESSION_SECRET, "view-pass", "admin-pass", "Junghans", "Bernotat", "Täuscher", "DEMO-1001", "xi-api-key"]) if (t.includes(needle)) leaked.push(`${needle} in ${p}`); } } };
walk(new URL("../.next/static", import.meta.url).pathname);
ok(leaked.length === 0, "client bundles contain no secrets, attendee names or test credentials", leaked.join("; "));

// ── Browser ──
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/503|401|403|409|ERR_FAILED/.test(m.text())) errors.push(m.text()); });
await page.goto(base + "/demo"); ok(page.url().includes("/login?next=%2Fdemo"), "browser: /demo requires login");
await page.fill("#pw", "wrong"); await page.click("button[type=submit]"); await page.waitForURL(/error=1/);
ok(await page.locator(".form-error").isVisible(), "wrong password shows error");
await page.fill("#pw", "view-pass"); await page.click("button[type=submit]"); await page.waitForURL(base + "/demo");
ok(true, "login with access password lands on /demo");
await page.goto(base + "/admin"); ok(page.url().includes("/login") && page.url().includes("admin=1"), "viewer role cannot open /admin");
const viewerReset = await page.evaluate(() => fetch("/api/admin/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "ZURÜCKSETZEN" }) }).then((r) => r.status));
ok(viewerReset === 403, "viewer role cannot reset dataset (403)");

await page.goto(base + "/");
ok(await page.locator(".dedication li").count() === 3, "authenticated presentation shows three attendee names");
await page.keyboard.press("ArrowRight"); await page.waitForTimeout(900);
ok(await page.locator(".sidenav a.on").innerText().then((t) => t.includes("02")), "keyboard → advances to section 02");
await page.keyboard.press("ArrowLeft"); await page.waitForTimeout(900);
ok(await page.evaluate(() => window.scrollY) < 50, "keyboard ← returns to opening");
await page.click("text=Live-Demonstration starten"); await page.waitForURL(base + "/demo");
ok(true, "primary CTA opens the live workspace");
await page.waitForSelector(".lanes");
ok(await page.locator(".vstate").innerText() === "Sprachassistent noch nicht verbunden", "voice state honest without agent credentials");
await page.click("text=Gespräch starten"); await page.waitForSelector(".notice");
ok((await page.locator(".notice").innerText()).includes("ausschließlich fiktive Spenderdaten"), "synthetic-data reminder shown before microphone request");
await page.click("text=Verstanden, Gespräch starten"); await page.waitForSelector(".vnote.err");
ok((await page.locator(".vnote.err").innerText()).includes("noch nicht verbunden"), "missing voice credentials → clear degraded state, no fake session");
ok(await page.locator(".vcontrols button:has-text('Gespräch neu starten')").isEnabled(), "failed start leaves a working restart control (not stuck in connecting)");
// Attendee view: own synthetic profile, onboarding copy, no presenter material.
const demoHtml = await page.content();
ok(/Erleben Sie den digitalen Spenderservice im persönlichen Gespräch/.test(demoHtml) && /auf Deutsch oder Englisch/.test(demoHtml) && /ausschließlich fiktive Spenderdaten/.test(demoHtml), "attendee onboarding lines present");
ok(await page.locator(".scen-tabs button").count() === 5 && demoHtml.includes("Ich hätte gerne einen Termin am Montag nach der Arbeit."), "five suggested phrases offered");
const myProfile = await page.locator(".profile").innerText();
ok(/11\d\d/.test(myProfile) && !/DEMO-100\d|1990-03-14|14\.03\.1990/.test(demoHtml), "attendee sees only their own test profile, no presenter credentials", myProfile.replace(/\n/g, " "));
await page.keyboard.press("Shift+P"); await page.waitForTimeout(300);
ok(await page.locator(".drawer").count() === 0 && await page.locator("[aria-label^='Moderationsnotizen']").count() === 0, "attendee has no presenter drawer or presenter controls");
const viewerApi = await page.evaluate(async () => [(await fetch("/api/admin/readiness")).status, (await fetch("/api/admin/backup", { method: "POST" })).status]);
ok(viewerApi[0] === 403 && viewerApi[1] === 403, "attendee cannot read readiness or create backups (403)");
const second = await browser.newContext(); const p2 = await second.newPage();
await p2.goto(base + "/login?next=/demo"); await p2.fill("#pw", "view-pass"); await p2.click("button[type=submit]"); await p2.waitForURL(base + "/demo");
const otherProfile = await p2.locator(".profile").innerText();
ok(otherProfile !== myProfile, "a second attendee browser receives a different test profile", otherProfile.replace(/\n/g, " "));
await second.close();
await page.click("[aria-label='Audioeinstellungen']"); await page.waitForSelector(".notice.audio");
ok(await page.locator(".notice.audio input[type=range]").count() === 1, "audio settings offer playback volume");
await page.click("[aria-label='Audioeinstellungen schließen']");
await page.screenshot({ path: `${S}/state-voice-unconfigured.png` });

// ── Primary demonstration flow through the real tool endpoints ──
const conv = "conv_e2e_" + Date.now();
const waitToast = async (title, t0) => { await page.waitForFunction((t) => document.querySelector(".toast b")?.textContent === t, title, { timeout: 8000, polling: 50 }); return Date.now() - t0; };
const markt = await tool("check_availability", { center: "Leipzig-Markt", date: "2026-12-14", donation_type: "plasma", earliest_time: "16:00" });
ok(markt.count === 0, "flow: Markt, Monday after 16:00 → no plasma slot");
const alt = await tool("find_alternative_slots", { date: "2026-12-14", donation_type: "plasma", exclude_center: "markt", earliest_time: "16:00" });
const gohlis = alt.alternatives_same_day.find((s) => s.center.includes("gohlis"));
ok(gohlis?.time === "16:30" && alt.alternatives_same_day.some((s) => s.time === "17:15"), "flow: alternatives Gohlis 16:30 and Connewitz 17:15");
ok((await tool("verify_donor", { conversation_id: conv, donor_number: "1001", birth_date: "1990-03-14" })).verified, "flow: donor verified");
const prep = await tool("prepare_booking", { conversation_id: conv, slot_id: gohlis.slot_id });
await page.waitForTimeout(2500);
ok(await page.locator(".toast").count() === 0 && await page.locator(".timeline li").count() === 0, "no UI confirmation before the booking is committed");
let t0 = Date.now();
const booked = await tool("confirm_action", { conversation_id: conv, action_id: prep.action_id }, { "Idempotency-Key": "e2e-" + conv });
const lat1 = await waitToast("Neuer Termin eingetragen", t0);
ok(booked.result === "booked", "flow: booking committed", booked.appointment?.reference);
ok(lat1 < 3000, "dashboard shows committed booking within 3 s", `${lat1} ms`);
ok(await page.locator(".days button[aria-pressed=true]").innerText().then((t) => t.includes("14.12.")), "view switches to the booking's day");
ok(await page.locator(".who.voice").innerText().then((t) => t.includes("16:30") && t.includes("Anna B.")), "booked appointment highlighted in Gohlis lane");
await page.waitForTimeout(350); await page.screenshot({ path: `${S}/state-booked.png` });
const dup = await tool("confirm_action", { conversation_id: conv, action_id: prep.action_id }, { "Idempotency-Key": "e2e-" + conv });
await page.waitForTimeout(2500);
ok(dup.replayed === true && await page.locator(".who.voice").count() === 1 && await page.locator(".timeline li").count() === 1, "duplicate webhook: no second booking, no second notification");

const tue = await tool("check_availability", { center: "markt", date: "2026-12-15", donation_type: "plasma", earliest_time: "12:00" });
const prep2 = await tool("prepare_reschedule", { conversation_id: conv, new_slot_id: tue.available_slots[0].slot_id });
t0 = Date.now();
const moved = await tool("confirm_action", { conversation_id: conv, action_id: prep2.action_id });
const lat2 = await waitToast("Termin verschoben", t0);
ok(moved.result === "rescheduled" && moved.appointment.reference === booked.appointment.reference, "flow: same appointment rescheduled to Tue 14:15 Markt");
ok(lat2 < 3000, "dashboard shows reschedule within 3 s", `${lat2} ms`);
await page.waitForTimeout(300); await page.screenshot({ path: `${S}/state-rescheduling-midflight.png` });
await page.waitForTimeout(900);
ok(await page.locator(".who.voice").count() === 1 && await page.locator(".who.voice").innerText().then((t) => t.includes("14:15")), "exactly one marker, now at Markt 14:15");
ok(await page.locator(".appts tr:has(.livemark)").innerText().then((t) => t.includes("Verschoben") && t.includes("zuvor 16:30")), "list row shows 'Verschoben' with previous time");
await page.screenshot({ path: `${S}/state-rescheduled.png` });

const cb = await tool("request_medical_callback", { conversation_id: conv, category: "Medikamente" });
await page.waitForFunction(() => [...document.querySelectorAll(".timeline b")].some((b) => b.textContent === "Anliegen an medizinisches Team"), null, { timeout: 6000 });
ok(cb.simulated === true, "medical callback recorded as simulated event and shown in timeline");

const prep3 = await tool("prepare_cancellation", { conversation_id: conv, appointment_reference: booked.appointment.reference });
t0 = Date.now();
const cancelled = await tool("confirm_action", { conversation_id: conv, action_id: prep3.action_id });
const lat3 = await waitToast("Termin storniert", t0);
ok(cancelled.result === "cancelled" && lat3 < 3000, "flow: cancellation committed and shown within 3 s", `${lat3} ms`);
ok(await page.locator(".appts tr.cancelled").count() === 1 && await page.locator(".who.voice").count() === 0, "cancelled record stays in the list; place released in lane");
await page.waitForTimeout(400); await page.screenshot({ path: `${S}/state-cancelled.png` });

// ── Real concurrent HTTP requests for the last place ──
const [cA, cB] = ["conv_race_a_" + Date.now(), "conv_race_b_" + Date.now()];
await tool("verify_donor", { conversation_id: cA, donor_number: "1002", birth_date: "1985-07-22" });
await tool("verify_donor", { conversation_id: cB, donor_number: "1003", birth_date: "1978-11-05" });
const [pA, pB] = await Promise.all([tool("prepare_booking", { conversation_id: cA, slot_id: gohlis.slot_id }), tool("prepare_booking", { conversation_id: cB, slot_id: gohlis.slot_id })]);
const race = await Promise.all([tool("confirm_action", { conversation_id: cA, action_id: pA.action_id }), tool("confirm_action", { conversation_id: cB, action_id: pB.action_id })]);
ok(race.filter((r) => r.result === "booked").length === 1 && race.filter((r) => r.error?.code === "SLOT_FULL").length === 1, "parallel HTTP confirmations for the last place: exactly one wins");

// ── Stale-data behaviour ──
await page.waitForFunction(() => document.querySelectorAll(".timeline li").length >= 5, null, { timeout: 8000 }); // race booking has been shown
await page.waitForTimeout(6500); // its notification has expired
const eventsBefore = await page.locator(".timeline li").count();
await page.route("**/api/dashboard", (r) => r.abort());
await page.waitForSelector(".banner", { timeout: 12000 });
ok(await page.locator(".slot").count() > 10 && (await page.locator(".banner").innerText()).includes("letzte gesicherte Stand"), "backend failure: last data preserved, stale banner shown, no empty calendar");
await page.screenshot({ path: `${S}/state-stale.png` });
await page.unroute("**/api/dashboard"); await page.click(".banner button");
await page.waitForSelector(".banner", { state: "detached", timeout: 8000 });
await page.waitForTimeout(2500);
ok(await page.locator(".toast").count() === 0 && await page.locator(".fresh[data-s=ok]").count() === 1 && await page.locator(".timeline li").count() === eventsBefore, "recovery resynchronises without duplicate notifications");

// ── Voice evidence: only a conversation id reported by a logged-in browser counts ──
const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const ap = await admin.newPage();
await ap.goto(base + "/admin"); await ap.fill("#pw", "admin-pass"); await ap.click("button[type=submit]"); await ap.waitForURL(base + "/admin");
await ap.waitForSelector(".ready li[data-s]");
const item = async (key) => (await ap.evaluate(() => fetch("/api/admin/readiness").then((r) => r.json()))).items.find((i) => i.key === key);
ok((await item("voice_commit")).state === "not_tested" && !(await item("voice_tool_call")), "scripted webhook calls alone are not shown as voice evidence");
ok((await item("db")).state === "ready" && (await item("probe_signed_url")).state === "not_configured" && (await item("probe_public")).state === "not_configured", "readiness: database verified; ElevenLabs and public address honestly 'not configured'");
ok((await item("fixtures")).detail.includes("verändert"), "readiness reports that the dataset differs from the initial fixtures");
const probed = await ap.evaluate(() => fetch("/api/admin/readiness", { method: "POST" }).then((r) => r.json()));
ok(probed.items.find((i) => i.key === "last_check").state === "ready" && probed.items.find((i) => i.key === "probe_signed_url").state === "not_configured", "connection check runs and does not turn unconfigured items green");
const liveConv = "conv_live_" + Date.now();
await page.evaluate((id) => fetch("/api/voice/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: true, conversationId: id }) }), liveConv);
{ // A scripted booking under a browser-reported conversation id must still not turn the voice gate green.
  const reg = await tool("register_new_donor", { conversation_id: liveConv });
  const av = await tool("check_availability", { center: "gohlis", date: "2026-12-15", donation_type: "ersttermin" });
  const slotId = av.available_slots?.[0]?.slot_id;
  const prep = slotId ? await tool("prepare_booking", { conversation_id: liveConv, slot_id: slotId }) : {};
  const conf = prep.action_id ? await tool("confirm_action", { conversation_id: liveConv, action_id: prep.action_id }) : {};
  ok(reg.ok && conf.ok && conf.status === "executed", "scripted booking under a browser-reported conversation id is committed", JSON.stringify(conf).slice(0, 120));
  const vc = await item("voice_commit");
  ok(vc.state === "not_tested", "simulated voice evidence never satisfies the live voice readiness gate", vc.detail);
}
await page.evaluate((id) => fetch("/api/voice/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: false, conversationId: id }) }), liveConv);
const backup = await ap.evaluate(() => fetch("/api/admin/backup", { method: "POST" }).then((r) => r.json()));
ok(backup.ok === true && /^backups\/haema-demo-\d{8}-\d{6}\.db$/.test(backup.file), "admin backup writes a database copy on the server", backup.file);
for (const path of ["/data/haema-demo.db", "/haema-demo.db", "/data/backups/" + backup.file.split("/")[1], "/.env.local", "/config/presentation.json"]) {
  const r = await fetch(base + path, { redirect: "manual" }); if (r.status !== 307) { ok(false, `${path} is not served`, String(r.status)); }
}
const authed = await ap.evaluate(async (paths) => Promise.all(paths.map(async (p) => (await fetch(p)).status)), ["/data/haema-demo.db", "/.env.local", "/config/presentation.json"]);
ok(authed.every((c) => c === 404), "database file, env file and config are not downloadable, even when logged in", authed.join(","));

// ── Contract: every documented example request is accepted over HTTP ──
const contract = JSON.parse(readFileSync(new URL("../integrations/elevenlabs/server-tools.json", import.meta.url), "utf8"));
let contractOk = 0;
for (const t of contract.tools) {
  const r = await fetch(`${base}${t.path}`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ ...t.examples.success.request, conversation_id: "conv_contract_" + Date.now() }) });
  const b = await r.json();
  if (r.status === 200 && typeof b.ok === "boolean" && (b.ok || b.error?.code in t.error_codes)) contractOk++; else console.log("   contract mismatch:", t.name, r.status, JSON.stringify(b).slice(0, 160));
}
ok(contractOk === 13, "all 13 documented tool routes answer 200 with the documented envelope", `${contractOk}/13`);
ok((await fetch(base + "/api/tools/not_a_tool", { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` } })).status === 404, "unknown tool name → 404");

// ── Presenter drawer + command center (admin role) ──
const ad = await admin.newPage(); await ad.goto(base + "/demo"); await ad.waitForSelector(".lanes");
ok(await ad.locator(".profile").count() === 0, "presenter view shows no attendee profile card");
await ad.keyboard.press("Shift+P"); await ad.waitForSelector(".drawer");
ok((await ad.locator(".drawer").innerText()).includes("DEMO-1001"), "presenter drawer (Shift+P) shows the presenter test profiles");
await ad.screenshot({ path: `${S}/state-presenter-drawer.png` });
await ad.close();
await ap.reload(); await ap.waitForSelector(".ready li[data-s]");
ok(await ap.locator(".steps li").count() === 9 && await ap.locator(".checks input").count() === 9 && (await ap.locator(".cc-cols").innerText()).includes("1101"), "command center shows 9-step guide, rehearsal checklist and all test profiles");
await ap.click(".checks label >> nth=0"); await ap.reload(); await ap.waitForSelector(".checks");
ok(await ap.locator(".checks input").first().isChecked(), "rehearsal checklist is kept in this browser");
ok(await ap.locator("button:has-text('Zurücksetzen')").isDisabled(), "reset button disabled without typed confirmation");
await ap.fill(".danger input", "ZURÜCKSETZEN"); await ap.click("button:has-text('Zurücksetzen')"); await ap.waitForSelector(".admin p[role=status]");
ok((await ap.locator(".admin p[role=status]").innerText()).includes("nicht möglich"), "reset refused while agent activity is recent (409)");
await ap.screenshot({ path: `${S}/state-admin.png` });
console.log("waiting 31 s for the activity guard…"); await ap.waitForTimeout(31000);
await ap.fill(".danger input", "ZURÜCKSETZEN"); await ap.click("button:has-text('Zurücksetzen')");
await ap.waitForFunction(() => document.querySelector(".admin p[role=status]")?.textContent.includes("zurückgesetzt"), null, { timeout: 8000 });
ok((await item("fixtures")).detail.includes("Ausgangszustand") && (await item("voice_commit")).state === "not_tested", "reset restores the initial fixtures; voice gate stays unverified");
await page.waitForFunction(() => document.querySelectorAll(".timeline li").length === 0, null, { timeout: 8000 });
ok(await page.locator(".toast").count() === 0 && await page.locator(".who.voice").count() === 0, "after admin reset the live view returns to the seed state without change notifications");
ok(errors.length === 0, "no browser console/page errors", errors.join(" | "));
await browser.close();
console.log(`\n${pass} passed, ${fail} failed · latencies booking/reschedule/cancel: ${lat1}/${lat2}/${lat3} ms`);
process.exit(fail ? 1 : 0);
