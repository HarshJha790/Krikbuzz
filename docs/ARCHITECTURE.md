# How Krikbuzz works

```mermaid
flowchart LR
  Web[React client] -->|REST| API[Fastify]
  API --> DB[(Postgres)]
  Timer[Seeded engine] -->|lock and commit| DB
  Timer -->|after commit| Hub[WebSocket hub]
  API -->|chat| Hub
  Hub -->|ordered replay and live| Web
  Jobs[Commentary worker] --> DB
  Jobs --> AI[Optional models]
  API -->|moderation and intent| AI
```

## Account access

Signup proves inbox ownership before creating a user. Login requires the password and a fresh email code. Sign-in and recovery use different codes. The server generates six digits with Node’s randomInt and stores an HMAC over the normalized address, purpose, session version and code. A PostgreSQL row lock serializes attempts. Wrong guesses commit to the database and the first successful attempt deletes the row. Codes expire after ten minutes. A send cooldown prevents duplicate mail, while per-IP and per-address limits constrain requests on the single instance.

A reset increments the user’s session version, clears outstanding codes and removes push subscriptions. Each authorized request checks both the token version and the current database role. Old sessions and tokens issued before email verification are rejected. Brevo receives only the message and email addresses. Tests intercept delivery in an isolated schema.

## Persistence and ordering

Users store bcrypt hashes and server-owned roles. Matches holds the high-water sequence and a checkpoint of the pure engine, including seed, wickets, strike, free hit, legal count and target. Match cycles delimit repeated games. Each delivery stores batter, non-striker, bowler, extras, dismissal and a cumulative scoreboard as JSONB, with match, seq, innings, over, legal flag, cycle and creation time indexed or recorded separately. The API reads the latest committed score. Commentary is keyed by the hash of delivery facts. Chat messages reference users. Predictions have one unique key per user, match, cycle, innings and over.

Automatic ticks and admin advances take a transaction advisory lock and row lock. A tick checks elapsed time under lock. Saving the next checkpoint, inserting the ball, and settling open picks for completed or shortened overs commit together. Pick submission also locks that row, so the first delivery, even a wide, closes the over to entries. Only null points can be settled.

## How do medals outlast a match?

The PostgreSQL view `prediction_standings` sums settled picks for each fan within each match and cycle. Higher scores rank first, with user ID breaking ties. When the simulator sets `ended_at` for the first time, a trigger records up to three medal rows from that view. This happens after the final over settles, in the same transaction as the last ball. Each place and each fan can appear only once per game. Migration 0004 applies the same rule to completed games with stored predictions.

The match leaderboard and recent picks use the active cycle. The global leaderboard and public profiles count the same permanent medal rows independently of ball retention. Fans enter the global rankings after their first settled prediction. Each over result or socket reconnect refreshes open rankings. A final delivery or reconnect refreshes open profiles.

## How does a fan catch up?

The browser opens a socket from the last sequence in its snapshot. Before reading history the server registers a queue for the socket. It sends committed rows after the cursor in ascending order, drains queued events excluding already sent sequences, then sends directly. Reconnection uses jittered exponential backoff. Ping/pong detects lost sockets. A slow reader with over 4 MiB queued is disconnected to bound memory. History is finite. A client returning after retention can only recover retained deliveries. Non-ball events are transient, so chat and rankings refresh on reconnect.

## How does Ask know who is on strike?

A saved delivery records the batter who faced it. The scorecard applies the same end changes as the simulator, replacing dismissed batters, counting crossings without the automatic wide or no-ball penalty and swapping ends after the sixth legal ball. The next bowler comes from the fixed over rotation. Player searches follow the batting or bowling innings of the named player. A short name shared by two players prompts a clarification.

## What prevents invented scores?

The engine runs without a model. The commentary worker walks the same seed ahead of play and builds a short list of fact-checked choices for each ball. It asks the model to return the positions of its selections, which keeps the response small. Only a sentence from the corresponding ball’s list can be stored. The worker skips already cached selections and makes one smaller retry pass over missing deliveries. Templates cover misses. A keyword router or a strict validated intent chooses a calculation. Only application code reads the current cycle and formats numbers from stored facts. No model-generated SQL, numbers or free-form answers reach the client. Classification can misunderstand a question, especially compound or ambiguous ones. Stored or simulated errors would propagate to the answers. Chat is rendered as text, checked locally, then classified when configured.

## What breaks first at 100,000 fans?

The likely first limits on one host are file descriptors, TCP/TLS memory and the time to enqueue writes for one event. For capacity planning, measure resident bytes per socket under load and multiply by connected fans. Estimate outbound bytes per second as serialized bytes per event times events per second times subscribers, plus transport overhead. Slow readers multiply queued memory. A 50-client loopback test cannot establish production capacity.

Partition connections across hubs with Redis and keep one database writer. Add jitter and a shared recent-delivery ring to prevent reconnect storms replaying the same SQL repeatedly. Page old history and cap concurrent replays. Cache the top ranks per completed over and separately retrieve personal rank. Chat can exceed delivery traffic by orders of magnitude. Limit admission, batch and sample high-volume rooms, and isolate moderation workers. Monitor event-loop delay, reconnect counts, backlog age, memory and end-to-end client latency before sizing infrastructure.

## Two-instance mode

Set the same REDIS_URL, DATABASE_URL and JWT_SECRET on each node. Each committed event goes to the demo channel. Every hub serializes its delivery queue, checks sequence continuity and fetches missing rows from PostgreSQL. A periodic high-water check covers a dropped final publication. A Redis sorted set and atomic Lua script enforce the shared chat window with Redis server time. A Redis outage can interrupt chat and other transient events. The ball log remains authoritative. Model budgets are local to each instance.

Replay reads a high-water mark after subscribing, then uses pages of 256 rows up to that mark. It pauses between pages above 1 MiB of queued sends and disconnects persistently stalled readers after five seconds. Automatic ticks compare the last saved delivery time to the database clock to avoid host clock skew between instances.
