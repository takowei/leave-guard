import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { chromium } from "playwright-core";

const ROOT = new URL("../", import.meta.url);
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css" };
// 預設用本機已裝的 Chromium，其他機器用 CHROME_PATH 指定。
const CHROME_PATH =
  process.env.CHROME_PATH ??
  `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
let server, base, browser, context, page;

before(async () => {
  server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname.slice(1) || "index.html";
    const body = await readFile(new URL(path, ROOT)).catch(() => "<title>other</title>");
    response.setHeader("content-type", `${TYPES[path.split(".").pop()] ?? "text/html"}`);
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME_PATH });
});

after(async () => {
  await browser?.close();
  server.close();
});

beforeEach(async () => {
  context = await browser.newContext();
  page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (error) => page.errors.push(error.message));
  await page.goto(`${base}/previous`);
  await page.goto(`${base}/monitor.html`);
  await page.locator("body[data-ready]").waitFor();
  await page.click("#toggle");
});

afterEach(async () => {
  const { errors } = page;
  await context.close();
  assert.deepEqual(errors, []);
});

const types = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem("leave-guard")).log.map((e) => e.type));
const reason = () => page.textContent("#warning-reason");

// 無頭瀏覽器沒有真正的視窗焦點，這兩個狀態用覆寫模擬；其餘測試都是真實操作。
const setPresence = (hidden, focused) =>
  page.evaluate(
    ([isHidden, isFocused]) => {
      const changed = document.hidden !== isHidden;
      Object.defineProperty(document, "hidden", { value: isHidden, configurable: true });
      document.hasFocus = () => isFocused;
      window.dispatchEvent(new Event(isFocused ? "focus" : "blur"));
      if (changed) document.dispatchEvent(new Event("visibilitychange"));
    },
    [hidden, focused],
  );

test("切分頁的 blur 與 hidden 合併成一筆，並記錄離開時間", async () => {
  await setPresence(false, false);
  await page.waitForTimeout(50);
  await setPresence(true, false);
  assert.equal(await page.getAttribute("body", "data-status"), "away");
  await page.waitForTimeout(1100);
  await setPresence(false, true);
  assert.deepEqual(await types(), ["hidden"]);
  assert.match(await page.textContent("#warning-time"), /離開了 \d+ 秒/);
  assert.equal(await page.getAttribute("body", "data-status"), "here");
});

test("只失去焦點時記為 blur，且立即警告", async () => {
  await setPresence(false, false);
  await page.locator("#warning[open]").waitFor();
  assert.match(await reason(), /以外的地方/);
  await setPresence(false, true);
  assert.deepEqual(await types(), ["blur"]);
});

test("焦點仍在頁面內（例如 iframe）時不誤報", async () => {
  await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    frame.focus();
    window.dispatchEvent(new Event("blur"));
  });
  await page.waitForTimeout(150);
  assert.deepEqual(await types(), []);
});

test("手機下拉通知欄：有 blur 但 hasFocus 仍為 true，也要警告", async () => {
  await page.evaluate(() => {
    document.hasFocus = () => true;
    window.dispatchEvent(new Event("blur"));
  });
  await page.locator("#warning[open]").waitFor();
  await page.waitForTimeout(1200);
  assert.equal(await page.getAttribute("body", "data-status"), "away");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  assert.deepEqual(await types(), ["blur"]);
});

test("回來時沒有 focus 事件，觸碰頁面也算回來", async () => {
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.locator("#warning[open]").waitFor();
  await page.click("#warning-stay");
  assert.equal(await page.getAttribute("body", "data-status"), "here");
  assert.deepEqual(await types(), ["blur"]);
});

test("系統列：觸控被中斷、全螢幕高度改變、畫面停止更新都會警告", async () => {
  const dismiss = async () => {
    await page.locator("#warning[open]").waitFor();
    assert.match(await reason(), /通知欄/);
    await page.click("#warning-stay");
    await page.waitForTimeout(3000); // 同一類警告的冷卻時間
  };
  await page.evaluate(() => document.dispatchEvent(new Event("touchcancel")));
  await dismiss();

  await page.click("#fullscreen");
  await page.waitForTimeout(2000);
  await page.evaluate(() =>
    Object.defineProperty(window, "innerHeight", { value: innerHeight - 40, configurable: true }),
  );
  await dismiss();

  await page.evaluate(() => (window.requestAnimationFrame = () => 0));
  await dismiss();
  assert.deepEqual(await types(), ["systemui", "systemui", "systemui"]);
});

test("正常停留與捲動時不誤報", async () => {
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(3000);
  assert.deepEqual(await types(), []);
});

test("關閉或重新整理會跳瀏覽器確認視窗，取消後留在原頁", async () => {
  let dialogType;
  page.once("dialog", (dialog) => {
    dialogType = dialog.type();
    return dialog.dismiss();
  });
  await page.evaluate(() => setTimeout(() => location.reload(), 0));
  await page.locator("#warning[open]").waitFor();
  assert.equal(dialogType, "beforeunload");
  assert.deepEqual(await types(), ["unload"]);
});

test("真的離開後回來，會補記並繼續監看", async () => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(`${base}/elsewhere`);
  await page.waitForTimeout(500);
  await page.goto(`${base}/monitor.html`);
  await page.locator("#warning[open]").waitFor();
  assert.deepEqual(await types(), ["unload", "gone"]);
  assert.equal(await page.getAttribute("body", "data-status"), "here");
});

test("上一頁會被攔下，選擇仍要離開才離開", async () => {
  await page.evaluate(() => history.back());
  await page.locator("#warning[open]").waitFor();
  assert.match(await reason(), /上一頁/);
  await page.click("#warning-stay");
  assert.equal(page.url(), `${base}/monitor.html`);

  await page.evaluate(() => history.back());
  await page.click("#warning-leave");
  await page.waitForURL("**/previous");
});

test("點連結會先詢問，留下就不跳頁", async () => {
  await page.evaluate(() => (document.querySelector("main a").href = "/elsewhere"));
  await page.click("main a");
  assert.match(await reason(), /連結/);
  await page.click("#warning-stay");
  assert.equal(page.url(), `${base}/monitor.html`);
  await page.click("main a");
  await page.click("#warning-leave");
  await page.waitForURL("**/elsewhere");
});

test("退出全螢幕會警告", async () => {
  await page.click("#fullscreen");
  await page.waitForFunction(() => document.fullscreenElement);
  await page.evaluate(() => document.exitFullscreen());
  await page.locator("#warning[open]").waitFor();
  assert.deepEqual(await types(), ["fullscreen"]);
});

test("滑鼠移出只提示，不跳警告", async () => {
  await page.evaluate(() => document.documentElement.dispatchEvent(new Event("mouseleave")));
  assert.deepEqual(await types(), ["pointer"]);
  assert.equal(await page.locator("#warning[open]").count(), 0);
  assert.equal(await page.locator("#toast.is-visible").count(), 1);
});

test("關掉的項目與停止監看後都不再觸發", async () => {
  await page.getByLabel(/按上一頁/).uncheck();
  await page.evaluate(() => history.back());
  await page.waitForTimeout(100);
  assert.deepEqual(await types(), []);
  await page.click("#toggle");
  await setPresence(true, false);
  assert.deepEqual(await types(), []);
});

test("有新版時自動重新載入一次，之後不再重複", async () => {
  const visitor = await (await browser.newContext()).newPage();
  let loads = 0;
  visitor.on("request", (request) => (loads += request.isNavigationRequest() ? 1 : 0));
  await visitor.route("**/version.txt", (route) => route.fulfill({ body: "99999" }));
  await visitor.goto(`${base}/index.html`);
  await visitor.waitForTimeout(1500);
  assert.equal(loads, 2);
  await visitor.context().close();
});

test("第二個分頁不會重複監看", async () => {
  const second = await context.newPage();
  await second.goto(`${base}/monitor.html`);
  await second.locator("#other-tab").waitFor();
  assert.equal(await second.isDisabled("#toggle"), true);
});

test("閒置與睡眠", async () => {
  const other = await context.newPage();
  await other.clock.install();
  await other.goto(`${base}/previous`);
  await other.setContent("<p>x</p>");
  await other.addScriptTag({ path: new URL("leave-guard.js", ROOT).pathname });
  await other.evaluate(() => {
    window.seen = [];
    new window.LeaveGuard({ onEvent: ({ type }) => window.seen.push(type) }).start();
  });
  await other.clock.runFor(61_000);
  assert.deepEqual(await other.evaluate(() => window.seen), ["idle"]);
  await other.clock.fastForward(20_000);
  assert.deepEqual(await other.evaluate(() => window.seen), ["idle", "sleep"]);
});

test("訊號測試頁列出原始事件，清空後重新開始", async () => {
  const signals = await context.newPage();
  await signals.goto(`${base}/signals.html`);
  await signals.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert.match(await signals.textContent("#log"), /blur/);
  await signals.click("#clear");
  assert.doesNotMatch(await signals.textContent("#log"), /blur/);
});

const calibrateWith = async (eventName) => {
  await page.click("#toggle"); // beforeEach 已開始監看，先停止
  await page.click("#calibrate");
  await page.getByText("現在做：下拉通知欄").waitFor();
  if (eventName) {
    await page.evaluate((name) => document.dispatchEvent(new Event(name)), eventName);
  }
  await page.locator("#calibration-close").waitFor({ timeout: 15_000 });
  const title = await page.textContent("#calibration-title");
  await page.click("#calibration-close");
  await page.click("#toggle");
  await page.waitForTimeout(1200);
  return title;
};

test("校準後，這支手機特有的訊號會觸發警告", async () => {
  // freeze 平常不會警告，用來代表原本沒有處理的訊號。
  assert.equal(await calibrateWith("freeze"), "學會了");
  assert.deepEqual(await types(), []);
  await page.evaluate(() => document.dispatchEvent(new Event("freeze")));
  await page.locator("#warning[open]").waitFor();
  assert.deepEqual(await types(), ["systemui"]);
  assert.match(await reason(), /下拉通知欄/);
});

const setViewportHeight = (shrink) =>
  page.evaluate((amount) => {
    const value = window.innerHeight - amount;
    Object.defineProperty(visualViewport, "height", { value, configurable: true });
    visualViewport.dispatchEvent(new Event("resize"));
  }, shrink);

test("Gemini 面板：可視區縮小立即警告，關閉後記錄時間", async () => {
  await setViewportHeight(60); // 網址列收合的幅度，不算
  assert.equal(await page.locator("#warning[open]").count(), 0);
  await setViewportHeight(285);
  await page.locator("#warning[open]").waitFor();
  assert.match(await reason(), /Gemini/);
  await setViewportHeight(0);
  assert.deepEqual(await types(), ["panel"]);
});

test("手機轉向的瞬間變動、在輸入框打字時不誤報", async () => {
  await setViewportHeight(285);
  await setViewportHeight(0);
  await page.waitForTimeout(400);
  await page.evaluate(() => document.body.appendChild(document.createElement("input")).focus());
  await setViewportHeight(285);
  await page.waitForTimeout(400);
  assert.deepEqual(await types(), []);
  assert.equal(await page.locator("#warning[open]").count(), 0);
});

test("教過的面板會以動作名稱顯示", async () => {
  // 頁面離開前會存檔，所以要在重新載入後、程式執行前寫入。
  await page.addInitScript(() => {
    const saved = JSON.parse(localStorage.getItem("leave-guard"));
    saved.learned = { "打開 Gemini": ["可視高減少約 280"], 點網址列: ["可視高減少約 340"] };
    localStorage.setItem("leave-guard", JSON.stringify(saved));
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await page.locator("#warning[open]").waitFor();
  await page.click("#warning-stay");
  await page.waitForTimeout(1200);
  await setViewportHeight(285);
  await page.getByText("偵測到你可能在：打開 Gemini").first().waitFor();
  assert.doesNotMatch(await reason(), /網址列/);
  await setViewportHeight(0);
  assert.deepEqual(await types(), ["unload", "gone", "panel"]);
});

test("校準時沒有訊號，會明講抓不到", async () => {
  assert.equal(await calibrateWith(null), "沒有收到任何訊號");
  assert.deepEqual(await types(), []);
});
