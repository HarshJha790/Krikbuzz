import type { Prediction } from "shared";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  pgView,
  pgTable,
  text,
  uuid,
  integer,
  jsonb,
  primaryKey,
  index,
  uniqueIndex,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
const matchId = () =>
  text("match_id")
    .notNull()
    .references(() => matches.id);
const time = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const uid = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id);
export const users = pgTable("users", {
  id: uuid().defaultRandom().primaryKey(),
  email: text().notNull().unique(),
  name: text().notNull(),
  hash: text().notNull(),
  sessionVersion: integer("session_version").notNull().default(0),
  role: text().$type<"fan" | "admin">().notNull().default("fan"),
});
export const matches = pgTable("matches", {
  id: text().primaryKey(),
  seq: integer().default(0).notNull(),
  cycle: integer().default(1).notNull(),
  state: jsonb(),
});
export const cycles = pgTable(
  "match_cycles",
  {
    matchId: matchId(),
    cycle: integer().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.cycle] })],
);
export const balls = pgTable(
  "balls",
  {
    matchId: matchId(),
    seq: integer().notNull(),
    cycle: integer().notNull(),
    innings: integer().notNull(),
    over: integer().notNull(),
    legal: boolean().notNull(),
    data: jsonb().notNull(),
    createdAt: time(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.seq] })],
);
export const commentary = pgTable("commentary", {
  key: text().primaryKey(),
  line: text().notNull(),
  source: text().notNull(),
});
export const predictions = pgTable(
  "predictions",
  {
    userId: uid(),
    matchId: matchId(),
    cycle: integer().notNull(),
    innings: integer().notNull(),
    over: integer().notNull(),
    bucket: text().$type<Prediction["bucket"]>().notNull(),
    points: integer(),
  },
  (t) => [uniqueIndex("one_pick").on(t.matchId, t.cycle, t.innings, t.over, t.userId)],
);
// The live leaderboard and the final medals use exactly the same ranking.
export const standings = pgView("prediction_standings", {
  matchId: text("match_id").notNull(),
  cycle: integer().notNull(),
  userId: uuid("user_id").notNull(),
  points: integer().notNull(),
  rank: integer().notNull(),
}).as(sql`
  SELECT match_id, cycle, user_id, sum(points)::int AS points,
    row_number() OVER (PARTITION BY match_id, cycle ORDER BY sum(points) DESC, user_id)::int AS rank
  FROM predictions WHERE points IS NOT NULL
  GROUP BY match_id, cycle, user_id
`);
export const medals = pgTable(
  "medals",
  {
    matchId: text("match_id").notNull(),
    cycle: integer().notNull(),
    userId: uid(),
    points: integer().notNull(),
    rank: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.cycle, t.rank] }),
    uniqueIndex("one_medal_per_game").on(t.userId, t.matchId, t.cycle),
    foreignKey({ columns: [t.matchId, t.cycle], foreignColumns: [cycles.matchId, cycles.cycle] }),
    check("medal_rank", sql`rank BETWEEN 1 AND 3`),
  ],
);
export const chat = pgTable(
  "chat_messages",
  {
    id: uuid().defaultRandom().primaryKey(),
    matchId: matchId(),
    // Zero is reserved for legacy messages without an identifiable game.
    cycle: integer().notNull().default(0),
    userId: uid(),
    text: text().notNull(),
    createdAt: time(),
  },
  (t) => [index("chat_by_cycle").on(t.matchId, t.cycle, t.createdAt)],
);
export const subscriptions = pgTable("subscriptions", {
  userId: uid().primaryKey(),
  endpoint: text().notNull(),
  auth: text().notNull(),
  p256dh: text().notNull(),
  lastSent: timestamp("last_sent", { withTimezone: true }),
});

export const challenges = pgTable(
  "email_challenges",
  {
    email: text().notNull(),
    purpose: text().notNull(),
    digest: text().notNull(),
    attempts: integer().notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.email, t.purpose] })],
);
