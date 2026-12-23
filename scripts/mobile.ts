import { chromium } from "playwright";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  await page.goto(process.env.BASE_URL ?? "http://localhost:3000");
  await page.locator(".delivery").first().waitFor({ timeout: 6000 });
  const start = await page.locator(".delivery time").first().innerText();
  await page.waitForFunction(
    (before) => document.querySelector(".delivery time")?.textContent !== before,
    start,
    { timeout: 6000 },
  );
  assert(await page.evaluate(() => document.documentElement.scrollWidth === 360));
  await page.screenshot({ path: "/tmp/mobile.png" });
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const menu = page.getByRole("dialog", { name: "Match menu" });
  await button("Open menu").click();
  await menu.waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await button("Open menu").click();
  await menu.getByRole("button", { name: "Over analysis" }).click();
  await menu.waitFor({ state: "hidden" });
  await page.locator(".over-row").first().waitFor();
  await button("Feed").click();
  await button("Open menu").click();
  await button("Light mode").click();
  await page.locator('html[data-theme="light"]').waitFor();
  await page.reload();
  await page.locator('html[data-theme="light"]').waitFor();
  await button("Open menu").click();
  await button("Dark mode").click();
  await menu.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1360, height: 900 });
  const rail = page.locator(".rail");
  await button("Collapse sidebar").click();
  await page.waitForFunction(() => Number(document.querySelector(".rail")?.clientWidth) < 100);
  await rail.hover();
  await page.waitForFunction(() => Number(document.querySelector(".rail")?.clientWidth) > 200);
  await page.mouse.move(660, 340);
  await page.waitForFunction(() => Number(document.querySelector(".rail")?.clientWidth) < 100);
  await button("Open menu").click();
  await page.locator('.shell[data-pinned="true"]').waitFor();
  await button("How to play").click();
  await page.getByRole("dialog", { name: "How to play" }).waitFor();
  await page.keyboard.press("Escape");
  await button("View over analysis").click();
  await page.locator(".over-row").first().waitFor();
  await button("Feed").click();
  console.log("Mobile drawer, theme persistence, sidebar and over analysis passed");
  await page.screenshot({ path: "/tmp/desktop.png" });
  for (const [width, height] of [
    [1280, 680],
    [1024, 640],
    [775, 590],
    [360, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.getByRole("button", { name: /^Ask/ }).click();
    const bounds = await page.getByRole("textbox", { name: "Question" }).boundingBox();
    assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= height, "Ask input must be visible");
    assert.equal(await page.evaluate(() => window.scrollY), 0, "Opening Ask must not require scrolling");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await page.getByRole("button", { name: "Feed", exact: true }).click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.context().setOffline(true);
  await page.reload();
  await page.locator(".delivery").first().waitFor({ timeout: 5000 });
  await page.getByText(/last saved score/).waitFor({ timeout: 5000 });
  await page.context().setOffline(false);
  await page.locator(".hero .live").filter({ hasText: "LIVE" }).waitFor({ timeout: 6000 });
  console.log("Offline score and reconnect passed");
  assert.deepEqual(errors, []);
  console.log("Mobile live update, width and dialog passed");
} finally {
  await browser.close();
}
