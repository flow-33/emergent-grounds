#!/usr/bin/env node
/*
 * Inviting someone you know: after 10 seconds with nobody, the person waiting is offered a link.
 * Whoever opens it arrives through the ritual and meets them, not a stranger. Strangers who arrive
 * meanwhile aren't paired with the person holding the link. A link whose sender left falls back
 * to meeting a stranger.
 *
 *   PORT=3000 node server.js
 *   node test/e2e-invite.js http://localhost:3000/emergent-grounds/ /tmp/shots
 *
 * Works against a deployed URL too. Needs Playwright, like e2e-two-person.js.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = (process.argv[2] || 'http://localhost:3000/emergent-grounds/').replace(/\/?$/, '/');
const OUT = process.argv[3] || '/tmp/shots';
const SCHEME = process.env.THEME === 'night' ? 'dark' : 'light';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const problems = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function person(browser, label, width) {
  const context = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    deviceScaleFactor: 1,
    colorScheme: SCHEME,
    isMobile: width < 600,
    hasTouch: width < 600
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin }).catch(() => {});
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(`${label} console: ${msg.text()}`); });
  page.on('pageerror', (err) => problems.push(`${label} page error: ${err.message}`));
  page.on('response', (res) => { if (res.status() >= 400) problems.push(`${label} ${res.status()} ${res.url()}`); });
  page.label = label;
  page.width = width;
  return page;
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}-${page.width}.png`), fullPage: true });
const visible = (page, selector, timeout) => page.waitForSelector(`${selector}:not([hidden])`, { timeout }).then(() => true, () => false);
const textMatches = (page, id, pattern, timeout = 8000) => page.waitForFunction(
  ([elementId, source]) => new RegExp(source).test(document.getElementById(elementId).textContent),
  [id, pattern.source], { timeout }).then(() => true, () => false);

async function ritual(page, url = `${BASE}ritual`) {
  if (url) await page.goto(url);
  await page.click('#btn-begin');
  await page.waitForSelector('#btn-after-breathing:not([disabled])', { timeout: 15000 });
  await page.click('#btn-after-breathing');
  await page.waitForSelector('#step-affirmations:not([hidden])');
  for (const box of await page.$$('.check')) await box.click();
  await page.click('#btn-affirm');
  await page.waitForSelector('#step-candle:not([hidden])');
  await page.click('#candle');
  await page.waitForSelector('#btn-after-candle:not([hidden])');
  await page.click('#btn-after-candle');
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  try {
    const a = await person(browser, 'a', 390);
    await ritual(a);
    await a.waitForSelector('#step-waiting:not([hidden])');
    const early = await visible(a, '#invite', 6000);
    check('the invitation is not offered straight away', !early);
    const offered = await visible(a, '#invite', 8000);
    check('after about 10 seconds alone, an invitation is offered', offered);
    await a.waitForTimeout(800);
    await shot(a, 'invite-offer');

    await a.click('#btn-invite');
    await a.waitForSelector('#invite-share:not([hidden])');
    const link = await a.inputValue('#invite-url');
    check('a link is made', /ritual\?invite=[0-9a-f]{16}$/.test(link), link);
    check('the link points at this address', link.startsWith(BASE));
    await a.click('#btn-copy-invite');
    const copied = await a.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    check('Copy link puts the link on the clipboard', copied === link);
    const wa = await a.getAttribute('#invite-whatsapp', 'href');
    check('the WhatsApp link carries the invite', wa.startsWith('https://wa.me/?text=') && decodeURIComponent(wa).includes(link));
    await a.waitForTimeout(600);
    await shot(a, 'invite-link');

    // A stranger arrives while A holds a link: they must not be paired with A.
    const s = await person(browser, 'stranger', 1440);
    await ritual(s);
    await s.waitForSelector('#step-waiting:not([hidden])');
    const stolen = await visible(s, '#step-threshold', 4000);
    check('a stranger is not paired with someone holding a link', !stolen);

    // The friend opens the link, on a desktop.
    const b = await person(browser, 'friend', 1440);
    await b.goto(link);
    const welcome = await b.textContent('#welcome-text');
    check('the friend is told someone they know invited them', /invited you/.test(welcome), welcome.trim());
    check('the invite code is kept out of the address bar', !/invite=/.test(b.url()));
    check('the sender sees that the link was opened', await textMatches(a, 'waiting-text', /opened your link/));
    await shot(b, 'invite-welcome');
    await shot(a, 'invite-opened');
    await ritual(b, null);
    const [aMet, bMet] = await Promise.all([visible(a, '#step-threshold', 15000), visible(b, '#step-threshold', 15000)]);
    check('the friend meets the person who invited them', aMet && bMet);
    check('the stranger is still waiting for someone else', await s.isVisible('#step-waiting'));

    // Both enter and talk
    for (const p of [a, b]) {
      await p.click('#identity-options .choice');
      await p.click('label.choice:has(input[value="beginner"])');
      await p.click('#btn-enter');
    }
    await Promise.all([a, b].map((p) => p.waitForSelector('#loading.is-done', { timeout: 20000 })));
    await a.fill('#message-input', 'You made it, hello.');
    await a.click('#send');
    const talked = await b.waitForFunction(() => [...document.querySelectorAll('.message-text')].some((m) => m.textContent.includes('You made it')), null, { timeout: 15000 }).then(() => true, () => false);
    check('the two of them can talk', talked);

    // A used link, or one whose sender left, falls back to meeting a stranger.
    const d = await person(browser, 'late', 390);
    await d.goto(link);
    check('an old link says the sender has gone', await textMatches(d, 'welcome-text', /already left/));
    await shot(d, 'invite-ended');
    await ritual(d, null);
    const [dMet, sMet] = await Promise.all([visible(d, '#step-threshold', 15000), visible(s, '#step-threshold', 15000)]);
    check('and they meet the stranger who was waiting instead', dMet && sMet);

    // "Wait for a stranger instead" puts you back in the pool.
    const e = await person(browser, 'e', 1440);
    await ritual(e);
    await visible(e, '#invite', 14000);
    await e.click('#btn-invite');
    await e.waitForSelector('#invite-share:not([hidden])');
    await e.click('#btn-cancel-invite');
    await e.waitForSelector('#invite-offer:not([hidden])');
    const f = await person(browser, 'f', 390);
    await ritual(f);
    const [eMet, fMet] = await Promise.all([visible(e, '#step-threshold', 15000), visible(f, '#step-threshold', 15000)]);
    check('after "Wait for a stranger instead", a stranger can meet them again', eMet && fMet);
  } catch (error) {
    check('run finished without an error', false, error.message.split('\n')[0]);
  } finally {
    await browser.close();
  }

  const real = problems.filter((p) => !/favicon/.test(p));
  check('no failed requests or console errors', real.length === 0, real.slice(0, 5).join(' | '));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed. Screenshots in ${OUT}`);
  process.exit(failed ? 1 : 0);
})();
