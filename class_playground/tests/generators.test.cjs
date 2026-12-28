const test = require("node:test");
const assert = require("node:assert/strict");
const { build, fixture } = require("./code-fixtures.cjs");
const { attribute, primitive, method, parameter, ref, relation } = CP;
const langs = ["python", "php", "java"];
const first = (p, l) => build(p, l)[0];
const value = (v) => ({ specified: true, value: v });
const sample = () => CP.designSample("one");
test("未知の型名を属性、引数、戻り値、コレクション内で保存する", () => {
  const input =
    "classDiagram\nclass Quote {\n+?money_USD price\n-List~VendorCode~ codes\n+array names\n+find(WidgetId key) ?ResultDTO\n}";
  const { data } = CP.reconcile(CP.project(), CP.parseMermaid(input));
  assert.equal(data.classes.length, 1);
  const saved = CP.storage.parse(JSON.stringify(data));
  assert.equal(CP.generate(saved).replace(/^ +/gm, ""), input);
  assert.deepEqual(
    CP.reconcile(saved, CP.parseMermaid(CP.generate(saved))).data,
    data,
  );
  for (const lang of langs) {
    const result = first(saved, lang);
    assert.deepEqual(result.errors, []);
    assert.match(result.code, /WidgetId/);
    assert.match(result.code, /ResultDTO/);
  }
  const resolved = CP.reconcile(
    data,
    CP.parseMermaid(input + "\nclass WidgetId"),
  ).data;
  assert.deepEqual(
    resolved.classes[0].methods[0].parameters[0].type,
    CP.ref(resolved.classes[1]),
  );
  saved.classes[0].attributes[0].type.name = "bad;type";
  assert.throws(() => CP.storage.parse(JSON.stringify(saved)));
});
test("PHP の日時と配列を含む Mermaid の取込・保存・再生成", () => {
  const input =
    "classDiagram\ndirection TB\nclass EventData {\n+DateTimeImmutable start\n+array genres\n+find(array values) array\n}\nclass Repo\nRepo ..> EventData : 検索";
  const { data } = CP.reconcile(CP.project(), CP.parseMermaid(input));
  const saved = CP.storage.parse(JSON.stringify(data));
  assert.deepEqual(
    CP.reconcile(saved, CP.parseMermaid(CP.generate(saved))).data,
    data,
  );
  assert.match(first(data, "php").code, /DateTimeImmutable \$start/);
  assert.match(first(data, "php").code, /find\(array \$values\): array/);
  assert.match(first(data, "python").code, /from datetime import datetime/);
  assert.match(first(data, "java").code, /java.time.ZonedDateTime start/);
});
test("never と NoReturn は正常に戻らないメソッドとして往復する", () => {
  const ast = CP.parseMermaid(
    "\x60\x60\x60mermaid\nclass Task {\n+abort(?int $id): never;\n+stop(reason: String) NoReturn\n}\n\x60\x60\x60",
  );
  const { data, warnings } = CP.reconcile(CP.project(), ast);
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    CP.reconcile(data, CP.parseMermaid(CP.generate(data))).data,
    data,
  );
  assert.deepEqual(CP.storage.parse(JSON.stringify(data)), data);
  assert.match(first(data, "php").code, /abort\(\?int \$id\): never/);
  assert.match(first(data, "python").code, /from typing import Never/);
  assert.match(
    first(data, "python").code,
    /stop\(self, reason: str\) -> Never/,
  );
  assert.match(first(data, "java").code, /void stop\(String reason\)/);
});
test("Mermaidの +?int は属性・引数・戻り値の Null 許容を保持する", () => {
  const ast = CP.parseMermaid(
    "classDiagram\nclass Task {\n+?int count\n+find(?int id) ?int\n}",
  );
  const { data, warnings } = CP.reconcile(CP.project(), ast);
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    CP.reconcile(data, CP.parseMermaid(CP.generate(data))).data,
    data,
  );
  assert.deepEqual(CP.storage.parse(JSON.stringify(data)), data);
  assert.match(first(data, "php").code, /public \?int \$count;/);
  assert.match(first(data, "php").code, /find\(\?int \$id\): \?int/);
  assert.match(
    first(data, "python").code,
    /find\(self, id: int \| None\) -> int \| None/,
  );
  assert.match(first(data, "java").code, /Integer find\(Integer id\)/);
});
const error = (p, l, re) => {
  const f = first(p, l);
  assert.match(f.errors.join(" "), re);
  assert.equal(f.code, "");
};
test("略語、数字、クラス名、ファイル名", () => {
  assert.deepEqual(
    ["userID", "HTTPRequest", "getURL", "item2Price", "getProductId"].map(
      CP.code.snake,
    ),
    ["user_id", "http_request", "get_url", "item2_price", "get_product_id"],
  );
  const p = sample();
  p.classes[0].name = "HTTPRequest";
  assert.deepEqual(
    langs.map((l) => first(p, l).filename),
    ["http_request.py", "HTTPRequest.php", "HTTPRequest.java"],
  );
  assert.match(first(p, "python").code, /class HTTPRequest:/);
});
for (const lang of langs)
  test(lang + " 正本の不変性、表示設定とJSONに依存しない決定的な出力", () => {
    const p = fixture(),
      copy = structuredClone(p);
    const files = build(p, lang);
    assert.deepEqual(p, copy);
    p.settings.showAccessors = true;
    assert.deepEqual(build(CP.storage.parse(JSON.stringify(p)), lang), files);
    for (const f of files) {
      assert.deepEqual(f.errors, []);
      assert.ok(f.code);
    }
    const box = files.find((f) => f.name === "Box").code,
      product = files[0].code;
    assert.match(box, /仕様/);
    assert.match(box, /引数/);
    assert.match(box, /属性/);
    assert.match(product, /get_?price/i);
    assert.match(product, /set_?price/i);
    assert.match(product, /Not implemented/);
    assert.match(product, /stock.*0/);
    assert.match(box, /class Box/);
    assert.match(box, /static|ClassVar/);
    assert.match(box, /get_?number/i);
    assert.match(files.find((f) => f.name === "Book").code, /super|parent::/);
    assert.match(
      files.find((f) => f.name === "Rectangle").code,
      /Shape.*Drawable/,
    );
    assert.match(
      files.find((f) => f.name === "Drawable").code,
      /ABC|interface/,
    );
    assert.match(files.find((f) => f.name === "Shape").code, /abstract/);
  });
test("空コレクション、ボックス化、Null と import", () => {
  const p = fixture(),
    box = (l) => build(p, l).at(-1).code;
  const py = box("python"),
    php = box("php"),
    java = box("java");
  for (const s of [
    "int | None",
    "dict[str, bool]",
    "set[float]",
    "list[int]",
    "_UNSET",
    "@classmethod",
    "@staticmethod",
    "@",
  ])
    assert.ok(py.includes(s));
  assert.doesNotMatch(py, /items: list\[int\] = \[\],/);
  for (const s of [
    "?int",
    "@var array<string, bool>",
    "private readonly string",
    "self::$count",
    "\\$name",
  ])
    assert.ok(php.includes(s));
  for (const s of [
    "Integer number = null",
    "Map<String, Boolean>",
    "Set<Double>",
    "List<Integer>",
    "new HashMap<>()",
    "new HashSet<>()",
    "final String",
  ])
    assert.ok(java.includes(s));
  assert.ok(build(p, "java")[1].code.includes("new ArrayList<>()"));
  assert.match(
    build(p, "python")[1].code,
    /if TYPE_CHECKING:\n    from customer import Customer/,
  );
  assert.doesNotMatch(build(p, "php")[1].code, /require_once/);
  assert.equal((java.match(/import java.util.Map;/g) || []).length, 1);
});
test("未指定、false、空文字列、0.0、null と不正な初期値", () => {
  const p = sample(),
    a = p.classes[0].attributes[3];
  a.initialValue = value(null);
  for (const l of langs) error(p, l, /Null/);
  a.nullable = true;
  assert.match(first(p, "python").code, /__stock: int \| None = None/);
  a.type = primitive("String");
  a.initialValue = value("");
  assert.match(first(p, "java").code, /String stock = "";/);
  a.type = primitive("Float");
  a.initialValue = value(0);
  assert.match(first(p, "php").code, /float \$stock = 0.0/);
  a.type = primitive("Boolean");
  a.initialValue = value(false);
  assert.match(first(p, "python").code, /bool \| None = False/);
  a.initialValue = { specified: false, value: null };
  assert.ok(first(p, "php").warnings.some((s) => s.includes("未指定")));
  a.initialValue = value("false");
  for (const l of langs) error(p, l, /型と一致/);
});
test("Python の変換衝突・特殊名、Java と PHP の予約語", () => {
  const p = sample(),
    c = p.classes[0];
  c.attributes.push(attribute("userId"), attribute("userID"));
  error(p, "python", /user_id/);
  assert.equal(first(p, "java").errors.length, 0);
  c.attributes = [];
  c.methods = [method("__init__")];
  error(p, "python", /特殊/);
  c.methods = [method("__construct")];
  error(p, "php", /特殊/);
  c.name = "class";
  for (const l of langs) error(p, l, /予約語/);
});
test("オーバーロード、型消去、同名アクセサの衝突", () => {
  const p = sample(),
    c = p.classes[0];
  c.methods = ["Integer", "String"].map((n) =>
    method("test", undefined, [parameter("v", primitive(n))]),
  );
  for (const l of ["python", "php"]) error(p, l, /衝突/);
  assert.ok(first(p, "java").code);
  for (const m of c.methods) {
    const a = m.parameters[0];
    a.type = { kind: "list", elementType: a.type };
  }
  error(p, "java", /衝突/);
  c.methods = [method("getPrice")];
  for (const l of langs) error(p, l, /衝突/);
});
test("readonly、static、既定引数順序と警告", () => {
  const p = sample(),
    c = p.classes[0],
    a = c.attributes[2];
  a.readOnly = true;
  for (const l of langs) error(p, l, /Setter/);
  a.setter = false;
  a.constructorParam = false;
  for (const l of ["php", "java"]) error(p, l, /初期化/);
  a.readOnly = false;
  a.constructorParam = true;
  a.static = true;
  for (const l of langs) error(p, l, /static/);
  a.static = false;
  c.attributes[0].initialValue = value(1);
  for (const l of ["php", "python"]) error(p, l, /必須引数/);
  assert.ok(first(p, "java").warnings.some((w) => w.includes("既定引数")));
});
test("多重継承、エラーの分離、MRO と循環", () => {
  const p = CP.designSample("constraints");
  for (const l of langs) {
    const files = build(p, l);
    assert.ok(files[0].code);
    assert.equal(!!files[2].code, l === "python");
    assert.equal(!!files[3].code, l === "java");
    assert.throws(() => CP.exports.markdown(files, l));
  }
  const [a, b, c] = p.classes;
  p.relations.push(relation(a.id, b.id, "inheritance"));
  assert.match(build(p, "python")[2].errors.join(""), /MRO/);
  p.relations.push(relation(c.id, a.id, "inheritance"));
  for (const l of langs) error(p, l, /循環/);
});
test("抽象メソッド不足、インターフェース継承、static 制約", () => {
  const p = CP.designSample("shapes"),
    [shape, rect, circle, draw] = p.classes;
  const child = CP.klass("MoreDrawable");
  child.kind = "interface";
  p.classes.push(child);
  p.relations.push(relation(draw.id, child.id, "inheritance"));
  rect.methods.pop();
  for (const l of langs) {
    const files = build(p, l);
    assert.match(files[1].errors.join(""), /draw\(\).*Void/);
    assert.ok(files[2].code);
    assert.match(files[4].code, /extends Drawable|MoreDrawable\(Drawable\)/);
  }
  shape.methods[0].static = true;
  error(p, "java", /static/);
  assert.match(first(p, "php").code, /abstract public static/);
  assert.match(first(p, "python").code, /@staticmethod\n    @abstractmethod/);
});
test("参照とファイル名の更新、自己参照、関連だけでは生成しない", () => {
  const p = CP.designSample("all"),
    [a, b] = p.classes;
  const baseline = build(p, "python");
  p.relations.push(relation(a.id, b.id, "composition"));
  assert.deepEqual(build(p, "python"), baseline);
  a.name = "SaleProduct";
  a.attributes.push(attribute("other", ref(a)));
  const files = build(p, "python");
  assert.doesNotMatch(files[0].code, /from sale_product/);
  assert.match(files[1].code, /from sale_product import SaleProduct/);
  b.name = "Sale_Product";
  error(p, "python", /ファイル名/);
});
test("Markdown 一括コピーは境界付きで全クラスを含む", () => {
  const files = build(CP.sample(true), "java");
  const text = CP.exports.markdown(files, "java");
  for (const f of files) {
    assert.ok(text.includes("## " + f.filename));
    assert.ok(text.includes(f.code));
  }
});
