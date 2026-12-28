CP.sample = (full) => {
  const { project, klass, primitive, attribute, method, parameter, ref } = CP;
  const p = project(full ? "商品販売システム" : "単一クラス");
  const product = klass("Product"),
    customer = klass("Customer"),
    order = klass("Order"),
    item = klass("OrderItem");
  const int = primitive("Integer"),
    float = primitive("Float");
  product.attributes = [
    attribute("productId", int),
    attribute("name"),
    attribute("price", float),
    attribute("stock", int),
  ];
  product.attributes.forEach((a, i) => {
    a.constructorParam = i < 3;
    a.getter = true;
    a.setter = i === 1 || i === 2;
  });
  product.attributes[3].initialValue = { specified: true, value: 0 };
  product.methods = [
    method("calculateTax", float),
    method("reduceStock", undefined, [parameter("quantity", int)]),
  ];
  customer.attributes = [attribute("customerId", int), attribute("name")];
  customer.methods = [method("createOrder", ref(order))];
  order.attributes = [
    attribute("orderId", int),
    attribute("customer", ref(customer)),
    attribute("items", { kind: "list", elementType: ref(item) }),
  ];
  order.methods = [
    method("addItem", undefined, [
      parameter("product", ref(product)),
      parameter("quantity", int),
    ]),
    method("calculateTotal", float),
  ];
  order.methods[0].description =
    "指定された商品を注文に追加する。同じ商品がある場合は数量を加算する。";
  item.attributes = [
    attribute("product", ref(product)),
    attribute("quantity", int),
  ];
  item.methods = [method("subtotal", float)];
  p.classes = full ? [product, order, customer, item] : [product];
  const coords = [
    [40, 36],
    [404, 36],
    [768, 36],
    [768, 292],
  ];
  p.classes.forEach(
    (c, i) => (p.layout[c.id] = { x: coords[i][0], y: coords[i][1] }),
  );
  return p;
};
CP.examples = {
  sales: `classDiagram
    class Product {
        -Integer productId
        -String name
        -Float price
        +getPrice() Float
    }
    class Customer {
        -Integer customerId
        -String name
    }
    class Order {
        -Integer orderId
        -List~OrderItem~ items
        +addItem(Product product, Integer quantity) Void
        +calculateTotal() Float
    }
    class OrderItem {
        -Product product
        -Integer quantity
        +calculateSubtotal() Float
    }
    Customer "1" --> "0..*" Order : places
    Order "1" *-- "1..*" OrderItem : contains
    OrderItem "*" --> "1" Product : references`,
  shape: `classDiagram
    class Shape {
        <<abstract>>
        +calculateArea() Float*
    }
    class Rectangle {
        -Float width
        -Float height
        +calculateArea() Float
    }
    class Circle {
        -Float radius
        +calculateArea() Float
    }
    class Drawable {
        <<interface>>
        +draw() Void
    }
    Shape <|-- Rectangle
    Shape <|-- Circle
    Drawable <|.. Rectangle
    Drawable <|.. Circle`,
};
CP.designSample = (key) => {
  if (key === "all") {
    const p = CP.sample(true),
      [product, order, customer, item] = p.classes;
    const link = (a, b, kind, attr, left, right, label) => ({
      ...CP.relation(a.id, b.id, kind),
      attributeId: attr.id,
      sourceMultiplicity: left,
      targetMultiplicity: right,
      label,
    });
    p.relations = [
      link(
        order,
        customer,
        "association",
        order.attributes[1],
        "0..*",
        "1",
        "customer",
      ),
      link(
        order,
        item,
        "composition",
        order.attributes[2],
        "1",
        "1..*",
        "contains",
      ),
      link(
        item,
        product,
        "association",
        item.attributes[0],
        "*",
        "1",
        "references",
      ),
    ];
    [customer, order, product, item].forEach(
      (c, i) =>
        (p.layout[c.id] = {
          x: 44 + (i % 2) * 490,
          y: 44 + Math.floor(i / 2) * 396,
        }),
    );
    return p;
  }
  if (["team", "report", "employee"].includes(key)) {
    const source = {
      team: [
        "チーム管理",
        'Team : -List~Player~ players\nTeam "0..1" o-- "0..*" Player : members',
      ],
      report: [
        "レポート生成",
        "ReportGenerator : +printReport(Printer printer) Void\nReportGenerator ..> Printer : uses",
      ],
      employee: [
        "社員の自己関連",
        'Employee : -Employee manager\nEmployee : -List~Employee~ subordinates\nEmployee "0..*" <--> "0..1" Employee : reports',
      ],
    }[key];
    const p = CP.reconcile(
      CP.project(source[0]),
      CP.parseMermaid("classDiagram\n" + source[1]),
    ).data;
    const attrs = p.classes[0].attributes,
      r = p.relations[0];
    if (attrs.length) r.attributeId = attrs[0].id;
    if (key === "employee") {
      attrs[0].nullable = true;
      r.reverseAttributeId = attrs[1].id;
    }
    return p;
  }
  if (key === "shapes") {
    const p = CP.reconcile(
      CP.project("抽象クラスとインターフェース"),
      CP.parseMermaid(CP.examples.shape),
    ).data;
    for (const c of p.classes.filter((c) => c.kind === "class")) {
      c.attributes.forEach((a) => (a.constructorParam = true));
      c.methods.push(CP.method("draw"));
    }
    const color = CP.attribute("color");
    color.visibility = "protected";
    color.initialValue = { specified: true, value: "black" };
    p.classes[0].attributes.push(color);
    return p;
  }
  if (key === "one") {
    const p = CP.sample(false);
    p.classes[0].attributes[1].setter = false;
    return p;
  }
  if (key !== "constraints") return CP.sample(true);
  const p = CP.project("言語固有の制約");
  const [a, b, c, d] = ["Readable", "Writable", "Document", "Search"].map(
    (name) => CP.klass(name),
  );
  p.classes = [a, b, c, d];
  p.classes.forEach(
    (v, i) =>
      (p.layout[v.id] = {
        x: 42 + (i % 2) * 460,
        y: 40 + Math.floor(i / 2) * 305,
      }),
  );
  p.relations = [
    CP.relation(a.id, c.id, "inheritance"),
    CP.relation(b.id, c.id, "inheritance"),
  ];
  const counter = CP.attribute("count", CP.primitive("Integer"));
  Object.assign(counter, {
    static: true,
    getter: true,
    initialValue: { specified: true, value: 0 },
  });
  const title = CP.attribute("title");
  Object.assign(title, {
    constructorParam: true,
    readOnly: true,
    nullable: true,
    initialValue: { specified: true, value: null },
    getter: true,
  });
  c.attributes = [counter, title];
  d.methods = ["String", "Integer"].map((n) =>
    CP.method("find", CP.primitive("Boolean"), [
      CP.parameter("key", CP.primitive(n)),
    ]),
  );
  return p;
};
