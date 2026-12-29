# Growth

Growth is a working prototype of a marketing team made of AI agents. You give it an occasion, a budget and a sales target. The agents study well-known campaigns, current advertising news and past sales, write the ads, criticise each other's work, choose what to run, and use the results to plan a second round.

![A campaign on day 4, with the team on the left, their conversation in the middle and the ads on the right](docs/screenshots/campaign.png)

## What is real and what is simulated

| Part | Status | Details |
|---|---|---|
| Agents' ideas, reviews and decisions | **Real, live** | Written by language models while the campaign runs. Nothing is scripted |
| Your answers and notes | **Real, live** | Passed to the Lead during the campaign |
| Your review | **Real** | Your view of a finished campaign, passed to the Lead and the Creatives in the next one |
| Advertising news | **Real, live** | Headlines and short summaries from seven marketing news sites, read when a campaign starts and kept for 30 minutes. The Researcher does not open the full articles or search the wider web |
| Campaign library | **Real, collected earlier** | 30 well-known campaigns from many industries, 1948 to 2026, each with a link to its source. They are included for awards, reach or lasting recognition, which is not proof that they increased sales |
| Competitor messages | **Real, collected earlier** | Nine published messages from Indian fragrance brands, with links to their sources |
| Brand and products | **Made up** | Sohra Perfumes is a fictional Indian brand with three products: Mogra Evening, Khus Monsoon and Oudh Rose |
| Past ads and their sales | **Simulated** | Generated to give the Analyst some history to work from |
| Customers, clicks, orders and sales | **Simulated** | Produced day by day by a simulator with some random variation. No ads are published and no ad money is spent |
| Customer panel | **Fictional people, live reactions** | A language model plays four made-up shoppers |

The app is not connected to Meta, Google or an online store. The ad budget and the figures on the dashboard, such as ROAS, orders and sales, describe the simulation. Budget moves and totals are calculated live from those simulated results.

Ads are text only for now. Each one comes with a suggested photo, described in words.

## The team

| Agent | Role |
|---|---|
| **Lead** | Runs the campaign. Asks you questions, briefs the team and makes the final decisions |
| **Researcher** | Looks for current trends in advertising news, picks ideas worth borrowing from well-known campaigns, and finds what competitors have missed |
| **Analyst** | Reads the sales figures and separates strong evidence from weak |
| **Creatives** | Five copywriters with one style each: contradiction, rhyme, nostalgia, everyday ritual and gifting |
| **Critic** | Looks for reasons an idea could fail, then challenges the Lead's plan |
| **Customer panel** | Four fictional shoppers, aged 21 to 52, who react to every ad |

Your part is to provide information, such as stock, timing or anything to avoid. You can add more at any point, and the Lead takes it into account. The agents make the decisions while a campaign runs. When it ends, you have the last word on what it taught.

## How a campaign works

A campaign has two rounds. Each round covers seven simulated days and follows the same six steps.

**1. Research.** In round 1, the Researcher reads the latest advertising news, the campaign library and the competitor messages, the Analyst reviews past ads, and the Lead asks you up to three questions. In round 2, the Analyst reviews the round 1 results.

![The Lead asking three questions before the campaign starts](docs/screenshots/question.png)

**2. Ideas.** The Lead writes a brief, and each Creative returns two ads. Creatives also get the Researcher's trends and any borrowed idea that suits their style. They see the idea behind a campaign, not the brand it came from.

**3. Review.** Ads that break a rule are removed automatically. The Customer panel scores the rest, and the Critic points out problems.

**4. Decide.** The Lead picks four ads and explains why. The Critic questions the plan once, and the Lead answers before confirming.

![Customers and the Critic responding to the ideas for round 2](docs/screenshots/review.png)

**5. Live.** The ads run with an equal share of the budget. After day 2, money moves towards the ads that sell. After day 4, weak ads can be stopped.

**6. Learn.** The Analyst suggests lessons and the Lead decides which to keep. They guide round 2 and later campaigns.

## Your review

The team can only read the numbers. When a campaign finishes, the **Your review** tab asks where you see it differently.

![The review tab, with a lesson the founder disagrees with and an ad whose caption they would change](docs/screenshots/your-review.png)

- **Lessons.** Agree or disagree with each one. A lesson you disagree with is not used again, even if a later campaign suggests it once more. You can change your mind at any time.
- **Ads.** Each ad shows the team's reading of its figures. Agree or disagree, and say what you would change: the caption, the idea, the audience, the timing or nothing.
- **Anything the numbers missed.** A note about the campaign as a whole.

Disagreeing needs a reason, because the reason is what the team learns from. Your views go to the Lead and the Creatives at the start of the next campaign in the same market, and that campaign's Activity tab lists exactly what they were told. The team is asked to follow your view even where the figures point the other way, and to say so once when they do. The Analyst, the Critic and the Customer panel are not told, so their reading stays independent. The rules on claims still apply.

## Reading the results

![Results page showing return by day, agents compared with random choice, and lessons](docs/screenshots/results.png)

The main figure is ROAS, or return on ad spend: the sales made for every ₹1 spent on ads. A ROAS of 2.5x means ₹2.50 in sales for each rupee.

Two checks help you judge the agents fairly:

- **Agents against random choice.** The campaign is replayed 200 times with the agents' ads and 200 times with ads picked at random from the same ideas.
- **Lessons against real preferences.** The simulated customers have preferences that the agents never see. When the campaign ends, each lesson is marked right, wrong or unclear against them.

The app includes one recorded campaign, so you can look around before starting your own. In that campaign the agents' ads returned 3.06x, against 2.16x for random picks. This shows how the system behaves with simulated customers. It does not predict real sales.

## What the agents do not control

Some things are handled by ordinary code instead of a language model:

- The figures on the dashboard, including spend, orders and ROAS
- Budget limits. No ad can take more than half of a day's budget
- A check for banned claims, such as how long a scent lasts, health benefits, reviews and discounts. It catches common wording, so real ads would still need a person to approve them
- A check that no ad names another brand on the lists or reuses one of the famous lines in the library
- The sources behind each trend. A trend is shown only if at least two articles support it
- The limit on AI cost for each campaign

A campaign takes 7 to 11 minutes and uses roughly $0.03 of AI credit.

## Running it

You need Node.js 22 or later, pnpm, and a [DeepInfra](https://deepinfra.com) API key.

```bash
pnpm install
pnpm build
pnpm start
```

Set these as environment variables on your computer or hosting service. Do not save real values in the repository.

| Variable | Required | Purpose |
|---|---|---|
| `DEEPINFRA_API_KEY` | Yes | Access to the language models |
| `APP_PASSWORD` | Yes | The password people use to sign in. At least 10 characters |
| `SESSION_SECRET` | Yes | Long random text that keeps sign-ins secure |
| `DATABASE_URL` | Recommended | `mysql://user:password@host:3306/name`. Without it, campaigns are lost when the app restarts |
| `DATABASE_TLS` | No | Set to `off` only if the database is on a private network without encryption |
| `PORT` | No | Defaults to 3000 |

Tables are created the first time the app starts. If the database password contains symbols such as `#` or `@`, write them in URL form (`%23`, `%40`). Run the tests with `pnpm test`. They do not use AI credit.

## Built with

Node.js and Express, React, MySQL, and open language models from the DeepSeek, GLM, Hunyuan and MiniMax families, hosted by DeepInfra.

| Where to look | What is there |
|---|---|
| `server/engine.js` | The campaign, step by step |
| `server/prompts.js` | What each agent is told |
| `server/founder.js` | Your review, and how it is passed on |
| `server/simulator.js` | Simulated customers and the budget rule |
| `server/config.js` | Models, creative styles and limits |
| `server/news.js` | The advertising news reader |
| `data/brand.json` | Products and brand facts |
| `data/campaigns.json` | The campaign library |
| `web/` | The interface |
