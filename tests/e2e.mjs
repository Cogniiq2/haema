// End-to-end check against a running server (see README → Tests). Passwords: view-pass / admin-pass.
import { mkdirSync } from "node:fs"; mkdirSync(process.env.SHOT_DIR || "./test-results", { recursive: true });
import { createRequire } from "node:module"; import { readdirSync, readFileSync, statSync } from "node:fs"; import { join } from "node:path";
const { chromium } = createRequire((process.env.PWROOT || process.cwd()) + "/")("playwright");
const S = process.env.SHOT_DIR || "./test-results", base = process.env.BASE_URL || "http://localhost:3100", TOKEN = process.env.HAEMA_TOOL_TOKEN;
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
ok((await page.locator(".vnote.err").innerText()).includes("noch nicht eingerichtet"), "missing voice credentials → clear degraded state, no fake session");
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

// ── Presenter drawer + admin ──
await page.keyboard.press("Shift+P"); await page.waitForSelector(".drawer");
ok((await page.locator(".drawer").innerText()).includes("DEMO-1001"), "presenter drawer (Shift+P) shows synthetic test profiles");
await page.screenshot({ path: `${S}/state-presenter-drawer.png` });
await page.keyboard.press("Escape");
const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const ap = await admin.newPage();
await ap.goto(base + "/admin"); await ap.fill("#pw", "admin-pass"); await ap.click("button[type=submit]"); await ap.waitForURL(base + "/admin");
await ap.waitForSelector(".kv");
ok(await ap.locator("button:has-text('Zurücksetzen')").isDisabled(), "reset button disabled without typed confirmation");
await ap.fill(".danger input", "ZURÜCKSETZEN"); await ap.click("button:has-text('Zurücksetzen')"); await ap.waitForSelector(".danger [role=status]");
ok((await ap.locator(".danger [role=status]").innerText()).includes("nicht möglich"), "reset refused while agent activity is recent (409)");
await ap.screenshot({ path: `${S}/state-admin.png` });
console.log("waiting 21 s for the activity guard…"); await ap.waitForTimeout(21000);
await ap.fill(".danger input", "ZURÜCKSETZEN"); await ap.click("button:has-text('Zurücksetzen')");
await ap.waitForFunction(() => document.querySelector(".danger [role=status]")?.textContent.includes("zurückgesetzt"), null, { timeout: 8000 });
await page.waitForFunction(() => document.querySelectorAll(".timeline li").length === 0, null, { timeout: 8000 });
ok(await page.locator(".toast").count() === 0 && await page.locator(".who.voice").count() === 0, "after admin reset the live view returns to the seed state without change notifications");
ok(errors.length === 0, "no browser console/page errors", errors.join(" | "));
await browser.close();
console.log(`\n${pass} passed, ${fail} failed · latencies booking/reschedule/cancel: ${lat1}/${lat2}/${lat3} ms`);
process.exit(fail ? 1 : 0);
