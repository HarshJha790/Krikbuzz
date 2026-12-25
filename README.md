# Krikbuzz Live

Maintained by [Harsh Jha](https://github.com/HarshJha790)

[Open the live match](https://krikbuzz-live-vl8o.onrender.com) · [API health](https://krikbuzz-live-vl8o.onrender.com/api/health) · [Architecture and walkthrough](docs/ARCHITECTURE.md)

Mumbai Tigers play Delhi Falcons in a repeating, simulated T20 match called `demo`. Watch the live feed without an account. Sign up to predict the next over, chat and ask questions about the scorecard. The React app, JSON API and native WebSocket share a Fastify origin.

The free Render service sleeps when idle. Open the link a minute or two before a demo and wait for a new ball to appear.

## Match centre

![Mumbai Tigers batting, with the live score, recent balls, predictions and runs per over](docs/images/desktop.webp)

<details>
<summary>Delhi Falcons chasing on desktop</summary>

![Delhi Falcons batting with the target and required run rate](docs/images/chase.webp)

</details>

<details>
<summary>Mobile feed and navigation</summary>

<img src="docs/images/mobile.webp" width="320" alt="Mobile match centre with five quick actions" />
<img src="docs/images/menu.webp" width="320" alt="Open match menu on a phone" />

</details>

<details>
<summary>Global leaderboard and public profile with example results</summary>

![Global rankings with lifetime gold, silver and bronze counts](docs/images/global-leaderboard.webp)

<img src="docs/images/global-mobile.webp" width="320" alt="Global leaderboard and match switch on a phone" />
<img src="docs/images/medals.webp" width="320" alt="Fan profile with lifetime totals and the last three medals" />

</details>

- Use the sidebar to open the feed, over analysis, Ask, predictions, rankings or fan chat. Collapse the sidebar on a wide screen to make room for the match. Hover or use the keyboard to reveal the labels. On phones, the menu opens a drawer and five shortcuts stay at the bottom.
- The artwork follows the team batting. Light mode and the desktop sidebar preference are saved on this device. A dot on fan chat signals new messages received while viewing another section.
- Filter the recent feed by wickets or boundaries. The chart shows up to five overs of the current innings. Each total comes from the last delivery snapshot for that over, including extras. An ellipsis in the breakdown means some earlier balls have left the 30-ball window.
- Open Predictions to see your last three picks this match. Points count across both innings and reset at the start of the next match. The top three earn gold, silver and bronze medals.
- Open **Global leaderboard** in the Fan zone to compare lifetime medals. On phones, tap **Leaderboard** and switch between **This match** and **Global**. Select **Show more** for the next 25 fans.
- Tap your initial in the header or a fan’s name in chat or either leaderboard to open a public profile. It shows lifetime gold, silver and bronze counts and the three most recent medals. Use **Copy profile link** to share it.

The Vite client uses React, TypeScript and Tailwind CSS v4. The [sidebar reference by Manu Arora](https://21st.dev/@manuarora700/components/sidebar) is adapted in `apps/web/src/components/ui/sidebar.tsx`. The reusable sidebar handles keyboard focus, mobile dialogs and Framer Motion. Match-specific actions live in `Navigation.tsx`. The stylesheet entry is `apps/web/src/style.css`.

## Local development

Use Node 24, pnpm 10 (see packageManager), Docker Compose and OpenSSL. Run at the repository root in a fresh checkout.

```sh
corepack enable
pnpm install --frozen-lockfile
docker compose up -d
sed "s/^JWT_SECRET=$/JWT_SECRET=$(openssl rand -hex 32)/" .env.example > .env
pnpm build
pnpm start
```

Keep your existing .env if you have one. Wait for PostgreSQL to accept connections before starting. Browse http://localhost:3000. Startup runs the Drizzle migrations, registers demo, optionally seeds the admin and resumes play. For hot reload run `pnpm dev` and `pnpm --filter web dev` in separate shells. Postgres persists in a named volume. The Compose password is for loopback development only.

## Settings

- Set DATABASE_URL to a direct PostgreSQL connection with migration privileges. Use verified TLS for hosted connections. JWT_SECRET must have at least 32 characters. PORT defaults to 3000.
- ADMIN_EMAIL and ADMIN_PASSWORD are optional together. A pre-existing fan cannot be promoted by setting their email. Signup creates fans. Passwords require 8 characters and at most 72 UTF-8 bytes. Bearer tokens expire after one day.
- Optional REDIS_URL enables shared fan-out and chat throttling. Use one instance without Redis.
- To use models, create an API key in Google AI Studio or Groq Console. Set GEMINI_API_KEY and GEMINI_MODEL or GROQ_API_KEY and GROQ_MODEL using a currently available JSON-capable model ID from your account. Set GEMINI_DAILY_LIMIT and GROQ_DAILY_LIMIT to per-process request budgets. Counters reset on restart or UTC day change. Per-provider timeouts are 30 seconds for commentary, 15 seconds for innings summaries and eight seconds for Ask and chat moderation. HTTP 429 pauses that provider for one minute. A rejected commentary request (HTTP 400, 401, 403 or 404) also triggers this pause. No key is required for the templates, keyword queries and local moderation. Local filtering is less reliable against obfuscation and context, and can flag harmless text. Configured providers receive chat text, unmatched questions and fictional match facts, never passwords.
- Keep all secrets server-side in .env or hosting settings. Do not use VITE_ prefixes.

### Email verification and recovery

Configure email **before deploying this version**. Watching the match works without a sender. Signup, login and password recovery require delivery to a real inbox. The server will not grant access when delivery is unavailable.

1. In [Brevo](https://www.brevo.com/), use the free plan and verify a sender under **Senders, Domains & Dedicated IPs**. Check that transactional sending is enabled. Stay within the free allowance and leave paid upgrades off.
2. Create a [Brevo API key](https://app.brevo.com/settings/keys/api). Keep it private. In Render, open **krikbuzz-live → Environment → Edit**. Set `BREVO_API_KEY` to the API key and `MAIL_FROM` to the verified sender's email address. For local development the same settings go in the ignored `.env`. The app uses HTTPS for delivery.
3. Deploy the version containing email verification after the settings have been saved. Database migrations run on startup. Existing users keep their points. Old sessions expire, and all users, including the admin, need access to the inbox on their account.
4. With your own inbox, try creating a fan account, signing out, then **Sign in → Forgot password?**. Enter the reset code and a new password, then sign in with that password and the new login code. Admin passwords are managed with `ADMIN_PASSWORD` in Render.

**API change from the original assignment.** A request to `POST /api/auth/signup` or `POST /api/auth/login` with the original fields now returns HTTP 202 with `{ "requiresCode": true, "retryAfter": 60 }`. Submit the same request again with a six-digit string `code` to receive `{ "token", "user" }`. Login checks the password before sending a code. Each code expires in ten minutes, permits five guesses, and is valid for one email address and one purpose. Wait at least 60 seconds to resend.

`POST /api/auth/forgot-password` takes `{ "email" }` and gives the same response whether or not the email belongs to a fan. `POST /api/auth/reset-password` takes `{ "email", "code", "password" }`. A successful reset signs out all devices and removes push subscriptions. The code never appears in a response or application log.

`pnpm test` and `pnpm fan` use an isolated test database schema and capture codes in process. They require no email credentials and send no email.


### Checking Gemini commentary

Set GEMINI_MODEL to the model ID without the `models/` prefix. Restart `pnpm start` after editing .env. Look for `AI commentary saved 30/30 lines` or a smaller count for a partial batch. Each saved line persists across restarts. A fully cached demo makes no new commentary requests.

The worker continues past a failed batch, then retries missing deliveries once in batches of up to 15. It stops after two consecutive empty batches or when all providers have exhausted their budgets or entered cooldown. The simulator keeps running with template lines for any outstanding deliveries. Logs identify the affected feature without printing private inputs or provider responses. If you need to check the cache, run `docker compose exec -T postgres psql -U cricket -d krikbuzz -c "SELECT source, COUNT(1) FROM commentary GROUP BY source;"` from the repository root.

## Verification

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
# With the server running
pnpm exec playwright install chromium  # if system Chromium is unavailable
pnpm smoke
pnpm fan  # isolated local fan journey against the built app
pnpm load http://localhost:3000
```

Tests create and drop random test schemas. Use a development database. Smoke uses BASE_URL if set. Load uses 50 sockets, disconnects one, and checks replay, gaps, duplicates and the one-second live threshold. It compares server emit and client wall clocks. Use synchronized clocks. Replay samples are excluded from live latency. See [architecture](docs/ARCHITECTURE.md) and [spec](docs/SPEC.md) for the contract.

### Live WebSocket check

With the demo awake, run the following from the repository root. Local Docker services are unnecessary for this check.

```sh
pnpm load https://krikbuzz-live-vl8o.onrender.com
```

In one run against revision `fd6429f`, 50 clients received a combined 348 live ball messages. The maximum measured delay was 361 ms. The reconnecting client replayed two balls, with zero gaps, duplicates or connection failures across the run. Results depend on the network and clock synchronization. If `maxMs` is negative, synchronize the client clock and repeat the test.

## Assumptions

- Innings and overs in requests start at 1. The display uses completed legal overs plus balls. Illegal deliveries share the next legal delivery label. Their runs still count. Only the next unstarted over accepts picks, including the short interval between overs. An exact bucket scores 10, either adjacent bucket scores 3, otherwise 0. The web client sends the optional `cycle` with a pick so a stale submission receives 409.
- `GET /api/matches/demo/leaderboard` returns the current cycle’s top 100, plus the signed-in fan’s rank and recent picks. At least one settled pick qualifies a fan, including a zero-point pick. Ties sort by user ID.
- `GET /api/leaderboard/global?offset=0` returns up to 25 fans who have a settled prediction or a medal. The server orders fans by most golds, then most silvers, then most bronzes. User ID breaks exact ties. Pass `nextOffset` as the next offset until it is null.
- `GET /api/users/:id/profile` returns the public ID, display name, lifetime medal totals and three most recent awards. A profile link uses `/#fan/<id>` and works without signing in.
- GET /api/matches returns an array with score and 30 recent deliveries. GET /api/matches/demo/balls?since=0 returns ascending retained history. WS /ws?matchId=demo without since is live only. since=0 replays all retained history. Finished cycles older than 24 hours are pruned on loop rollover. Scores reset on a new cycle but seq never resets. The client keeps the most recent 30 deliveries.
- Match writes require Bearer auth. Admin simulate accepts an optional balls count from 1 to 30, default 1. Chat attempts including blocked messages count toward the sliding limit.
- Fan chat spans both innings and starts fresh on the first ball of each new game. GET chat returns the latest 50 messages for the current game. POST accepts `{text}` or `{text, cycle}`. If the game changes during moderation or the submitted cycle is stale, the server returns 409. Earlier conversations stay in PostgreSQL.
- Ask defaults to the current innings of the current cycle. For bowling and batting leaders, ask “Who took the most wickets in the match?” to include both innings, or specify “first innings” or “second innings”. These questions work without a model. The best bowler is the one with the most wickets. Shared leads list every tied player. Ask about a full name, first name or unique surname. For example, try “Who’s on strike?”, “What does Mumbai need to win?”, “How much did Om score?”, “Aarav vs Om”, “Delhi powerplay”, “Last six balls”, “Bowling card” or “What happened at 2.3?”. The app distinguishes bat and ball figures across innings and asks for clarification on ambiguous names. Recent deliveries include wides and no-balls. Select Ask the match in the sidebar on a laptop, or tap Ask in the bottom bar on a phone.
- The engine models wides, no-balls, byes, leg byes, caught and bowled dismissals. It does not simulate reviews, run-outs, rain or super overs.

## Free demo deployment

The Blueprint requests one free Render web service in Singapore. Check [Render Free](https://render.com/docs/free) and [Neon Free](https://neon.com/docs/introduction/plans) before creating resources. Confirm a zero-cost estimate, leave paid upgrades and overages disabled, and stop if either dashboard requires a paid plan. The simulator pauses when the host sleeps and resumes from the last committed delivery on startup. Open the demo before an evaluation and wait for the score to advance. Free hosting cannot guarantee continuous uptime.

1. Create a Neon Free project near the server, preferably in Singapore. Use its direct PostgreSQL connection string with verified TLS.
2. Create a Render Blueprint from this repository's main branch. Review `render.yaml`, supply DATABASE_URL and the admin settings in the dashboard, and leave REDIS_URL empty for the single instance. The Blueprint generates JWT_SECRET.
3. Configure the verified sender as shown in [Email verification and recovery](#email-verification-and-recovery). Leave AI credentials empty or use a project with free quota and billing disabled. The app's request limits alone cannot guarantee zero cost. The hosted database starts with its own empty commentary cache.
4. Check `/api/health` and run `pnpm load https://HOST` with the deployed origin. Check database compute and storage usage after testing.

To exercise two local instances, start with REDIS_URL=redis://127.0.0.1:6379 in both shells. Set PORT=3001 for the second process. Run `pnpm load http://localhost:3000 http://localhost:3001`. The clients alternate between origins.

## Browser extras

The production build installs a service worker over HTTPS or localhost. After one connected visit it can reload the shell and the last saved public score and recent deliveries offline. Network features resume after reconnection. On browsers exposing SpeechRecognition, the microphone populates the Ask input for review before sending. Browser speech services may process audio remotely.

For opt-in Web Push, generate a VAPID keypair locally with `pnpm --filter server exec web-push generate-vapid-keys`. Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and a VAPID_SUBJECT contact such as a mailto URI. Restart, sign in and select the notification bell. The server allows Chrome, Firefox and Apple push endpoints, stores one subscription per fan and sends at most one wicket alert per five minutes. Turn off alerts before signing out of a shared device. Real push delivery needs browser permission and outbound provider access.
