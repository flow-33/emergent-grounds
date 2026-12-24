/* The conversation between two people, with the facilitator's reflections. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const messagesEl = $('messages');
  const input = $('message-input');
  const sendButton = $('send');
  const composer = $('composer');

  const state = {
    pid: null,
    name: null,
    avatar: null,
    experienceLevel: 'experienced',
    partner: null,
    rendered: new Set(),
    sending: false,
    cooldownUntil: 0,
    health: 0.5,
    participantMessages: 0,
    startersShown: false,
    ended: false,
    lastTone: { text: '', harmful: false, message: '' }
  };

  // The garden behind the conversation grows and wanes with what is said (js/garden.js).
  if (window.EGGarden) EGGarden.mount($('garden'));

  const socket = EG.connect();
  if (!socket) return;

  if (!EG.token.get()) {
    window.location.replace('ritual');
    return;
  }

  // ── Joining (and re-joining after a dropped connection) ──────
  socket.on('connect', join);

  async function join() {
    const resumed = await socket.request('resume', { token: EG.token.get() });
    if (!resumed || !resumed.ok) {
      if (resumed && resumed.error === 'timeout') return; // socket.io will reconnect and try again
      EG.token.clear();
      window.location.replace('ritual');
      return;
    }
    const res = await socket.request('join_conversation');
    if (!res || !res.ok) {
      window.location.replace('ritual');
      return;
    }
    applyState(res.state);
    (res.history || []).forEach((message) => render(message, { fromHistory: true }));
    if (window.EGGarden) EGGarden.settle();
    if (res.starters) showStarters(res.starters);
    if (res.partnerLeft) showEnded();
    $('loading').classList.add('is-done');
    scrollToEnd(false);
    if (!window.matchMedia('(hover: none)').matches) input.focus({ preventScroll: true });
  }

  function applyState(s) {
    state.pid = s.pid;
    state.name = s.name;
    state.avatar = s.avatar;
    state.experienceLevel = s.experienceLevel;
    setPerson($('me'), s.avatar, `${s.name || ''} (you)`, 'present');
    if (s.partner) {
      state.partner = s.partner;
      setPerson($('partner'), s.partner.avatar, s.partner.name || 'Your partner', s.partner.present ? 'present' : 'idle');
    }
  }

  function setPerson(el, avatar, label, presence) {
    const slot = el.querySelector('.person-avatar');
    if (slot.dataset.slug !== (avatar || '')) {
      slot.dataset.slug = avatar || '';
      slot.replaceChildren();
      if (avatar) {
        const svg = EG.avatar(avatar, { size: 18 });
        svg.classList.add('is-drawing');
        slot.appendChild(svg);
      }
    }
    el.querySelector('.person-name').textContent = label;
    el.dataset.state = presence;
    const words = { present: 'here', away: 'reconnecting', idle: 'not here yet', left: 'left' };
    el.title = words[presence] || '';
  }

  // ── Rendering ───────────────────────────────────────────────
  function render(message, { fromHistory = false } = {}) {
    if (message.id) {
      if (state.rendered.has(message.id)) return;
      state.rendered.add(message.id);
    }
    const el = document.createElement('article');
    el.className = 'message';
    if (fromHistory) el.style.animation = 'none';

    if (message.type === 'participant') {
      const mine = message.sender === state.pid;
      el.classList.add(mine ? 'is-mine' : 'is-theirs');
      const meta = document.createElement('div');
      meta.className = 'message-meta';
      if (message.avatar) meta.appendChild(EG.avatar(message.avatar, { size: 14 }));
      meta.append(mine ? 'You' : message.name);
      const text = document.createElement('div');
      text.className = 'message-text';
      text.textContent = message.content;
      el.append(meta, text);
      if (!fromHistory) {
        state.participantMessages += 1;
        nudgeHealth(scoreMessage(message.content));
        afterParticipantMessage();
      }
      if (window.EGGarden) EGGarden.message(message.content, { mine, reading: message.garden });
    } else if (message.isModerator) {
      el.classList.add('is-moderator');
      const label = document.createElement('span');
      label.className = 'moderator-label';
      label.textContent = 'Facilitator';
      const text = document.createElement('p');
      text.textContent = message.content;
      el.append(label, text);
    } else {
      el.classList.add('is-system');
      el.textContent = message.content;
    }
    messagesEl.appendChild(el);
    scrollToEnd(!fromHistory);
  }

  // Keep the newest message in view while the reader is at the bottom, including when the
  // composer grows (openings, a pause, a longer draft) or the phone keyboard opens.
  let pinned = true;
  messagesEl.addEventListener('scroll', () => {
    pinned = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
  }, { passive: true });
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => { if (pinned) messagesEl.scrollTop = messagesEl.scrollHeight; }).observe(messagesEl);
  }
  function scrollToEnd(smooth) {
    if (!smooth || pinned) {
      pinned = true;
      messagesEl.scrollTo({ top: messagesEl.scrollHeight, behavior: smooth && !EG.reducedMotion.matches ? 'smooth' : 'auto' });
    }
  }

  socket.on('new_message', (message) => {
    if (message.sender !== state.pid) hideTyping();
    render(message);
  });
  socket.on('system_message', (message) => render(message));

  // ── Conversation health ─────────────────────────────────────
  // A light heuristic that only steers when the openings come back. The server does the real moderation.
  function scoreMessage(text) {
    const letters = text.replace(/[^a-z]/gi, '');
    const shouting = letters.length > 8 && letters === letters.toUpperCase();
    if (shouting || /!{2,}/.test(text)) return -0.08;
    if (text.length < 8) return -0.02;
    if (/\?/.test(text)) return 0.06;
    return 0.04;
  }
  function nudgeHealth(delta) {
    state.health = Math.max(0.05, Math.min(1, state.health + delta));
    const soil = $('soil');
    soil.style.setProperty('--health', state.health.toFixed(3));
    soil.setAttribute('aria-valuenow', String(Math.round(state.health * 100)));
    soil.dataset.low = String(state.health < threshold());
  }
  const threshold = () => (state.experienceLevel === 'beginner' ? 0.7 : 0.55);

  function afterParticipantMessage() {
    const starters = $('starters');
    if (state.participantMessages >= 2 && !starters.hidden && !starters.dataset.resurfaced) {
      $('starters-heading').textContent = "You're finding your way. The openings will step back now.";
      setTimeout(() => EG.hide(starters), 2500);
    }
    if (state.participantMessages >= 3 && state.health < threshold() && starters.hidden) {
      const context = [...messagesEl.querySelectorAll('.message')].slice(-10).map((el) => ({
        content: (el.querySelector('.message-text, p') || el).textContent,
        type: el.classList.contains('is-theirs') || el.classList.contains('is-mine') ? 'participant' : 'system',
        participant: el.classList.contains('is-mine') ? 'participant-1' : 'participant-2'
      }));
      socket.emit('get_conversation_starters', { health: state.health, context });
    }
  }

  // ── Openings (conversation starters) ───────────────────────
  function showStarters({ starters, resurfaced, message }) {
    if (!starters || !starters.length) return;
    const list = $('starters-list');
    list.replaceChildren();
    starters.forEach((text) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'starter';
      button.textContent = text;
      button.addEventListener('click', () => {
        input.value = text;
        autosize();
        input.focus();
        const end = text.length;
        input.setSelectionRange(end, end);
        button.classList.add('is-used');
        socket.emit('mark_suggestion_used', { suggestion: text });
      });
      list.appendChild(button);
    });
    $('starters-heading').textContent = resurfaced ? (message || 'A few ways back in') : 'A few ways to begin';
    $('starters').dataset.resurfaced = resurfaced ? 'true' : '';
    EG.show($('starters'));
  }
  socket.on('conversation_starters', showStarters);

  // ── Typing ─────────────────────────────────────────────────
  let typingSent = false;
  let typingTimer = null;
  let hideTypingTimer = null;
  function hideTyping() {
    $('typing').classList.remove('is-visible');
  }
  socket.on('typing', ({ name }) => {
    $('typing-text').textContent = `${name} is writing`;
    $('typing').classList.add('is-visible');
    clearTimeout(hideTypingTimer);
    hideTypingTimer = setTimeout(hideTyping, 8000);
  });
  socket.on('typing_stop', hideTyping);

  // ── Tone check while typing ────────────────────────────────
  let toneTimer = null;
  const tone = $('tone');
  async function checkTone(final = false) {
    const text = input.value.trim();
    if (text.length < 3) { state.lastTone = { text, harmful: false, final }; EG.hide(tone); return; }
    const res = await socket.request('tone_check', { content: text, final }, final ? 9000 : 5000);
    if (input.value.trim() !== text) return; // they kept typing
    state.lastTone = { text, final, harmful: Boolean(res && res.isHarmful), message: res && res.message };
    if (state.lastTone.harmful) {
      tone.textContent = state.lastTone.message;
      EG.show(tone);
    } else {
      EG.hide(tone);
    }
  }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight + 2, window.innerHeight * 0.4)}px`;
  }

  input.addEventListener('input', () => {
    autosize();
    if (!typingSent && input.value.trim()) { typingSent = true; socket.emit('typing_start'); }
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => { if (typingSent) { typingSent = false; socket.emit('typing_stop'); } }, 2000);
    clearTimeout(toneTimer);
    toneTimer = setTimeout(checkTone, 700);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !window.matchMedia('(hover: none)').matches) {
      event.preventDefault();
      composer.requestSubmit();
    }
  });

  // ── Sending ────────────────────────────────────────────────
  composer.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content || state.sending || state.ended || Date.now() < state.cooldownUntil) return;

    if (state.lastTone.text !== content || !state.lastTone.final) {
      clearTimeout(toneTimer);
      sendButton.disabled = true;
      await checkTone(true);
      sendButton.disabled = false;
    }
    if (state.lastTone.harmful && state.lastTone.text === content) {
      const sendAnyway = await EG.confirm({
        title: 'Before you plant this',
        body: state.lastTone.message || 'This may come across as harmful.',
        confirmLabel: 'Send anyway',
        cancelLabel: 'Rephrase'
      });
      if (!sendAnyway) { input.focus(); return; }
    }

    state.sending = true;
    sendButton.disabled = true;
    sendButton.innerHTML = '<span class="send-spinner" aria-hidden="true"></span><span class="sr-only">Sending</span>';
    if (typingSent) { typingSent = false; socket.emit('typing_stop'); }

    const res = await socket.request('send_message', { content });
    state.sending = false;
    sendButton.textContent = 'Plant';
    sendButton.disabled = Date.now() < state.cooldownUntil;

    if (res && res.ok) {
      input.value = '';
      autosize();
      state.lastTone = { text: '', harmful: false };
      EG.hide(tone);
      input.focus({ preventScroll: true });
      return;
    }
    const reasons = {
      cooldown: 'Take a short pause before your next message.',
      partner_left: 'The other person has left, so this message was not sent.',
      timeout: "Your message didn't go through. Check your connection and try again.",
      not_in_conversation: 'Reconnecting to the conversation. Please try again in a moment.'
    };
    if (res && res.error !== 'removed') {
      EG.notice(reasons[res.error] || "Your message didn't go through. Please try again.", { kind: 'error' });
    }
  });

  // ── Facilitator interventions ──────────────────────────────
  socket.on('cooldown', ({ content, duration }) => {
    const seconds = Math.max(1, Number(duration) || 10);
    state.cooldownUntil = Date.now() + seconds * 1000;
    nudgeHealth(-0.12);
    input.disabled = true;
    sendButton.disabled = true;
    const box = $('cooldown');
    $('cooldown-text').textContent = `A pause of ${seconds} seconds.`;
    box.querySelector('.cooldown-bar').style.setProperty('--duration', `${seconds}s`);
    // restart the drain animation
    const bar = box.querySelector('.cooldown-bar');
    bar.replaceWith(bar.cloneNode(true));
    EG.show(box);
    setTimeout(() => {
      input.disabled = state.ended;
      sendButton.disabled = state.ended;
      EG.hide(box);
      if (!state.ended) input.focus({ preventScroll: true });
    }, seconds * 1000);
  });

  socket.on('force_disconnect', async ({ content }) => {
    state.ended = true;
    input.disabled = true;
    sendButton.disabled = true;
    EG.token.clear();
    await EG.confirm({
      title: 'This conversation has ended for you',
      body: content || 'The facilitator ended this conversation to protect the space.',
      confirmLabel: 'Go home',
      cancelLabel: 'Stay a moment'
    });
    window.location.href = './';
  });

  // ── Partner presence ───────────────────────────────────────
  socket.on('partner_status', ({ state: presence, name, avatar }) => {
    const partnerAvatar = avatar || (state.partner && state.partner.avatar) || '';
    const label = name || 'Your partner';
    if (presence === 'joined') {
      state.partner = { name, avatar };
      setPerson($('partner'), partnerAvatar, label, 'present');
    } else if (presence === 'away') {
      setPerson($('partner'), partnerAvatar, label, 'away');
      EG.notice(`${name}'s connection dropped. Waiting for them to come back…`);
    } else if (presence === 'back') {
      setPerson($('partner'), partnerAvatar, label, 'present');
      EG.notice(`${name} is back.`);
    } else if (presence === 'left') {
      setPerson($('partner'), partnerAvatar, label, 'left');
      showEnded(name);
    }
  });

  function showEnded(name) {
    if (state.ended) return;
    state.ended = true;
    hideTyping();
    if (name) $('ended-title').textContent = `${name} has left the conversation.`;
    EG.hide(composer).then(() => EG.show($('ended')));
  }

  $('btn-new').addEventListener('click', async () => {
    $('btn-new').disabled = true;
    const res = await socket.request('find_new_partner');
    if (res && res.ok) {
      window.location.href = 'ritual';
    } else {
      $('btn-new').disabled = false;
      EG.notice('Something went wrong. Please try again.', { kind: 'error' });
    }
  });

  $('btn-leave').addEventListener('click', async () => {
    if (!state.ended) {
      const sure = await EG.confirm({
        title: 'Leave this conversation?',
        body: 'The other person will see that you have left. You can\'t come back to this conversation.',
        confirmLabel: 'Leave',
        cancelLabel: 'Stay'
      });
      if (!sure) return;
    }
    await socket.request('leave', {}, 3000);
    EG.token.clear();
    window.location.href = './';
  });

  socket.on('superseded', () => {
    state.ended = true;
    input.disabled = true;
    sendButton.disabled = true;
    EG.notice('This conversation is now open in another tab.', { timeout: 0 });
  });

  socket.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect' && !state.ended) EG.notice('Connection lost. Reconnecting…', { timeout: 4000 });
  });
})();
