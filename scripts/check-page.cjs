const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

function extractCookie(setCookies, name) {
  for (const header of setCookies) {
    const [pair] = header.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0 && pair.slice(0, idx).trim() === name) {
      return `${name}=${pair.slice(idx + 1).trim()}`;
    }
  }
  return '';
}

async function oidcLogin(base, sub) {
  let url = new URL(`/auth/login?sub=${encodeURIComponent(sub)}&returnTo=/cases`, base).toString();
  let cookie = '';
  for (let step = 0; step < 5; step++) {
    const res = await fetch(url, {
      redirect: 'manual',
      headers: cookie ? { Cookie: cookie } : undefined,
    });
    const sessionCookie = extractCookie(res.headers.getSetCookie(), 'pravo_session');
    if (sessionCookie) cookie = sessionCookie;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      assert.ok(loc, 'Redirect must include Location header');
      url = new URL(loc, base).toString();
      continue;
    }
    break;
  }
  assert.ok(cookie, `OIDC login must establish pravo_session cookie for ${sub}`);
  return cookie;
}

async function main() {
  const base = process.env.BASE_URL || 'http://localhost:3000';

  // 1. Root redirects to /cases; unauthenticated /cases redirects to /login
  const root = await fetch(base, { redirect: 'manual' });
  assert.ok([307, 308].includes(root.status));
  assert.equal(root.headers.get('location'), '/cases');

  const unauthCases = await fetch(new URL('/cases', base), { redirect: 'manual' });
  assert.ok([307, 308].includes(unauthCases.status));
  assert.ok((unauthCases.headers.get('location') || '').startsWith('/login'));
  console.log('OK auth guard: unauthenticated /cases redirects to /login');

  // 2. Public /login screen
  const loginPage = await fetch(new URL('/login', base));
  assert.equal(loginPage.status, 200);
  const loginDom = new JSDOM(await loginPage.text());
  assert.equal(loginDom.window.document.querySelectorAll('h1').length, 1, '/login');
  assert.ok(loginDom.window.document.body.textContent.includes('Корпоративный вход (SSO)'));
  loginDom.window.close();
  console.log('OK /login: HTTP 200 and SSO options rendered');

  // 3. Authenticated lawyer routes via OIDC+PKCE
  const lawyerCookie = await oidcLogin(base, 'emp-smirnova');
  const routes = ['/cases', '/cases/CASE-001', '/cases/CASE-001/documents', '/cases/CASE-001/mail'];

  for (const route of routes) {
    const response = await fetch(new URL(route, base), { headers: { Cookie: lawyerCookie } });
    assert.equal(response.status, 200, route);
    const dom = new JSDOM(await response.text());
    const document = dom.window.document;

    assert.equal(document.querySelectorAll('h1').length, 1, route);
    assert.equal(document.querySelectorAll('a[href="#case-timeline"]').length, 0);

    const sidebar = document.querySelector('nav[aria-label="Главная навигация"]');
    assert.ok(sidebar, `Sidebar nav missing on ${route}`);
    assert.deepEqual(
      [...sidebar.querySelectorAll('a')].map((link) => link.getAttribute('href')),
      ['/cases'],
    );

    const stylesheets = [...document.querySelectorAll('link[rel="stylesheet"]')];
    assert.ok(stylesheets.length, `Stylesheets missing on ${route}`);
    let css = '';
    for (const link of stylesheets) {
      const sheet = await fetch(new URL(link.getAttribute('href'), base));
      assert.equal(sheet.status, 200);
      css += await sheet.text();
    }
    assert.ok(css.includes('@media'), `Responsive @media rules missing on ${route}`);

    if (route === '/cases/CASE-001') {
      assert.deepEqual(
        [...document.querySelectorAll('#case-timeline li time')].map((time) => time.dateTime),
        ['2026-11-02', '2026-11-12', '2026-11-19'],
      );
      assert.equal(document.querySelectorAll('[aria-label="Разделы дела"] [aria-current="page"]').length, 1);
    }
    if (route.endsWith('/documents')) {
      assert.ok(document.querySelectorAll('details').length >= 6, 'Expected at least 6 documents');
      assert.ok(document.body.textContent.includes('SSOT'));
    }
    if (route.endsWith('/mail')) {
      assert.ok(document.querySelectorAll('details').length >= 3, 'Expected at least 3 emails');
      assert.ok(document.body.textContent.includes('Почта'));
    }

    dom.window.close();
    console.log(`OK ${route}: HTTP 200, OIDC session, navigation and CSS Modules`);
  }

  // 4. Missing case returns not-found page with noindex
  const missing = await fetch(new URL('/cases/CASE-404', base), { headers: { Cookie: lawyerCookie } });
  assert.ok([200, 404].includes(missing.status));
  const missingDom = new JSDOM(await missing.text());
  assert.ok(missingDom.window.document.body.textContent.includes('Дело не найдено'));
  assert.ok(
    [...missingDom.window.document.querySelectorAll('meta[name="robots"]')].some((meta) =>
      meta.content.includes('noindex'),
    ),
  );
  assert.equal(missingDom.window.document.querySelectorAll('details').length, 0);
  missingDom.window.close();
  console.log('OK missing case: not-found page, noindex, no case data');

  // 5. Admin console route with ADMIN role
  const adminCookie = await oidcLogin(base, 'emp-volkov');
  const adminRes = await fetch(new URL('/admin', base), { headers: { Cookie: adminCookie } });
  assert.equal(adminRes.status, 200);
  const adminDom = new JSDOM(await adminRes.text());
  assert.equal(adminDom.window.document.querySelectorAll('h1').length, 1, '/admin');
  const adminNav = adminDom.window.document.querySelector('nav[aria-label="Главная навигация"]');
  assert.deepEqual(
    [...adminNav.querySelectorAll('a')].map((link) => link.getAttribute('href')),
    ['/cases', '/admin'],
  );
  adminDom.window.close();
  console.log('OK /admin: HTTP 200, admin navigation and console rendered');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
