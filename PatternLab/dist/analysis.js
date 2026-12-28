/* 数値計算。DOM や教材データには依存しない。 */
(function (root) {
  "use strict";

  function random(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function summarize(values) {
    const n = values.length;
    if (!n) return { mean: NaN, sd: NaN, min: NaN, max: NaN };
    const mean = values.reduce((sum, value) => sum + value / n, 0);
    const sd = values.every(value => value === values[0]) ? 0 :
      Math.hypot(...values.map(value => (value - mean) / Math.sqrt(n - 1)));
    return { mean, sd, min: Math.min(...values), max: Math.max(...values) };
  }

  function prepare(rows, columns, standardize = true) {
    const rowIndices = rows.flatMap((row, i) =>
      columns.every(j => Number.isFinite(row[j])) ? [i] : []);
    const stats = columns.map(j => summarize(rowIndices.map(i => rows[i][j])));
    const active = columns.filter((_, j) => stats[j].sd > 0 && Number.isFinite(stats[j].sd));
    const excluded = columns.filter(j => !active.includes(j));
    const activeStats = active.map(j => stats[columns.indexOf(j)]);
    const raw = rowIndices.map(i => active.map(j => rows[i][j]));
    const z = raw.map(row => row.map((v, j) => (v - activeStats[j].mean) / activeStats[j].sd));
    return { matrix: standardize ? z : raw, raw, z, stats: activeStats, active, excluded, rowIndices };
  }

  function distribution(values) {
    const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
    const n = sorted.length;
    function quantile(p) {
      if (!n) return NaN;
      const pos = (n - 1) * p, index = Math.floor(pos);
      return sorted[index] + (sorted[Math.ceil(pos)] - sorted[index]) * (pos - index);
    }
    const q1 = quantile(.25), q3 = quantile(.75), iqr = q3 - q1;
    const lower = q1 - 1.5 * iqr, upper = q3 + 1.5 * iqr;
    const inside = sorted.filter(x => x >= lower && x <= upper);
    const outliers = [], missing = [];
    values.forEach((x,i) => {
      if (!Number.isFinite(x)) missing.push(i);
      else if (x < lower || x > upper) outliers.push(i);
    });
    return { ...summarize(sorted), n, q1, q3, iqr, median: quantile(.5), lower, upper,
      low: inside[0], high: inside.at(-1), outliers, missing };
  }

  function ranks(values) {
    const order = values.map((_,i) => i).sort((a,b) => values[a] - values[b]);
    const output = [];
    for (let i = 0; i < order.length;) {
      let end = i + 1;
      while (end < order.length && values[order[i]] === values[order[end]]) end++;
      const rank = (i + 1 + end) / 2;
      while (i < end) output[order[i++]] = rank;
    }
    return output;
  }

  function correlation(rows, a, b, rank = false) {
    const x = [], y = [];
    for (const row of rows) {
      if (Number.isFinite(row[a]) && Number.isFinite(row[b])) {
        x.push(row[a]); y.push(row[b]);
      }
    }
    const n = x.length;
    const u = rank ? ranks(x) : x, v = rank ? ranks(y) : y;
    const sx = summarize(u), sy = summarize(v);
    if (!sx.sd || !sy.sd) return { n, r: null };
    let sum = 0;
    for (let i=0; i<n; i++) sum += ((u[i]-sx.mean)/sx.sd) * ((v[i]-sy.mean)/sy.sd);
    return { n, r: Math.max(-1, Math.min(1, sum / (n-1))) };
  }

  function distanceParts(a, b, metric = "euclidean") {
    const parts = a.map((x,i) => metric === "manhattan" ? Math.abs(x-b[i]) : (x-b[i]) ** 2);
    const total = parts.reduce((s,v) => s+v, 0);
    return { distance: metric === "manhattan" ? total : Math.sqrt(total),
      shares: parts.map(v => total ? v/total : 0) };
  }

  function distance(a, b) {
    return a.reduce((sum, value, j) => sum + (value - b[j]) ** 2, 0);
  }

  function kmeans(matrix, k, seed = 42, restarts = 12, options = {}) {
    const { init = "plus", initial = [], trace = false } = options;
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error("乱数シードは0～4294967295の整数を指定してください。");
    if (!Number.isInteger(restarts) || restarts < 1 || !Number.isInteger(k)) throw new Error("試行回数と K を確認してください。");
    if (init === "manual") {
      if (initial.length !== k || initial.some(i => !Number.isInteger(i) || !matrix[i]) ||
          new Set(initial.map(i => matrix[i].join(","))).size !== k) {
        throw new Error("初期中心には選択変数の値が互いに異なるデータを指定してください。");
      }
      restarts = 1;
    }
    const unique = new Set(matrix.map(row => row.join(",")));
    if (k < 2 || unique.size < k) throw new Error("K より少ない異なる点しかありません。K を小さくしてください（異なる点は " + unique.size + " 件）。");
    const rand = random(seed);
    let best;
    for (let run = 0; run < restarts; run++) {
      let centers = init === "manual" ? initial.map(i => matrix[i]) : [matrix[Math.floor(rand() * matrix.length)]];
      const frames = [];
      while (centers.length < k) {
        if (init === "random") {
          const candidates = matrix.filter(row => centers.every(c => row.some((v,j) => v !== c[j])));
          centers.push(candidates[Math.floor(rand()*candidates.length)]);
          continue;
        }
        const weights = matrix.map(row => Math.min(...centers.map(center => distance(row, center))));
        let threshold = rand() * weights.reduce((a, b) => a + b, 0);
        const choice = weights.findIndex(weight => (threshold -= weight) < 0);
        const lastWeighted = weights.findLastIndex(weight => weight > 0);
        // 二乗距離が丸めで0になっても、未選択の値から初期中心を補う。
        const next = choice >= 0 ? choice : lastWeighted;
        centers.push(next >= 0 ? matrix[next] :
          matrix.find(row => centers.every(center => row.some((value, j) => value !== center[j]))));
      }
      const start = centers.map(center => matrix.indexOf(center));
      let previous = [];
      let converged = false;
      const loss = (labels, at) => matrix.reduce((s,row,i) => s + distance(row,at[labels[i]]),0);
      if (trace) frames.push({ phase:"init", iteration:0, centers, labels:[], inertia:null });
      let labels;
      for (let iteration = 0; iteration < 150; iteration++) {
        const sums = Array.from({ length: k }, () => centers[0].map(() => 0));
        const counts = Array(k).fill(0);
        const errors = [];
        labels = matrix.map((row, i) => {
          const distances = centers.map(center => distance(row, center));
          const closest = distances.indexOf(Math.min(...distances));
          const label = distances[previous[i]] === distances[closest] ? previous[i] : closest;
          counts[label]++;
          row.forEach((value, j) => { sums[label][j] += value; });
          errors.push(distances[label]);
          return label;
        });
        for (let label = 0; label < k; label++) {
          if (counts[label]) continue;
          // 空のクラスタには、複数点を持つクラスタから中心に最も遠い点を移す。
          let farthest = -1;
          errors.forEach((error, i) => {
            if (counts[labels[i]] > 1 && (farthest < 0 || error > errors[farthest])) farthest = i;
          });
          const old = labels[farthest];
          counts[old]--;
          counts[label]++;
          matrix[farthest].forEach((value, j) => {
            sums[old][j] -= value;
            sums[label][j] += value;
          });
          labels[farthest] = label;
        }
        const changed = labels.reduce((n,v,i) => n + Number(v !== previous[i]), 0);
        const next = sums.map((row, i) => row.map(value => value / counts[i]));
        if (trace) {
          const state = { iteration:iteration+1, labels, counts, changed, centers, inertia:loss(labels,centers) };
          frames.push({ ...state, phase:changed ? "assign" : "done" });
          if (changed) {
            frames.push({ ...state, phase:"mean", next });
            frames.push({ ...state, phase:"move", from:centers, centers:next, inertia:loss(labels,next) });
          }
        }
        centers = next;
        if (!changed) { converged = true; break; }
        previous = labels;
      }
      const inertia = matrix.reduce((sum, row, i) => sum + distance(row, centers[labels[i]]), 0);
      if (!best || inertia < best.inertia) {
        best = { labels, centers, inertia };
        if (trace) {
          if (!converged) frames.push({ ...frames.at(-1), phase:"limit" });
          Object.assign(best, { frames, start, run:run+1, converged });
        }
      }
    }
    return best;
  }

  function pca(matrix) {
    const n = matrix.length;
    const p = matrix[0]?.length ?? 0;
    if (n < 2 || p < 2) throw new Error("PCA には有効な行と変数がそれぞれ2つ以上必要です。");
    const means = matrix[0].map((_, j) => matrix.reduce((sum, row) => sum + row[j] / n, 0));
    const centered = matrix.map(row => row.map((value, j) => value - means[j]));
    const cov = centered[0].map((_, i) => centered[0].map((_, j) =>
      centered.reduce((sum, x) => sum + x[i] * x[j], 0) / (n - 1)));
    const {eigen,vectors}=symmetricEigen(cov);
    return finishPca(matrix,centered,means,eigen,vectors);
  }

  function symmetricEigen(cov) {
    const p=cov.length;
    const vectors=Array.from({length:p},(_,i)=>cov.map((_,j)=>Number(i===j)));
    // 対称共分散行列を巡回 Jacobi 法で対角化する。
    const tolerance = Math.max(...cov.map((row, i) => Math.abs(row[i]))) * 1e-12;
    for (let sweep = 0; sweep < 80; sweep++) {
      let rotated = false;
      for (let i = 0; i < p - 1; i++) {
        for (let j = i + 1; j < p; j++) {
          const cross = cov[i][j];
          if (Math.abs(cross) <= tolerance) continue;
          const a = cov[i][i], b = cov[j][j];
          const angle = Math.atan2(2 * cross, b - a) / 2;
          const c = Math.cos(angle), s = Math.sin(angle);
          for (let t = 0; t < p; t++) {
            if (t !== i && t !== j) {
              const left = cov[t][i], right = cov[t][j];
              cov[t][i] = cov[i][t] = c * left - s * right;
              cov[t][j] = cov[j][t] = s * left + c * right;
            }
            const left = vectors[t][i], right = vectors[t][j];
            vectors[t][i] = c * left - s * right;
            vectors[t][j] = s * left + c * right;
          }
          cov[i][i] = c * c * a - 2 * c * s * cross + s * s * b;
          cov[j][j] = s * s * a + 2 * c * s * cross + c * c * b;
          cov[i][j] = cov[j][i] = 0;
          rotated = true;
        }
      }
      if (!rotated) break;
    }
    const eigen = cov.map((row, i) => ({ value: row[i] > tolerance ? row[i] : 0, i }))
      .sort((a, b) => b.value - a.value);
    return {eigen,vectors};
  }

  function finishPca(matrix,centered,means,eigen,vectors) {
    const total = eigen.reduce((sum, item) => sum + item.value, 0);
    if (!(total > 0)) throw new Error("分散がないため PCA を計算できません。");
    const deviations = matrix[0].map((_,j)=>summarize(matrix.map(row=>row[j])).sd);
    let cumulative=0;
    const components = eigen.map(({ value, i }, index) => {
      const raw = vectors.map(row => row[i]);
      const pivot = raw.reduce((best, item) => Math.abs(item) > Math.abs(best) + 1e-12 ? item : best, 0);
      const coefficients = raw.map(item => pivot < 0 ? -item : item);
      const loadings = coefficients.map((coefficient, j) => value && deviations[j] ? coefficient * Math.sqrt(value) / deviations[j] : null);
      cumulative += value/total;
      return { number:index+1, cumulative, eigenvalue: value, ratio: value / total, coefficients, loadings };
    });
    const scores = centered.map(row => components.map(({ coefficients }) =>
      row.reduce((sum, value, j) => sum + value * coefficients[j], 0)));
    return { components, scores, means };
  }

  function alignLabels(reference, candidate, k) {
    const counts = Array.from({ length: k }, () => Array(k).fill(0));
    candidate.forEach((label, i) => { counts[label][reference[i]]++; });
    let best = { score: -1, mapping: [] };
    function search(mapping, available, score) {
      if (!available.length) {
        if (score > best.score) best = { mapping, score };
        return;
      }
      available.forEach(label => search([...mapping, label],
        available.filter(other => other !== label), score + counts[mapping.length][label]));
    }
    search([], Array.from({ length: k }, (_, i) => i), 0);
    return { labels: candidate.map(label => best.mapping[label]), changed: reference.length - best.score };
  }

  // 相互に最も近い組を結合する nearest-neighbor chain 法。高さ順に並べて切断する。
  function hierarchy(rows, method="ward") {
    const n=rows.length;
    if(n<2) throw new Error("階層的クラスタリングには2件以上必要です。");
    const nodes=rows.map((_,id)=>({id,size:1,height:0}));
    const d=rows.map(()=>new Float64Array(n));
    for(let i=0;i<n;i++) for(let j=0;j<i;j++) {
      const v=Math.sqrt(distance(rows[i],rows[j]));
      if(!Number.isFinite(v)) throw new Error("距離を計算できません。尺度を確認してください。");
      d[i][j]=d[j][i]=v;
    }
    const chain=[], merges=[];
    while(merges.length<n-1) {
      if(!chain.length) chain.push(nodes.findIndex(Boolean));
      const a=chain.at(-1);
      let b=chain.at(-2);
      for(let j=0;j<n;j++) {
        if(nodes[j] && j!==a && (b===undefined || d[a][j]<d[a][b])) b=j;
      }
      if(b!==chain.at(-2)) { chain.push(b); continue; }
      chain.length-=2;
      const left=nodes[b], right=nodes[a], height=d[a][b];
      const p=left.size, q=right.size;
      for(let j=0;j<n;j++) {
        if(!nodes[j] || j===a || j===b) continue;
        const r=nodes[j].size, x=d[b][j], y=d[a][j];
        let v;
        switch(method) {
          case "single": v=Math.min(x,y); break;
          case "complete": v=Math.max(x,y); break;
          case "average": v=(p*x+q*y)/(p+q); break;
          case "ward": v=Math.sqrt(Math.max(0,((p+r)*x*x+(q+r)*y*y-r*height*height)/(p+q+r))); break;
          default: throw new Error("結合法を確認してください。");
        }
        if(!Number.isFinite(v)) throw new Error("結合距離が大きすぎます。標準化をお試しください。");
        d[b][j]=d[j][b]=v;
      }
      nodes[b]={left,right,size:p+q,height:Math.max(height,left.height,right.height)};
      nodes[a]=null;
      merges.push(nodes[b]);
    }
    merges.sort((a,b)=>a.height-b.height);
    merges.forEach((m,i)=>m.id=n+i);
    return merges;
  }

  function cutTree(rows, merges, k) {
    const n=rows.length;
    if(!Number.isInteger(k)||k<1||k>n) throw new Error("有効件数以下のクラスタ数を選んでください。");
    const order=[], labels=[], roots=[], stack=[merges.at(-1)];
    while(stack.length) {
      const node=stack.pop();
      if(node.id<2*n-k) {
        roots.push(node);
        const pending=[node];
        while(pending.length) {
          const item=pending.pop();
          if(item.left) pending.push(item.right,item.left);
          else {
            labels[item.id]=roots.length-1;
            order.push(item.id);
          }
        }
      } else stack.push(node.right,node.left);
    }
    const centers=roots.map(()=>rows[0].map(()=>0));
    rows.forEach((row,i)=>row.forEach((v,j)=>centers[labels[i]][j]+=v/roots[labels[i]].size));
    return {labels,centers,order,roots,merges};
  }

  const api = { symmetricEigen, hierarchy, cutTree, distribution, correlation, distanceParts, random, summarize, prepare, kmeans, pca, alignLabels };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LabMath = api;
})(globalThis);
