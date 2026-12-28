const { fixture, build } = require("./code-fixtures.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "class-playground-"));
console.log(root);
const p = fixture();
for (const lang of ["python", "php", "java"]) {
  try {
    const cwd = path.join(root, lang);
    fs.mkdirSync(cwd);
    const write = (name, text) =>
      fs.writeFileSync(path.join(cwd, name), text, "utf8");
    const run = (cmd, ...args) =>
      execFileSync(process.env[cmd.toUpperCase()] || cmd, args, {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    const files = build(p, lang);
    for (const f of files) {
      assert.deepEqual(f.errors, []);
      write(f.filename, f.code);
    }
    if (lang === "python") {
      console.log(run("python", "--version"));
      run("python", "-m", "compileall", "-q", ".");
      write(
        "check.py",
        files
          .map((f) => "from " + f.filename.slice(0, -3) + " import " + f.name)
          .join("\n") +
          "\n" +
          'b = Book(1, "Test", 10.0, "X")\n' +
          'assert b.get_product_id() == 1 and b.get_price() == 10 and b.get_stock() == 0 and b.get_isbn() == "X"\n' +
          "b.set_price(12.5)\nassert b.get_price() == 12.5\n" +
          "x = Box()\nx.get_items().append(3)\nassert not Box().get_items()\n" +
          "assert x.get_note() == " +
          JSON.stringify(p.classes.at(-1).attributes[4].initialValue.value) +
          "\n" +
          "Box.set_count(7)\nassert Box.get_count() == 7\n" +
          "Rectangle(2.0,3.0)\nCircle(1.0)\nOrder()\nCustomer()\nOrderItem()\n" +
          "try:\n    b.calculate_tax()\nexcept NotImplementedError:\n    pass\nelse:\n    raise AssertionError()\n",
      );
      run("python", "check.py");
    } else if (lang === "php") {
      console.log(run("php", "-n", "-v").split("\n")[0]);
      for (const f of files) run("php", "-n", "-l", f.filename);
      write(
        "check.php",
        "<?php\n" +
          files.map((f) => "require_once '" + f.filename + "';").join("\n") +
          '\n$b=new Book(1,"Test",10.0,"X");\n' +
          'if($b->getProductId()!==1 || $b->getPrice()!==10.0 || $b->getStock()!==0 || $b->getIsbn()!=="X")exit(1);\n' +
          "$b->setPrice(12.5); if($b->getPrice()!==12.5)exit(2);\n" +
          "Box::setCount(7); if(Box::getCount()!==7 || (new Box())->getItems()!==[])exit(3);\n" +
          'if((new Box())->getNote()!==base64_decode("' +
          Buffer.from(
            p.classes.at(-1).attributes[4].initialValue.value,
          ).toString("base64") +
          '"))exit(4);\n' +
          "new Rectangle(2.0,3.0); new Circle(1.0); new Order(); new Customer(); new OrderItem();\n" +
          "try{$b->calculateTax();exit(5);}catch(LogicException $e){}\n",
      );
      run("php", "-n", "check.php");
    } else {
      console.log(run("javac", "-version"));
      write(
        "Check.java",
        "public class Check { public static void main(String[] args) {\n" +
          'Book b=new Book(1,"Test",10.0,"X");\n' +
          'assert b.getProductId()==1 && b.getPrice()==10 && b.getStock()==0 && b.getIsbn().equals("X");\n' +
          "b.setPrice(12.5); assert b.getPrice()==12.5;\n" +
          "Box.setCount(7); assert Box.getCount()==7; Box x=new Box(new java.util.ArrayList<>());\n" +
          "assert x.getNote().equals(" +
          JSON.stringify(p.classes.at(-1).attributes[4].initialValue.value) +
          ");\n" +
          "new Rectangle(2.0,3.0); new Circle(1.0); new Order(); new Customer(); new OrderItem();\n" +
          "try{b.calculateTax();throw new AssertionError();}catch(UnsupportedOperationException e){}\n}}",
      );
      run(
        "javac",
        "--release",
        "17",
        "-encoding",
        "UTF-8",
        ...files.map((f) => f.filename),
        "Check.java",
      );
      run("java", "-ea", "Check");
    }
    console.log(lang, files.length, "files OK");
  } catch (e) {
    console.error(lang, e.message, e.stderr || "");
    process.exitCode = 1;
  }
}
