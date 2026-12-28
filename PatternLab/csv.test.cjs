const assert = require("node:assert/strict");
const { test } = require("node:test");
const csv = require("./dist/csv.js");
const { prepare, kmeans, pca } = require("./dist/analysis.js");

test("UTF-8 の BOM、引用符、カンマ、セル内改行を読み取り、列の型を判定する", () => {
  const data = csv.read(Buffer.from('\uFEFF名前,X,Y,一定,混在,空\r\n"山田,\r\n""A""",1.25,2,10,5,\r\n佐藤,NA,3,10,不明, NULL\r\n林,-2e0,4,10,6,NaN'));
  assert.equal(data.original[0][0], '山田,\r\n"A"');
  assert.equal(data.original[1][5], " NULL");
  assert.deepEqual(data.columns.map(column => column.numeric), [false, true, true, true, false, false]);
  assert.deepEqual(data.columns.map(column => column.selectable), [false, true, true, false, false, false]);
  assert.equal(data.rows[0][1], 1.25);
  assert.ok(Number.isNaN(data.rows[1][1]));
  assert.equal(data.rows[2][1], -2);
  assert.match(data.columns[1].note, /欠損 1 件/);
});

test("不正な UTF-8、列数、列名、引用符を検出する", () => {
  assert.throws(() => csv.read(Uint8Array.of(0xff)), /UTF-8/);
  assert.throws(() => csv.read(Buffer.from("a,b\n1")), /列数/);
  assert.throws(() => csv.read(Buffer.from("a, a\n1,2")), /列名/);
  assert.throws(() => csv.read(Buffer.from("a,b\n1,\"2")), /閉じていない引用符/);
  assert.throws(() => csv.read(Buffer.from("a,b\n1,\"2\"3")), /引用符の位置/);
});

test("分析結果を元の行に結合し、除外行と未計算の結果は空欄にする", () => {
  const data = csv.read(Buffer.from('PC1,Y,ラベル\n-2,0,青\n,2,"=1+1"\n0,2,緑\n2,1,"赤,白"'));
  const { matrix, rowIndices } = prepare(data.rows, [0, 1]);
  const { labels } = kmeans(matrix, 2);
  const { scores } = pca(matrix);
  const id = i => "CSV-" + (i + 1);
  const output = csv.result(data.headers, data.original, rowIndices, labels, scores, id);
  assert.equal(output.charCodeAt(0), 0xfeff);
  const exported = csv.read(Buffer.from(output));
  assert.deepEqual(exported.headers, ["データID", "PC1", "Y", "ラベル", "クラスタ番号", "PC1_2", "PC2"]);
  assert.deepEqual(exported.original[1], ["CSV-2", "", "2", "'=1+1", "", "", ""]);
  assert.deepEqual(exported.original[0], ["CSV-1", "-2", "0", "青", ...[labels[0] + 1, ...scores[0]].map(String)]);
  assert.deepEqual(exported.original[3], ["CSV-4", "2", "1", "赤,白", ...[labels[2] + 1, ...scores[2]].map(String)]);
  const pcaOnly = csv.read(Buffer.from(csv.result(data.headers, data.original, rowIndices, null, scores, id)));
  assert.deepEqual(pcaOnly.original[0].slice(-3), ["", ...scores[0].map(String)]);
});
