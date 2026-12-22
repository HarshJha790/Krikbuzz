import { afterEach, expect, test, vi } from "vitest";
import { generate, options } from "./commentary";
import { deliver, opening } from "./engine";
import { provider } from "./provider";

const env = { GEMINI_API_KEY: "private-fixture", GEMINI_MODEL: "fixture" };
afterEach(() => {
  vi.restoreAllMocks();
});

test("30-ball commentary gets a longer deadline and reads split Gemini text without thoughts", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  let state = opening();
  const facts = Array.from({ length: 30 }, () => {
    const ball = deliver(state);
    state = ball.next;
    return ball.facts;
  });
  const lines = facts.map((f) => options(f)[0]);
  const ai = provider(env, async () =>
    Response.json({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: "discard" },
              { text: '{"lines":' },
              { text: `${JSON.stringify(lines)}}` },
            ],
          },
        },
      ],
    }),
  );
  expect((await generate(facts, ai)).map((row) => row.line)).toEqual(lines);
  expect(timeout).toHaveBeenLastCalledWith(30000);
  await ai.json("test", {});
  expect(timeout).toHaveBeenLastCalledWith(4000);
});

test("provider failures identify the cause without exposing requests, keys or responses", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const responses = [
    new Response("private-body", { status: 403 }),
    Response.json({ candidates: [] }),
    Response.json({ candidates: [{ content: { parts: [{ text: "private-body" }] } }] }),
  ];
  const ai = provider(env, async () => {
    const next = responses.shift();
    if (next) return next;
    throw Error("private-fixture");
  });
  for (let i = 0; i < 4; i++) expect(await ai.json("private-input", {})).toBeNull();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
  expect(await ai.json("private-input", {}, "commentary")).toBeNull();
  expect(warn.mock.calls).toEqual([
    ["GEMINI interactive HTTP 403"],
    ["GEMINI interactive returned no text"],
    ["GEMINI interactive returned invalid JSON"],
    ["GEMINI interactive network request failed"],
    ["GEMINI commentary timed out after 30s"],
  ]);
});
