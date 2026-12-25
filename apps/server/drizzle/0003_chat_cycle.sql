ALTER TABLE "chat_messages" ADD COLUMN "cycle" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Keep the conversation already in progress. Older messages stay archived as cycle 0.
WITH current_games AS (
  SELECT m.id, m.cycle, min(b.created_at) AS started_at
  FROM matches m
  JOIN balls b ON b.match_id = m.id AND b.cycle = m.cycle
  GROUP BY m.id, m.cycle
)
UPDATE chat_messages AS c
SET cycle = g.cycle
FROM current_games AS g
WHERE c.match_id = g.id AND c.created_at >= g.started_at;
--> statement-breakpoint
CREATE INDEX "chat_by_cycle" ON "chat_messages" USING btree ("match_id","cycle","created_at");
