import assert from "node:assert/strict";
import { homedir } from "node:os";
import { after, before, beforeEach, test } from "node:test";
import { chromium, devices } from "playwright-core";

const CHROME_PATH =
  process.env.CHROME_PATH ??
  `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const PAGE_URL = new URL("../index.html", import.meta.url).href;
let browser, page;

// 用 file:// 開頁時，要加這個參數測試才能讀回畫布內容。
const ARGS = ["--allow-file-access-from-files"];
before(async () => {
  browser = await chromium.launch({ executablePath: CHROME_PATH, args: ARGS });
});
after(() => browser?.close());

beforeEach(async () => {
  page = await (await browser.newContext(devices["Pixel 7"])).newPage();
  await page.goto(PAGE_URL);
  await page.fill("#player", "測試員");
  await page.tap("#join button");
  await page.waitForTimeout(1000);
});

test("題目文字不出現在網頁內容裡", async () => {
  const text = await page.evaluate(() => document.body.innerText + document.body.innerHTML);
  assert.doesNotMatch(text, /二元搜尋樹|preorder|中序後繼|節點/);
});

test("離開時遮住題目並記警告，回來點一下才恢復", async () => {
  // 有題目時會有深色文字；遮住後整張只剩白色。
  const hasInk = () =>
    page.evaluate(() => {
      const canvas = document.querySelector("#paper");
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      return data.some((value) => value < 100);
    });
  assert.equal(await hasInk(), true);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.locator("#cover").waitFor();
  assert.equal(await hasInk(), false);
  assert.match(await page.textContent("#status"), /警告 1 次/);
  await page.tap("#cover");
  assert.equal(await hasInk(), true);
});

test("正常作答到結束沒有警告", async () => {
  for (let i = 0; i < 3; i += 1) await page.getByRole("button", { name: "A", exact: true }).tap();
  assert.match(await page.textContent("#summary"), /警告 0 次，擋下複製 0 次/);
});
