import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { createApp } from "../apps/server/src/app";
if (!process.env.DATABASE_URL) process.loadEnvFile();
let delivered = "";
const { app, sim } = await createApp(
  `test_${randomUUID().replaceAll("-", "")}`,
  async (_email, _purpose, code) => {
    delivered = code;
  },
);

const origin = await app.listen({ port: 0, host: "127.0.0.1" });
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined,
});
try {
  await sim.step(false);
  const page = await browser.newPage({ viewport: { width: 360, height: 760 } });
  page.setDefaultTimeout(6000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await page.goto(origin);
  await click("Sign in");
  await click("New here? Create account");
  await page.getByLabel("Name", { exact: true }).fill("Riya");
  await page.getByLabel("Email").fill("riya@example.test");
  await page.getByLabel("Password").fill(randomUUID());
  await click("Sign up");
  const otp = page.getByLabel("Verification code");
  await otp.waitFor();
  assert.match(delivered, /^\d{6}$/);
  await otp.fill(delivered);
  await click("Verify and create account");
  await page.getByText("Sign out").waitFor();
  await click("Predict");
  await page.locator(".buckets button").nth(1).click();
  await click("Lock prediction");
  await page.getByText("Prediction locked").waitFor();
  await page.locator(".picks").getByText("Pending").waitFor();
  let ball = await sim.step(false);
  while (ball && ball.score.legalBalls < 12) ball = await sim.step(false);
  await page.getByText(/points$/).waitFor();
  await page
    .locator(".picks")
    .getByText(/^\+\d+ pts$/)
    .waitFor();
  await click("Open menu");
  await click("Over analysis");
  assert.equal(await page.locator(".chart li").count(), 2);
  assert.equal(
    await page.locator(".chart li").last().locator("strong").textContent(),
    `${ball?.score.overRuns} runs`,
  );
  await click("Leaderboard");
  await page.getByText(/Your rank #1/).waitFor();
  await page.getByRole("link", { name: "My profile" }).click();
  const profile = page.getByRole("dialog", { name: "Fan profile" });
  await profile.getByText("Lifetime medals").waitFor();
  assert.deepEqual(await profile.locator(".medal-row strong").allTextContents(), ["0", "0", "0"]);
  await page.keyboard.press("Escape");
  await profile.waitFor({ state: "hidden" });
  const spectator = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  spectator.setDefaultTimeout(6000);
  await spectator.goto(origin);
  await spectator.locator(".live").filter({ hasText: "LIVE" }).waitFor();
  await click("Chat");
  await page.getByLabel("Chat message").fill("What a shot!");
  await click("Send");
  await page.getByText("What a shot!").waitFor();
  const chat = spectator.getByRole("button", { name: "Fan chat" });
  await spectator.locator('button.nav-item[aria-description="New messages"]').waitFor();
  await chat.click();
  await spectator.getByText("What a shot!").waitFor();
  const fanLink = await spectator.getByRole("link", { name: "Riya" }).getAttribute("href");
  assert(fanLink?.startsWith("#fan/"));
  assert.equal(await chat.getAttribute("aria-description"), null);
  await click("Ask");
  await click("Who is the top scorer?");
  await page.getByText(/^Top scorer:/).waitFor();
  const question = page.getByRole("textbox", { name: "Question", exact: true });
  await question.fill("who took the most wicket");
  await click("Submit question");
  await page.getByText(/^No wickets have fallen in this innings/).waitFor();
  while (ball && !ball.wicket && ball.seq < 120) ball = await sim.step(false);
  if (!ball?.wicket) throw Error("Expected a wicket in the seeded first innings");
  await click("Submit question");
  await page.getByText(`${ball.bowler} leads this innings with 1 wicket`, { exact: false }).waitFor();
  await click("Feed");
  const filter = page.getByLabel("Filter recent balls");
  await filter.selectOption("Wickets");
  await page.locator(".delivery .cW").first().waitFor();
  assert.equal(await page.locator(".delivery .chip:not(.cW)").count(), 0);
  await filter.selectOption("Boundaries");
  await page.locator(".delivery .chip:is(.c4,.c6)").first().waitFor();
  assert.equal(await page.locator(".delivery .chip:not(.c4,.c6)").count(), 0);
  await click("Sign out");
  await click("Sign in");
  await click("Forgot password?");
  await page.getByLabel("Email").fill("riya@example.test");
  delivered = "";
  await click("Send reset code");
  await otp.waitFor();
  const password = randomUUID();
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Confirm new password").fill(password);
  await expectCode();
  await click("Reset password");
  await page.getByText(/Password changed/).waitFor();
  await page.getByLabel("Password", { exact: true }).fill(password);
  delivered = "";
  await page.getByRole("dialog").getByRole("button", { name: "Sign in", exact: true }).click();
  await otp.waitFor();
  await expectCode();
  await click("Verify and sign in");
  await page.getByRole("button", { name: "Sign out" }).waitFor();

  // One room spans both innings, including for a fan who reconnects in the next game.
  await click("Chat");
  while (ball && ball.innings === 1) ball = await sim.step(false);
  await page.locator(".sky.delhi").waitFor();
  await page.getByText("What a shot!").waitFor();
  await spectator.locator(".sky.delhi").waitFor();
  await spectator.getByRole("button", { name: "Global leaderboard" }).click();
  const globalRow = spectator.getByRole("row").filter({ hasText: "Riya" });
  await globalRow.waitFor();
  assert.deepEqual(await globalRow.locator("td").allTextContents(), ["1", "0", "0", "0"]);
  await page.getByLabel("Chat message").fill("Great chase!");
  await click("Send");
  await spectator.locator('button.nav-item[aria-description="New messages"]').waitFor();
  await spectator.context().setOffline(true);
  await spectator.getByText("SYNCING").waitFor();
  await page.getByLabel("Chat message").fill("Unsent draft");
  while (ball && !ball.score.finished && ball.seq < 300) ball = await sim.step(false);
  assert(ball?.score.finished);
  await page.getByText("Great chase!").waitFor();
  await sim.step(false);
  await page.locator(".sky.mumbai").waitFor();
  await page.getByText(/No messages yet/).waitFor();
  assert.equal(await page.getByLabel("Chat message").inputValue(), "");
  await spectator.context().setOffline(false);
  await spectator.locator(".sky.mumbai").waitFor();
  await globalRow.locator("td").nth(1).getByText("1", { exact: true }).waitFor();
  assert.deepEqual(await globalRow.locator("td").allTextContents(), ["1", "1", "0", "0"]);
  assert.equal(await chat.getAttribute("aria-description"), null);
  await chat.click();
  await spectator.getByText(/No messages yet/).waitFor();
  await page.getByLabel("Chat message").fill("Fresh game!");
  await click("Send");
  await spectator.getByText("Fresh game!").waitFor();
  await page.reload();
  await click("Chat");
  await page.getByText("Fresh game!").waitFor();
  assert.deepEqual(await page.locator(".messages article p").allTextContents(), ["Fresh game!"]);
  await click("Leaderboard");
  await page.getByText(/No scores yet/).waitFor();
  assert.equal(await page.getByText("Prediction podium").count(), 0);
  await click("Global");
  const globalTable = page.getByRole("table", { name: "Lifetime medal standings" });
  await globalTable.getByRole("link", { name: "Riya" }).click();
  await profile.getByText("Recent medals").waitFor();
  assert.deepEqual(await profile.locator(".medal-row strong").allTextContents(), ["1", "0", "0"]);
  await page.getByRole("button", { name: "Close profile" }).click();
  await click("This match");
  await page.getByText(/No scores yet/).waitFor();
  await click("Open menu");
  await click("Global leaderboard");
  await globalTable.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  await click("Predict");
  await page.getByText(/Lock your first prediction/).waitFor();
  await spectator.goto(`${origin}/${fanLink}`);
  await spectator.getByText("Recent medals").waitFor();
  assert.deepEqual(await spectator.locator(".fan-profile .medal-row strong").allTextContents(), [
    "1",
    "0",
    "0",
  ]);
  await spectator.close();
  console.log("Chat across innings, match change, reconnect and reload passed");
  async function expectCode() {
    for (let i = 0; !delivered && i < 50; i++) await new Promise((r) => setTimeout(r, 50));
    assert.match(delivered, /^\d{6}$/);
    await otp.fill(delivered);
  }
  console.log("Verified signup, prediction, settlement, ranking, chat, Ask, reset and sign-in passed");
} finally {
  await browser.close();
  await app.close();
}
