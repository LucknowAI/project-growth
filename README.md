# Growth

A growth team made of AI agents. Give it an occasion, a budget and a target, and it researches, writes ads, argues about them, picks four, runs them, moves the budget as results arrive, and uses what it learned in a second round.

Ad results are simulated. The ideas, reviews and decisions come from real language models.

## The team

| Agent | Does |
|---|---|
| Lead | Holds the goal and the full context, asks the others, decides |
| Researcher | Finds what competitors say and what nobody is saying |
| Analyst | Explains results and proposes lessons |
| Creatives (7) | Write ads, one style each: contradiction, rhyme, nostalgia, humour, Indian pride, everyday ritual, gifting |
| Critic | Looks for ways an idea or plan could fail |
| Customer panel | Four people of different ages react to every idea |

You can answer the Lead's questions and add information at any time. The agents make the decisions.

## What code decides

- Budgets, spending limits and when a weak ad stops
- Every number: ROAS, acquisition cost, click rate
- Which claims are not allowed in an ad
- How simulated customers behave. Their tastes are hidden from the agents and shown once the campaign ends

After each campaign, the agents' picks are compared with random picks from the same ideas, and each lesson is checked against the customers' real tastes.

## Run it

Needs Node 22 or later, and pnpm.

```bash
pnpm install
pnpm build
DEEPINFRA_API_KEY=... APP_PASSWORD=... SESSION_SECRET=... node server.js
```

| Setting | |
|---|---|
| `DEEPINFRA_API_KEY` | Required. Text and image models |
| `APP_PASSWORD` | Required. Shared password for signing in, at least 10 characters |
| `SESSION_SECRET` | Required. Any long random text |
| `DATABASE_URL` | `mysql://user:password@host:3306/name`. Without it, campaigns are lost on restart. Encode special characters in the password |
| `DATABASE_TLS` | Databases on another host must use verified encryption. Set to `off` only for a private network |
| `PORT` | Defaults to 3000 |

Tables are created on first start.

```bash
pnpm test
```

## Layout

| Path | |
|---|---|
| `server/engine.js` | The campaign, step by step |
| `server/prompts.js` | What each agent is told and must return |
| `server/simulator.js` | Simulated customers and the budget rule |
| `server/rules.js` | Limits agents cannot override |
| `server/config.js` | Models, creative styles, limits |
| `data/brand.json` | Brand facts and products. The brand is made up |
| `web/` | The screen |
