import assert from "node:assert/strict";
import { homedir } from "node:os";
import { after, before, beforeEach, test } from "node:test";
import { chromium, devices } from "playwright-core";

const CHROME_PATH =
  process.env.CHROME_PATH ??
  `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const PAGE_URL = new URL("../quiz.html", import.meta.url).href;
let browser, page;

before(async () => (browser = await chromium.launch({ executablePath: CHROME_PATH })));
after(() => browser?.close());

beforeEach(async () => {
  page = await (await browser.newContext(devices["Pixel 7"])).newPage();
  await page.goto(PAGE_URL);
  await page.tap("#start");
  await page.waitForTimeout(1600);
});

const warningCount = () => page.textContent("#count");

test("正常作答、打字、捲動、交卷都不警告", async () => {
  await page.locator("[name=q1][value=b]").tap();
  await page.locator("[name=q2][value=b]").tap();
  await page.tap("#q3");
  await page.keyboard.type("10");
  await page.locator("[name=q2][value=b]").tap(); // 手指點別處離開輸入框
  await page.evaluate(() => window.scrollBy(0, 400));
  await page.tap("button[type=submit]");
  await page.waitForTimeout(900);
  assert.match(await page.textContent("#score"), /答對 3 題.*警告 0 次/);
});

test("沒碰網頁而輸入框失去焦點，會警告並寫出訊號", async () => {
  await page.tap("#q3");
  await page.waitForTimeout(900);
  await page.evaluate(() => document.activeElement.blur());
  assert.match(await page.textContent("#reasons"), /focusout/);
  await page.tap("#back");
  await page.waitForTimeout(900);
  assert.equal(await warningCount(), "警告 1 次");
});

test("網頁失去焦點會立即警告", async () => {
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.locator("#warning[open]").waitFor({ timeout: 1000 });
  assert.match(await page.textContent("#reasons"), /blur/);
});

test("題目不能選取、複製、拖曳或叫出選單", async () => {
  const result = await page.evaluate(() => {
    const isBlocked = (type) =>
      !document
        .querySelector("legend")
        .dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    return {
      blocked: ["copy", "cut", "contextmenu", "dragstart", "selectstart"].map(isBlocked),
      select: getComputedStyle(document.querySelector("legend")).userSelect,
      fieldSelect: getComputedStyle(document.querySelector("#q3")).userSelect,
    };
  });
  assert.deepEqual(result.blocked, [true, true, true, true, true]);
  assert.equal(result.select, "none");
  assert.equal(result.fieldSelect, "text");
});

test("全選再複製，剪貼簿不會拿到題目", async () => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("原本的內容"));
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Control+C");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "原本的內容");
});
