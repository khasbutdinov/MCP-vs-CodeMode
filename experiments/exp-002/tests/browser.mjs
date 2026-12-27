import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const rerun = process.argv[2] === "hard-rerun";
  const forty = process.argv[2] === "hard-40";
  const hardPilot = rerun || forty || process.argv[2] === "hard-pilot";
  const repeated = process.argv[2] === "medium";
  const medium = repeated || process.argv[2] === "medium-demo";
  const pilot = hardPilot || repeated || process.argv[2] === "pilot";
  const hard = hardPilot || process.argv[2] === "hard";
  const mode = hardPilot || medium ? process.argv[2] : pilot ? "pilot" : hard ? "hard" : "demo";
  const target =
    pilot || hard || medium
      ? process.argv[3] || new URL(`../build/${mode}.html`, import.meta.url).href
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
    await page.screenshot({ path: `build/${mode}-${width}.png`, fullPage: !pilot && !hard });
    assert.match(
      await page.innerText("#question"),
      medium ? /Prepare three independent lists/ : hard ? /Trace the largest/ : /Which Q4 refunded accounts/,
    );
    if (hard || medium) {
      await click("#rules");
      assert.match(await page.innerText("dialog"), /Required fields/);
      await click("#close");
    }
    if (pilot) {
      assert.equal(await page.locator("#rerun").isVisible(), false);
      await click(".b .state");
      if (repeated) {
        assert.match(await page.innerText("#details"), /Model requests/);
        assert.match(await page.innerText(".status"), /16 pairs/);
      } else if (forty) {
        assert.match(await page.locator(".status").textContent(), /40-call limit/);
        assert.match(await page.innerText("#details"), /32 \/ 40/);
      } else assert.match(await page.innerText("#details"), hardPilot ? /turn_limit/ : /tool_limit/);
      if (rerun) {
        assert.match(await page.innerText("#details"), /customerId/);
        assert.match(await page.innerText("#details"), /Final answer with tools disabled/);
        assert.doesNotMatch(await page.innerText("#question"), /without a successful call to Slack/);
      } else if (hardPilot && !forty)
        assert.match(await page.innerText("#question"), /without a successful call to Slack/);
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
      if (repeated) {
        for (let r = 0; r < 4; r++) {
          await click(`[data-round='${r}']`);
          assert.equal(await page.locator(`[data-round='${r}']`).getAttribute("aria-pressed"), "true");
          const data = JSON.parse(await page.locator("#snapshot").textContent());
          const pair = data.pairs.filter((p) => p.scenarioId === data.scenarios[i].id)[r];
          assert.ok(
            (await page.innerText("#sequence")).includes(pair.order === "AB" ? "Direct first" : "Team first"),
          );
          for (const key of ["directMcp", "a2aMcp"]) {
            const row = pair.measurements[key];
            assert.equal(
              await page.innerText(`[data-method='${key}'] .state`),
              row.match ? "Match" : row.error ? "Error" : "Miss",
            );
          }
        }
      }
      if (hard || medium) {
        const overlap = await page.evaluate(() =>
          [...document.querySelectorAll(".canvas")].some((canvas) => {
            const bounds = canvas.getBoundingClientRect();
            const rects = [...canvas.querySelectorAll(".source, .worker")].map((n) =>
              n.getBoundingClientRect(),
            );
            return rects.some(
              (r, k) =>
                r.left < bounds.left - 1 ||
                r.right > bounds.right + 1 ||
                rects
                  .slice(k + 1)
                  .some((s) => r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom),
            );
          }),
        );
        assert.equal(overlap, false, `overlapping nodes at ${width} for case ${i}`);
      }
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
    await click(repeated ? "#summary-link" : "[data-tab='metrics']");
    assert.equal(await page.locator("tbody tr").count(), repeated ? 32 : forty ? 8 : pilot ? 6 : 4);
    if (repeated) {
      assert.equal(await page.locator("[data-select]").count(), 16);
      assert.match(await page.innerText("#details"), /Joined decisions/);
      if (width === 1360) await page.locator("#details").screenshot({ path: "build/medium-metrics.png" });
      await click("[data-select='15']");
      assert.equal(await page.getAttribute("[data-round='3']", "aria-pressed"), "true");
      await click("[data-tab='metrics']");
    }
    if (forty) assert.match(await page.innerText("#details"), /20 → 40/);
    await check();
    await click("[data-select='0']");
    const [download] = await Promise.all([page.waitForEvent("download"), click("#download")]);
    const log = JSON.parse(readFileSync(await download.path(), "utf8"));
    assert.equal(log.mode, pilot ? "live" : "demo");
    if (forty) assert.equal(log.limits.turns, 40);
    if (pilot) {
      assert.ok(log.pairs.every((pair) => Object.values(pair.measurements).every((m) => m.modelCalls > 0)));
      assert.doesNotMatch(JSON.stringify(log), /demoAnswer|demoFacts|recordId|OPENAI_API_KEY/);
    }
    assert.equal(log.pairs.length, repeated ? 16 : 4);
    if (repeated) assert.equal(log.phase, "medium");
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
    console.log(width, mode, offline ? "offline" : "server", "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
