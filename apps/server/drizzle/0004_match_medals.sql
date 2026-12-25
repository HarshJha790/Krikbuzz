CREATE TABLE "medals" (
	"match_id" text NOT NULL,
	"cycle" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"points" integer NOT NULL,
	"rank" integer NOT NULL,
	CONSTRAINT "medals_match_id_cycle_rank_pk" PRIMARY KEY("match_id","cycle","rank"),
	CONSTRAINT "medal_rank" CHECK (rank BETWEEN 1 AND 3)
);
--> statement-breakpoint
ALTER TABLE "medals" ADD CONSTRAINT "medals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "medals" ADD CONSTRAINT "medals_match_id_cycle_match_cycles_match_id_cycle_fk" FOREIGN KEY ("match_id","cycle") REFERENCES "match_cycles"("match_id","cycle") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_medal_per_game" ON "medals" USING btree ("user_id","match_id","cycle");--> statement-breakpoint
CREATE VIEW "prediction_standings" AS (
  SELECT match_id, cycle, user_id, sum(points)::int AS points,
    row_number() OVER (PARTITION BY match_id, cycle ORDER BY sum(points) DESC, user_id)::int AS rank
  FROM predictions WHERE points IS NOT NULL
  GROUP BY match_id, cycle, user_id
);
--> statement-breakpoint
-- The simulator closes the game after settling the last over in the same transaction.
CREATE FUNCTION award_match_medals() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO medals (match_id, cycle, user_id, points, rank)
  SELECT match_id, cycle, user_id, points, rank
  FROM prediction_standings
  WHERE match_id = NEW.match_id AND cycle = NEW.cycle AND rank <= 3
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER match_podium AFTER UPDATE OF ended_at ON match_cycles
FOR EACH ROW WHEN (OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL)
EXECUTE FUNCTION award_match_medals();
--> statement-breakpoint
-- Apply the same rule once to already completed games. Unsettled picks never count.
INSERT INTO medals (match_id, cycle, user_id, points, rank)
SELECT s.match_id, s.cycle, s.user_id, s.points, s.rank
FROM prediction_standings s JOIN match_cycles c USING (match_id, cycle)
WHERE c.ended_at IS NOT NULL AND s.rank <= 3
ON CONFLICT DO NOTHING;
