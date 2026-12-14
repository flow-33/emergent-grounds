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

Live at **https://apps.flowfournier.com/emergent-grounds/**, behind the hub in [flow-33/flowfournier-apps](https://github.com/flow-33/flowfournier-apps).

## How it works

- **Frontend:** plain HTML, CSS and JavaScript in `public/`, styled with the flowfournier.com design system tokens (`public/css/tokens.css`).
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
  js/eg.js                       Shared helpers: socket, animated show/hide, notices, header
  css/tokens.css, css/styles.css Design tokens and styles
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

## Deploying

It runs as the `emergent-grounds` service in the Railway project behind apps.flowfournier.com, following [PUBLISHING.md](https://github.com/flow-33/flowfournier-apps/blob/main/PUBLISHING.md): no public domain, sleeping off (the conversation needs a live socket). On Railway it always listens on 8080. Set `ANTHROPIC_API_KEY` there for Claude.

## License

This project is licensed under the GPL-3.0 License - see the LICENSE file for details.
