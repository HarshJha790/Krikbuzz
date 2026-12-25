import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createApp } from "./app";
import * as providers from "./provider";
import { chat, matches, users } from "./schema";

if (!process.env.DATABASE_URL) process.loadEnvFile();

test("chat pins text-only sends before moderation and rejects stale match numbers", async () => {
  const moderate = vi.fn(async () => ({ block: false }));
  const provider = vi
    .spyOn(providers, "provider")
    .mockReturnValueOnce({ enabled: false, json: moderate });
  const { app, db } = await createApp(`test_${randomUUID().replaceAll("-", "")}`);
  try {
    const [fan] = await db
      .insert(users)
      .values({ name: "Test fan", email: "fan@example.test", hash: "unused" })
      .returning();
    const token = app.jwt.sign({ sub: fan.id, version: fan.sessionVersion });
    const url = "/api/matches/demo/chat";
    const send = (text: string, cycle?: number) =>
      app.inject({
        method: "POST",
        url,
        payload: { text, cycle },
        headers: { authorization: `Bearer ${token}` },
      });
    const first = await send("Opening game");
    expect(first.json()).toMatchObject({ matchId: "demo", cycle: 1 });
    expect((await app.inject(url)).json().messages).toEqual([first.json()]);

    moderate.mockImplementationOnce(async () => {
      await db.update(matches).set({ cycle: 2 });
      return { block: false };
    });
    expect((await send("Still being checked")).statusCode).toBe(409);
    expect((await send("Stale tab", 1)).statusCode).toBe(409);
    expect((await app.inject(url)).json().messages).toEqual([]);
    const next = await send("Second game", 2);
    expect(next.json()).toMatchObject({ matchId: "demo", cycle: 2 });
    expect((await app.inject(url)).json().messages).toEqual([next.json()]);
    expect(await db.select().from(chat)).toHaveLength(2);
  } finally {
    provider.mockRestore();
    await app.close();
  }
});
