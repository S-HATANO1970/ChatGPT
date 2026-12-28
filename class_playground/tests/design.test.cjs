const test = require("node:test");
const assert = require("node:assert/strict");
require("./code-fixtures.cjs");
require("../js/design.js");
const D = CP.design;
const parse = (s) =>
  CP.reconcile(CP.project(), CP.parseMermaid("classDiagram\n" + s)).data;
const back = (p, src = CP.generate(p)) => CP.reconcile(p, CP.parseMermaid(src));
const model = (...names) => parse(names.map((n) => "class " + n).join("\n"));
test("複数の親と実現、並べ替え、循環、種類", () => {
  const p = model("A", "B", "C", "I", "J"),
    [a, b, c, i, j] = p.classes;
  i.kind = j.kind = "interface";
  D.setBases(p, c, [a.id, b.id, i.id, j.id]);
  const ids = p.relations.map((r) => r.id);
  D.setBases(p, c, [b.id, a.id, i.id, j.id]);
  assert.deepEqual(
    p.relations.map((r) => r.id),
    [ids[1], ids[0], ids[2], ids[3]],
  );
  assert.deepEqual(back(p).data, p);
  assert.match(CP.code.build(p, "python")[2].code, /class C\(B, A, I, J\)/);
  for (const lang of ["php", "java"])
    assert.match(CP.code.build(p, lang)[2].errors.join(), /多重継承/);
  assert.ok(!D.candidates(p, a).includes(c));
  assert.throws(() => D.setBases(p, a, [c.id]));
  assert.throws(() => D.setBases(p, i, [b.id]));
  D.setBases(p, j, [i.id]);
  assert.equal(D.links(p, j)[0].kind, "inheritance");
  D.setBases(p, c, []);
  assert.equal(D.links(p, c).length, 0);
  assert.throws(() => parse("A <|-- A"), /自己/);
  assert.throws(() => parse("A <|-- B\nB <|-- A"), /循環/);
  assert.throws(() => parse("class A\nA <|.. B"), /種類/);
});
test("祖先の表示・private 除外・オーバーライドと親の変更", () => {
  const p = parse(
    "Animal : #String name\nAnimal : -Integer age\nAnimal : +eat() Void\nAnimal <|-- Mammal\nMammal : +run() Void\nMammal <|-- Dog\nDog : +eat() Void",
  );
  const [a, b, c] = p.classes;
  const before = CP.generate(p),
    code = CP.code.build(p, "python");
  p.settings.showInherited = true;
  const dog = D.inspect(p).info.get(c.id);
  assert.equal(dog.overrides.get(c.methods[0].id), "Animal.eat()");
  assert.deepEqual(
    dog.inherited.flatMap((v) => v.attributes.map((a) => a.name)),
    ["name"],
  );
  assert.deepEqual(
    dog.inherited.flatMap((v) => v.methods.map((m) => m.name)),
    ["run"],
  );
  assert.equal(CP.generate(p), before);
  assert.deepEqual(CP.code.build(p, "python"), code);
  a.attributes[0].name = "newName";
  assert.equal(
    D.inspect(p).info.get(c.id).inherited[1].attributes[0].name,
    "newName",
  );
  assert.equal(c.attributes.length, 0);
});
test("不足メソッド集約・属性情報・引数 ID・Undo", () => {
  const p = model("Shape", "Drawable", "Paint", "Box"),
    [a, b, c, d] = p.classes;
  a.kind = "abstract";
  b.kind = c.kind = "interface";
  const m = CP.method("area", CP.primitive("Float"), [CP.parameter("width")]);
  m.description = "計算する";
  m.abstract = true;
  a.methods.push(m);
  b.methods.push(CP.method("draw"));
  c.methods.push(CP.method("draw"));
  D.setBases(p, d, [a.id, b.id, c.id]);
  const { missing } = D.inspect(p).info.get(d.id);
  assert.equal(missing.length, 2);
  const keys = missing.map((x) => x.key);
  const h = CP.history(p),
    q = D.implement(p, d.id, keys);
  h.commit(q);
  assert.equal(d.methods.length, 0);
  const added = q.classes[3].methods[0];
  assert.notEqual(added.parameters[0].id, m.parameters[0].id);
  assert.equal(added.description, m.description);
  assert.equal(added.abstract, false);
  for (const l of ["java", "php", "python"])
    assert.ok(CP.code.build(q, l)[3].code);
  h.undo();
  assert.deepEqual(h.data, p);
  h.redo();
  assert.deepEqual(h.data, q);
  d.kind = "abstract";
  assert.equal(D.inspect(p).info.get(d.id).missing.length, 0);
  d.kind = "class";
  d.methods.push(CP.method("draw", CP.primitive("Integer")));
  assert.ok(
    D.inspect(p)
      .info.get(d.id)
      .missing.find((v) => v.m.name === "draw").blocked,
  );
  assert.throws(() => D.implement(p, d.id, keys));
});
test("多重度・命名・対応属性の提案", () => {
  for (const s of ["", "1", "*", "0..1", "0..*", "2..5", "3..*", "2"])
    assert.ok(CP.multiplicity(s));
  for (const s of ["-1", "1.5", "5..2", "*..1", "1...2", "x"])
    assert.equal(CP.multiplicity(s), null);
  const c = CP.klass("OrderItem");
  assert.equal(D.suggest(c, "0..1").nullable, true);
  assert.equal(D.suggest(c, "1..*").name, "orderItems");
  assert.equal(D.suggest(c, "2").type.kind, "list");
  assert.equal(D.propose(D.suggest(c, "1")), "1");
  assert.throws(() => parse('A --> "3..1" B'), /多重度/);
});
test("Map は値型で照合、依存は引数・戻り値のコレクション内を探索", () => {
  const p = model("Container", "Part"),
    [a, b] = p.classes;
  const t = { kind: "map", keyType: CP.primitive(), valueType: CP.ref(b) };
  a.attributes.push(CP.attribute("index", t));
  a.methods.push(
    CP.method("get", t),
    CP.method("add", undefined, [
      CP.parameter("parts", { kind: "set", elementType: CP.ref(b) }),
    ]),
  );
  assert.equal(D.dependencies(a, b).length, 2);
  assert.ok(D.inspect(p).issues.some((i) => i.connect));
  const r = CP.relation(a.id, b.id, "composition");
  r.targetMultiplicity = "1";
  p.relations.push(r);
  assert.equal(D.endpoint(p, r, "attributeId").candidates.length, 1);
  assert.ok(D.inspect(p).issues.every((i) => i.level === "提案"));
  r.attributeId = a.attributes[0].id;
  assert.ok(D.inspect(p).issues.some((i) => i.text.includes("単一値")));
  r.targetMultiplicity = "2..5";
  assert.equal(D.inspect(p).issues.length, 0);
  a.attributes[0].type = CP.ref(a);
  assert.ok(D.inspect(p).issues.some((i) => i.text.includes("関連先")));
});
test("双方向・自己関連、JSON、従来データ、関連のみ削除", () => {
  for (const name of ["all", "employee", "team", "report", "shapes"]) {
    const p = CP.designSample(name);
    assert.deepEqual(CP.storage.parse(JSON.stringify(p)), p);
    assert.deepEqual(back(p).data, p);
  }
  const p = CP.designSample("employee"),
    [r] = p.relations;
  assert.equal(r.direction, "both");
  assert.notEqual(r.attributeId, r.reverseAttributeId);
  assert.throws(() =>
    CP.validate({ ...p, relations: [{ ...r, reverseAttributeId: "broken" }] }),
  );
  const q = back(p, CP.generate(p).replace("reports", "worksFor")).data;
  assert.equal(q.relations[0].reverseAttributeId, r.reverseAttributeId);
  D.removeLink(q, r.id);
  assert.equal(q.classes[0].attributes.length, 2);
  delete p.settings.showInherited;
  delete r.reverseAttributeId;
  r.direction = "forward";
  assert.deepEqual(CP.storage.parse(JSON.stringify(p)), p);
});
test("同じ端点の関連を区別し、共有属性の削除を保護", () => {
  const p = CP.designSample("team"),
    [r] = p.relations;
  const second = { ...r, id: CP.relation().id, label: "alternates" };
  p.relations.push(second);
  assert.throws(() => D.removeLink(p, r.id, true), /他の関連/);
  const q = back(p, CP.generate(p).replace("members", "active")).data;
  assert.equal(q.relations[0].id, r.id);
  assert.equal(q.relations[1].id, second.id);
  D.removeAttributes(q, [r.attributeId]);
  assert.ok(q.relations.every((v) => !v.attributeId));
  D.removeAttributes(p, [r.attributeId], true);
  assert.equal(p.relations.length, 0);
});
test("曖昧な関連を無断で引き継がない、属性削除時の解除警告", () => {
  const p = CP.designSample("team"),
    [r] = p.relations;
  const s = CP.generate(p);
  const q = back(p, s.replace("        -List~Player~ players\n", ""));
  assert.equal(q.data.relations[0].attributeId, null);
  assert.ok(q.risks.length);
  p.relations.push({ ...r, id: CP.relation().id });
  const result = back(p, s);
  assert.equal(result.data.relations[0].attributeId, null);
  assert.ok(result.risks.length);
});

test("双方向の両端を逆にしたとき所有元に合わせて属性 ID を交換する", () => {
  const p = model("Team", "Member"),
    [a, b] = p.classes;
  a.attributes.push(D.suggest(b, "*"));
  b.attributes.push(D.suggest(a, "1"));
  const r = {
    ...CP.relation(a.id, b.id, "association"),
    direction: "both",
    attributeId: a.attributes[0].id,
    reverseAttributeId: b.attributes[0].id,
  };
  p.relations.push(r);
  const q = back(
    p,
    CP.generate(p).replace("Team <--> Member", "Member <--> Team"),
  ).data;
  assert.equal(q.relations[0].id, r.id);
  assert.equal(q.relations[0].attributeId, b.attributes[0].id);
  assert.equal(q.relations[0].reverseAttributeId, a.attributes[0].id);
  assert.deepEqual(D.inspect(q).issues, []);
});
test("Null 許容、同名の別引数、親の衝突、言語共通の提案", () => {
  const p = CP.designSample("employee");
  p.classes[0].attributes[0].nullable = false;
  assert.ok(D.inspect(p).issues.some((v) => v.text.includes("Null")));
  const q = parse(
    "A : +eat() Void\nB : +eat() Void\nC : +eat(Integer quantity) Void\nA <|-- C\nB <|-- C",
  );
  assert.ok(D.inspect(q).issues.some((v) => v.text.includes("複数の親")));
  assert.ok(
    D.inspect(q).issues.some((v) => v.text.includes("引数が異なります")),
  );
});
