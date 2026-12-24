/* The arrival ritual: breathe, affirm, light a candle, wait for a partner, choose a name. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const steps = {
    welcome: $('step-welcome'),
    breathing: $('step-breathing'),
    affirmations: $('step-affirmations'),
    candle: $('step-candle'),
    waiting: $('step-waiting'),
    threshold: $('step-threshold')
  };
  const progressItems = [...$('progress').children];
  let current = steps.welcome;
  let socket = null;
  let enteringConversation = false;

  // ── Invitations ────────────────────────────────────────────
  // After a while with nobody, the person waiting can invite someone they know.
  // Whoever opens that link arrives through the same ritual, then meets them directly.
  const INVITE_OFFER_DELAY = 10000;
  const INVITE_KEY = 'eg.invite';
  const session = {
    get: (key) => { try { return sessionStorage.getItem(key); } catch { return null; } },
    set: (key, value) => { try { sessionStorage.setItem(key, value); } catch { /* private mode */ } },
    clear: (key) => { try { sessionStorage.removeItem(key); } catch { /* private mode */ } }
  };
  const linkParams = new URLSearchParams(window.location.search);
  if (linkParams.get('invite')) {
    session.set(INVITE_KEY, linkParams.get('invite'));
    // Keep the address clean, so a reload or "find someone new" later doesn't reuse it.
    history.replaceState(null, '', window.location.pathname);
  }
  let invitedBy = session.get(INVITE_KEY); // the code of the person who invited us, if any
  const waitingTextDefault = $('waiting-text').textContent;
  let inviteTimer = null;

  function setProgress(index) {
    progressItems.forEach((item, i) => {
      item.classList.toggle('is-done', i < index);
      item.classList.toggle('is-current', i === index);
      if (i === index) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    });
  }

  async function go(name) {
    const next = steps[name];
    if (!next || next === current) return;
    const previous = current;
    current = next;
    setProgress(Number(next.dataset.progress));
    await EG.swap(previous, next);
    const heading = next.querySelector('h1, h2');
    if (heading) heading.focus({ preventScroll: true });
  }

  // ── Socket ──────────────────────────────────────────────────
  function ensureSocket() {
    if (socket) return socket;
    socket = EG.connect();
    if (!socket) return null;

    socket.on('connect', async () => {
      // After a dropped connection, tell the server we're still here.
      const token = EG.token.get();
      if (!token) return;
      const res = await socket.request('resume', { token });
      if (res && res.ok) applyState(res.state);
      else if (res && res.ok === false && res.error !== 'timeout') EG.token.clear();
    });
    socket.on('paired', applyState);
    socket.on('partner_left_early', () => {
      EG.notice('The other person stepped away before you met. Waiting for someone new.');
      go('waiting');
    });
    socket.on('invite_opened', () => {
      if (current === steps.waiting) $('waiting-text').textContent = "They've opened your link and are arriving now. You'll meet here in a minute.";
    });
    socket.on('superseded', () => {
      EG.notice('This conversation continued in another tab.', { timeout: 0 });
    });
    return socket;
  }

  function applyState(state) {
    if (!state) return;
    if (state.token) EG.token.set(state.token);
    if (state.phase !== 'waiting') resetInvite();
    if (state.phase === 'waiting') {
      go('waiting');
      whileWaiting(state);
    } else if (state.phase === 'threshold') {
      if (state.name) {
        window.location.href = 'conversation';
      } else {
        renderIdentities(state.identityOptions || []);
        go('threshold');
      }
    } else if (state.phase === 'conversation') {
      window.location.href = 'conversation';
    }
  }

  function whileWaiting(state) {
    clearTimeout(inviteTimer);
    if (state.invite) { showInviteLink(state.invite); return; }
    if (!$('invite-share').hidden) return; // already showing a link
    inviteTimer = setTimeout(() => {
      if (current === steps.waiting) EG.show($('invite'));
    }, INVITE_OFFER_DELAY);
  }

  function resetInvite() {
    clearTimeout(inviteTimer);
    $('invite').hidden = true;
    $('invite-offer').hidden = false;
    $('invite-share').hidden = true;
    $('waiting-text').textContent = waitingTextDefault;
  }

  function inviteUrl(code) {
    return new URL(`ritual?invite=${encodeURIComponent(code)}`, window.location.href).href;
  }

  function showInviteLink(code) {
    const url = inviteUrl(code);
    $('invite-url').value = url;
    const text = `Would you meet me on Emergent Grounds? It's a quiet space for a real conversation. You take a minute to arrive, then we meet there: ${url}`;
    $('invite-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    $('waiting-text').textContent = 'Waiting for the person you invited.';
    EG.show($('invite'));
    if ($('invite-share').hidden) EG.swap($('invite-offer'), $('invite-share'));
  }

  $('btn-invite').addEventListener('click', async () => {
    const button = $('btn-invite');
    button.disabled = true;
    const res = await socket.request('create_invite');
    button.disabled = false;
    if (!res || !res.ok) {
      if (res && res.state) applyState(res.state);
      else EG.notice("We couldn't make a link just now. Please try again.", { kind: 'error' });
      return;
    }
    showInviteLink(res.code);
    $('btn-copy-invite').focus({ preventScroll: true });
  });

  $('btn-copy-invite').addEventListener('click', async () => {
    const button = $('btn-copy-invite');
    const input = $('invite-url');
    let copied = false;
    try {
      await navigator.clipboard.writeText(input.value);
      copied = true;
    } catch {
      input.select();
      try { copied = document.execCommand('copy'); } catch { copied = false; }
    }
    if (!copied) { input.select(); EG.notice('Select the link and copy it.'); return; }
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy link'; }, 2000);
  });
  $('invite-url').addEventListener('focus', (event) => event.target.select());

  $('btn-cancel-invite').addEventListener('click', async () => {
    const res = await socket.request('cancel_invite');
    if (!res || !res.ok) { EG.notice('That didn\'t go through. Please try again.', { kind: 'error' }); return; }
    $('waiting-text').textContent = waitingTextDefault;
    await EG.swap($('invite-share'), $('invite-offer'));
    applyState(res.state);
  });

  // ── Step 1 → 2: breathe ─────────────────────────────────────
  $('btn-begin').addEventListener('click', () => {
    go('breathing');
    const breath = $('breath');
    const label = $('breath-label');
    breath.classList.add('is-breathing');
    let inhale = true;
    const cycle = setInterval(() => {
      if (current !== steps.breathing) { clearInterval(cycle); return; }
      inhale = !inhale;
      label.style.opacity = '0';
      setTimeout(() => { label.textContent = inhale ? 'In' : 'Out'; label.style.opacity = '1'; }, 300);
    }, 4000);
    const ready = EG.reducedMotion.matches ? 1500 : 8000;
    setTimeout(() => {
      $('btn-after-breathing').disabled = false;
      $('breath-hint').textContent = 'Continue when you feel ready.';
    }, ready);
    // Open the connection early, so pairing is instant later.
    ensureSocket();
  });

  $('btn-after-breathing').addEventListener('click', () => {
    $('breath').classList.remove('is-breathing');
    go('affirmations');
  });

  // ── Step 3: affirm ─────────────────────────────────────────
  const affirmations = [...document.querySelectorAll('.affirmation')];
  affirmations.forEach((box) => box.addEventListener('change', () => {
    $('btn-affirm').disabled = !affirmations.every((b) => b.checked);
  }));
  $('btn-affirm').addEventListener('click', () => go('candle'));

  // ── Step 4: light the candle ───────────────────────────────
  EG.candle($('candle'));
  $('candle').addEventListener('click', () => {
    const candle = $('candle');
    if (candle.classList.contains('is-lit')) return;
    candle.classList.add('is-lit');
    candle.setAttribute('aria-pressed', 'true');
    candle.setAttribute('aria-label', 'The candle is lit');
    setTimeout(() => {
      const next = $('btn-after-candle');
      EG.show(next).then(() => next.focus({ preventScroll: true }));
    }, EG.reducedMotion.matches ? 0 : 1200);
  });

  $('btn-after-candle').addEventListener('click', async () => {
    const button = $('btn-after-candle');
    button.disabled = true;
    const s = ensureSocket();
    if (!s) { button.disabled = false; return; }
    go('waiting');
    const res = await s.request('ritual_complete', { token: EG.token.get(), invite: invitedBy || undefined });
    button.disabled = false;
    if (!res || !res.ok) {
      EG.notice("We couldn't reach the conversation space. Check your connection and try again.", { kind: 'error' });
      go('candle');
      return;
    }
    if (invitedBy) {
      session.clear(INVITE_KEY);
      invitedBy = null;
      if (res.inviteEnded) EG.notice('The person who invited you has already left. You can meet someone new here instead.', { timeout: 10000 });
    }
    applyState(res.state);
  });

  // ── Step 6: the threshold ──────────────────────────────────
  const form = $('threshold-form');
  function renderIdentities(options) {
    const container = $('identity-options');
    container.replaceChildren();
    options.forEach((option, index) => {
      const label = document.createElement('label');
      label.className = 'choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'identity';
      input.value = String(index);
      input.required = true;
      const avatar = document.createElement('span');
      avatar.className = 'choice-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.appendChild(EG.avatar(option.avatar, { size: 36 }));
      const name = document.createElement('span');
      name.className = 'choice-name';
      name.textContent = option.name;
      label.append(input, avatar, name);
      container.appendChild(label);
    });
    updateEnter();
  }
  function updateEnter() {
    $('btn-enter').disabled = !(form.identity && form.querySelector('input[name="identity"]:checked') && form.querySelector('input[name="experience"]:checked'));
  }
  form.addEventListener('change', updateEnter);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const identity = form.querySelector('input[name="identity"]:checked');
    const experience = form.querySelector('input[name="experience"]:checked');
    if (!identity || !experience) return;
    const button = $('btn-enter');
    button.disabled = true;
    const res = await socket.request('choose_identity', { index: Number(identity.value), experienceLevel: experience.value });
    if (!res || !res.ok) {
      button.disabled = false;
      EG.notice('That didn\'t go through. Please try again.', { kind: 'error' });
      return;
    }
    enteringConversation = true;
    document.body.style.transition = `opacity var(--dur-base) var(--ease-leave)`;
    document.body.style.opacity = '0';
    setTimeout(() => { window.location.href = 'conversation'; }, EG.reducedMotion.matches ? 0 : 500);
  });

  // ── Leaving ────────────────────────────────────────────────
  $('leave-link').addEventListener('click', (event) => {
    if (!socket || !EG.token.get() || enteringConversation) return;
    event.preventDefault();
    socket.request('leave', {}, 2000).finally(() => {
      EG.token.clear();
      window.location.href = './';
    });
  });

  // Returning to this page with a live session (reload, back button, "find someone new").
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) document.body.style.opacity = '1';
  });
  document.addEventListener('DOMContentLoaded', () => {
    if (EG.token.get()) ensureSocket();
    if (invitedBy && !EG.token.get()) {
      $('welcome-text').textContent = "Someone you know has invited you. Before you meet them, let's take a minute to arrive.";
      const s = ensureSocket();
      if (s) s.request('check_invite', { code: invitedBy }).then((res) => {
        if (res && res.ok && !res.valid) {
          session.clear(INVITE_KEY);
          invitedBy = null;
          $('welcome-text').textContent = "The person who invited you has already left. You can still arrive, and meet someone new.";
        }
      });
    }
  });
})();
