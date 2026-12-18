import assert from "node:assert/strict";

const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const PROM_URL = (process.env.PROMETHEUS_URL || "http://127.0.0.1:9090").replace(/\/$/, "");
const GRAFANA_URL = (process.env.GRAFANA_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
const MAILPIT_URL = (process.env.MAILPIT_URL || "http://127.0.0.1:8025").replace(/\/$/, "");

const CASE_1_ID = "09db68ed-8455-4a2a-a8ef-a2f367b0d111";
const CASE_3_ID = "2c9a18f4-42e6-4a7b-8f1d-55a81c90c333";

async function oidcLogin(sub) {
  let url = `${BASE}/auth/login?sub=${encodeURIComponent(sub)}&returnTo=/cases`;
  let cookieHeader = "";
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      headers: cookieHeader ? { Cookie: cookieHeader } : {},
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const pair = sc.split(";")[0];
      if (pair.startsWith("pravo_session=")) {
        cookieHeader = pair;
      }
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      assert.ok(loc, `Expected redirect location at hop ${hop}`);
      url = loc.startsWith("http") ? loc : `${BASE}${loc}`;
      continue;
    }
    return { status: res.status, cookie: cookieHeader, finalUrl: url };
  }
  return { status: 302, cookie: cookieHeader, finalUrl: url };
}

async function main() {
  console.log(`=== E2E Security, SSOT & Observability Verification (${BASE}) ===`);

  // 1. Health probes
  const live = await fetch(`${BASE}/api/health/live`);
  assert.equal(live.status, 200);
  const liveJson = await live.json();
  assert.equal(liveJson.status, "ok");
  assert.ok(live.headers.get("x-request-id"), "X-Request-ID missing on /api/health/live");
  console.log("OK 1. /api/health/live -> 200 OK + X-Request-ID");

  const ready = await fetch(`${BASE}/api/health/ready`);
  assert.equal(ready.status, 200);
  const readyJson = await ready.json();
  assert.equal(readyJson.checks.database.status, "up");
  console.log(`OK 2. /api/health/ready -> 200 (${readyJson.status}, archive=${readyJson.checks.archive.provider}, mail=${readyJson.checks.mail.provider})`);

  // 2. Unauthenticated 401 & CSRF state mismatch 400
  const unauthMe = await fetch(`${BASE}/api/me`);
  assert.equal(unauthMe.status, 401);
  assert.ok((unauthMe.headers.get("content-type") || "").includes("application/problem+json"));

  const badCb = await fetch(`${BASE}/auth/callback?code=fake&state=invalid_state`);
  assert.equal(badCb.status, 400);
  console.log("OK 3. Unauthenticated /api/me -> 401 RFC9457; invalid OIDC state -> 400");

  // 3. OIDC + PKCE login as lawyer Anna Smirnova
  const anna = await oidcLogin("emp-smirnova");
  assert.ok(anna.cookie.startsWith("pravo_session="), "Session cookie not issued");
  const annaMe = await fetch(`${BASE}/api/me`, { headers: { Cookie: anna.cookie } });
  assert.equal(annaMe.status, 200);
  const annaProfile = await annaMe.json();
  assert.equal(annaProfile.sub, "emp-smirnova");
  assert.equal(annaProfile.role, "LAWYER");
  console.log("OK 4. OIDC + PKCE login (emp-smirnova) -> HttpOnly cookie -> /api/me 200");

  // 4. BOLA verification
  const annaCasesRes = await fetch(`${BASE}/api/v1/cases`, { headers: { Cookie: anna.cookie } });
  assert.equal(annaCasesRes.status, 200);
  const annaCases = await annaCasesRes.json();
  assert.ok(annaCases.some((c) => c.number === "CASE-001"), "CASE-001 must be visible to Anna");
  assert.ok(!annaCases.some((c) => c.number === "CASE-003"), "CASE-003 must be hidden from Anna (BOLA)");

  const bolaForeign = await fetch(`${BASE}/api/v1/cases/${CASE_3_ID}`, { headers: { Cookie: anna.cookie } });
  assert.equal(bolaForeign.status, 404, "Foreign case must return 404 (not leak existence)");
  const bolaMissing = await fetch(`${BASE}/api/v1/cases/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, { headers: { Cookie: anna.cookie } });
  assert.equal(bolaMissing.status, 404);
  console.log("OK 5. BOLA protection: foreign CASE-003 hidden from list & returns 404");

  // 5. Strict validation (400 / 415 / 422 BOPLA)
  const badUuid = await fetch(`${BASE}/api/v1/cases/not-a-uuid`, { headers: { Cookie: anna.cookie } });
  assert.equal(badUuid.status, 400);

  const badMedia = await fetch(`${BASE}/api/v1/cases/${CASE_1_ID}`, {
    method: "PATCH",
    headers: { Cookie: anna.cookie, "Content-Type": "text/plain" },
    body: "status=CLOSED",
  });
  assert.equal(badMedia.status, 415);

  const boplaExtra = await fetch(`${BASE}/api/v1/cases/${CASE_1_ID}`, {
    method: "PATCH",
    headers: { Cookie: anna.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "IN_PROGRESS", lawyerId: "hijack" }),
  });
  assert.equal(boplaExtra.status, 422);
  console.log("OK 6. Contract validation: invalid UUID->400, text/plain->415, extra field BOPLA->422");

  // 6. Idempotent material linking
  const link1 = await fetch(`${BASE}/api/v1/cases/${CASE_1_ID}/materials`, {
    method: "POST",
    headers: { Cookie: anna.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "document", externalId: "ARCH-2026-007" }),
  });
  assert.ok([200, 201].includes(link1.status), `Expected 200/201, got ${link1.status}`);
  const link2 = await fetch(`${BASE}/api/v1/cases/${CASE_1_ID}/materials`, {
    method: "POST",
    headers: { Cookie: anna.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "document", externalId: "ARCH-2026-007" }),
  });
  assert.equal(link2.status, 200);
  const link2Json = await link2.json();
  assert.equal(link2Json.duplicated, true);
  console.log("OK 7. Idempotent SSOT document link (ARCH-2026-007): repeated POST returns 200 duplicated=true");

  // 7. Assistant RBAC read-only verification
  const assistant = await oidcLogin("emp-morozova");
  const asstRead = await fetch(`${BASE}/api/v1/cases/${CASE_1_ID}`, { headers: { Cookie: assistant.cookie } });
  assert.equal(asstRead.status, 200);
  const asstPatch = await fetch(`${BASE}/api/v1/cases/${CASE_1_ID}`, {
    method: "PATCH",
    headers: { Cookie: assistant.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "CLOSED" }),
  });
  assert.equal(asstPatch.status, 403);
  const asstAdmin = await fetch(`${BASE}/api/v1/admin/overview`, { headers: { Cookie: assistant.cookie } });
  assert.equal(asstAdmin.status, 403);
  console.log("OK 8. Assistant RBAC: GET CASE-001 -> 200; PATCH -> 403; /admin -> 403");

  // 8. Offboarding & immediate session revocation
  const orlov = await oidcLogin("emp-orlov");
  const orlovBefore = await fetch(`${BASE}/api/me`, { headers: { Cookie: orlov.cookie } });
  assert.equal(orlovBefore.status, 200);

  const admin = await oidcLogin("emp-volkov");
  const overviewRes = await fetch(`${BASE}/api/v1/admin/overview`, { headers: { Cookie: admin.cookie } });
  assert.equal(overviewRes.status, 200);
  const overview = await overviewRes.json();
  const orlovRow = overview.users.find((u) => u.oidcSub === "emp-orlov");
  assert.ok(orlovRow);

  // Offboard Orlov
  const offboardRes = await fetch(`${BASE}/api/v1/admin/users/${orlovRow.id}`, {
    method: "PATCH",
    headers: { Cookie: admin.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(offboardRes.status, 200);
  const offboardJson = await offboardRes.json();
  assert.ok(offboardJson.revokedSessions >= 1, "Active session must be revoked on offboarding");

  // Orlov's EXISTING cookie must immediately fail with 401
  const orlovAfter = await fetch(`${BASE}/api/me`, { headers: { Cookie: orlov.cookie } });
  assert.equal(orlovAfter.status, 401);

  // New OIDC login for Orlov must also be rejected
  const orlovRelogin = await oidcLogin("emp-orlov");
  assert.ok(orlovRelogin.finalUrl.includes("account_disabled"), `Expected account_disabled redirect, got ${orlovRelogin.finalUrl}`);

  // Restore Orlov so demo remains clean
  const restoreRes = await fetch(`${BASE}/api/v1/admin/users/${orlovRow.id}`, {
    method: "PATCH",
    headers: { Cookie: admin.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ isActive: true }),
  });
  assert.equal(restoreRes.status, 200);
  console.log("OK 9. Offboarding: active session revoked immediately (401) & re-login denied, then restored");

  // 9. Degraded Mode + Prometheus metrics
  const degOn = await fetch(`${BASE}/api/v1/admin/outage`, {
    method: "POST",
    headers: { Cookie: admin.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "toggle", target: "mail_outage", enabled: true }),
  });
  assert.equal(degOn.status, 200);

  // Case overview and mail page still render HTTP 200 in degraded mode!
  const casePageDeg = await fetch(`${BASE}/cases/CASE-001/mail`, { headers: { Cookie: anna.cookie } });
  assert.equal(casePageDeg.status, 200);
  const degHtml = await casePageDeg.text();
  assert.ok(degHtml.includes("режим деградации"), "Degraded mode notice must be shown in UI");

  const metricsDeg = await (await fetch(`${BASE}/metrics`)).text();
  assert.ok(metricsDeg.includes('pravo_degraded_mode_active{source="mail",service="pravo-web"} 1') || metricsDeg.includes('pravo_degraded_mode_active{service="pravo-web",source="mail"} 1'), "Prometheus degraded gauge must be 1");

  // Restore mail
  await fetch(`${BASE}/api/v1/admin/outage`, {
    method: "POST",
    headers: { Cookie: admin.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "toggle", target: "mail_outage", enabled: false }),
  });
  console.log("OK 10. Graceful degradation: mail outage -> UI 200 with degraded banner + Prometheus gauge=1, then restored");

  // 10. Logout verification (401 -> 200 -> 401)
  const logoutRes = await fetch(`${BASE}/auth/logout`, {
    method: "POST",
    headers: { Cookie: anna.cookie, Accept: "application/json" },
  });
  assert.equal(logoutRes.status, 200);
  const annaAfterLogout = await fetch(`${BASE}/api/me`, { headers: { Cookie: anna.cookie } });
  assert.equal(annaAfterLogout.status, 401);
  console.log("OK 11. Logout: /api/me transitions 401 -> 200 -> 401");

  // 11. Optional live Docker observability services check
  if (process.env.CHECK_DOCKER_STACK === "true") {
    const promTargets = await (await fetch(`${PROM_URL}/api/v1/targets`)).json();
    const pravoTarget = promTargets.data.activeTargets.find((t) => t.labels.job === "pravo-web");
    assert.ok(pravoTarget && pravoTarget.health === "up", "Prometheus target pravo-web must be UP");

    const grafHealth = await (await fetch(`${GRAFANA_URL}/api/health`)).json();
    assert.equal(grafHealth.database, "ok");

    const mailpitMsgs = await (await fetch(`${MAILPIT_URL}/api/v1/messages`)).json();
    assert.ok((mailpitMsgs.total ?? 0) >= 6, `Expected seeded emails in Mailpit, found ${mailpitMsgs.total}`);
    console.log(`OK 12. Live Docker stack: Prometheus target UP, Grafana OK, Mailpit messages=${mailpitMsgs.total}`);
  }

  console.log("=== ALL E2E SECURITY & OBSERVABILITY CHECKS PASSED ===");
}

main().catch((err) => {
  console.error("E2E verification failed:", err);
  process.exitCode = 1;
});
