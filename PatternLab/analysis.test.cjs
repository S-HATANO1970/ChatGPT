const assert = require("node:assert/strict");
const { test } = require("node:test");
const { prepare, kmeans, pca, alignLabels, summarize } = require("./dist/analysis.js");
const datasets = require("./dist/data.js");

function near(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test("標準化、定数列の除外、欠損行の対応", () => {
  const result = prepare([[1, 0.1], [2, 0.1], [3, 0.1], [NaN, 0.1]], [0, 1]);
  assert.deepEqual(result.rowIndices, [0, 1, 2]);
  assert.deepEqual(result.active, [0]);
  assert.deepEqual(result.excluded, [1]);
  assert.deepEqual(result.matrix, [[-1], [0], [1]]);
});

test("K-means は分離した3群の中心と所属を復元する", () => {
  const matrix = [[-12, -1], [-10, 1], [-8, 0], [0, 18], [0, 22], [0, 20], [8, 0], [10, -1], [12, 1]];
  const result = kmeans(matrix, 3);
  assert.deepEqual(result, kmeans(matrix, 3));
  assert.equal(alignLabels([0,0,0,1,1,1,2,2,2], result.labels, 3).changed, 0);
  assert.deepEqual(result.centers.toSorted((a, b) => a[0] - b[0]), [[-10, 0], [0, 20], [10, 0]]);
  near(result.inertia, 28);
  assert.throws(() => kmeans([[1], [1], [2]], 3));
  const repeated = kmeans([[1], [1], [2], [2], [3], [3]], 3);
  assert.equal(new Set(repeated.labels).size, 3);
  near(repeated.inertia, 0);
});

test("PCA の既知の相関構造を係数・負荷量・得点・寄与率で検証する", () => {
  const { matrix } = prepare([[-1,-1,-1],[-1,-1,1],[1,1,-1],[1,1,1]], [0,1,2]);
  const { components: [a, b], scores } = pca(matrix);
  near(a.eigenvalue, 2);
  near(b.eigenvalue, 1);
  near(a.ratio, 2 / 3);
  near(b.ratio, 1 / 3);
  near(a.coefficients[0], 1 / Math.sqrt(2));
  near(a.coefficients[1], 1 / Math.sqrt(2));
  near(b.coefficients[2], 1);
  near(a.loadings[0], 1);
  near(a.loadings[2], 0);
  near(scores[0][0], -Math.sqrt(1.5));
  near(scores[0][1], -Math.sqrt(.75));
  const rankOne = pca(prepare([[1,3],[2,6],[3,9]], [0,1]).matrix);
  near(rankOne.components[0].ratio, 1);
  assert.deepEqual(rankOne.components[1].loadings, [null, null]);
  assert.throws(() => pca([[1], [2]]));
});

test("クラスタ番号の置き換えと実際の所属変更を区別する", () => {
  const ref = [0,0,1,1,2,2,2];
  assert.deepEqual(alignLabels(ref, [2,2,0,0,1,1,1], 3), { labels: ref, changed: 0 });
  assert.equal(alignLabels(ref, [2,2,0,0,0,1,1], 3).changed, 1);
});

test("4教材で K=2～6、PCA 固有方程式と得点の分散を確認する", () => {
  for (const dataset of datasets) {
    assert.ok(dataset.rows.length >= 100 && dataset.rows.length <= 200);
    const { matrix } = prepare(dataset.rows, dataset.features.map((_, i) => i));
    for (let k = 2; k <= 6; k++) {
      const result = kmeans(matrix, k);
      assert.equal(new Set(result.labels).size, k);
      assert.equal(result.labels.length, matrix.length);
      for (let c = 0; c < k; c++) {
        const members = matrix.filter((_, i) => result.labels[i] === c);
        result.centers[c].forEach((value, j) => near(value, summarize(members.map(row => row[j])).mean));
      }
    }
    const { components, scores } = pca(matrix);
    for (const [i, component] of components.entries()) {
      near(summarize(scores.map(row => row[i])).sd ** 2, component.eigenvalue);
      near(component.ratio, component.eigenvalue / matrix[0].length);
      component.coefficients.forEach((coefficient, j) => {
        const cov = matrix.reduce((sum, row, n) => sum + row[j] * scores[n][i], 0) / (matrix.length - 1);
        near(cov, coefficient * component.eigenvalue);
      });
    }
    assert.ok(components[0].ratio >= components[1].ratio);
    assert.ok(components[0].ratio + components[1].ratio <= 1 + 1e-12);
  }
});
const { distribution, correlation, distanceParts } = require("./dist/analysis.js");

test("四分位数と外れ値境界、欠損位置を確認", () => {
  const s = distribution([-3, 0, NaN, 1, 2, 5]);
  assert.deepEqual([s.q1, s.median, s.q3, s.low, s.high], [0,1,2,-3,5]);
  assert.deepEqual(s.missing, [2]);
  assert.deepEqual(s.outliers, []);
  assert.deepEqual(distribution([1,1,1,1,10]).outliers, [4]);
  near(distribution([1,2,3,4]).q1, 1.75);
  assert.equal(distribution([NaN]).n, 0);
});

test("相関はペア単位で欠損を除き、同順位には平均順位を使う", () => {
  const rows = [[1,8],[2,5],[2,3],[5,3],[8,1],[4,NaN],[NaN,2]];
  assert.equal(correlation(rows,0,1).n, 5);
  near(correlation(rows,0,1).r, -0.8199586488881027);
  near(correlation(rows,0,1,true).r, -0.9210526315789475);
  assert.equal(correlation([[1,1],[1,2]],0,1).r, null);
  assert.equal(correlation([[1,1]],0,1).r, null);
});

test("距離と寄与率を手計算と照合", () => {
  const e = distanceParts([1,1], [4,5]);
  near(e.distance, 5);
  near(e.shares[0], 9/25);
  near(e.shares[1], 16/25);
  const m = distanceParts([1,1],[4,5],"manhattan");
  near(m.distance, 7);
  near(m.shares[0], 3/7);
  assert.deepEqual(distanceParts([2,3],[2,3]), {distance:0, shares:[0,0]});
});

test("標準化の有無で採用行は変わらず、PCAの寄与率は尺度に応じて変化する", () => {
  const rows = [[-1,-10,1],[-1,10,1],[1,-10,1],[1,10,1],[NaN,100,1]];
  const scaled = prepare(rows,[0,1,2]);
  const raw = prepare(rows,[0,1,2],false);
  assert.deepEqual(raw.rowIndices, scaled.rowIndices);
  assert.deepEqual(raw.excluded,[2]);
  assert.deepEqual(raw.matrix, [[-1,-10],[-1,10],[1,-10],[1,10]]);
  assert.deepEqual(raw.z,scaled.matrix);
  near(pca(raw.matrix).components[0].ratio,100/101);
  near(pca(scaled.matrix).components[0].ratio,0.5);
});

test("k-means trace follows assignment, mean and movement to the same final solution",()=>{
  const rows=[[0],[1],[4],[9],[10]];
  for(const init of ["plus","random","manual"]) {
    const options={init,initial:[0,1]};
    const result=kmeans(rows,2,42,12,{...options,trace:true});
    const plain=kmeans(rows,2,42,12,options);
    const {frames}=result;
    assert.deepEqual(frames.slice(0,4).map(f=>f.phase),["init","assign","mean","move"]);
    assert.equal(frames.at(-1).phase,"done");
    assert.deepEqual(frames.at(-1).labels,plain.labels);
    assert.deepEqual(frames.at(-1).centers,plain.centers);
    near(frames.at(-1).inertia,plain.inertia);
    for(let i=2;i<frames.length;i++) assert.ok(frames[i].inertia<=frames[i-1].inertia+1e-9);
    if(init==="manual"){
      assert.deepEqual(frames[2].next,[[0],[6]]);
      assert.deepEqual(frames[3].centers,frames[2].next);
      assert.deepEqual(frames[0].centers,[[0],[1]]);
    }
  }
  assert.throws(()=>kmeans(rows,2,42,1,{init:"manual",initial:[0,0]}),/初期中心/);
});

test("階層法の結合高さと切断、同距離の処理",()=>{
  const {hierarchy,cutTree}=require("./dist/analysis.js");
  for(const [method,last] of Object.entries({single:3.5,complete:8.5,average:5.75,ward:Math.sqrt(66.125)})){
    const rows=[[0],[2],[5],[8.5]];
    // 群平均法で第2結合の候補が同距離にならない例。
    const tree=hierarchy(rows,method);
    near(tree[0].height,2);
    near(tree[2].height,last);
    for(let k=1;k<=4;k++){
      const fit=cutTree(rows,tree,k);
      assert.equal(new Set(fit.labels).size,k);
      assert.deepEqual([...fit.order].sort(),[0,1,2,3]);
    }
    const ties=[[1],[1],[1],[1]];
    assert.equal(new Set(cutTree(ties,hierarchy(ties,method),3).labels).size,3);
  }
});

test("全主成分の累積寄与率と得点からの復元、CSVの列数",()=>{
  const csv=require("./dist/csv.js");
  const rows=[[3,9,2],[0,3,7],[3,1,6],[9,4,1],[null,7,8]];
  for(const scale of [true,false]){
    const {matrix,rowIndices}=prepare(rows,[0,1,2],scale);
    const {components,scores,means}=pca(matrix);
    assert.equal(components.length,3);
    near(components.at(-1).cumulative,1);
    matrix.forEach((row,i)=>row.forEach((v,j)=>{
      near(means[j]+components.reduce((s,c,t)=>s+scores[i][t]*c.coefficients[j],0),v);
      near(components.reduce((s,c)=>s+c.loadings[j]**2,0),1);
    }));
    const output=csv.result(["a","b","c"],rows,rowIndices,null,scores,String);
    const parsed=csv.read(Buffer.from(output));
    assert.deepEqual(parsed.headers.slice(-3),["PC1","PC2","PC3"]);
    assert.deepEqual(parsed.original.at(-1).slice(-3),["","",""]);
  }
});

const factors=require("./dist/factors.js");
test("商品評価の主因子法、直交回転と回帰得点",()=>{
  const z=prepare(datasets.find(d=>d.id==="D").rows,[0,1,2,3,4,5]).z;
  const fit=factors.fit(z,2);
  const plain=factors.fit(z,2,false);
  assert.ok(fit.converged && fit.rms<.01 && fit.scores.length===z.length);
  assert.deepEqual(plain.loadings,fit.raw);
  assert.ok(fit.loadings[1][0]>.9 && fit.loadings[0][1]>.85);
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  fit.loadings.forEach((row,i)=>{
    near(dot(row,row),fit.h[i]);
    fit.loadings.forEach((other,j)=>near(dot(row,other),dot(fit.raw[i],fit.raw[j])));
    row.forEach((v,j)=>near(z.reduce((s,x,t)=>s+x[i]*fit.scores[t][j],0)/(z.length-1),v));
  });
});
test("因子分析の項目不足、特異行列、不適解",()=>{
  assert.throws(()=>factors.fit([[1,2]],1),/3つ/);
  const z=prepare([[1,1,2],[2,2,5],[4,4,1],[5,5,4]],[0,1,2]).z;
  assert.throws(()=>factors.fit(z,1),/特異/);
  const a=prepare(datasets.find(d=>d.id==="A").rows,[0,1,2,3,4,5]).z;
  assert.equal(factors.fit(a,2).scores,null);
  assert.equal(factors.fit(a,3).converged,false);
});

test("Promaxの因子間相関、再現相関と回帰得点",()=>{
  const z=prepare(datasets.find(d=>d.id==="D").rows,[0,1,2,3,4,5]).z;
  const f=factors.fit(z,2,"promax");
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  assert.ok(Math.abs(f.phi[0][1])>1e-5);
  f.phi.forEach((row,i)=>near(row[i],1));
  f.structure.forEach((row,i)=>{
    f.loadings.forEach((other,j)=>near(dot(row,other),dot(f.raw[i],f.raw[j])));
    row.forEach((v,j)=>near(z.reduce((s,x,t)=>s+x[i]*f.scores[t][j],0)/(z.length-1),v));
  });
  assert.equal(factors.fit(z,1,"promax").phi,null);
});
