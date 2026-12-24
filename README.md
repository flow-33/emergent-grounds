# Emergent Grounds

> Tending the space between us—one conversation at a time.

Emergent Grounds is a real-time conversation space that facilitates meaningful dialogue between two participants, with gentle AI moderation to encourage depth and reflection.

## Philosophy

This is not about debate, winning, or agreement. It is about *emergence*. The space between participants is treated as sacred and alive, and it is there that new understanding, new compassion, and new ideas can arise.

### Foundational Principles

- **Honor the Space Between:** Truth does not live in either of us—it lives between us.
- **Respect Before Inquiry:** Acknowledge the other's worth, independent of appearance, background, or behavior.
- **Stay in the Moment:** Truth emerges through presence, not preconception.
- **Ask, Don't Assume:** Curiosity is the engine. Assumptions are the brakes.
- **Co-discover, Don't Convince:** This is not about conversion but creation.
- **Slow Down to Tune In:** Pauses are part of the rhythm.
- **Leave With More Questions:** Completion isn't resolution, but insight that leads to more depth.

## Overview

Two strangers each take a short arrival ritual (breathe, affirm, light a candle), are paired with each other, choose a name for the conversation, and talk in real time. A facilitator offers reflections and steps in gently when the tone turns sharp.

Lives at **https://apps.briidges.world/emergent-grounds/**, behind the Briidges hub in [flow-33/briidges-apps](https://github.com/flow-33/briidges-apps). (It used to be at apps.flowfournier.com/emergent-grounds/.)

## How it works

- **Frontend:** plain HTML, CSS and JavaScript in `public/`, on the Briidges design system: `public/css/tokens.css` and `motion.css` are copies of `briidges-apps/design-system/tokens/` (change them there first, then copy). Day and Night follow the system until the person picks one with the toggle; the choice is shared with the rest of apps.briidges.world. The candle's light takes its colour from `--el-fire`.
- **Backend:** Node.js, Express and Socket.io (`server.js`). All state is in memory (`session-store.js`), so a restart ends open conversations.
- **Identity:** each person gets a secret token kept in the browser tab's `sessionStorage`, so moving between pages, reloading or a phone briefly dropping its connection keeps them in the same conversation. A conversation is never refilled with a stranger.
- **Moderation, in three layers:**
  1. While typing: a quick pattern check, shown as a gentle note above the input.
  2. On send: Claude Haiku scores the message (`moderation.js`), with pattern matching as a fallback. A message that gets someone removed is never delivered.
  3. Reflections and smart openings from Claude Haiku (`ai-moderator.js`, through `llm.js`), with built-in prompts as a fallback.

Without `ANTHROPIC_API_KEY` everything still works, using the built-in reflections and pattern matching.

## Project structure

```
public/
  index.html, manifesto.html     Landing page and manifesto
  ritual.html, js/ritual.js      Arrival ritual, waiting room, pairing, choosing a name
  conversation.html, js/conversation.js   The conversation
  js/eg.js                       Shared helpers: socket, animated show/hide, notices, header, Day/Night
  js/theme.js                    Picks Day or Night before the first paint
  js/candle.js, js/avatars.js    The candle and its light, and the line-drawn avatars
  css/tokens.css, css/motion.css Briidges tokens and motion recipes (copies, see above)
  css/styles.css                 The app's styles, built only from those tokens
test/e2e-two-person.js           Two people end to end, at 390 and 1440 px
test/e2e-invite.js               Inviting someone you know with a link
server.js         Express + Socket.io, served under BASE_PATH
session-store.js  Participants, waiting pool and rooms
moderation.js     Layer 2 harm detection
llm.js            The Claude client used by both
ai-moderator.js   Facilitator: interventions, reflections, openings
```

## Running locally

```
npm install
cp .env.example .env   # optional
npm start
```

Open http://localhost:3000/emergent-grounds/ in two browser windows (or one normal and one private window) to be paired with yourself.

To test two people end to end (needs Playwright):

```
PORT=3000 node server.js
node test/e2e-two-person.js http://localhost:3000/emergent-grounds/ /tmp/shots
```

It runs the ritual, pairing, a reload, a tone warning, a cooldown, leaving, and a third person, and saves screenshots. Point it at the live URL to test the deployed app; `THEME=night` runs it in Night.

`node test/e2e-invite.js <url> <folder>` checks the invite link the same way: offered after 10 seconds alone, strangers kept away while it's open, the friend meeting the sender, and an old link falling back to a stranger.

## Deploying

It runs as the `emergent-grounds` service on Railway (one instance, sleeping off: the conversation needs a live server). It can't be a Vercel project like the other Briidges apps, because it needs a long-running server with Socket.io and in-memory rooms. Instead the service has a public Railway domain, and the hub's `vercel.json` rewrites `apps.briidges.world/emergent-grounds/*` to it.

Vercel rewrites don't pass WebSocket upgrades through, so the client uses HTTP long-polling only (`js/eg.js`). That is fine while the app runs as a single instance; more than one would need sticky sessions. On Railway it always listens on 8080. Set `ANTHROPIC_API_KEY` there for Claude.

## License

This project is licensed under the GPL-3.0 License - see the LICENSE file for details.
