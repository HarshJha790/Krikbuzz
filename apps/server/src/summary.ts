import { z } from "zod";
import type { Ball } from "shared";
import type { Database } from "./db";
import type { LLMProvider } from "./provider";
import { cycleBalls } from "./ask";
import { highlights } from "./scorecard";
import type { Publish } from "./hub";
export async function summary(list: Ball[], ai: LLMProvider) {
  const facts = highlights(list);
  const choices = facts.map((line, i) => [
    line,
    ["Final total — ", "Batting highlight — ", "Bowling highlight — "][i] + line,
  ]);
  const result = z
    .object({ lines: z.array(z.string()).length(3) })
    .safeParse(
      await ai.json(
        'Pick one exact sentence from each pair to summarize a cricket innings. JSON {"lines":["...","...","..."]}.',
        choices,
        "summary",
      ),
    );
  return result.success && result.data.lines.every((line, i) => choices[i].includes(line))
    ? result.data.lines
    : facts;
}
export function withSummary(db: Database, ai: LLMProvider, publish: Publish): Publish {
  return (event) => {
    publish(event);
    if (event.type !== "ball") return;
    const { score, cycle, innings } = event as Ball;
    if (!score.ended) return;
    void cycleBalls(db, innings, cycle)
      .then(async (list) => {
        const lines = await summary(list, ai);
        publish({ type: "summary", cycle, innings, lines });
      })
      .catch(console.error);
  };
}
