/**
 * llm.js
 * The one place Emergent Grounds talks to a language model: Claude, through the Anthropic SDK.
 * Set ANTHROPIC_API_KEY to turn it on. Without a key, isEnabled() is false and every caller
 * falls back to its built-in prompts and pattern matching.
 */

const Anthropic = require('@anthropic-ai/sdk');

const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-5-5';

let client = null;
if (process.env.ANTHROPIC_API_KEY) {
  try {
    client = new Anthropic({ maxRetries: 1, timeout: 20_000 });
  } catch (error) {
    console.error('[LLM] Could not create the Anthropic client:', error.message);
  }
}
console.log(client ? `[LLM] Using Claude (${MODEL})` : '[LLM] ANTHROPIC_API_KEY not set: using built-in prompts only');

const isEnabled = () => client !== null;

/**
 * Turn our message list into one plain transcript, which keeps the roles simple:
 * the conversation is between two people, and Claude is only asked to read it.
 */
function transcript(messages) {
  return messages
    .map((m) => {
      if (m.type === 'system' || m.role === 'system') return `[Facilitator] ${m.content}`;
      return `[${m.name || m.participant || 'Participant'}] ${m.content}`;
    })
    .join('\n');
}

function textOf(response) {
  if (!response || response.stop_reason === 'refusal') return '';
  return response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
}

/** A short piece of writing. Returns '' when Claude declines or the call fails. */
async function complete({ system, prompt, maxTokens = 1024, timeoutMs }) {
  if (!client) throw new Error('Claude is not configured');
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content: prompt }]
  }, timeoutMs ? { timeout: timeoutMs } : undefined);
  return textOf(response);
}

/** A JSON answer that matches `schema`. Returns null when Claude declines or the output won't parse. */
async function json({ system, prompt, schema, maxTokens = 1024, timeoutMs }) {
  if (!client) throw new Error('Claude is not configured');
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }]
  }, timeoutMs ? { timeout: timeoutMs } : undefined);
  const text = textOf(response);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

module.exports = { isEnabled, complete, json, transcript, MODEL, Anthropic };
