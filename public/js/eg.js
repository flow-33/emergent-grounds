/*
 * eg.js: small helpers shared by every page.
 * - EG.connect(): a Socket.io connection that works under any base path
 * - EG.token: the participant's secret, kept per browser tab
 * - EG.show / EG.hide / EG.swap: animated visibility, so nothing pops in or out
 * - EG.notice / EG.confirm: in-page messages instead of browser alerts
 * - header, mobile menu and scroll reveals
 * - the Day / Night toggle (Briidges: follows the system until the person chooses)
 */
(function () {
  'use strict';

  document.documentElement.classList.remove('no-js');

  const BASE = new URL('.', window.location.href).pathname; // e.g. /emergent-grounds/
  const TOKEN_KEY = 'eg.token';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function durationOf(el) {
    if (reducedMotion.matches) return 0;
    const style = getComputedStyle(el);
    const toMs = (v) => (v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000) || 0;
    const durations = style.transitionDuration.split(',').map(toMs);
    const delays = style.transitionDelay.split(',').map(toMs);
    return Math.max(0, ...durations.map((d, i) => d + (delays[i] || 0)));
  }

  function afterTransition(el, done) {
    const ms = durationOf(el);
    if (!ms) { done(); return; }
    let finished = false;
    const finish = () => { if (finished) return; finished = true; el.removeEventListener('transitionend', onEnd); done(); };
    const onEnd = (event) => { if (event.target === el) finish(); };
    el.addEventListener('transitionend', onEnd);
    setTimeout(finish, ms + 80);
  }

  function show(el) {
    if (!el || (!el.hidden && !el.classList.contains('is-leaving'))) return Promise.resolve();
    el.classList.add('fx');
    el.classList.remove('is-leaving');
    el.classList.add('is-entering');
    el.hidden = false;
    void el.offsetWidth; // let the browser see the start state
    el.classList.remove('is-entering');
    return new Promise((resolve) => afterTransition(el, resolve));
  }

  function hide(el) {
    if (!el || el.hidden) return Promise.resolve();
    el.classList.add('fx', 'is-leaving');
    return new Promise((resolve) => afterTransition(el, () => {
      if (el.classList.contains('is-leaving')) {
        el.hidden = true;
        el.classList.remove('is-leaving');
      }
      resolve();
    }));
  }

  async function swap(from, to) {
    await hide(from);
    await show(to);
  }

  // ── Notices ────────────────────────────────────────────────
  let noticeRoot = null;
  function notice(text, { kind = 'info', timeout = 6000 } = {}) {
    if (!noticeRoot) {
      noticeRoot = document.createElement('div');
      noticeRoot.className = 'notices';
      noticeRoot.setAttribute('role', 'status');
      noticeRoot.setAttribute('aria-live', 'polite');
      document.body.appendChild(noticeRoot);
    }
    const item = document.createElement('div');
    item.className = `notice${kind === 'error' ? ' is-error' : ''}`;
    item.textContent = text;
    item.hidden = true;
    noticeRoot.appendChild(item);
    show(item);
    if (timeout) setTimeout(() => hide(item).then(() => item.remove()), timeout);
    return item;
  }

  // A confirm dialog built on <dialog>, resolving true or false.
  function confirmDialog({ title, body, confirmLabel = 'Continue', cancelLabel = 'Cancel' }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'dialog';
      dialog.innerHTML = '<h2></h2><p></p><div class="actions"><button type="button" class="button" value="cancel"></button><button type="button" class="button button-primary" value="ok"></button></div>';
      dialog.querySelector('h2').textContent = title;
      dialog.querySelector('p').textContent = body;
      const [cancel, ok] = dialog.querySelectorAll('button');
      cancel.textContent = cancelLabel;
      ok.textContent = confirmLabel;
      const close = (result) => {
        dialog.close();
        afterTransition(dialog, () => dialog.remove());
        resolve(result);
      };
      cancel.addEventListener('click', () => close(false));
      ok.addEventListener('click', () => close(true));
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(false); });
      document.body.appendChild(dialog);
      dialog.showModal();
      cancel.focus();
    });
  }

  // ── Socket ─────────────────────────────────────────────────
  function connect() {
    if (typeof window.io !== 'function') {
      notice('The conversation service could not load. Please refresh the page.', { kind: 'error', timeout: 0 });
      return null;
    }
    // HTTP long-polling only: apps.briidges.world reaches this server through a Vercel rewrite,
    // which does not pass WebSocket upgrades through, so every upgrade attempt there fails and
    // logs an error. Polling is fine for a conversation between two people on one instance.
    const socket = window.io({ path: `${BASE}socket.io`, transports: ['polling'], upgrade: false });
    socket.request = (event, data = {}, timeoutMs = 15000) => new Promise((resolve) => {
      socket.timeout(timeoutMs).emit(event, data, (err, response) => {
        resolve(err ? { ok: false, error: 'timeout' } : response);
      });
    });
    return socket;
  }

  const token = {
    get: () => { try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; } },
    set: (value) => { try { sessionStorage.setItem(TOKEN_KEY, value); } catch { /* private mode */ } },
    clear: () => { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } }
  };

  // ── Page chrome ────────────────────────────────────────────
  function initHeader() {
    const header = document.querySelector('.site-header');
    if (header) {
      const update = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
      update();
      window.addEventListener('scroll', update, { passive: true });
    }

    const button = document.querySelector('.menu-button');
    const nav = document.getElementById(button && button.getAttribute('aria-controls'));
    if (button && nav) {
      const setOpen = (open) => {
        button.setAttribute('aria-expanded', String(open));
        button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        nav.classList.toggle('is-open', open);
        document.body.classList.toggle('menu-open', open);
        if (header) header.classList.toggle('is-solid', open);
      };
      button.addEventListener('click', () => setOpen(button.getAttribute('aria-expanded') !== 'true'));
      nav.addEventListener('click', (event) => { if (event.target.closest('a')) setOpen(false); });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && button.getAttribute('aria-expanded') === 'true') { setOpen(false); button.focus(); }
      });
      window.matchMedia('(min-width: 768px)').addEventListener('change', (event) => { if (event.matches) setOpen(false); });
    }
  }

  // ── Day and Night ──────────────────────────────────────────
  const root = document.documentElement;
  const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');
  function isNight() {
    const t = root.dataset.theme;
    if (t) return t === 'night' || t === 'dark';
    return darkScheme.matches;
  }
  function initTheme() {
    const buttons = document.querySelectorAll('[data-theme-toggle]');
    const meta = document.querySelector('meta[name="theme-color"]');
    const sync = () => {
      const night = isNight();
      buttons.forEach((button) => {
        const label = button.querySelector('.toggle-label') || button;
        const next = night ? 'day' : 'night';
        if (!label.textContent.trim()) label.textContent = next;
        else if (label.textContent !== next) {
          // the label blurs out and back in, rather than jumping
          label.classList.add('swap-text', 'out');
          setTimeout(() => { label.textContent = next; label.classList.remove('out'); }, reducedMotion.matches ? 0 : 200);
        }
        button.setAttribute('aria-pressed', String(night));
        button.setAttribute('aria-label', night ? 'Switch to Day' : 'Switch to Night');
      });
      if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--paper').trim() || meta.content);
      document.dispatchEvent(new CustomEvent('eg:theme', { detail: { night } }));
    };
    buttons.forEach((button) => button.addEventListener('click', () => {
      const next = isNight() ? 'day' : 'night';
      const apply = () => {
        root.dataset.theme = next;
        try { localStorage.setItem('briidges-theme', next); } catch { /* private mode */ }
        sync();
      };
      if (!document.startViewTransition || reducedMotion.matches) { apply(); return; }
      // Night spreads out from where you pressed, as on the Briidges design system page
      const r = button.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const vw = Math.max(innerWidth, root.clientWidth), vh = Math.max(innerHeight, root.clientHeight);
      const far = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)) + 24;
      root.classList.add('vt-spread');
      const vt = document.startViewTransition(apply);
      vt.ready.then(() => {
        root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
          { duration: 1800, easing: 'cubic-bezier(0.45, 0.05, 0.35, 1)', fill: 'forwards', pseudoElement: '::view-transition-new(root)' });
      }).catch(() => {});
      const done = () => root.classList.remove('vt-spread');
      vt.finished.then(done, done);
    }));
    darkScheme.addEventListener('change', sync);
    sync();
  }

  function initReveals() {
    const items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window) || reducedMotion.matches) {
      items.forEach((el) => el.classList.add('is-revealed'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach((el) => observer.observe(el));
  }

  document.addEventListener('DOMContentLoaded', () => {
    initHeader();
    initTheme();
    initReveals();
  });

  window.EG = Object.assign(window.EG || {}, { BASE, connect, token, show, hide, swap, notice, confirm: confirmDialog, reducedMotion });
})();
