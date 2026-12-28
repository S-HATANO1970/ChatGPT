"use strict";
// Optional browser check. Run with Playwright and Chrome available.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

async function run() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(5000);
    const pageIds = ["data", "cluster", "pca", "factor", "combined"];
    async function go(id) {
      await p.click('#steps a[href="#' + id + '"]');
      await p.locator('html[data-page="' + id + '"]').waitFor();
    }
    await p.goto(pathToFileURL(path.join(__dirname, "dist/index.html")).href + "?sample=B#data");
    assert.equal(await p.locator(".step").count(), 5);
    assert.equal(await p.innerText(".active-data strong"), "学生の学習行動");
    await p.uncheck("#feature-3");
    await go("cluster");
    await p.selectOption("#cluster-k", "4");
    await p.fill("#name-0", "自主学習");
    await p.click("#save-names");
    await go("pca");
    await p.click("#pca-loadings");
    await go("factor");
    await p.fill("#hypothesis", "学習意欲");
    await go("data");
    await p.click("#sample-guide summary");
    await p.click("#guide-D");
    await go("factor");
    assert.equal(await p.inputValue("#hypothesis"), "");
    await go("data");
    await p.click("#dataset-B");
    await go("cluster");
    assert.equal(await p.inputValue("#cluster-k"), "4");
    assert.equal(await p.inputValue("#name-0"), "自主学習");
    assert.equal(await p.isChecked("#feature-3"), false);
    await go("pca");
    assert.equal(await p.getAttribute("#pca-loadings", "aria-pressed"), "true");
    await go("factor");
    assert.equal(await p.inputValue("#hypothesis"), "学習意欲");
    for (const width of [390, 1280]) {
      await p.setViewportSize({width, height: 830});
      for (const id of pageIds) {
        await go(id);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width, id);
      }
    }
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#csv-download")]);
    assert.equal(download.suggestedFilename(), "data-exploration-B.csv");
    await go("data");
    await p.setInputFiles("#csv-file", await download.path());
    await p.locator('#dataset-CSV[aria-pressed="true"]').waitFor();
    await p.goto(pathToFileURL(path.join(__dirname,"dist/index.html")).href+"?sample=D#combined");
    await go("factor");
    await p.selectOption("#fa-rotation","promax");
    assert.ok(await p.getByRole("heading",{name:"因子間相関"}).isVisible());
    await p.selectOption("#fa-rotation","none");
    assert.ok(await p.getByRole("heading",{name:"因子間相関"}).isHidden());
    await p.selectOption("#fa-rotation","promax");
    await go("combined");
    await p.selectOption("#mix-source","factor");
    assert.ok((await p.innerText("body")).includes("Promax回転"));
    const matrix=p.locator('table[aria-label="クラスタ対応表"] tbody');
    const before=await matrix.innerText();
    await p.selectOption("#mix-plane","factor");
    assert.equal(await matrix.innerText(),before);
    await p.click("#changed-list summary");
    const changed=p.locator("#changed-list button").first();
    const id=await changed.innerText();
    await changed.click();
    assert.equal(await p.innerText("#point-select option:checked"),id);
    const [result]=await Promise.all([p.waitForEvent("download"),p.click("#csv-download")]);
    const exported=require("./dist/csv.js").read(require("node:fs").readFileSync(await result.path()));
    assert.equal(exported.original.length,160);
    const col=exported.headers.indexOf("所属変更");
    assert.equal(exported.original.filter(row=>row[col]==="あり").length,await p.locator("#changed-list button").count());
    await p.selectOption("#cluster-method","tree");
    await p.selectOption("#mix-source","keep");
    await p.selectOption("#pc-keep","6");
    assert.equal(await p.locator("#changed-list").count(),0);
    assert.equal(await matrix.locator("tr").count(),3);
    assert.deepEqual(errors, []);
    console.log("PatternLab UI smoke check passed");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
