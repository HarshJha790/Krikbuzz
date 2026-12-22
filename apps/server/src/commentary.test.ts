import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createApp } from "./app";
import { warm } from "./commentary";
import { provider, type LLMProvider } from "./provider";
import { commentary } from "./schema";

if (!process.env.DATABASE_URL) process.loadEnvFile();

test("a partial batch and a timeout preserve successes and retry only missing commentary", async () => {
  const { db, app } = await createApp(`test_${randomUUID().replaceAll("-", "")}`);
  const requests: number[] = [];
  const published: string[] = [];
  const ai: LLMProvider = {
    enabled: true,
    async json(_, data, task) {
      expect(task).toBe("commentary");
      const rows = data as string[][];
      requests.push(rows.length);
      // Reproduce 179/180 saved followed by a timeout on the next 30.
      if (requests.length === 7) return null;
      const lines = rows.map(() => 1);
      if (requests.length === 4) lines[0] = 99;
      return { lines };
    },
  };
  const run = () =>
    warm(
      db,
      ai,
      (event) => {
        if (event.type === "commentary") published.push(String(event.key));
      },
      new AbortController().signal,
    );
  try {
    await run();
    expect(requests.slice(0, 9)).toEqual([30, 30, 30, 30, 30, 30, 30, 30, 10]);
    const retries = requests.slice(9);
    expect(Math.max(...retries)).toBeLessThanOrEqual(15);
    expect(retries.reduce((sum, n) => sum + n, 0)).toBe(31);
    const stored = await db.select().from(commentary);
    expect(stored).toHaveLength(250);
    expect(stored.every((r) => r.source === "llm")).toBe(true);
    expect(new Set(published).size).toBe(250);
    expect(published).toHaveLength(250);
    const initialCalls = requests.length;
    await run();
    expect(requests).toHaveLength(initialCalls);
  } finally {
    await app.close();
  }
}, 20000);

test("persistent failures and exhausted request budgets stop retries", async () => {
  const { db, app } = await createApp(`test_${randomUUID().replaceAll("-", "")}`);
  const request = vi.fn(async () => new Response(null, { status: 503 }));
  const env = { GEMINI_API_KEY: "fixture", GEMINI_MODEL: "fixture" };
  const signal = new AbortController().signal;
  const publish = vi.fn();
  try {
    await warm(db, provider(env, request), publish, signal);
    expect(request).toHaveBeenCalledTimes(2);
    request.mockClear();
    await warm(db, provider({ ...env, GEMINI_DAILY_LIMIT: "1" }, request), publish, signal);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockClear();
    request.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await warm(db, provider(env, request), publish, signal);
    expect(request).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
