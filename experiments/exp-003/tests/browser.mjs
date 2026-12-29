import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1360, 820, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 990 }, offline: true });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 140));
    });
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push("Unexpected network request");
    });
    await page.goto(pathToFileURL(resolve("build/index.html")).href);
    await page.waitForSelector("#chart svg");
    await page.evaluate(() => document.fonts.ready);
    const text = (id) => page.locator(id).innerText();
    const click = (id) => page.locator(id).click();
    const fits = async () =>
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `Layout at ${width}`,
      );
    await fits();
    assert.match(await text("#overview"), /18\.8%/);
    await page.screenshot({ path: `build/preview-${width}.png`, fullPage: true });
    await click("#sizes [data-size='96']");
    assert.match(await text("#overview"), /55\.0%/);
    await click("[data-metric=ms]");
    assert.match(await text("#chart-title"), /Median time/);
    await click("[data-metric=matches]");
    assert.match(await text("#overview"), /Equal match/);
    await click("#chart [data-size='12']");
    assert.match(await text("#pair-label"), /12/);
    await page.selectOption("#topic", { index: 0 });
    assert.match(await text("#prompt"), /refunded/);
    assert.match(await text("#dynamic"), /discover_tools/);
    assert.doesNotMatch(await text("#static"), /discover_tools/);
    await click("#next");
    assert.equal(await page.locator("#dynamic li").count(), 1);
    await click("#next");
    assert.equal(await page.locator("#dynamic li").count(), 2);
    await click("#reset");
    await click("#replay");
    await click("#replay");
    await click("#reset");
    await click("details.fold:first-of-type summary");
    await fits();
    assert.equal(await page.locator("#matrix tbody tr").count(), 12);
    if (width === 1360) {
      const [download] = await Promise.all([page.waitForEvent("download"), click("#download")]);
      const result = JSON.parse(readFileSync(await download.path(), "utf8"));
      assert.equal(result.study.runs.length, 48);
      assert.equal(result.summary.thresholds, null);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Offline controls passed at ${width}px`);
  }
} finally {
  await browser.close();
}
