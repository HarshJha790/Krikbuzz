import { test, expect } from "vitest";
import type { Ball } from "shared";
import { replay, type Frame } from "./hub";
test("events during replay overlap, then continue without gaps or duplicates", async () => {
  let push: (f: Frame) => void = () => {
    throw Error("unsubscribed");
  };
  const send = (seq: number) => push({ text: JSON.stringify({ seq }), seq });
  const received: number[] = [];
  await replay(
    5,
    (fn) => {
      push = fn;
    },
    async () => {
      send(7);
      await Promise.resolve();
      send(8);
      return [{ seq: 6 }, { seq: 7 }] as Ball[];
    },
    (text) => received.push(JSON.parse(text).seq),
  );
  send(9);
  expect(received).toEqual([6, 7, 8, 9]);
});
