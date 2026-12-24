/**
 * session-store.js
 * In-memory state for Emergent Grounds: participants, the waiting pool and two-person rooms.
 *
 * A participant is identified by a secret token kept in the browser's sessionStorage, not by a
 * socket id, so moving from the ritual page to the conversation page (a new socket) or a phone
 * briefly losing its connection keeps the same person in the same room.
 * Each participant also has a public id (pid) that is safe to share with the other person.
 */

const crypto = require('crypto');

// Identities offered at the threshold. Each room hands out four different ones,
// two to each person, so the two people can never pick the same name.
const IDENTITIES = [
  { name: 'Flowing Stream', avatar: 'flowing-stream' },
  { name: 'Standing Stone', avatar: 'standing-stone' },
  { name: 'Morning Dew', avatar: 'morning-dew' },
  { name: 'Ancient Oak', avatar: 'ancient-oak' },
  { name: 'Gentle Breeze', avatar: 'gentle-breeze' },
  { name: 'Steady Mountain', avatar: 'steady-mountain' },
  { name: 'Rising Mist', avatar: 'rising-mist' },
  { name: 'Quiet Meadow', avatar: 'quiet-meadow' },
  { name: 'Curious Fox', avatar: 'curious-fox' },
  { name: 'Listening Brook', avatar: 'listening-brook' },
  { name: 'Patient Moon', avatar: 'patient-moon' },
  { name: 'Wandering Cloud', avatar: 'wandering-cloud' }
];

const MAX_MESSAGES_PER_ROOM = 500;

function randomId(bytes = 6) {
  return crypto.randomBytes(bytes).toString('hex');
}

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class SessionStore {
  constructor() {
    this.participants = new Map(); // pid -> participant
    this.tokens = new Map();       // token -> pid
    this.rooms = new Map();        // roomId -> room
    this.waiting = [];             // pids that finished the ritual and wait for a partner
    this.invites = new Map();      // invite code -> pid of the person who shared it
  }

  // ── Participants ──────────────────────────────────────────

  createParticipant() {
    const participant = {
      pid: randomId(6),
      token: randomId(16),
      roomId: null,
      name: null,
      avatar: null,
      identityOptions: [],
      phase: 'ritual', // ritual → waiting → threshold → conversation → left
      experienceLevel: 'experienced',
      suggestionThreshold: 0.55,
      socketId: null,
      leaveTimer: null,
      joinedConversation: false,
      inviteCode: null // set while they wait for someone they invited, instead of a stranger
    };
    this.participants.set(participant.pid, participant);
    this.tokens.set(participant.token, participant.pid);
    return participant;
  }

  getByToken(token) {
    if (typeof token !== 'string') return null;
    const pid = this.tokens.get(token);
    return pid ? this.participants.get(pid) || null : null;
  }

  get(pid) {
    return this.participants.get(pid) || null;
  }

  removeParticipant(pid) {
    const participant = this.participants.get(pid);
    if (!participant) return null;
    clearTimeout(participant.leaveTimer);
    this.waiting = this.waiting.filter(id => id !== pid);
    this._dropInvite(participant);
    this.participants.delete(pid);
    this.tokens.delete(participant.token);
    return participant;
  }

  // ── Pairing ───────────────────────────────────────────────

  /**
   * Put a participant who finished the ritual into the pool, and pair them with the
   * longest-waiting connected person if there is one. Returns the new room, or null.
   */
  enqueue(participant, isConnected) {
    if (participant.roomId) return this.rooms.get(participant.roomId) || null;
    participant.phase = 'waiting';
    if (participant.inviteCode) return null; // held for the person they invited
    if (!this.waiting.includes(participant.pid)) this.waiting.push(participant.pid);

    const partnerPid = this.waiting.find(pid => {
      if (pid === participant.pid) return false;
      const other = this.participants.get(pid);
      return other && isConnected(other);
    });
    if (!partnerPid) return null;

    const partner = this.participants.get(partnerPid);
    this.waiting = this.waiting.filter(pid => pid !== participant.pid && pid !== partnerPid);
    return this._createRoom(partner, participant);
  }

  // ── Invitations ───────────────────────────────────────────

  /**
   * Someone waiting chose to invite a person they know. They leave the stranger pool and
   * wait for whoever opens their link. Returns the invite code, or null if they can't invite now.
   */
  createInvite(participant) {
    if (participant.roomId || participant.phase !== 'waiting') return null;
    if (!participant.inviteCode) {
      participant.inviteCode = randomId(8);
      this.invites.set(participant.inviteCode, participant.pid);
    }
    this.waiting = this.waiting.filter(pid => pid !== participant.pid);
    return participant.inviteCode;
  }

  /** They'd rather meet a stranger after all: drop the link and rejoin the pool. */
  cancelInvite(participant) {
    this._dropInvite(participant);
  }

  /** The person waiting behind an invite code, if they are still waiting. */
  inviterFor(code) {
    if (typeof code !== 'string') return null;
    const inviter = this.participants.get(this.invites.get(code));
    if (!inviter || inviter.inviteCode !== code || inviter.roomId || inviter.phase !== 'waiting') return null;
    return inviter;
  }

  /** Pair the person who opened an invite link with the one who sent it. Returns the room, or null. */
  joinInvite(participant, code) {
    const inviter = this.inviterFor(code);
    if (!inviter || inviter === participant || participant.roomId) return null;
    this._dropInvite(inviter);
    this._dropInvite(participant);
    this.waiting = this.waiting.filter(pid => pid !== participant.pid && pid !== inviter.pid);
    return this._createRoom(inviter, participant);
  }

  _dropInvite(participant) {
    if (!participant.inviteCode) return;
    this.invites.delete(participant.inviteCode);
    participant.inviteCode = null;
  }

  _createRoom(first, second) {
    const roomId = randomId(5);
    const identities = shuffled(IDENTITIES).slice(0, 4);
    const room = {
      id: roomId,
      members: [first.pid, second.pid],
      messages: [],
      createdAt: new Date(),
      closed: false
    };
    this.rooms.set(roomId, room);
    for (const [index, participant] of [first, second].entries()) {
      participant.roomId = roomId;
      participant.phase = 'threshold';
      participant.identityOptions = identities.slice(index * 2, index * 2 + 2);
    }
    return room;
  }

  /** Send someone back to the pool, e.g. when their partner left before the conversation began. */
  returnToPool(participant) {
    participant.roomId = null;
    participant.name = null;
    participant.avatar = null;
    participant.identityOptions = [];
    participant.joinedConversation = false;
    this._dropInvite(participant);
    participant.phase = 'waiting';
    if (!this.waiting.includes(participant.pid)) this.waiting.push(participant.pid);
  }

  // ── Rooms ─────────────────────────────────────────────────

  getRoom(roomId) {
    return this.rooms.get(roomId) || null;
  }

  partnerOf(participant) {
    const room = this.getRoom(participant.roomId);
    if (!room) return null;
    const pid = room.members.find(id => id !== participant.pid);
    return pid ? this.participants.get(pid) || null : null;
  }

  leaveRoom(participant) {
    const room = this.getRoom(participant.roomId);
    if (!room) return null;
    room.members = room.members.filter(pid => pid !== participant.pid);
    room.closed = true; // a conversation is never refilled with a stranger
    if (room.members.length === 0) {
      this.rooms.delete(room.id);
      return { room, empty: true };
    }
    return { room, empty: false };
  }

  addMessage(roomId, message) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const stored = { id: randomId(6), ...message, timestamp: new Date().toISOString() };
    room.messages.push(stored);
    if (room.messages.length > MAX_MESSAGES_PER_ROOM) room.messages.shift();
    return stored;
  }

  getMessages(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.messages : [];
  }
}

module.exports = new SessionStore();
module.exports.IDENTITIES = IDENTITIES;
