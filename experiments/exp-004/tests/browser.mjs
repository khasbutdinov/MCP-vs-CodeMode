import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const dir = process.argv[2] ?? "build";
const read = (file) => JSON.parse(readFileSync(resolve(dir, file), "utf8"));
const study = read("study.json"),
  summary = read("summary.json");
const live = study.kind !== "control";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1360, 820, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 1060 }, offline: true });
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push("External network request");
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 120));
    });
    const entry = existsSync(resolve(dir, "replay.html")) ? "replay.html" : "index.html";
    await page.goto(pathToFileURL(resolve(dir, entry)).href);
    await page.waitForSelector("#on .quality");
    await page.evaluate(() => document.fonts.ready);
    const text = (s) => page.locator(s).innerText();
    const click = (s) => page.locator(s).click();
    const fits = async () =>
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `Width ${width}`,
      );
    await fits();
    assert.equal(
      await text("#kind"),
      study.kind === "fixture"
        ? "SYNTHETIC API TEST"
        : live
          ? study.plan.model.toUpperCase()
          : "OFFLINE CONTROL",
    );
    assert.match(await text("#headline"), live ? /%/ : /48 \/ 48 passed/);
    await page.screenshot({ path: `build/${study.kind}-${width}.png` });
    if (width === 1360) {
      const [file] = await Promise.all([page.waitForEvent("download"), click("#download")]);
      const value = JSON.parse(readFileSync(await file.path(), "utf8"));
      assert.deepEqual(value, { study, summary });
      for (let i = 0; i < study.runs.length; i += 2) {
        const pair = study.runs.slice(i, i + 2);
        await page.selectOption("#task", pair[0].id);
        await click(`#rounds button:nth-child(${pair[0].round})`);
        assert.match(await text("#order"), new RegExp(`Pair ${i / 2 + 1} ·`));
        assert.match(await text("#note"), /Same request/);
        for (let j = 0; j < Math.max(...pair.map((r) => r.trace.length)); j++) {
          if (j > 0) await click("#next");
          for (const row of pair) {
            const arm = `#${row.arm}`;
            assert.equal(await page.locator(`${arm} .call`).count(), row.trace[j]?.actions.length ?? 0);
            const final = await page.locator(`${arm} > details pre`).nth(-2).textContent();
            assert.deepEqual(JSON.parse(final), row.answer);
            if (row.trace[j]) {
              const reply = await page.locator(`${arm} > details pre`).first().textContent();
              assert.deepEqual(JSON.parse(reply), row.trace[j].assistant);
            }
          }
        }
        assert.ok(await page.locator("#next").isDisabled());
      }
    }
    await click("#ledger summary");
    assert.equal(await page.locator("#pairs tbody tr").count(), 24);
    await click("#pairs button[data-pair='1']");
    assert.match(await text("#order"), /Pair 1 ·/);
    await page.locator("#off > details summary").first().click();
    await fits();
    if (!live) {
      await click("#next");
      await click("#prev");
      assert.equal(await text("#step"), "1 / 2");
      await page.locator("#off .call summary").first().click();
      await fits();
    } else {
      await click("#billing summary");
      await fits();
      if (study.plan.version === "v2") {
        await click("#audit summary");
        assert.ok((await text("#audit")).includes(`${summary.off.turns} vs ${summary.on.turns}`));
        assert.equal(await page.locator("#pairs button").filter({ hasText: "Slack filter" }).count(), 0);
        await fits();
      } else if (dir === "build/pilot") {
        await click("#audit summary");
        assert.match(await text("#audit"), /84 vs 104/);
        assert.match(await text("#audit"), /4\.10\s+3\.00/);
        assert.equal(await page.locator("#pairs button").filter({ hasText: "Slack filter" }).count(), 5);
        await click('[data-jump="4"]');
        assert.match(await text("#order"), /Pair 4 ·/);
        assert.equal(await page.locator("#off .timeline button").count(), 3);
        assert.equal(await page.locator("#on .timeline button").count(), 8);
        await click('#on [data-turn="3"]');
        assert.match(await text("#note"), /Only one arm/);
        await fits();
        await click('[data-jump="9"]');
        assert.equal(await text("#step"), "2 / 4");
        const warning = page.locator("#on .call").filter({ hasText: "Date filter bug" });
        await warning.locator("summary").click();
        assert.match(await warning.innerText(), /returns four/);
        await fits();
        if (width === 1360) await page.screenshot({ path: "build/audit-detail.png", fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`${study.kind} · ${width}px passed offline`);
  }
} finally {
  await browser.close();
}
