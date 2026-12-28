const test = require("node:test");
const assert = require("node:assert/strict");
for (const f of [
  "model",
  "presets",
  "validator",
  "storage",
  "history",
  "mermaid/parser",
  "mermaid/generator",
  "mermaid/reconciler",
])
  require("../js/" + f);
const {
  reconcile,
  parseMermaid,
  generate,
  project,
  examples,
  sample,
  primitive,
  method,
  parameter,
  attribute,
  ref,
} = CP;
const merge = (base, s, answers) => reconcile(base, parseMermaid(s), answers);
const parse = (s) => merge(project(), "classDiagram\n" + s);
test("戻り値の補完と独自注記の除外は修飾子・既存情報を保持する", () => {
  const input =
    "class Task {\n<<abstract>>\n<<function>>\n+run(Integer count)*\n<<custom>> #reset()$\n}\nTask : stop() <<action>>\n<<function>> Task\nTask : <<other>>";
  const { data, warnings } = parse(input);
  assert.deepEqual(warnings, []);
  const task = data.classes[0];
  assert.equal(task.kind, "abstract");
  assert.equal(task.methods.length, 3);
  assert.match(generate(data), /run\(Integer count\) Void\*/);
  assert.match(generate(data), /#reset\(\) Void\$/);
  assert.match(generate(data), /\+stop\(\) Void/);
  task.methods[2].description = "停止する";
  assert.deepEqual(merge(data, "classDiagram\n" + input).data, data);
  assert.equal(CP.normalizeMermaid("A --> B : run()"), "A --> B : run()");
  assert.throws(() => parse("class A {\n<<function>>\n+go(x,)\n}"), /4行目/);
});
test("省略した型は同名の属性・引数から復元し、新規なら Object", () => {
  const base = parse(
    "class Item\nCart : -List~Item~ items\nCart : #add(Item item, Integer count)",
  ).data;
  const old = base.classes[1];
  const { data, warnings } = merge(
    base,
    "classDiagram\nclass Item\nclass Cart {\nitems\nmemo\nadd(count, item, extra)\n}",
  );
  assert.deepEqual(warnings, []);
  const c = data.classes[1];
  assert.deepEqual(c.attributes[0], old.attributes[0]);
  assert.deepEqual(
    c.methods[0].parameters.slice(0, 2),
    [...old.methods[0].parameters].reverse(),
  );
  assert.match(generate(data), /-Object memo/);
  assert.match(
    generate(data),
    /#add\(Integer count, Item item, Object extra\) Void/,
  );
});
test("オーバーロードは明示した型を優先し、特定できない場合は推測しない", () => {
  const base = parse("A : +run(String x)\nA : +run(Integer x)").data;
  assert.deepEqual(
    merge(base, "classDiagram\nA : +run(x)\nA : +run(Integer x)").data,
    base,
  );
  assert.throws(() => merge(base, "classDiagram\nA : +run(x)"), /候補が複数/);
});
test("サンプルと関連の往復、JSON 復元、属性の非生成", () => {
  for (const s of Object.values(examples)) {
    const { data } = merge(project(), s);
    assert.equal(generate(data), s);
    assert.deepEqual(merge(data, s).data, data);
    assert.deepEqual(CP.storage.parse(JSON.stringify(data)), data);
  }
  assert.equal(parse("Animal <|-- Dog").data.classes[1].attributes.length, 0);
});
test("基本型の正規化、クラス型、静的属性とメソッド、空行とコメント", () => {
  const { data, warnings } = parse(
    "%% example\n\nclass Box {\n #Set~Thing~ things$\n -str name\n +go(int i, double d, bool b, object o) None$\n}\nclass Thing",
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /コメント/);
  assert.match(
    generate(data),
    /go\(Integer i, Float d, Boolean b, Object o\) Void\$/,
  );
  const a = data.classes[0].attributes[0];
  assert.ok(a.static);
  assert.equal(a.visibility, "protected");
  assert.deepEqual(a.type, { kind: "set", elementType: ref(data.classes[1]) });
});
test("6種類の反対向き記法と多重度・ラベルを正規化", () => {
  const ops = ["--|>", "..|>", "<--", "--o", "--*", "<.."];
  for (const [i, op] of ops.entries()) {
    const p = parse('Child "*" ' + op + ' "1" Parent : 対象').data;
    const r = p.relations[0];
    assert.equal(r.kind, Object.keys(CP.arrows)[i]);
    assert.equal(r.sourceId, p.classes[1].id);
    assert.equal(r.sourceMultiplicity, "1");
    assert.equal(r.targetMultiplicity, "*");
    assert.equal(r.label, "対象");
    assert.deepEqual(merge(p, generate(p)).data, p);
  }
  assert.equal(parse("A -- B").data.relations[0].direction, "none");
});
test("未対応構文・未閉鎖・重複・設定は拒否", () => {
  for (const s of [
    "class A {",
    "class A\nclass A",
    "A : -v!",
    "A : +run(",
    "A : +run(Void a) Void",
    "A : +run(int a,int a) Void",
    "A ~~ B",
    "namespace Foo {",
    "%%{init: {}}%%",
    "class A {\n-String a\n-String a\n}",
  ])
    assert.throws(() => parse(s), /行目/);
  assert.throws(() => parseMermaid("graph TD"));
  assert.ok(parse("direction LR\nclass A").warnings.length);
});
for (const show of [true, false])
  test("Phase 1 往復、アクセサ表示 " + show, () => {
    const p = sample(true),
      [c, o] = p.classes;
    p.settings.showAccessors = show;
    c.description = "商品";
    const a = c.attributes[2];
    Object.assign(a, {
      initialValue: { specified: true, value: 0 },
      readOnly: true,
      nullable: true,
      description: "価格",
    });
    a.type = { kind: "map", keyType: primitive(), valueType: ref(o) };
    o.methods[0].parameters[0].description = "引数";
    o.methods[0].parameters[1].initialValue = { specified: true, value: 1 };
    c.methods[0].abstract = true;
    c.methods[0].static = true;
    const r = merge(p, generate(p));
    assert.deepEqual(r.questions, []);
    assert.deepEqual(r.data, p);
  });
test("変更時の ID、値、型、引数の順序、警告、単一履歴", () => {
  const p = sample(true),
    [c, o] = p.classes;
  c.attributes[2].initialValue = { specified: true, value: 1.5 };
  const arg = o.methods[0].parameters[1];
  arg.description = "数量";
  arg.nullable = true;
  const before = structuredClone(p);
  const r = merge(
    p,
    generate(p)
      .replace("Float price", "Integer price")
      .replace(
        "Product product, ?Integer quantity",
        "Float quantity, Product product",
      )
      .replace("Integer stock", "Integer stock\n-String note") +
      "\nOrder --> Product",
  );
  const q = r.data;
  assert.deepEqual(p, before);
  assert.ok(r.warnings.some((w) => w.includes("初期値")));
  assert.deepEqual(q.classes[0].attributes[2], {
    ...c.attributes[2],
    type: primitive("Integer"),
  });
  assert.deepEqual(q.classes[1].methods[0].parameters[0], {
    ...arg,
    type: primitive("Float"),
  });
  assert.equal(q.classes[1].methods[0].id, o.methods[0].id);
  assert.equal(q.classes[1].methods[0].description, o.methods[0].description);
  assert.deepEqual(q.layout, p.layout);
  const h = CP.history(p);
  h.commit(q);
  h.undo();
  assert.deepEqual(h.data, before);
  h.redo();
  assert.deepEqual(h.data, q);
});
test("改名の明示選択と削除・追加の区別", () => {
  const p = sample(true),
    c = p.classes[0],
    s = generate(p).replaceAll("Product", "Goods");
  const r = merge(p, s);
  assert.notEqual(r.data.classes[0].id, c.id);
  assert.equal(r.data.layout[c.id], undefined);
  const q = merge(p, s, { [r.questions[0].key]: c.id }).data;
  assert.deepEqual(q.layout, p.layout);
  assert.deepEqual(q.classes[0], { ...c, name: "Goods" });
  assert.deepEqual(q.classes[3].attributes[0], p.classes[3].attributes[0]);
  const names = generate(p)
    .replace("Float price", "Float cost")
    .replace("calculateTax", "tax");
  const options = merge(p, names).questions;
  assert.equal(options.length, 2);
  const renamed = merge(
    p,
    names,
    Object.fromEntries(options.map((v) => [v.key, v.options[1][0]])),
  ).data;
  assert.equal(renamed.classes[0].methods[0].id, c.methods[0].id);
  assert.equal(renamed.classes[0].attributes[2].id, c.attributes[2].id);
});
test("削除と複数変更、関連 ID と属性リンク維持", () => {
  const p = merge(project(), examples.sales).data;
  const r = p.relations[1];
  r.attributeId = p.classes[2].attributes[1].id;
  const q = merge(
    p,
    generate(p)
      .replace("1..*", "2..*")
      .replace("contains", "holds")
      .replace("        -Float price\n", "")
      .replace("        +getPrice() Float\n", "")
      .replace(/\n    Customer "1".*places/, ""),
  );
  assert.equal(q.loss.length, 3);
  assert.deepEqual(q.data.relations[0], {
    ...r,
    label: "holds",
    targetMultiplicity: "2..*",
  });
  assert.ok(q.risks.length);
});
test("オーバーロードは完全一致を先に確保し曖昧な処理仕様を転記しない", () => {
  const p = sample(false),
    c = p.classes[0];
  c.methods = ["Integer", "String"].map((t) =>
    method("go", primitive(), [parameter("a", primitive(t))]),
  );
  c.methods[0].description = "int";
  c.methods[1].description = "str";
  const s = generate(p).replace("Integer a", "Boolean b");
  assert.deepEqual(
    merge(p, s).data.classes[0].methods.map((x) => x.id),
    c.methods.map((x) => x.id),
  );
  const q = merge(p, s.replace("String a", "Float c"));
  assert.ok(q.data.classes[0].methods.every((x) => !x.description));
  assert.equal(q.loss.length, 4);
});
test("外部アクセサの変換は選択時のみ、表示中の削除・変更を確認", () => {
  const s =
    "classDiagram\nclass A {\n-Float x\n+getX() Float\n+setX(Float x) Void\n+getOther() Integer\n}";
  const r = merge(project(), s);
  assert.equal(r.questions.length, 2);
  assert.equal(r.data.classes[0].methods.length, 3);
  const p = merge(
    project(),
    s,
    Object.fromEntries(r.questions.map((q) => [q.key, "convert"])),
  ).data;
  assert.equal(p.classes[0].methods.length, 1);
  p.settings.showAccessors = true;
  const changed = generate(p)
    .replace("+getX() Float", "")
    .replace("setX(Float x)", "setX(Integer x)");
  const review = merge(p, changed);
  assert.equal(review.questions.length, 2);
  assert.deepEqual(review.data, p);
  const q = merge(p, changed, {
    [review.questions[0].key]: "off",
    [review.questions[1].key]: "normal",
  }).data;
  assert.equal(q.classes[0].attributes[0].getter, false);
  assert.equal(q.classes[0].attributes[0].setter, false);
  assert.equal(q.classes[0].methods.length, 2);
});

test("Map の改名時は既存情報の照合を選べる", () => {
  const p = sample(false),
    a = p.classes[0].attributes[0];
  a.type = {
    kind: "map",
    keyType: primitive(),
    valueType: primitive("Integer"),
  };
  const s = generate(p).replace("productId", "index");
  const proposed = merge(p, s);
  const choice = proposed.questions[0];
  assert.deepEqual(proposed.data.classes[0].attributes[0].type, {
    kind: "external",
    name: "Map",
  });
  assert.deepEqual(
    merge(p, s, { [choice.key]: a.id }).data.classes[0].attributes[0],
    { ...a, name: "index" },
  );
});
test("同じ表示に縮約された Map オーバーロードは往復で順序を維持する", () => {
  const p = sample(false);
  p.classes[0].methods = ["Integer", "Float"].map((name) =>
    method("add", primitive(), [
      parameter("values", {
        kind: "map",
        keyType: primitive(),
        valueType: primitive(name),
      }),
    ]),
  );
  assert.deepEqual(merge(p, generate(p)).data, p);
});
test("自動生成を非表示にしたまま異なる引数型を追記できる", () => {
  const p = sample(false);
  const r = merge(
    p,
    generate(p).replace(
      "    }",
      "        +setPrice(Integer price) Void\n    }",
    ),
  );
  assert.equal(r.questions.length, 0);
  assert.equal(r.data.classes[0].methods.length, 3);
  assert.equal(r.data.classes[0].attributes[2].setter, true);
});
