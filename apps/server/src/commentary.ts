import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { Facts } from "shared";
import { deliver, opening } from "./engine";
import { commentary } from "./schema";
import type { Database } from "./db";
import type { Publish } from "./hub";
import type { LLMProvider } from "./provider";

export function factKey(f: Facts) {
  return createHash("sha256").update(JSON.stringify(f)).digest("hex");
}
// A closed set of valid sentences per delivery keeps even non-numeric claims grounded.
export function options(f: Facts) {
  const { batter: a, bowler: b, runs: r } = f;
  if (f.wicket) return [`${b} gets ${a} ${f.wicket}!`, `Gone! ${a} is ${f.wicket} off ${b}.`];
  if (f.extra)
    return [
      `${f.extra} — ${r + f.extras} added.`,
      `${r + f.extras} to the total, including a ${f.extra}.`,
    ];
  if (!r) return [`Dot ball. ${b} holds firm.`, `Nothing for ${a} off ${b}.`];
  const runs = r === 1 ? "a single" : `${r} runs`;
  return [
    `${a} picks up ${runs} off ${b}.`,
    `${b} concedes ${runs} to ${a}.`,
    r === 6
      ? `Over the rope! Six for ${a}.`
      : r === 4
        ? `Four! ${a} finds the fence.`
        : `${a} gets ${runs}.`,
  ];
}
export async function generate(facts: Facts[], ai: LLMProvider) {
  const rows = facts.map(options);
  const output = z
    .object({ lines: z.array(z.union([z.int(), z.string()]).catch(0)).length(rows.length) })
    .safeParse(
      await ai.json(
        `Choose varied cricket commentary. Return a JSON object with a "lines" array of exactly ${rows.length} integers, one per row in input order. Use 1 for the first choice, 2 for the second, or 3 only if a third choice exists.`,
        rows,
        "commentary",
      ),
    );
  if (!output.success) return [];
  return output.data.lines.flatMap((pick, i) => {
    // Accept exact sentence replies too, but always render from this delivery's own options.
    const index = typeof pick === "number" ? pick - 1 : rows[i].indexOf(pick);
    const line = rows[i][index];
    return line ? [{ key: factKey(facts[i]), line, source: "llm" }] : [];
  });
}
export async function warm(db: Database, ai: LLMProvider, publish: Publish, signal: AbortSignal) {
  if (!ai.enabled) return;
  let state = opening();
  const upcoming: Facts[] = [];
  do {
    const { facts, score, next } = deliver(state);
    upcoming.push(facts);
    state = next;
    if (score.finished) break;
  } while (upcoming.length < 500);
  const cached = await db
    .select()
    .from(commentary)
    .where(inArray(commentary.key, upcoming.map(factKey)));
  const done = new Set(cached.filter((r) => r.source === "llm").map((r) => r.key));
  const missing = new Map(upcoming.map((f) => [factKey(f), f]));
  for (const key of done) missing.delete(key);
  if (!missing.size) {
    console.info("AI commentary already cached for the full demo");
    return;
  }
  console.info(`AI commentary preparing ${missing.size} uncached lines`);
  // Finish the first pass before retrying misses. Stop a sustained outage from draining quota.
  let failures = 0;
  for (const size of [30, 15]) {
    if (!missing.size || !ai.enabled || failures >= 2) break;
    if (size === 15) {
      console.info(`AI commentary retrying ${missing.size} missing lines in smaller batches`);
      await delay(3000, undefined, { signal }).catch((error) => {
        if (!signal.aborted) throw error;
      });
    }
    const queue = [...missing.values()];
    while (queue.length && ai.enabled && failures < 2) {
      if (signal.aborted) return;
      const facts = queue.splice(0, size);
      const batch = await generate(facts, ai);
      if (signal.aborted) return;
      failures = batch.length ? 0 : failures + 1;
      for (const row of batch) {
        if (signal.aborted) return;
        await db.insert(commentary).values(row).onConflictDoUpdate({ target: commentary.key, set: row });
        missing.delete(row.key);
        publish({ type: "commentary", ...row });
      }
      console.info(`AI commentary saved ${batch.length}/${facts.length} lines`);
    }
  }
  if (missing.size) console.warn(`AI commentary keeping fallback lines for ${missing.size} deliveries`);
  else console.info("AI commentary cached for the full demo");
}
