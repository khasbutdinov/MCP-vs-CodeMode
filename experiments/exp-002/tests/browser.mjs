import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const pilot = process.argv[2] === "pilot";
  const target = pilot
    ? process.argv[3] || new URL("../build/pilot.html", import.meta.url).href
    : process.argv[2] || new URL("../build/index.html", import.meta.url).href;
  const offline = target.startsWith("file:");
  for (const width of [1360, 1024, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width >= 768 ? 1000 : 850 }, offline });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (
        !req.url().startsWith("file:") &&
        !req.url().startsWith("data:") &&
        !req.url().startsWith("http://127.0.0.1:3202/")
      )
        errors.push("Unexpected request");
    });
    await page.goto(target);
    await page.waitForSelector(".node.lead");
    await page.evaluate(() => document.fonts.ready);
    const click = (selector) => page.locator(selector).first().click();
    const check = async () => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `overflow ${overflow} at ${width}`);
    };
    await check();
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    assert.doesNotMatch(await page.innerText("body"), /\p{Script=Cyrillic}/u);
    await page.screenshot({ path: `build/${pilot ? "pilot" : "demo"}-${width}.png`, fullPage: !pilot });
    assert.match(await page.innerText("#question"), /Which Q4 refunded accounts/);
    if (pilot) {
      assert.equal(await page.locator("#rerun").isVisible(), false);
      await click(".b .state");
      assert.match(await page.innerText("#details"), /tool_limit/);
      await click("[data-tab='calls']");
    }
    await click("#method");
    assert.match(await page.innerText("dialog"), /32 tools/);
    await click("#close");
    await click(".b .worker");
    await click("dialog .event");
    assert.match(await page.innerText("dialog"), /HTTP 200/);
    assert.match(await page.innerText("dialog"), pilot ? /SendMessage/ : /recordId/);
    await page.keyboard.press("Escape");
    await click("#prev");
    assert.equal(await page.innerText("#step-counter"), "4 / 5");
    await click("#next");
    await page.selectOption("#speed", "2");
    await click("#play");
    await click("#play");
    assert.equal(await page.innerText("#step-counter"), "1 / 5");
    if (width === 1360) {
      await click("#play");
      await page.waitForFunction(() => document.querySelector("#step-counter").textContent === "5 / 5");
    }
    for (let i = 0; i < 4; i++) {
      await click(`[data-case='${i}']`);
      await click("[data-tab='answers']");
      assert.equal(await page.locator(".answer table").count(), 2);
      const answers = await page.locator(".answer pre").allTextContents();
      if (pilot) {
        assert.equal(answers.length, 0);
        assert.match(await page.innerText("#details"), /Fields that differed/);
      } else {
        assert.equal(answers.length, 2);
        assert.deepEqual(JSON.parse(answers[0]), JSON.parse(answers[1]));
      }
      await check();
      await click("[data-tab='calls']");
      await click(".event");
      assert.match(await page.innerText("dialog"), pilot ? /Input tokens/ : /tools\/call/);
      await click("#close");
    }
    await click("[data-tab='metrics']");
    assert.equal(await page.locator("tbody tr").count(), pilot ? 6 : 4);
    await check();
    await click("[data-select='0']");
    const [download] = await Promise.all([page.waitForEvent("download"), click("#download")]);
    const log = JSON.parse(readFileSync(await download.path(), "utf8"));
    assert.equal(log.mode, pilot ? "live" : "demo");
    if (pilot) {
      assert.ok(log.pairs.every((pair) => Object.values(pair.measurements).every((m) => m.modelCalls > 0)));
      assert.doesNotMatch(JSON.stringify(log), /demoAnswer|demoFacts|recordId|OPENAI_API_KEY/);
    }
    assert.equal(log.pairs.length, 4);
    if (!offline && !pilot) {
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/run/")),
        click("#rerun"),
      ]);
      const pair = await response.json();
      assert.ok(pair.measurements.a2aMcp.match && pair.measurements.directMcp.match);
      assert.notEqual(pair.capturedAt, log.pairs[0].capturedAt);
    }
    assert.deepEqual(errors, []);
    console.log(width, pilot ? "pilot" : "demo", offline ? "offline" : "server", "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
