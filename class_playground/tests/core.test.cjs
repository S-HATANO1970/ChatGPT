const test = require("node:test");
const assert = require("node:assert/strict");
for (const file of [
  "model",
  "validator",
  "mermaid/generator",
  "presets",
  "storage",
  "history",
])
  require("../js/" + file + ".js");
const {
  sample,
  project,
  klass,
  attribute,
  parameter,
  method,
  ref,
  primitive,
  validate,
  storage,
  generate,
  move,
  history,
} = CP;
const round = (p) => storage.parse(JSON.stringify(p));
test("空の設計とサンプルの独立性", () => {
  assert.equal(generate(project()), "classDiagram");
  assert.equal(sample(false).classes.length, 1);
  assert.equal(sample(true).classes.length, 4);
  for (const p of [project(), sample(false), sample(true)])
    assert.deepEqual(round(p), p);
});
test("追加・編集・削除・並べ替えと履歴", () => {
  const h = history(project()),
    p = project(),
    c = klass("Product");
  p.classes.push(c);
  p.layout[c.id] = { x: 1, y: 2 };
  c.attributes.push(attribute("id"), attribute("price"));
  c.methods.push(
    method("buy"),
    method("sell", undefined, [parameter("qty"), parameter("price")]),
  );
  h.commit(p);
  const q = structuredClone(p),
    d = q.classes[0],
    args = d.methods[1].parameters;
  for (const list of [d.attributes, d.methods, args]) {
    const id = list[1].id;
    move(list, 1, -1);
    assert.equal(list[0].id, id);
    list[0].name += "New";
    list.pop();
  }
  h.commit(q);
  h.undo();
  assert.deepEqual(h.data, p);
  h.redo();
  assert.deepEqual(h.data, q);
  assert.match(generate(h.data), /sellNew\(String priceNew\)/);
  h.commit(project());
  assert.equal(h.data.classes.length, 0);
  h.undo();
  h.commit(p);
  assert.equal(h.canRedo, false);
});
test("属性設定と導出メソッド", () => {
  const p = sample(false),
    c = p.classes[0],
    a = attribute("count");
  c.attributes = [a];
  assert.equal(a.getter || a.setter, false);
  a.getter = true;
  a.constructorParam = true;
  assert.doesNotMatch(generate(p), /getCount/);
  p.settings.showAccessors = true;
  assert.match(generate(p), /getCount\(\) String/);
  assert.doesNotMatch(generate(p), /setCount/);
  a.name = "sum";
  a.type = primitive("Float");
  a.setter = true;
  assert.match(generate(p), /setSum\(Float sum\) Void/);
  assert.equal(c.methods.length, 2);
  p.settings.showAccessors = false;
  assert.deepEqual(round(p).classes[0].attributes[0], a);
});
test("Map、Set、自己参照、改名と削除制御", () => {
  const p = sample(true),
    [product, order, customer, item] = p.classes;
  order.attributes.push(
    attribute("index", {
      kind: "map",
      keyType: ref(product),
      valueType: ref(order),
    }),
  );
  order.methods.push(
    method("find", ref(product), [
      parameter("items", { kind: "set", elementType: ref(product) }),
    ]),
  );
  product.name = "Goods";
  assert.equal(
    CP.typeName(p, order.attributes.at(-1).type),
    "Map<Goods, Order>",
  );
  assert.match(generate(round(p)), /find\(Set~Goods~ items\) Goods/);
  assert.equal(p.relations.length, 0);
  p.classes.shift();
  delete p.layout[product.id];
  assert.throws(() => validate(p), /index.*addItem.*find.*OrderItem.product/);
});
test("識別子・命名規則・重複", () => {
  const design = sample(false);
  const item = design.classes[0];
  item.name = "event_record";
  item.attributes[0].name = "event_id";
  item.methods.push(method("read_event", undefined, [parameter("event_id")]));
  assert.deepEqual(validate(design), []);
  for (const bad of ["", "3a", "x y", "x!", "x\n"]) {
    const p = sample(false);
    p.classes[0].name = bad;
    assert.throws(() => validate(p));
  }
  const p = sample(true),
    [c, d] = p.classes;
  c.methods.push(method("calculateTax", undefined, [parameter("rate")]));
  validate(p);
  c.methods.at(-1).parameters.push(parameter("rate"));
  assert.throws(() => validate(p), /引数名/);
  c.methods.at(-1).parameters = [];
  assert.throws(() => validate(p), /引数型/);
  c.methods.pop();
  c.attributes.push(attribute("name"));
  assert.throws(() => validate(p), /属性名/);
  c.attributes.pop();
  d.name = c.name;
  assert.throws(() => validate(p), /クラス名/);
});
test("警告は登録を妨げず設定を維持する", () => {
  const p = sample(false),
    c = p.classes[0],
    a = c.attributes[1];
  a.readOnly = true;
  a.static = true;
  c.methods.push(method("getName"));
  assert.equal(validate(p).length, 3);
  assert.deepEqual(round(p), p);
});
test("Mermaid の修飾子と可視性", () => {
  const p = sample(true),
    [c, d] = p.classes;
  c.kind = "abstract";
  d.kind = "interface";
  c.methods[0].abstract = true;
  c.methods[1].static = true;
  c.attributes[0].visibility = "protected";
  c.attributes[0].static = true;
  const s = generate(p);
  for (const text of [
    "<<abstract>>",
    "<<interface>>",
    "#Integer productId$",
    "+calculateTax() Float*",
    "+reduceStock(Integer quantity) Void$",
    "-List~OrderItem~ items",
  ])
    assert.ok(s.includes(text));
});
test("初期値の未指定・空文字・数値・真偽値・null", () => {
  const p = sample(false),
    a = p.classes[0].attributes[0];
  for (const value of ["", 0, false, null, undefined]) {
    a.initialValue = { specified: value !== undefined, value: value ?? null };
    assert.deepEqual(
      round(p).classes[0].attributes[0].initialValue,
      a.initialValue,
    );
  }
});
test("不正な保存データを拒否", () => {
  assert.throws(() => storage.parse("{"));
  for (const change of [
    (p) => (p.schemaVersion = 2),
    (p) => (p.classes[0].id = p.classes[1].id),
    (p) => (p.classes[0].attributes[0].type = primitive("Void")),
    (p) =>
      (p.classes[0].methods[0].returnType = {
        kind: "list",
        elementType: primitive("Void"),
      }),
    (p) => (p.layout = {}),
    (p) => (p.classes[0].attributes[0].initialValue.value = []),
    (p) => p.relations.push(CP.relation("bad", "bad", "dependency")),
  ]) {
    const p = sample(true);
    change(p);
    assert.throws(() => round(p));
  }
});
