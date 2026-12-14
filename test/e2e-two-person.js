#!/usr/bin/env node
/*
 * Two people, end to end: the ritual, pairing, talking, a reload, a tone warning, a cooldown,
 * leaving, and a third person meeting the one who stayed. One person is on a phone (390 px),
 * the other on a desktop (1440 px). Screenshots of every page go to the output folder.
 *
 *   PORT=3000 node server.js
 *   node test/e2e-two-person.js http://localhost:3000/emergent-grounds/ /tmp/shots
 *
 * Works against a deployed URL too, e.g. https://apps.briidges.world/emergent-grounds/.
 * Needs Playwright (npm i -g playwright, or npx playwright install chromium).
 * Options: THEME=night to run in Night, CHROME=/path/to/chrome to use a given browser.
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
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(`${label} console: ${msg.text()}`); });
  page.on('pageerror', (err) => problems.push(`${label} page error: ${err.message}`));
  page.on('response', (res) => { if (res.status() >= 400) problems.push(`${label} ${res.status()} ${res.url()}`); });
  page.label = label;
  page.width = width;
  return page;
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}-${page.width}.png`), fullPage: false });

async function ritual(page) {
  await page.goto(`${BASE}ritual`);
  await page.click('#btn-begin');
  await page.waitForSelector('#btn-after-breathing:not([disabled])', { timeout: 15000 });
  await shot(page, `ritual-breath-${page.label}`);
  await page.click('#btn-after-breathing');
  await page.waitForSelector('#step-affirmations:not([hidden])');
  for (const box of await page.$$('.check')) await box.click();
  await page.click('#btn-affirm');
  await page.waitForSelector('#step-candle:not([hidden])');
  await page.click('#candle');
  await page.waitForSelector('#btn-after-candle:not([hidden])');
  await page.waitForTimeout(2200);
  await shot(page, `ritual-candle-${page.label}`);
  await page.click('#btn-after-candle');
}

async function threshold(page) {
  await page.waitForSelector('#step-threshold:not([hidden])', { timeout: 20000 });
  await page.waitForSelector('#identity-options .choice');
  await page.click('#identity-options .choice');
  await page.click('label.choice:has(input[value="beginner"])');
  await page.waitForTimeout(900);
  await shot(page, `ritual-threshold-${page.label}`);
  await page.click('#btn-enter');
  await page.waitForURL(/conversation/);
  await page.waitForSelector('#loading.is-done', { timeout: 20000 });
}

async function say(from, to, text) {
  const t0 = Date.now();
  await from.fill('#message-input', text);
  await from.click('#send');
  await to.waitForFunction((t) => [...document.querySelectorAll('.message-text')].some((m) => m.textContent.includes(t)), text, { timeout: 15000 });
  return Date.now() - t0;
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  try {
    // Every page, both widths
    for (const width of [390, 1440]) {
      const p = await person(browser, 'look', width);
      for (const [name, url] of [['home', ''], ['manifesto', 'manifesto']]) {
        await p.goto(BASE + url);
        await p.waitForTimeout(1800);
        await shot(p, name);
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        check(`${name} at ${width}: no sideways scroll`, overflow <= 0, overflow > 0 ? `${overflow}px` : '');
      }
      await p.context().close();
    }

    const a = await person(browser, 'a', 390);
    const b = await person(browser, 'b', 1440);

    // Both arrive
    await Promise.all([ritual(a), ritual(b)]);
    await Promise.all([threshold(a), threshold(b)]);
    check('two people pair and enter the conversation', true);

    // Talking, both ways
    const ab = await say(a, b, 'Hello from the phone, glad to meet you.');
    check('a message reaches the other person', ab < 5000, `${ab} ms`);
    const ba = await say(b, a, 'Hello from the desk. Glad to be here too.');
    check('a reply comes back', ba < 5000, `${ba} ms`);
    await a.waitForTimeout(2500);
    await shot(a, 'conversation-a');
    await shot(b, 'conversation-b');

    // A reload keeps you in the conversation, with the history
    await a.reload();
    await a.waitForSelector('#loading.is-done', { timeout: 20000 });
    const kept = await a.evaluate(() => [...document.querySelectorAll('.message-text')].some((m) => m.textContent.includes('Hello from the desk')));
    check('a reload keeps the conversation and its history', kept && /conversation/.test(a.url()));
    const after = await say(a, b, 'Still here after a reload.');
    check('messages still flow after a reload', after < 5000, `${after} ms`);

    // Tone warning while writing
    await b.fill('#message-input', 'Shut up, you are a stupid idiot');
    const warned = await b.waitForSelector('#tone:not([hidden])', { timeout: 8000 }).then(() => true, () => false);
    check('a harsh draft gets a gentle tone warning', warned);
    await shot(b, 'conversation-tone');

    // Sending it anyway starts a cooldown
    await b.click('#send');
    // the gentle check asks once more before a harsh message goes: send it anyway
    const ask = await b.waitForSelector('dialog[open]', { timeout: 10000 }).catch(() => null);
    check('sending asks once more first', Boolean(ask));
    if (ask) {
      await shot(b, 'conversation-send-anyway');
      await b.click('dialog[open] button:has-text("Send anyway")');
    }
    const cooled = await b.waitForSelector('#cooldown:not([hidden])', { timeout: 15000 }).then(() => true, () => false);
    check('sending it anyway starts a cooldown', cooled);
    await b.waitForTimeout(800);
    await shot(b, 'conversation-cooldown');

    // Leaving: A leaves, B is told
    await a.click('#btn-leave');
    const confirm = await a.waitForSelector('dialog[open] .button-primary, dialog[open] button', { timeout: 5000 }).catch(() => null);
    if (confirm) {
      await shot(a, 'conversation-leave-dialog');
      const buttons = await a.$$('dialog[open] button');
      for (const button of buttons) {
        if (/leave/i.test(await button.textContent())) { await button.click(); break; }
      }
    }
    const told = await b.waitForSelector('#ended:not([hidden])', { timeout: 15000 }).then(() => true, () => false);
    check('when one person leaves, the other is told', told);
    await b.waitForTimeout(1200);
    await shot(b, 'conversation-ended');

    // A third person meets the one who stayed
    const c = await person(browser, 'c', 390);
    await b.click('#btn-new');
    await ritual(c);
    const bBack = b.waitForSelector('#step-threshold:not([hidden])', { timeout: 30000 }).then(() => true, () => false);
    const cMet = c.waitForSelector('#step-threshold:not([hidden])', { timeout: 30000 }).then(() => true, () => false);
    const [bOk, cOk] = await Promise.all([bBack, cMet]);
    check('a third person meets the one who stayed', bOk && cOk);
    if (bOk && cOk) {
      await Promise.all([threshold(b), threshold(c)]);
      const cb = await say(c, b, 'Hello, new friend.');
      check('the new pair can talk', cb < 5000, `${cb} ms`);
    }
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
