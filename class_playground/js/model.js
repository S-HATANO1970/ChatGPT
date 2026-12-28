globalThis.CP = (() => {
  const id = () =>
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
  const primitives = [
    "Integer",
    "Float",
    "String",
    "Boolean",
    "Object",
    "DateTimeImmutable",
    "Array",
  ];
  const primitive = (name = "String") => ({ kind: "primitive", name });
  const isEmptyCollection = (t, v) =>
    t.kind === "map"
      ? v !== null &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        Object.keys(v).length === 0
      : ["list", "set"].includes(t.kind) && Array.isArray(v) && !v.length;
  const ref = (c) => ({ kind: "class", classId: c.id });
  const project = (projectName = "無題のプロジェクト") => ({
    schemaVersion: 1,
    projectName,
    classes: [],
    relations: [],
    layout: {},
    settings: {
      displayMode: "editor",
      showAccessors: false,
      showInherited: false,
    },
  });
  const base = (name = "") => ({ id: id(), name, description: "" });
  const klass = (name) => ({
    ...base(name),
    kind: "class",
    attributes: [],
    methods: [],
  });
  const parameter = (name, type = primitive()) => ({
    ...base(name),
    type,
    nullable: false,
    initialValue: { specified: false, value: null },
  });
  const attribute = (name, type) => ({
    ...parameter(name, type),
    visibility: "private",
    getter: false,
    setter: false,
    constructorParam: false,
    static: false,
    readOnly: false,
  });
  const method = (name, returnType = primitive("Void"), parameters = []) => ({
    ...base(name),
    returnType,
    parameters,
    visibility: "public",
    static: false,
    abstract: false,
  });
  // Canonical spelling puts a superclass or whole on the left.
  const arrows = {
    inheritance: "<|--",
    realization: "<|..",
    association: "-->",
    aggregation: "o--",
    composition: "*--",
    dependency: "..>",
  };
  const arrow = (r) =>
    r.kind === "association" && r.direction === "both"
      ? "<-->"
      : r.direction === "none" && r.kind === "association"
        ? "--"
        : arrows[r.kind];
  const isBase = (r) => r.kind === "inheritance" || r.kind === "realization";
  const baseKind = (child, parent) =>
    child.kind === "interface" && parent.kind !== "interface"
      ? null
      : child.kind !== "interface" && parent.kind === "interface"
        ? "realization"
        : "inheritance";
  const structural = (r) =>
    ["association", "composition", "aggregation"].includes(r.kind);
  const reference = (t) => (t.valueType || t.elementType || t).classId;
  function multiplicity(s) {
    if (s === "") return { text: "未指定" };
    if (s === "*") s = "0..*";
    const m = /^(0|[1-9]\d*)(?:\.\.(\*|0|[1-9]\d*))?$/.exec(s);
    if (!m) return null;
    const low = Number(m[1]),
      high = m[2] === "*" ? Infinity : Number(m[2] ?? m[1]);
    if (
      low > high ||
      !Number.isSafeInteger(low) ||
      (m[2] !== "*" && !Number.isSafeInteger(high))
    )
      return null;
    return {
      low,
      high,
      many: high > 1,
      optional: low === 0,
      text:
        low === high
          ? low + "個"
          : high === Infinity
            ? low + "個以上"
            : low + "〜" + high + "個",
    };
  }
  const relation = (sourceId, targetId, kind) => ({
    id: id(),
    sourceId,
    targetId,
    kind,
    sourceMultiplicity: "",
    targetMultiplicity: "",
    direction: ["association", "dependency"].includes(kind)
      ? "forward"
      : "backward",
    label: "",
    attributeId: null,
  });
  const visibility = { public: "+", private: "-", protected: "#" };
  const kinds = {
    class: "通常クラス",
    abstract: "抽象クラス",
    interface: "インターフェース",
  };
  function typeName(p, t, uml = false) {
    if (t.kind === "primitive" || t.kind === "external") return t.name;
    if (t.kind === "class")
      return p.classes.find((c) => c.id === t.classId).name;
    const wrap = (k, v) => (uml ? k + "~" + v + "~" : k + "<" + v + ">");
    if (t.kind === "map")
      return uml
        ? "Map"
        : wrap("Map", typeName(p, t.keyType) + ", " + typeName(p, t.valueType));
    return wrap(
      t.kind === "list" ? "List" : "Set",
      typeName(p, t.elementType, uml),
    );
  }
  function accessors(c) {
    const out = [];
    for (const a of c.attributes) {
      const suffix = a.name[0].toUpperCase() + a.name.slice(1);
      const add = (name, returnType, parameters) =>
        out.push({
          name,
          returnType,
          parameters,
          visibility: "public",
          static: a.static,
          source: a,
        });
      if (a.getter) add("get" + suffix, a.type, []);
      if (a.setter) add("set" + suffix, primitive("Void"), [a]);
    }
    return out;
  }
  function move(list, i, delta) {
    if (i >= 0 && i < list.length && i + delta >= 0 && i + delta < list.length)
      list.splice(i + delta, 0, list.splice(i, 1)[0]);
  }
  return {
    primitives,
    returnOnly: ["Void", "Never"],
    primitive,
    isEmptyCollection,
    ref,
    project,
    klass,
    parameter,
    attribute,
    method,
    relation,
    isBase,
    baseKind,
    structural,
    reference,
    multiplicity,
    arrows,
    arrow,
    visibility,
    kinds,
    typeName,
    accessors,
    move,
  };
})();
