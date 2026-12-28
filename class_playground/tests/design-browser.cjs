const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const url = require("node:url").pathToFileURL(
  require("node:path").resolve("index.html"),
).href;
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(4000);
  const q = (s) => page.locator(s).first();
  const click = (s) => q(s).click(),
    fill = (s, v) => q(s).fill(v),
    select = (s, v) => q(s).selectOption(v);
  const data = () => page.evaluate(() => CP.storage.load());
  const source = () => page.textContent("#source");
  const card = (name) => '.card:has(.head button:text-is("' + name + '"))';
  const add = async (name, base, kind) => {
    await click("#add");
    await fill("#fields input", name);
    if (kind) await select("#fields select", kind);
    if (base) await click('.baseRow label:has-text("' + base + '")');
    await click("#apply");
  };
  const member = async (c, group, name) => {
    await click(card(c) + " ." + group + ">button:last-child");
    await fill("#fields input", name);
  };
  const line = async () => {
    const pos = await q(".connections .hit").evaluate((n) => {
      const point = n
        .getPointAtLength(n.getTotalLength() / 2)
        .matrixTransform(n.getScreenCTM());
      return [point.x, point.y];
    });
    await page.mouse.click(...pos);
  };
  const screenshot = async (name) => {
    if (process.env.PG_SCREEN)
      await page.screenshot({
        path: require("node:path").join(process.env.PG_SCREEN, name + ".png"),
      });
  };
  try {
    await page.goto(url);
    // Optional real-world .mmd fixture. Keep the user's project outside the test tree.
    if (process.argv[2]) {
      await click("#codeTab");
      await page.setInputFiles("#file", process.argv[2]);
      await page.waitForFunction(
        () =>
          document.querySelector("#outcome").textContent.includes("描画成功"),
        null,
        { timeout: 15000 },
      );
      assert.ok((await q("#draft").inputValue()).includes("classDiagram"));
      await click("#merge");
      await q("#draft").waitFor({ state: "hidden", timeout: 15000 });
      const project = await data();
      assert.equal(await page.locator(".card").count(), project.classes.length);
      await click("#mermaid");
      await q("#board svg").waitFor({ timeout: 15000 });
      await page.reload();
      assert.deepEqual((await data()).classes, project.classes);
      console.log("MMD OK", project.classes.length, project.relations.length);
      await click("#new");
    }
    const dialogs = [];
    const record = (d) => dialogs.push(d.message());
    page.on("dialog", record);
    await click("#startDraft");
    const draft =
      "classDiagram\nclass Task {\n<<function>>\nname\n+Integer task_id\n+String task_name\n+?int count\n+?VendorId vendor\n+fetch(RequestDTO input) ResponseDTO\n+find(?int id) ?int\n+abort(): never;\nrun()\n+stop(reason) <<custom>>\n}";
    await fill("#draft", draft);
    await click("#preview");
    await page.waitForFunction(() =>
      document.querySelector("#outcome").textContent.includes("描画成功"),
    );
    assert.equal(await q("#draft").inputValue(), draft);
    await click("#merge");
    await q("#draft").waitFor({ state: "hidden" });
    assert.match(await source(), /run\(\) Void/);
    assert.match(await source(), /stop\(Object reason\) Void/);
    assert.match(await source(), /-Object name/);
    assert.match(await source(), /\+\?Integer count/);
    assert.match(await source(), /\+\?VendorId vendor/);
    assert.match(await source(), /fetch\(RequestDTO input\) ResponseDTO/);
    assert.match(await source(), /\+abort\(\) Never/);
    assert.match(await source(), /find\(\?Integer id\) \?Integer/);
    assert.deepEqual(dialogs, []);
    page.off("dialog", record);
    assert.ok(await q("#warning").isHidden());
    await member("Task", "attributes", "event_id");
    await click('#fields label:has-text("Setter")');
    await click('#fields label:has-text("読み取り専用")');
    await click('#fields label:has-text("static")');
    await click('#fields label:has-text("コンストラクタ")');
    await click("#apply");
    const beforeDismiss = await data();
    assert.match(await q("#warningText").textContent(), /2 件/);
    await click("#dismissWarning");
    assert.ok(await q("#warning").isHidden());
    assert.deepEqual(await data(), beforeDismiss);
    await click("#access");
    assert.ok(await q("#warning").isHidden());
    await page.reload();
    assert.ok(await q("#warning").isHidden());
    await click("#checks");
    assert.doesNotMatch(await q("#reviewDialog").textContent(), /命名候補/);
    await click('#reviewDialog button:has-text("閉じる")');
    await click("#new");
    await add("Animal");
    await member("Animal", "attributes", "name");
    await select("#fields select", "protected");
    await click("#apply");
    await member("Animal", "methods", "eat");
    await click("#apply");
    await add("Dog", "Animal");
    assert.match(await source(), /Animal <\|-- Dog/);
    await click("#inherited");
    assert.match(await page.textContent(".inheritedGroup"), /name.*eat/);
    await line();
    await page.locator("dialog[open] #fields .baseBox").first().waitFor();
    await click("#cancel");
    await click("#codeTab");
    const dog = (await data()).classes[1];
    await click("#codeTab");
    await select("#targetClass", dog.id);
    for (const [l, pattern] of [
      ["python", "Dog(Animal)"],
      ["php", "Dog extends Animal"],
      ["java", "Dog extends Animal"],
    ]) {
      await select("#language", l);
      assert.ok((await page.textContent("#generated")).includes(pattern));
    }
    await click("#syntaxTab");
    await add("Runner", null, "interface");
    for (const name of ["run", "jump"]) {
      await click(".card:last-child .methods>button:last-child");
      await fill("#fields input", name);
      await click("#apply");
    }
    await click(card("Dog") + " .head button");
    await click('.baseRow label:has-text("Runner")');
    await click("#apply");
    assert.match(await source(), /Runner <\|\.\. Dog/);
    assert.equal((await data()).classes[1].methods.length, 0);
    await click(".missing");
    await click("#missingDialog .checkChoice");
    await click("#missingDialog .primary");
    assert.equal((await data()).classes[1].methods.length, 1);
    await click(".missing");
    await click('#missingDialog button:has-text("すべて追加")');
    assert.equal((await data()).classes[1].methods.length, 2);
    await click("#undo");
    await click("#undo");
    await click(".missing");
    await click('#missingDialog button:has-text("すべて追加")');
    await click("#undo");
    assert.equal((await data()).classes[1].methods.length, 0);
    await click("#redo");
    await click("#codeTab");
    await select("#targetClass", dog.id);
    assert.match(await page.textContent("#generated"), /implements Runner/);
    assert.match(await page.textContent("#generated"), /void jump/);
    await click("#syntaxTab");
    console.log("A OK");
    await click("#new");
    await add("Order");
    await add("OrderItem");
    await member("Order", "attributes", "items");
    await select("#fields select >> nth=1", "@" + (await data()).classes[1].id);
    await select("#fields select >> nth=2", "list");
    await click("#apply");
    const order = (await data()).classes[0];
    await click(".unlinked");
    assert.equal(await page.inputValue("#attributeId"), order.attributes[0].id);
    assert.equal(await page.inputValue("#targetMultiplicity"), "0..*");
    await select("#relationKind", "composition");
    await fill("#sourceMultiplicity", "1");
    await fill("#targetMultiplicity", "5..2");
    await click("#connectionDialog .primary");
    assert.match(
      await page.textContent("#connectionDialog .designError"),
      /多重度/,
    );
    await fill("#targetMultiplicity", "1..*");
    await fill("#label", "contains");
    await screenshot("link");
    await click("#connectionDialog .primary");
    assert.match(
      await source(),
      /Order "1" \*-- "1\.\.\*" OrderItem : contains/,
    );
    await line();
    await fill("#targetMultiplicity", "1");
    await click("#connectionDialog .primary");
    await click("#checks");
    assert.match(await page.textContent("#reviewDialog"), /単一値/);
    const mismatch = await data();
    await click('#reviewDialog button:has-text("修正案を確認")');
    assert.equal(await q("#fields select >> nth=2").inputValue(), "single");
    await click("#cancel");
    assert.deepEqual(await data(), mismatch);
    await click("#checks");
    await click('#reviewDialog button:has-text("関連を編集")');
    await fill("#targetMultiplicity", "1..*");
    await click("#connectionDialog .primary");
    await line();
    await click("#connectionDialog .danger");
    await click("#deleteLink .danger");
    assert.equal((await data()).relations.length, 0);
    assert.equal((await data()).classes[0].attributes.length, 1);
    console.log("B OK");
    await click("#new");
    await add("Team");
    await add("Player");
    await click(".connect");
    await select("#relationKind", "aggregation");
    await fill("#targetMultiplicity", "0..*");
    await click(".newAttribute");
    assert.equal(await page.inputValue("#fields input"), "players");
    await click("#fields .flags input");
    await click("#apply");
    assert.equal((await data()).classes[0].attributes.length, 0);
    await click("#connectionDialog .primary");
    const team = await data();
    assert.equal(
      team.relations[0].attributeId,
      team.classes[0].attributes[0].id,
    );
    await click("#undo");
    assert.equal((await data()).classes[0].attributes.length, 0);
    assert.equal((await data()).relations.length, 0);
    await click("#redo");
    const generated = await page.textContent("#generated");
    assert.match(generated, /getPlayers/);
    await line();
    await select("#relationKind", "composition");
    await click("#connectionDialog .primary");
    assert.equal(await page.textContent("#generated"), generated);
    assert.match(await source(), /Team \*--/);
    console.log("C OK");
    await click("#startDraft");
    await fill("#draft", (await source()).replace("0..*", "1..*"));
    await click("#merge");
    await page.locator("#draft").waitFor({ state: "hidden" });
    assert.equal(
      (await data()).relations[0].attributeId,
      team.relations[0].attributeId,
    );
    await line();
    await fill("#label", "members");
    await click("#connectionDialog .primary");
    const snapshot = await data();
    await click("#undo");
    await click("#redo");
    assert.deepEqual(await data(), snapshot);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click("#save"),
    ]);
    await click("#new");
    await page.setInputFiles("#file", await download.path());
    await page.locator(".connections").waitFor();
    assert.deepEqual(await data(), snapshot);
    await click(".attributes .row button");
    await click("#delete");
    await click("#deleteAttribute .danger");
    assert.equal((await data()).relations[0].attributeId, null);
    await click("#undo");
    await click(".attributes .row button");
    await click("#delete");
    await click("#deleteAttribute input");
    await click("#deleteAttribute .danger");
    assert.equal((await data()).relations.length, 0);
    console.log("D OK");
    await select("#sample", "report");
    await line();
    assert.match(await page.textContent("#connectionDialog"), /printReport/);
    assert.equal(await page.locator("#targetMultiplicity").count(), 0);
    await click("#connectionDialog .dismiss");
    await select("#sample", "employee");
    await click("#mermaid");
    await page.locator("#board svg").waitFor();
    await click("#editor");
    await line();
    assert.ok(await page.inputValue("#reverseAttributeId"));
    await click("#connectionDialog .dismiss");
    const employee = await data();
    await line();
    await click("#connectionDialog .danger");
    await click("#deleteLink .danger");
    await click(".unlinked");
    await select("#relationDirection", "both");
    await select("#reverseAttributeId", employee.classes[0].attributes[1].id);
    await fill("#sourceMultiplicity", "0..*");
    await click("#connectionDialog .primary");
    assert.equal(
      (await data()).relations[0].reverseAttributeId,
      employee.classes[0].attributes[1].id,
    );
    await click("#startDraft");
    await click("#merge");
    await page.locator("#draft").waitFor({ state: "hidden" });
    assert.equal(
      (await data()).relations[0].attributeId,
      employee.classes[0].attributes[0].id,
    );
    await select("#sample", "all");
    await screenshot("sales");
    await select("#sample", "constraints");
    await click(card("Document") + " .head button");
    await click('.baseRow button[title="順序を下げる"]');
    await click("#apply");
    const p = await data();
    assert.equal(p.relations[0].sourceId, p.classes[1].id);
    await page.reload();
    assert.deepEqual(await data(), p);
    assert.deepEqual(errors, []);
    console.log("Phase 4 Chrome OK");
  } catch (e) {
    console.log(
      await page
        .locator("dialog[open],#board")
        .allTextContents()
        .then((a) => a.join(" ").slice(-600)),
    );
    await screenshot("failed");
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
