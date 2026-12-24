/**
 * server.js
 * Express + Socket.io server for Emergent Grounds.
 *
 * The app lives under BASE_PATH (default /emergent-grounds), because apps.flowfournier.com
 * forwards /emergent-grounds/… to this service with the prefix kept. Requests without the
 * prefix are redirected to it, so the same build also works on its own domain.
 */

require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const store = require('./session-store');
const aiModerator = require('./ai-moderator');
const moderation = require('./moderation');

const BASE_PATH = (process.env.BASE_PATH ?? '/emergent-grounds').replace(/\/+$/, '');
// The hub reaches every app at <service>.railway.internal:8080, so on Railway always listen on
// 8080, even if Railway injected a different PORT. Elsewhere use PORT, or 3000 for local work.
const ON_RAILWAY = Boolean(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PRIVATE_DOMAIN);
const PORT = ON_RAILWAY ? 8080 : (Number(process.env.PORT) || 3000);
const MAX_MESSAGE_LENGTH = 2000;

// How long someone can be disconnected before we treat them as gone.
// Moving between pages takes a second; a phone that locks its screen can take much longer.
const GRACE_MS = {
  waiting: 30_000,
  // Someone who shared an invite link is probably off in WhatsApp sending it, with this tab
  // in the background, so hold their place much longer.
  invited: 15 * 60_000,
  threshold: 60_000,
  conversation: 120_000
};
const AWAY_NOTICE_MS = 6_000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  path: `${BASE_PATH}/socket.io`,
  maxHttpBufferSize: 100_000
});

// ── HTTP ─────────────────────────────────────────────────────

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const router = express.Router();
router.get('/healthz', (req, res) => res.json({ ok: true }));
router.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  }
}));

if (BASE_PATH) {
  app.use((req, res, next) => {
    // /emergent-grounds → /emergent-grounds/ (relative links need the trailing slash)
    if (req.path === BASE_PATH) {
      const query = req.originalUrl.slice(req.path.length);
      return res.redirect(308, `${BASE_PATH}/${query}`);
    }
    next();
  });
  app.use(BASE_PATH, router);
  app.use((req, res) => {
    if (req.path.startsWith(`${BASE_PATH}/`)) return res.redirect(302, `${BASE_PATH}/`);
    res.redirect(302, `${BASE_PATH}${req.originalUrl}`);
  });
} else {
  app.use(router);
}

// ── Helpers ──────────────────────────────────────────────────

const isConnected = (participant) => Boolean(participant && participant.socketId && io.sockets.sockets.get(participant.socketId));

function emitTo(participant, event, payload) {
  if (participant && participant.socketId) io.to(participant.socketId).emit(event, payload);
}

function publicIdentity(participant) {
  if (!participant) return null;
  return {
    pid: participant.pid,
    name: participant.name,
    avatar: participant.avatar,
    phase: participant.phase,
    present: isConnected(participant) && participant.phase === 'conversation'
  };
}

function stateFor(participant) {
  return {
    token: participant.token,
    pid: participant.pid,
    phase: participant.phase,
    roomId: participant.roomId,
    name: participant.name,
    avatar: participant.avatar,
    identityOptions: participant.identityOptions,
    experienceLevel: participant.experienceLevel,
    invite: participant.inviteCode,
    partner: publicIdentity(store.partnerOf(participant))
  };
}

function systemMessage(content, extra = {}) {
  return { type: 'system', content, ...extra };
}

function postToRoom(roomId, message) {
  const stored = store.addMessage(roomId, message);
  if (stored) io.to(roomId).emit(stored.type === 'participant' ? 'new_message' : 'system_message', stored);
  return stored;
}

function normalizeStarters(result) {
  if (!result) return null;
  if (Array.isArray(result)) return { starters: result };
  if (Array.isArray(result.starters) && result.starters.length > 0) {
    return { starters: result.starters, resurfaced: Boolean(result.resurfaced), message: result.message };
  }
  return null;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

const reply = (ack, payload) => { if (typeof ack === 'function') ack(payload); };

// ── Leaving ──────────────────────────────────────────────────

function scheduleLeave(participant) {
  clearTimeout(participant.leaveTimer);
  const grace = participant.inviteCode ? GRACE_MS.invited : (GRACE_MS[participant.phase] ?? GRACE_MS.waiting);

  if (participant.phase === 'conversation') {
    participant.awayTimer = setTimeout(() => {
      if (!isConnected(participant)) {
        emitTo(store.partnerOf(participant), 'partner_status', { state: 'away', name: participant.name });
      }
    }, AWAY_NOTICE_MS);
  }

  participant.leaveTimer = setTimeout(() => {
    if (!isConnected(participant)) finalLeave(participant, 'timeout');
  }, grace);
}

function cancelLeave(participant) {
  clearTimeout(participant.leaveTimer);
  clearTimeout(participant.awayTimer);
  participant.leaveTimer = null;
}

function finalLeave(participant, reason) {
  if (!store.get(participant.pid)) return;
  cancelLeave(participant);
  const partner = store.partnerOf(participant);
  const roomId = participant.roomId;

  if (roomId) {
    const wasInConversation = participant.phase === 'conversation' || (partner && partner.phase === 'conversation');
    const { empty } = store.leaveRoom(participant) || {};

    if (partner && !wasInConversation) {
      // They hadn't started talking yet: put the partner back in the pool and look for someone new.
      store.returnToPool(partner);
      emitTo(partner, 'partner_left_early', {});
      const room = store.enqueue(partner, isConnected);
      if (room) announcePair(room);
    } else if (partner) {
      const text = reason === 'moderation'
        ? `${participant.name} has been removed from the conversation by the facilitator.`
        : `${participant.name} has left the conversation.`;
      postToRoom(roomId, systemMessage(text));
      emitTo(partner, 'partner_status', { state: 'left', name: participant.name });
    }
    if (empty) aiModerator.clearRoom(roomId);
  }

  participant.phase = 'left';
  store.removeParticipant(participant.pid);
}

function announcePair(room) {
  for (const pid of room.members) {
    const participant = store.get(pid);
    emitTo(participant, 'paired', stateFor(participant));
  }
}

// ── Sockets ──────────────────────────────────────────────────

io.on('connection', (socket) => {
  let lastToneCheck = 0;

  function bind(participant) {
    // One live socket per participant: a newer tab or page takes over.
    if (participant.socketId && participant.socketId !== socket.id) {
      const old = io.sockets.sockets.get(participant.socketId);
      if (old) {
        old.data.pid = null;
        old.emit('superseded');
      }
    }
    participant.socketId = socket.id;
    socket.data.pid = participant.pid;
    cancelLeave(participant);
    if (participant.roomId && participant.phase === 'conversation') socket.join(participant.roomId);
  }

  const me = () => store.get(socket.data.pid);

  // Restore a participant after a reload, a page change or a dropped connection.
  socket.on('resume', ({ token } = {}, ack) => {
    const participant = store.getByToken(token);
    if (!participant) return reply(ack, { ok: false });
    const wasAway = !isConnected(participant);
    bind(participant);
    if (participant.phase === 'conversation' && wasAway) {
      emitTo(store.partnerOf(participant), 'partner_status', { state: 'back', name: participant.name });
    }
    if (participant.phase === 'waiting') {
      const room = store.enqueue(participant, isConnected);
      if (room) announcePair(room);
    }
    reply(ack, { ok: true, state: stateFor(participant) });
  });

  // The ritual is done: join the pool, or pair at once if someone is already waiting.
  // With an invite code, meet the person who sent the link; if they're gone, meet a stranger.
  socket.on('ritual_complete', ({ token, invite } = {}, ack) => {
    let participant = store.getByToken(token);
    if (!participant || participant.phase === 'left') participant = store.createParticipant();
    bind(participant);
    let room = null;
    let inviteEnded = false;
    if (invite) {
      room = store.joinInvite(participant, invite);
      inviteEnded = !room;
    }
    if (!room) room = store.enqueue(participant, isConnected);
    reply(ack, { ok: true, state: stateFor(participant), inviteEnded });
    if (room) announcePair(room);
  });

  // Someone waiting wants to meet a person they know: hold them for that person and give a code.
  socket.on('create_invite', (_data, ack) => {
    const participant = me();
    if (!participant) return reply(ack, { ok: false, error: 'unknown' });
    const code = store.createInvite(participant);
    if (!code) return reply(ack, { ok: false, error: 'not_waiting', state: stateFor(participant) });
    reply(ack, { ok: true, code });
  });

  socket.on('cancel_invite', (_data, ack) => {
    const participant = me();
    if (!participant) return reply(ack, { ok: false, error: 'unknown' });
    store.cancelInvite(participant);
    const room = store.enqueue(participant, isConnected);
    reply(ack, { ok: true, state: stateFor(participant) });
    if (room) announcePair(room);
  });

  // The invited person opened the link: say whether it still works, and let the sender know.
  socket.on('check_invite', ({ code } = {}, ack) => {
    const inviter = store.inviterFor(code);
    if (inviter) emitTo(inviter, 'invite_opened', {});
    reply(ack, { ok: true, valid: Boolean(inviter) });
  });

  socket.on('choose_identity', ({ index, experienceLevel } = {}, ack) => {
    const participant = me();
    if (!participant || participant.phase !== 'threshold') return reply(ack, { ok: false, error: 'not_at_threshold' });
    const option = participant.identityOptions[Number(index)];
    if (!option) return reply(ack, { ok: false, error: 'bad_choice' });
    participant.name = option.name;
    participant.avatar = option.avatar;
    participant.experienceLevel = experienceLevel === 'beginner' ? 'beginner' : 'experienced';
    participant.suggestionThreshold = participant.experienceLevel === 'beginner' ? 0.7 : 0.55;
    reply(ack, { ok: true, state: stateFor(participant) });
  });

  socket.on('join_conversation', async (_data, ack) => {
    const participant = me();
    if (!participant) return reply(ack, { ok: false, error: 'unknown' });
    const room = store.getRoom(participant.roomId);
    if (!room || !participant.name) return reply(ack, { ok: false, error: 'no_room', state: stateFor(participant) });

    const firstArrival = !participant.joinedConversation;
    participant.phase = 'conversation';
    participant.joinedConversation = true;
    socket.join(room.id);

    let starters = null;
    if (firstArrival) {
      try {
        starters = normalizeStarters(await Promise.resolve(aiModerator.getConversationStarters(
          room.id, participant.pid, undefined, undefined, participant.suggestionThreshold)));
      } catch (error) {
        console.error('[Server] Could not get conversation starters:', error.message);
      }
    }

    const partner = store.partnerOf(participant);
    reply(ack, {
      ok: true,
      state: stateFor(participant),
      history: store.getMessages(room.id),
      starters,
      partnerLeft: !partner && room.closed
    });

    if (!firstArrival) return;
    if (partner && partner.phase === 'conversation') {
      socket.emit('system_message', systemMessage(pick([
        `You've arrived as ${participant.name}. ${partner.name} is already here. Say hello when you're ready.`,
        `Welcome, ${participant.name}. ${partner.name} has been waiting for you.`
      ]), { personal: true }));
      emitTo(partner, 'system_message', systemMessage(`${participant.name} has arrived. The space is open.`, { personal: true }));
      emitTo(partner, 'partner_status', { state: 'joined', name: participant.name, avatar: participant.avatar });
    } else if (partner) {
      socket.emit('system_message', systemMessage(
        `Welcome, ${participant.name}. ${partner.name || 'Your partner'} is crossing the threshold and will join you in a moment.`,
        { personal: true }));
    }
  });

  socket.on('find_new_partner', (_data, ack) => {
    const participant = me();
    if (!participant) return reply(ack, { ok: false });
    if (participant.roomId) {
      const roomId = participant.roomId;
      const partner = store.partnerOf(participant);
      const { empty } = store.leaveRoom(participant) || {};
      if (partner) {
        postToRoom(roomId, systemMessage(`${participant.name} has left the conversation.`));
        emitTo(partner, 'partner_status', { state: 'left', name: participant.name });
      }
      if (empty) aiModerator.clearRoom(roomId);
      socket.leave(roomId);
    }
    store.returnToPool(participant);
    reply(ack, { ok: true, state: stateFor(participant) });
    const room = store.enqueue(participant, isConnected);
    if (room) announcePair(room);
  });

  socket.on('leave', (_data, ack) => {
    const participant = me();
    if (participant) finalLeave(participant, 'left');
    socket.data.pid = null;
    reply(ack, { ok: true });
  });

  socket.on('typing_start', () => {
    const participant = me();
    if (participant && participant.phase === 'conversation') {
      emitTo(store.partnerOf(participant), 'typing', { sender: participant.pid, name: participant.name });
    }
  });

  socket.on('typing_stop', () => {
    const participant = me();
    if (participant) emitTo(store.partnerOf(participant), 'typing_stop', { sender: participant.pid });
  });

  // Gentle check while someone types (Layer 1). Throttled per socket.
  // While typing only the quick pattern check runs; `final` (just before sending) asks the model,
  // and send_message then reuses that cached score.
  socket.on('tone_check', async ({ content, final = false } = {}, ack) => {
    const now = Date.now();
    if (typeof content !== 'string' || content.trim().length < 3 || (!final && now - lastToneCheck < 600)) {
      return reply(ack, { isHarmful: false });
    }
    lastToneCheck = now;
    try {
      const result = await moderation.checkHarmful(content.slice(0, MAX_MESSAGE_LENGTH).trim(), 0.7, { quick: !final });
      reply(ack, { isHarmful: result.isHarmful, message: result.message, attribute: result.attribute, score: result.score });
    } catch {
      reply(ack, { isHarmful: false });
    }
  });

  socket.on('get_conversation_starters', async (data = {}, ack) => {
    const participant = me();
    if (!participant || !participant.roomId) return reply(ack, { ok: false });
    try {
      const result = normalizeStarters(await aiModerator.getConversationStarters(
        participant.roomId, participant.pid, data.health, Array.isArray(data.context) ? data.context.slice(-10) : undefined,
        participant.suggestionThreshold));
      if (result) socket.emit('conversation_starters', result);
      reply(ack, { ok: true });
    } catch (error) {
      console.error('[Server] get_conversation_starters failed:', error.message);
      reply(ack, { ok: false });
    }
  });

  socket.on('mark_suggestion_used', (data = {}) => {
    const participant = me();
    if (participant && participant.roomId && typeof data.suggestion === 'string') {
      aiModerator.markStarterAsUsed(participant.roomId, participant.pid, data.suggestion);
    }
  });

  socket.on('send_message', async (data = {}, ack) => {
    const participant = me();
    if (!participant || participant.phase !== 'conversation' || !store.getRoom(participant.roomId)) {
      return reply(ack, { ok: false, error: 'not_in_conversation' });
    }
    const content = typeof data.content === 'string' ? data.content.trim().slice(0, MAX_MESSAGE_LENGTH) : '';
    if (!content) return reply(ack, { ok: false, error: 'empty' });

    const roomId = participant.roomId;
    const room = store.getRoom(roomId);
    if (room.closed && !store.partnerOf(participant)) return reply(ack, { ok: false, error: 'partner_left' });
    if (aiModerator.isUserInCooldown(roomId, participant.pid)) return reply(ack, { ok: false, error: 'cooldown' });

    const message = {
      type: 'participant',
      sender: participant.pid,
      name: participant.name,
      avatar: participant.avatar,
      content
    };

    // How the message tends the conversation, for the garden behind it. The same scoring call the
    // guardian uses below (it is cached), so this costs nothing extra.
    try {
      message.garden = moderation.gardenReading(content, await moderation.analyzeText(content));
    } catch {
      message.garden = moderation.gardenReading(content);
    }

    let delivered = false;
    const deliver = () => {
      if (delivered) return;
      delivered = true;
      postToRoom(roomId, message);
    };

    let aiResponse = null;
    try {
      aiResponse = await aiModerator.processMessage(roomId, message, { onCleared: deliver });
    } catch (error) {
      console.error('[Server] Moderator failed, delivering message anyway:', error.message);
    }

    if (aiResponse && aiResponse.metadata && aiResponse.metadata.forceDisconnect) {
      // Never delivered: the message stays with its sender.
      reply(ack, { ok: false, error: 'removed' });
      socket.emit('force_disconnect', { content: aiResponse.content });
      setTimeout(() => finalLeave(participant, 'moderation'), 500);
      return;
    }

    deliver();
    reply(ack, { ok: true });

    if (!aiResponse || !aiResponse.content) return;
    const { metadata = {}, ...rest } = aiResponse;
    if (metadata.cooldown) {
      socket.emit('cooldown', { content: aiResponse.content, duration: metadata.duration || 10 });
      postToRoom(roomId, systemMessage(aiResponse.content, { isModerator: true }));
    } else {
      setTimeout(() => {
        if (store.getRoom(roomId)) postToRoom(roomId, { ...rest, type: 'system' });
      }, 1500);
    }
  });

  socket.on('disconnect', () => {
    const participant = me();
    if (!participant || participant.socketId !== socket.id) return;
    participant.socketId = null;
    scheduleLeave(participant);
  });
});

// Listen on every interface. Railway's private network is IPv6, so prefer '::',
// and fall back to IPv4 where IPv6 isn't available.
function listen(host) {
  server.once('error', (error) => {
    if (host === '::' && (error.code === 'EAFNOSUPPORT' || error.code === 'EADDRNOTAVAIL')) {
      server.removeAllListeners('listening');
      return listen('0.0.0.0');
    }
    throw error;
  });
  server.listen(PORT, host, () => {
    console.log(`Emergent Grounds running on ${host} port ${PORT}, at http://localhost:${PORT}${BASE_PATH}/`);
  });
}
listen(process.env.HOST || '::');
