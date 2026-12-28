for (const name of [
  "model",
  "validator",
  "history",
  "storage",
  "presets",
  "mermaid/parser",
  "mermaid/reconciler",
  "mermaid/generator",
  "generators/common",
  "validators/common",
  "validators/python",
  "validators/php",
  "validators/java",
  "generators/python",
  "generators/php",
  "generators/java",
  "code-export",
])
  require("../js/" + name + ".js");
function fixture() {
  const p = CP.designSample("all"),
    [product, order] = p.classes;
  const shapes = CP.designSample("shapes");
  p.classes.push(...shapes.classes);
  p.relations.push(...shapes.relations);
  Object.assign(p.layout, shapes.layout);
  const child = CP.klass("Book"),
    box = CP.klass("Box");
  child.attributes.push({
    ...CP.attribute("isbn"),
    constructorParam: true,
    getter: true,
    readOnly: true,
  });
  p.classes.push(child, box);
  p.layout[child.id] = { x: 20, y: 300 };
  p.layout[box.id] = { x: 400, y: 300 };
  p.relations.push(CP.relation(product.id, child.id, "inheritance"));
  const int = CP.primitive("Integer");
  const value = (v) => ({ specified: true, value: v });
  const list = { kind: "list", elementType: int };
  for (const [name, type, raw] of [
    ["items", list, []],
    ["codes", { kind: "set", elementType: CP.primitive("Float") }, []],
    [
      "index",
      {
        kind: "map",
        keyType: CP.primitive(),
        valueType: CP.primitive("Boolean"),
      },
      {},
    ],
    ["count", int, 0],
    ["note", CP.primitive(), '日本語 "$name"\n\\x'],
    ["flag", CP.primitive("Boolean"), false],
    ["number", int, null],
  ]) {
    box.attributes.push({
      ...CP.attribute(name, type),
      initialValue: value(raw),
      getter: true,
      setter: name === "count",
      static: name === "count",
      nullable: name === "number",
      constructorParam: name === "items",
      readOnly: name === "note",
    });
  }
  box.description = 'クラス */ 説明 """\n次の行';
  box.attributes[1].description = "属性 */";
  const m = CP.method("doWork", CP.primitive(), [
    CP.parameter("newItems", list),
  ]);
  m.parameters[0].initialValue = value([]);
  m.parameters[0].description = "引数 */";
  m.static = true;
  m.description = '仕様 */ """ \\u000a';
  box.methods.push(m);
  order.attributes[2].initialValue = value([]);
  return p;
}
module.exports = { fixture, build: CP.code.build };
