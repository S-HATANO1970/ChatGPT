CP.generate = (p) => {
  const lines = ["classDiagram"],
    type = (t) => CP.typeName(p, t, true);
  for (const c of p.classes) {
    lines.push("    class " + c.name + " {");
    if (c.kind !== "class") lines.push("        <<" + c.kind + ">>");
    for (const a of c.attributes)
      lines.push(
        "        " +
          CP.visibility[a.visibility] +
          (a.nullable ? "?" : "") +
          type(a.type) +
          " " +
          a.name +
          (a.static ? "$" : ""),
      );
    for (const m of [
      ...c.methods,
      ...(p.settings.showAccessors ? CP.accessors(c) : []),
    ]) {
      const args = m.parameters
        .map((a) => (a.nullable ? "?" : "") + type(a.type) + " " + a.name)
        .join(", ");
      lines.push(
        "        " +
          CP.visibility[m.visibility] +
          m.name +
          "(" +
          args +
          ") " +
          (m.returnNullable || (m.source?.nullable && !m.parameters.length)
            ? "?"
            : "") +
          type(m.returnType) +
          (m.abstract ? "*" : m.static ? "$" : ""),
      );
    }
    lines.push("    }");
  }
  const names = new Map(p.classes.map((c) => [c.id, c.name]));
  for (const r of p.relations) {
    const left = r.sourceMultiplicity ? ' "' + r.sourceMultiplicity + '"' : "";
    const right = r.targetMultiplicity ? '"' + r.targetMultiplicity + '" ' : "";
    lines.push(
      "    " +
        names.get(r.sourceId) +
        left +
        " " +
        CP.arrow(r) +
        " " +
        right +
        names.get(r.targetId) +
        (r.label ? " : " + r.label : ""),
    );
  }
  return lines.join("\n");
};
