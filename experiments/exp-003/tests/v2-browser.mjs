import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
const study = JSON.parse(readFileSync("v2/study.json", "utf8"));
const summary = JSON.parse(readFileSync("v2/summary.json", "utf8"));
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
    await page.goto(pathToFileURL(resolve("v2/replay.html")).href);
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
    if (width === 1360 || width === 390) await page.screenshot({ path: `build/scores-${width}.png` });
    await click("#all-score");
    assert.match(await text("#score-note"), /24 paired/);
    await click("#selected-score");
    assert.match(await text("#score-note"), /4 paired/);
    await click("#static .inspect summary >> nth=0");
    assert.ok((await text("#static pre >> nth=0")).length > 10);
    await fits();
    await click("#static .inspect summary >> nth=0");
    assert.match(await text("#kind"), /OpenAI pilot/);
    assert.match(await text("#notice"), /qualifying catalog/);
    if (width === 1360 || width === 390) await page.screenshot({ path: `build/rerun-${width}.png` });
    if (width === 1360) {
      for (const cell of summary.grid) {
        await click(`#sizes [data-size='${cell.size}']`);
        for (const arm of ["static", "dynamic"])
          assert.ok((await text("#overview")).includes(cell[arm].tokens.toLocaleString("en-US")));
        for (const topic of study.plan.topics) {
          await page.selectOption("#topic", topic.id);
          for (const row of study.runs.filter((r) => r.size === cell.size && r.id === topic.id)) {
            assert.equal(await page.locator(`#${row.mode} li`).count(), row.trace.length);
            assert.equal(await page.locator(`#${row.mode} .row-scores b`).count(), 4);
            const reply = await page.locator(`#${row.mode} pre`).first().textContent();
            assert.deepEqual(JSON.parse(reply), row.answer ?? row.trace.at(-1).assistant);
            const replies = await page.locator(`#${row.mode} .reply pre`).allTextContents();
            assert.deepEqual(
              replies.map((text) => JSON.parse(text)),
              row.trace.map((t) => t.assistant),
            );
            assert.equal(
              await text(`#${row.mode} .result`),
              row.error ? "Error" : row.match ? "Match" : "Miss",
            );
          }
        }
      }
      const [download] = await Promise.all([page.waitForEvent("download"), click("#download")]);
      const result = JSON.parse(readFileSync(await download.path(), "utf8"));
      assert.deepEqual(result, { study, summary });
    }
    await click("[data-metric=ms]");
    assert.match(await text("#chart-title"), /Median time/);
    await click("[data-metric=matches]");
    assert.match(await text("#chart-title"), /Correct answers/);
    await click("#chart [data-size='12']");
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
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Live archive offline checks passed at ${width}px`);
  }
} finally {
  await browser.close();
}
