/**
 * moderation.js
 * Server-side harm detection (Layer 2 of the moderation system).
 *
 * Uses OpenAI's moderation endpoint when OPENAI_API_KEY is set (it is free to call),
 * and falls back to pattern matching when it isn't, or when the call fails.
 * This replaced Google's Perspective API, which shuts down on 31 December 2026.
 *
 * Every result has the same shape, with plain numbers from 0 to 1:
 *   { attributeScores: { TOXICITY, SEVERE_TOXICITY, IDENTITY_ATTACK, INSULT, THREAT, PROFANITY, SELF_HARM },
 *     usedFallback: boolean }
 */

const { OpenAI } = require('openai');

const MODERATION_MODEL = process.env.OPENAI_MODERATION_MODEL || 'omni-moderation-latest';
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

let openai = null;
if (process.env.OPENAI_API_KEY) {
  try {
    openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 1, timeout: 5000 });
  } catch (error) {
    console.error('[Moderation] Could not create the OpenAI client:', error.message);
  }
}
console.log(openai
  ? `[Moderation] Using OpenAI moderation (${MODERATION_MODEL}), with pattern matching as fallback`
  : '[Moderation] OPENAI_API_KEY not set: using pattern matching only');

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

function fromOpenAI(scores, text) {
  const s = (key) => (typeof scores[key] === 'number' ? scores[key] : 0);
  const profanity = fallbackAnalysis(text).attributeScores.PROFANITY; // OpenAI has no profanity category
  const threatening = Math.max(s('harassment/threatening'), s('hate/threatening'));
  return {
    attributeScores: {
      INSULT: s('harassment'),
      IDENTITY_ATTACK: s('hate'),
      THREAT: threatening,
      SEVERE_TOXICITY: Math.max(threatening, s('hate/threatening')),
      TOXICITY: Math.max(s('harassment'), s('hate'), threatening, profanity * 0.8),
      PROFANITY: profanity,
      SELF_HARM: Math.max(s('self-harm'), s('self-harm/intent'))
    },
    usedFallback: false
  };
}

const cache = new Map();

async function analyzeText(text) {
  if (!text || !text.trim()) return { attributeScores: emptyScores(), usedFallback: false };
  if (!openai) return fallbackAnalysis(text);

  const key = text.trim();
  if (cache.has(key)) return cache.get(key);

  try {
    const response = await openai.moderations.create({ model: MODERATION_MODEL, input: key });
    const result = fromOpenAI(response.results[0].category_scores || {}, key);
    cache.set(key, result);
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return result;
  } catch (error) {
    console.error('[Moderation] OpenAI moderation failed, using pattern matching:', error.message);
    return fallbackAnalysis(text);
  }
}

/**
 * A gentle pre-send check for the person typing. Returns the strongest concern, if any.
 */
async function checkHarmful(text, threshold = 0.7) {
  const { attributeScores, usedFallback } = await analyzeText(text);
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
