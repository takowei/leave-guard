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
});

const join = async ({ isHard = false } = {}) => {
  if (isHard) await page.check("#hard");
  await page.tap("#join button");
  await page.waitForTimeout(1000);
};

test("題目文字不出現在網頁內容裡", async () => {
  await join();
  const text = await page.evaluate(() => document.body.innerText + document.body.innerHTML);
  assert.doesNotMatch(text, /二元搜尋樹|preorder|中序後繼|節點/);
});

// 統計題目區露出的白底高度占比；全蓋住時接近 0。
const visibleShare = () =>
  page.evaluate(() => {
    const canvas = document.querySelector("#paper");
    const { data } = canvas.getContext("2d").getImageData(canvas.width - 2, 0, 1, canvas.height);
    let open = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 150) open += 1;
    return open / canvas.height;
  });

const press = async () => {
  const box = await page.locator("#paper").boundingBox();
  await page.mouse.move(box.x + 100, box.y + 200);
  await page.mouse.down();
};

test("平常全部蓋住，按住只露出一小條，放開又蓋住", async () => {
  await join({ isHard: true });
  assert.equal(await visibleShare(), 0);
  await press();
  const share = await visibleShare();
  assert.ok(share > 0.05 && share < 0.25, `露出 ${share}`);
  await page.mouse.up();
  assert.equal(await visibleShare(), 0);
});

test("按住時離開會遮住題目並記警告，回來點一下才能繼續", async () => {
  await join({ isHard: true });
  await press();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.locator("#cover").waitFor();
  assert.match(await page.textContent("#status"), /警告 1 次/);
  await page.mouse.up();
  await page.tap("#cover");
  assert.equal(await page.locator("#cover").isHidden(), true);
  assert.equal(await visibleShare(), 0);
});

test("正常作答到結束沒有警告", async () => {
  await join();
  for (let i = 0; i < 3; i += 1) await page.getByRole("button", { name: "A", exact: true }).tap();
  assert.match(await page.textContent("#summary"), /警告 0 次，擋下複製 0 次/);
});

test("預設是學生模式：整題直接看得到，每題 120 秒", async () => {
  await join();
  assert.ok((await visibleShare()) > 0.7);
  assert.match(await page.textContent("#status"), /剩 1(20|19|18) 秒/);
});
