import { createHash } from "node:crypto";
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
  const rows = facts.map((ball) => ({ ball, choices: options(ball) }));
  const output = z
    .object({ lines: z.array(z.string()).length(rows.length) })
    .safeParse(
      await ai.json(
        'Edit cricket commentary for variety. Copy exactly one line from each corresponding choices list, in order. Respond with JSON {"lines":["..."]}.',
        rows,
        "commentary",
      ),
    );
  if (!output.success) return [];
  return output.data.lines.flatMap((line, i) =>
    rows[i].choices.includes(line) ? [{ key: factKey(facts[i]), line, source: "llm" }] : [],
  );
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
  const todo = upcoming.filter((f) => !done.has(factKey(f)));
  if (!todo.length) console.info("AI commentary already cached for the full demo");
  while (todo.length && !signal.aborted) {
    const facts = todo.splice(0, 30);
    const batch = await generate(facts, ai);
    if (signal.aborted) return;
    if (!batch.length) {
      console.warn("No valid AI commentary in this batch. Keeping fallback lines.");
      return;
    }
    for (const row of batch) {
      if (signal.aborted) return;
      await db.insert(commentary).values(row).onConflictDoUpdate({ target: commentary.key, set: row });
      publish({ type: "commentary", ...row });
    }
    console.info(`AI commentary saved ${batch.length}/${facts.length} lines`);
  }
}
