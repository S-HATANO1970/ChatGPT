const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const url = require("node:url").pathToFileURL(
  require("node:path").resolve("index.html"),
).href;
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 850 },
    });
    page.setDefaultTimeout(5000);
    const errors = [],
      dialogs = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e);
    });
    page.on("dialog", (d) => {
      dialogs.push(d.message());
      d.accept();
    });
    await page.goto(url);
    const click = (s) => page.locator(s).first().click(),
      fill = (s, v) => page.locator(s).first().fill(v);
    const apply = () => click("#apply"),
      source = () => page.locator("#source").textContent();
    const data = () => page.evaluate(() => CP.storage.load());
    const name = (v) => fill("#fields input", v);
    const add = async (v) => {
      await click("#add");
      await name(v);
      await apply();
    };
    const select = (s, v) => page.locator(s).first().selectOption(v);
    await page.locator("#first").waitFor();
    const bounds = (s) => page.locator(s).boundingBox();
    for (const width of [1024, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      const left = await bounds("main"),
        right = await bounds("aside");
      assert.ok(left.x + left.width <= right.x && left.y === right.y);
      assert.ok(Math.abs(right.width - width * 0.4) < 1);
      assert.ok((await bounds(".source")).height >= right.height - 49);
      assert.equal(await bounds("#codePanel"), null);
      await click("#codeTab");
      assert.equal(await bounds(".source"), null);
      assert.equal(await bounds("#copy"), null);
      assert.ok((await bounds("#codePanel")).height >= right.height - 49);
      await click("#collapse");
      await click("#collapse");
      assert.ok(await bounds("#codePanel"));
      await page.locator("#codeTab").press("ArrowLeft");
      assert.ok(await bounds("#copy"));
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
    const divider = await bounds("#divider");
    await page.mouse.move(divider.x + 3, divider.y + 70);
    await page.mouse.down();
    await page.mouse.move(divider.x - 100, divider.y + 70, { steps: 4 });
    await page.mouse.up();
    assert.ok((await bounds("aside")).width > 630);
    await page.locator("#divider").dblclick();
    await click("#collapse");
    assert.ok((await bounds("main")).width > 1300);
    await click("#collapse");
    assert.ok(Math.abs((await bounds("aside")).width - 546.4) < 1);
    await click("#project");
    await name("設計演習");
    await apply();
    await click("#add");
    await name("product_name");
    assert.equal(await page.locator(".hint button").count(), 0);
    assert.equal(
      await page.locator("#fields input").first().inputValue(),
      "product_name",
    );
    await click("#cancel");
    await add("Product");
    for (const attr of ["price", "name"]) {
      await click(".attributes>button");
      await name(attr);
      if (attr === "price") {
        await select("#fields select >> nth=1", "Float");
        for (const label of ["Getter", "Setter", "コンストラクタ"])
          await page.getByText(label, { exact: false }).first().click();
        await fill("input[placeholder]", "0");
      }
      await apply();
    }
    for (const method of ["sell", "cancelSale"]) {
      await click(".methods>button");
      await name(method);
      if (method === "sell") {
        for (const arg of ["qty", "unitPrice"]) {
          await click("text=引数追加");
          await page
            .locator("fieldset")
            .last()
            .locator("input")
            .first()
            .fill(arg);
          await page
            .locator("fieldset")
            .last()
            .locator("select")
            .first()
            .selectOption("Integer");
        }
        await page.locator("textarea").last().fill("販売する");
      }
      await apply();
    }
    assert.match(await source(), /sell\(Integer qty, Integer unitPrice\) Void/);
    await click("#access");
    assert.match(await source(), /setPrice\(Float price\) Void/);
    await add("Order");
    await page.locator(".attributes>button").last().click();
    await name("items");
    await select("#fields select >> nth=1", "@" + (await data()).classes[0].id);
    await select("#fields select >> nth=2", "list");
    await apply();
    assert.match(await source(), /List~Product~/);
    const box = await page.locator(".head").first().boundingBox();
    await page.mouse.move(box.x + 12, box.y + 15);
    await page.mouse.down();
    await page.mouse.move(box.x + 72, box.y + 90, { steps: 6 });
    await page.mouse.up();
    const moved = await data();
    assert.equal(Object.values(moved.layout)[0].x, 100);
    await click("#undo");
    assert.equal(Object.values((await data()).layout)[0].x, 40);
    await click("#redo");
    await click("#mermaid");
    await page.locator("#board svg").waitFor();
    await page.reload();
    await page.locator("#board svg").waitFor();
    await click("#editor");
    assert.deepEqual(await data(), moved);
    await click(".head button");
    await click("#delete");
    assert.match(await page.locator("#error").textContent(), /Order.items/);
    await name("Goods");
    await apply();
    assert.match(await source(), /List~Goods~/);
    await click("#undo");
    assert.match(await source(), /List~Product~/);
    await click("#redo");
    const saved = await data();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click("#save"),
    ]);
    await click("#new");
    await page.locator("#first").waitFor();
    await page.setInputFiles("#file", await download.path());
    await page.locator(".card").first().waitFor();
    assert.deepEqual(await data(), saved);
    assert.equal(saved.projectName, "設計演習");
    assert.equal(saved.classes[0].methods[0].description, "販売する");
    assert.equal(saved.classes[0].attributes[0].constructorParam, true);
    await click(".methods .row button");
    await click("fieldset button >> nth=1");
    await apply();
    assert.match(await source(), /sell\(Integer unitPrice, Integer qty\)/);
    await click(".methods .row button");
    await click("text=引数削除");
    await apply();
    assert.match(await source(), /sell\(Integer qty\)/);
    await click("#undo");
    await click("#undo");
    await click(".attributes>button");
    await name("lookup");
    await select("#fields select >> nth=2", "map");
    await select("#fields select >> nth=3", "@" + saved.classes[0].id);
    await apply();
    assert.equal(
      (await data()).classes[0].attributes.at(-1).type.keyType.classId,
      saved.classes[0].id,
    );
    await click("#undo");
    await page.setInputFiles("#file", {
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from("{"),
    });
    await page.waitForTimeout(150);
    assert.deepEqual(await data(), saved);
    assert.ok(dialogs.some((d) => d.includes("解析")));
    for (const sample of ["one", "all"]) {
      await select("#sample", sample);
      await click("#mermaid");
      await page.locator("#board svg").waitFor();
      await click("#editor");
    }
    await page.evaluate(async () => {
      const box = document.createElement("div");
      await CP.renderMermaid(box, "bad syntax");
      if (!box.textContent.includes("描画エラー"))
        throw Error("error not reported");
      const p = CP.sample(true);
      p.classes[0].kind = "abstract";
      p.classes[1].kind = "interface";
      p.classes[0].methods[0].abstract = true;
      p.classes[0].attributes[0].static = true;
      await CP.renderMermaid(box, CP.generate(p));
      if (!box.querySelector("svg")) throw Error(box.textContent);
    });
    await select("#sample", "one");
    await click(".methods .row button");
    await fill("#fields textarea", "税額を返す");
    await apply();
    await click(".attributes .row:nth-child(3) button");
    await fill("#fields input[placeholder]", "0");
    await apply();
    const before = await data();
    await click("#startDraft");
    assert.ok(await page.isDisabled("#add"));
    assert.ok(await page.locator("#board").evaluate((n) => n.inert));
    await fill("#draft", "classDiagram\nclass X {\n-String test");
    await click("#preview");
    await page.waitForFunction(() =>
      document.querySelector("#outcome").textContent.includes("描画できません"),
    );
    await click("#merge");
    assert.match(await page.textContent("#changes"), /2行目/);
    assert.deepEqual(await data(), before);
    await fill("#draft", "classDiagram\nclass X {\n-Mystery t\n}");
    await click("#preview");
    await page.waitForFunction(() =>
      document.querySelector("#outcome").textContent.includes("描画成功"),
    );
    assert.doesNotMatch(await page.textContent("#outcome"), /反映できません/);
    assert.doesNotMatch(await page.textContent("#changes"), /undefined/);
    await click("#discard");
    assert.deepEqual(await data(), before);
    await click("#startDraft");
    const revised =
      (await source())
        .replace("-Float price", "-Integer price\n        -String unit")
        .replace("    }", "        +total() Integer\n    }") +
      '\n    class Cart\n    Cart "1" --> "*" Product : contains';
    await fill("#draft", revised);
    await click("#preview");
    await page.locator("#board svg").waitFor();
    assert.deepEqual(await data(), before);
    await click("#merge");
    await page.locator(".connections").waitFor();
    const after = await data();
    assert.equal(after.classes[0].methods[0].description, "税額を返す");
    assert.deepEqual(after.classes[0].attributes[2], {
      ...before.classes[0].attributes[2],
      type: { kind: "primitive", name: "Integer" },
    });
    assert.equal(after.relations.length, 1);
    assert.equal(await page.locator(".connections text").count(), 3);
    await click("#undo");
    assert.deepEqual(await data(), before);
    await click("#redo");
    assert.deepEqual(await data(), after);
    const path = () =>
      page.locator(".connections > path").first().getAttribute("d");
    const oldPath = await path(),
      head = await bounds(".head >> nth=0");
    await page.mouse.move(head.x + 8, head.y + 15);
    await page.mouse.down();
    await page.mouse.move(head.x + 8, head.y + 100, { steps: 4 });
    await page.mouse.up();
    assert.notEqual(await path(), oldPath);
    await click("#undo");
    await click(".attributes .row button");
    await name("sku");
    await apply();
    assert.match(await source(), /Integer sku/);
    await click(".methods .row button");
    await name("tax");
    await apply();
    assert.match(await source(), /tax\(\)/);
    await click("#mermaid");
    await page.locator("#board svg").waitFor();
    await click("#editor");
    const snapshot = await data();
    const [json] = await Promise.all([
      page.waitForEvent("download"),
      click("#save"),
    ]);
    for (const key of ["sales", "shape"]) {
      await click("#new");
      await click("#startDraft");
      await select("#example", key);
      await click("#preview");
      await page.locator("#board svg").waitFor();
      if (key === "sales") await select("#choices select", "convert");
      await click("#merge");
      await page.locator(".connections").waitFor();
      const project = await data();
      assert.equal(project.relations.length, key === "sales" ? 3 : 4);
      if (key === "sales") assert.ok(project.classes[0].attributes[2].getter);
      await page.reload();
      assert.deepEqual(await data(), project);
    }
    await page.setInputFiles("#file", await json.path());
    await page.waitForFunction(() =>
      document.querySelector("#source").textContent.includes("Integer sku"),
    );
    assert.deepEqual(await data(), snapshot);
    await click("#startDraft");
    await fill("#draft", (await source()).replaceAll("Product", "Goods"));
    await click("#merge");
    assert.deepEqual(await data(), snapshot);
    await select("#choices select", snapshot.classes[0].id);
    await page.evaluate(() => {
      const draw = CP.draw;
      CP.draw = () => {
        CP.draw = draw;
        throw Error("描画失敗テスト");
      };
    });
    await click("#merge");
    await page.waitForFunction(() =>
      document.querySelector("#outcome").textContent.includes("反映失敗"),
    );
    assert.deepEqual(await data(), snapshot);
    assert.ok(await page.isDisabled("#add"));
    await click("#merge");
    await page.locator("#draft").waitFor({ state: "hidden" });
    const renamed = await data();
    assert.equal(renamed.classes[0].name, "Goods");
    assert.deepEqual(renamed.layout, snapshot.layout);
    assert.deepEqual(renamed.relations, snapshot.relations);
    await click("#undo");
    assert.deepEqual(await data(), snapshot);
    await select("#sample", "one");
    const productData = await data();
    const code = () => page.textContent("#generated");
    await click("#codeTab");
    assert.equal(await page.inputValue("#language"), "python");
    assert.match(await code(), /self\.__product_id: int = product_id/);
    const py = await code();
    await click("#access");
    assert.equal(await code(), py);
    await click("#access");
    await select("#language", "php");
    assert.match(await code(), /private float \$price;/);
    await select("#language", "java");
    assert.match(await code(), /private double price;/);
    assert.deepEqual(await data(), productData);
    await page.reload();
    await click("#codeTab");
    assert.equal(await page.inputValue("#language"), "java");
    await click(".attributes .row:nth-child(4) button");
    await fill("#fields input[placeholder]", "42");
    await page.locator(".flags input").nth(1).check();
    await page.locator(".flags input").nth(2).check();
    await apply();
    assert.match(await code(), /this.stock = stock;/);
    assert.match(await code(), /void setStock/);
    await select("#language", "python");
    assert.match(await code(), /stock: int = 42/);
    await click(".methods .row button");
    await fill("#fields textarea", "税額の計算仕様");
    await apply();
    const priorCode = await code();
    assert.match(priorCode, /税額の計算仕様/);
    await click("#syntaxTab");
    await click("#startDraft");
    await fill(
      "#draft",
      (await source()).replace("    }", "        +testMethod() Void\n    }") +
        "\n    class Child\n    Product <|-- Child",
    );
    await click("#codeTab");
    assert.equal(await code(), priorCode);
    await click("#syntaxTab");
    await click("#merge");
    await page.locator("#draft").waitFor({ state: "hidden" });
    await click("#codeTab");
    assert.match(await code(), /def test_method/);
    await click("#undo");
    assert.equal(await code(), priorCode);
    await click("#redo");
    const restoredCode = await code();
    const childId = (await data()).classes[1].id;
    await select("#targetClass", childId);
    assert.match(await code(), /class Child\(Product\)/);
    assert.equal(
      await page.locator(".chosen").getAttribute("data-class-id"),
      childId,
    );
    await page
      .locator(".head")
      .first()
      .click({ position: { x: 8, y: 12 } });
    assert.equal(await code(), restoredCode);
    await click("#mermaid");
    await page
      .locator('#board g.node[data-class-id="' + childId + '"]')
      .click();
    assert.match(await code(), /class Child\(Product\)/);
    await select("#targetClass", productData.classes[0].id);
    assert.equal(
      await page.locator("g.chosen").getAttribute("data-class-id"),
      productData.classes[0].id,
    );
    await click("#editor");
    // Keep OS clipboard contents intact in automated tests.
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text) => (window.copied = text) },
      }),
    );
    await click("#copyClass");
    assert.equal(await page.evaluate(() => window.copied), restoredCode);
    await click("#copyProject");
    assert.match(
      await page.evaluate(() => window.copied),
      /## product.py[\s\S]*## child.py/,
    );
    for (const [lang, file] of [
      ["php", "Product.php"],
      ["java", "Product.java"],
      ["python", "product.py"],
    ]) {
      await select("#language", lang);
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        click("#saveClass"),
      ]);
      assert.equal(dl.suggestedFilename(), file);
      assert.equal(
        require("node:fs").readFileSync(await dl.path(), "utf8"),
        await code(),
      );
    }
    const [savedProject] = await Promise.all([
      page.waitForEvent("download"),
      click("#save"),
    ]);
    await select("#sample", "shapes");
    await select("#targetClass", (await data()).classes[1].id);
    assert.match(await code(), /class Rectangle\(Shape, Drawable\)/);
    await select("#sample", "constraints");
    const constraints = await data();
    await select("#targetClass", constraints.classes[3].id);
    assert.ok(await page.isDisabled("#saveClass"));
    assert.ok(await page.isDisabled("#copyProject"));
    await select("#language", "java");
    assert.ok(await page.isEnabled("#copyClass"));
    assert.ok(await page.isDisabled("#copyProject"));
    await select("#targetClass", constraints.classes[2].id);
    assert.match(await page.textContent("#diagnostics"), /多重継承/);
    await select("#language", "python");
    assert.deepEqual(await data(), constraints);
    await click("#new");
    await page.setInputFiles("#file", await savedProject.path());
    await page.waitForFunction(() =>
      document.querySelector("#generated").textContent.includes("test_method"),
    );
    assert.equal(await code(), restoredCode);
    await click(".attributes>button");
    await name("counts");
    await select("#fields select >> nth=2", "list");
    await click("text=空のコレクションを指定");
    await apply();
    assert.match(await code(), /self.__counts: list\[str\] = \[\]/);
    assert.deepEqual(errors, []);
    console.log("Chrome Phase 1 + 2 + 3 OK");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
