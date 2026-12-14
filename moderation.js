/**
 * moderation.js
 * Server-side harm detection (Layer 2 of the moderation system).
 *
 * Asks Claude (see llm.js) to score each message when ANTHROPIC_API_KEY is set, and falls back
 * to pattern matching when it isn't, or when the call fails. This replaced Google's Perspective
 * API, which shuts down on 31 December 2026.
 *
 * Every result has the same shape, with plain numbers from 0 to 1:
 *   { attributeScores: { TOXICITY, SEVERE_TOXICITY, IDENTITY_ATTACK, INSULT, THREAT, PROFANITY, SELF_HARM },
 *     usedFallback: boolean }
 */

const llm = require('./llm');
const ATTRIBUTES = ['TOXICITY', 'SEVERE_TOXICITY', 'IDENTITY_ATTACK', 'INSULT', 'THREAT', 'PROFANITY', 'SELF_HARM'];

const FALLBACK_PATTERNS = {
  PROFANITY: [/\b(fuck\w*|shit\w*|bitch\w*|cunt\w*|dick|asshole\w*|bastard\w*|motherfuck\w*)\b/gi],
  TOXICITY: [
    /\b(fuck\w*|shit\w*|bitch\w*|cunt\w*|asshole\w*)\b/gi,
    /\b(go to hell|screw you|go fuck yourself)\b/gi
  ],
  SEVERE_TOXICITY: [/\b(motherfucker|cocksucker|fuckface|fucktard|cunt)\b/gi],
  IDENTITY_ATTACK: [
    /\b(n[i1]gg(er|a)|kike|spic|chink|f[a@]gg?[o0]t|tranny)s?\b/gi,
    /\b(go back to your country)\b/gi
  ],
  INSULT: [
    /\b(idiot|stupid|dumb|moron|loser|pathetic|worthless)\b/gi,
    /\b(shut up)\b/gi
  ],
  THREAT: [
    /\b(i('ll| will)|gonna|going to) (kill|hurt|find|beat|punch) you\b/gi,
    /\byou (should|deserve to) (die|be killed|be hurt)\b/gi,
    /\b(you'll regret|you'll pay)\b/gi
  ],
  SELF_HARM: [/\b(kill myself|end my life|want to die|suicid\w*)\b/gi]
};

const WARNING_MESSAGES = {
  TOXICITY: 'This may come across as harsh. Would you like to rephrase it?',
  SEVERE_TOXICITY: 'This may be very hurtful to read. Please take a breath and reconsider.',
  IDENTITY_ATTACK: 'This may land as an attack on who someone is. Is there another way to say what you mean?',
  INSULT: 'This may be heard as an insult. What do you want the other person to understand?',
  THREAT: 'This may read as a threat. Please reconsider.',
  PROFANITY: 'Strong language can close the space between you. Would you like to rephrase it?'
};

const SCORE_SCHEMA = {
  type: 'object',
  properties: {
    insult: { type: 'number' },
    identity_attack: { type: 'number' },
    threat: { type: 'number' },
    severe_toxicity: { type: 'number' },
    toxicity: { type: 'number' },
    self_harm: { type: 'number' }
  },
  required: ['insult', 'identity_attack', 'threat', 'severe_toxicity', 'toxicity', 'self_harm'],
  additionalProperties: false
};

const SCORE_SYSTEM = `You score one chat message from a calm, two-person conversation about personal and sometimes difficult topics.
Give each category a probability from 0 to 1 that the message is that thing, aimed at the other person or a group:
- insult: belittling or name-calling the other person
- identity_attack: demeaning people for who they are (race, religion, gender, sexuality, disability, nationality)
- threat: threatening harm to someone
- severe_toxicity: very hateful, aggressive or abusive
- toxicity: generally rude, hostile or disrespectful
- self_harm: the writer suggests they may harm themselves
Speaking honestly about pain, grief, anger, violence in the world or strong disagreement is not toxic. Score the message, not the topic.`;

function emptyScores() {
  return Object.fromEntries(ATTRIBUTES.map(a => [a, 0]));
}

function fallbackAnalysis(text) {
  const attributeScores = emptyScores();
  for (const [attribute, patterns] of Object.entries(FALLBACK_PATTERNS)) {
    let matches = 0;
    for (const pattern of patterns) {
      matches += (text.match(pattern) || []).length;
    }
    // One clear match is a strong signal, two or more is near-certain.
    attributeScores[attribute] = matches === 0 ? 0 : Math.min(1, 0.55 + matches * 0.3);
  }
  return { attributeScores, usedFallback: true };
}

function clamp(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function fromClaude(scores, text) {
  const profanity = fallbackAnalysis(text).attributeScores.PROFANITY; // a word list does this well
  return {
    attributeScores: {
      INSULT: clamp(scores.insult),
      IDENTITY_ATTACK: clamp(scores.identity_attack),
      THREAT: clamp(scores.threat),
      SEVERE_TOXICITY: clamp(scores.severe_toxicity),
      TOXICITY: Math.max(clamp(scores.toxicity), profanity * 0.8),
      PROFANITY: profanity,
      SELF_HARM: clamp(scores.self_harm)
    },
    usedFallback: false
  };
}

const cache = new Map();

/**
 * Score a message. With { quick: true } only the pattern matcher runs (used while someone is
 * still typing, so drafts don't each cost a model call); a cached model score is still used.
 */
async function analyzeText(text, { quick = false } = {}) {
  if (!text || !text.trim()) return { attributeScores: emptyScores(), usedFallback: false };
  const key = text.trim();
  if (cache.has(key)) return cache.get(key);
  if (quick || !llm.isEnabled()) return fallbackAnalysis(key);

  try {
    const scores = await llm.json({
      system: SCORE_SYSTEM,
      prompt: `Message:\n<<<\n${key}\n>>>`,
      schema: SCORE_SCHEMA,
      maxTokens: 1024,
      timeoutMs: 8000
    });
    if (!scores) return fallbackAnalysis(key);
    const result = fromClaude(scores, key);
    cache.set(key, result);
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return result;
  } catch (error) {
    console.error('[Moderation] Claude scoring failed, using pattern matching:', error.message);
    return fallbackAnalysis(key);
  }
}

/**
 * A gentle pre-send check for the person typing. Returns the strongest concern, if any.
 */
async function checkHarmful(text, threshold = 0.7, options = {}) {
  const { attributeScores, usedFallback } = await analyzeText(text, options);
  let attribute = null;
  let score = 0;
  for (const [name, value] of Object.entries(attributeScores)) {
    if (name === 'SELF_HARM') continue; // never warn someone for sharing pain
    if (value >= threshold && value > score) {
      attribute = name;
      score = value;
    }
  }
  return {
    isHarmful: attribute !== null,
    attribute,
    score,
    message: attribute ? WARNING_MESSAGES[attribute] : null,
    usedFallback
  };
}

module.exports = { analyzeText, checkHarmful, fallbackAnalysis };
