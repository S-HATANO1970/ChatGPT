const state = {
  headers: [],
  rows: [],
  filters: [],
  groupBy: '',
  metric: '',
  aggregation: 'sum',
  chart: 'bar',

  seriesBy: '',
  bins: 10,
};

const $ = (id) => document.getElementById(id);

const colors = [
  '#127873',
  '#f3a449',
  '#4e8ac7',
  '#dd6f71',
  '#8b70b5',
  '#61a5a1',
  '#d98c7a',
  '#6e9ecb',
  '#a8b74d',
  '#bd7993',
];

function parseCSV(text) {
  const rows = [];
  let row = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i],
      next = text[i + 1];
    if (c === '"' && quoted && next === '"') {
      cell += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

function escapeHtml(v) {
  return String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c]
  );
}

function numeric(h) {
  const a = state.rows.map((r) => r[h]).filter((v) => v !== '' && v != null);
  return (
    a.length > 0 &&
    a.every((v) => Number.isFinite(Number(String(v).replace(/,/g, ''))))
  );
}

function hasValue(value) {
  return value != null && String(value).trim() !== '';
}

function options(headers, selected) {
  return headers
    .map(
      (h) =>
        `<option value="${escapeHtml(h)}" ${
          h === selected ? 'selected' : ''
        }>${escapeHtml(h)}</option>`
    )
    .join('');
}

function typedOptions(headers, selected) {
  const quantitative = headers.filter(numeric);
  return `<option value="" selected>なし</option>${quantitative.length
    ? `<optgroup label="量的変数">${options(quantitative, selected)}</optgroup>`
    : '<option disabled>数値項目がありません</option>'}`;
}

function classificationOptions(selected = '', allowQuantitative = false) {
  const qualitative = state.headers.filter((h) => !numeric(h));
  const quantitative = allowQuantitative ? state.headers.filter(numeric) : [];
  return `<option value="">なし</option>${quantitative.length ? `<optgroup label="量的変数">${options(quantitative, selected)}</optgroup>` : ''}${qualitative.length ? `<optgroup label="質的変数">${options(qualitative, selected)}</optgroup>` : ''}`;
}

function updateGroupBySelectColor() {
  const selected = $('groupBy').value;
  const quantitative = Boolean(selected) && numeric(selected);
  $('groupBy').classList.toggle('selected-quantitative', quantitative);
  $('groupBy').classList.toggle('selected-qualitative', Boolean(selected) && !quantitative);
}

function populateControls() {
  $('metricTypeBadges').hidden = false;
  $('groupByTypeBadges').hidden = false;
  $('seriesByTypeBadges').hidden = false;
  const nums = state.headers.filter(numeric);
  $('metric').innerHTML = typedOptions(state.headers, '');
  $('metric').disabled = false;


  $('groupBy').innerHTML = classificationOptions('', true);
  $('groupBy').disabled = false;
  updateGroupBySelectColor();
  $('seriesBy').innerHTML = classificationOptions('', true);
  $('seriesBy').disabled = false;
  state.groupBy = '';
  state.seriesBy = '';
  state.metric = nums[0] || '';
  state.chart = 'bar';
  state.aggregation = state.metric ? 'sum' : 'count';
  $('metric').value = state.metric;
  for (const id of ['direction','layout','unit','order','period','dashMode']) $(id).selectedIndex = 0;
  $('aggregation').disabled = false;
  $('addFilter').disabled = false;
  $('clearFilters').disabled = false;
}

function dateKey(raw) {
  const match = String(raw).trim().match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[T ].*)?$/);
  if (match) {
    const key = match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0');
    const date = new Date(key);
    return Number.isFinite(+date) && date.toISOString().startsWith(key) ? key : '';
  }
  const us = String(raw).trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (us) return dateKey(us[3]+'-'+us[1]+'-'+us[2]);
  return '';
}

function groupLabel(row, key) {
  const raw = row[key];
  if (!hasValue(raw)) return '(空白)';
  if ($('period').parentElement.hidden) return raw;
  return dateKey(raw).slice(0,{year:4,month:7,day:10}[$('period').value]);
}

function filteredRows() {
  return state.rows.filter(row => state.filters.every(f => {
    const raw = row[f.column];
    if (f.mode === 'list') return !f.values.size || f.values.has(raw);
    if (!f.low && !f.high) return true;
    const date = f.mode === 'date';
    const value = date ? dateKey(raw) : numericValue(raw);
    return hasValue(value) && (!f.low || value >= (date ? f.low : Number(f.low))) &&
      (!f.high || value <= (date ? f.high : Number(f.high)));
  }));
}

function num(row) {
  const n = Number(String(row[state.metric] || '0').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function renderTable() {
  const rows = filteredRows();
  $('tableHead').innerHTML = `<tr>${state.headers
    .map((h) => `<th>${escapeHtml(h)}</th>`)
    .join('')}</tr>`;
  $('tableBody').innerHTML = rows.length
    ? rows
        .slice(0, 500)
        .map(
          (r) =>
            `<tr>${state.headers
              .map(
                (h) =>
                  `<td title="${escapeHtml(r[h])}">${escapeHtml(r[h])}</td>`
              )
              .join('')}</tr>`
        )
        .join('')
    : `<tr><td class="no-data" colspan="${state.headers.length}">条件に一致するデータがありません</td></tr>`;
  $('tableCount').textContent = `${rows.length.toLocaleString()} 件${
    rows.length > 500 ? '（先頭500件を表示）' : ''
  }`;
}

function renderSummary() {
  const rows = filteredRows();
  const summaryGroup = state.groupBy && !numeric(state.groupBy) ? state.groupBy : '';
  $('summaryHead').innerHTML = `<tr>${
    summaryGroup ? `<th>${escapeHtml(summaryGroup)}</th>` : ''
  }<th>変数</th><th>型</th><th>データ数</th><th>欠損数</th><th>平均値</th><th>中央値</th><th>最大値</th><th>最小値</th><th>標準偏差</th></tr>`;
  if (!rows.length) {
    $('summaryBody').innerHTML = `<tr><td class="no-data" colspan="${
      summaryGroup ? 10 : 9
    }">条件に一致するデータがありません</td></tr>`;
    return;
  }
  const groups = summaryGroup
    ? [
        ...new Set(rows.map((r) => r[summaryGroup] || '(空白)')),
      ].map((g) => [g, rows.filter((r) => (r[summaryGroup] || '(空白)') === g)])
    : [['全体', rows]];
  $('summaryBody').innerHTML = groups
    .flatMap(([group, subset]) =>
      state.headers.map((h) => {
        const vals = subset
          .map((r) => r[h])
          .filter((v) => v !== '' && v != null);
        let cells;
        if (numeric(h)) {
          const nums = vals
              .map((v) => Number(String(v).replace(/,/g, '')))
              .sort((a, b) => a - b),
            n = nums.length;
          const missingCount = subset.length - n;
          if (!n) cells = `<td class="type-cell quantitative-type">量的</td><td>0</td><td>${missingCount.toLocaleString()}</td><td colspan="5">—</td>`;
          else {
            const mean = nums.reduce((a, b) => a + b, 0) / n,
              median =
                n % 2
                  ? nums[(n - 1) / 2]
                  : (nums[n / 2 - 1] + nums[n / 2]) / 2,
              sd = Math.sqrt(
                nums.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)
              );
            cells = `<td class="type-cell quantitative-type">量的</td><td>${n.toLocaleString()}</td><td>${missingCount.toLocaleString()}</td><td>${fmt(
              mean
            )}</td><td>${fmt(median)}</td><td>${fmt(
              nums[n - 1]
            )}</td><td>${fmt(nums[0])}</td><td>${fmt(sd)}</td>`;
          }
        } else
          cells = `<td class="type-cell qualitative-type">質的</td><td>${vals.length.toLocaleString()}</td><td>${(subset.length - vals.length).toLocaleString()}</td><td colspan="5">—</td>`;
        return `<tr class="${numeric(h) ? 'quantitative-row' : 'qualitative-row'}">${
          summaryGroup ? `<th>${escapeHtml(group)}</th>` : ''
        }<th>${escapeHtml(h)}</th>${cells}</tr>`;
      })
    )
    .join('');
}

function fmt(v) {
  return Number.isInteger(v)
    ? v.toLocaleString()
    : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function histogram(ratio) {
  const data = filteredRows().filter(r => hasValue(r[state.metric]));
  const multi = !!state.groupBy;
  const category = r => multi ? groupLabel(r,state.groupBy) : '全体';
  const series = [...new Set(data.map(category))];
  const index = new Map(series.map((name,i)=>[name,i]));
  const counts = series.map(()=>0);
  const model = {multi,series,ratio,rows:[],method:ratio?'相対度数':'度数',
    heading:'階級（'+state.metric+'）'+(multi?' × '+state.groupBy:'')};
  if (!data.length) return model;
  let lo=Infinity, hi=-Infinity;
  for (const r of data) {
    lo=Math.min(lo,num(r));
    hi=Math.max(hi,num(r));
  }
  const n = hi===lo ? 1 : Math.max(2,Math.min(100,Math.floor(Number($('binCount').value)||10)));
  const width = (hi-lo)/n;
  const edge = i => Number((lo+i*width).toPrecision(10));
  model.rows = Array.from({length:n},(_,i)=>({
    label:hi===lo ? String(lo) : edge(i)+'–'+(i===n-1?hi:edge(i+1)),
    value:0,values:series.map(()=>0)
  }));
  for (const r of data) {
    const j = index.get(category(r));
    const bin = model.rows[width ? Math.min(n-1,Math.floor((num(r)-lo)/width)) : 0];
    bin.value++;
    bin.values[j]++;
    counts[j]++;
  }
  for (const bin of model.rows) {
    bin.total = ratio ? bin.value/data.length : bin.value;
    if (ratio) bin.values = bin.values.map((v,j)=>v/counts[j]);
  }
  return model;
}

function numericValue(value) {
  if (!hasValue(value)) return null;
  const n = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function distributionGroups(groupBy) {
  const groups = new Map();
  for (const row of filteredRows()) {
    const value = numericValue(row[state.metric]);
    if (value === null) continue;
    const name = groupBy ? groupLabel(row,groupBy) : '全体';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(value);
  }
  return [...groups];
}

function boxplotStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const quartile = (fraction) => {
    const index = (sorted.length - 1) * fraction;
    const weight = index % 1;
    return sorted[Math.floor(index)] * (1 - weight) + sorted[Math.ceil(index)] * weight;
  };
  const q1 = quartile(0.25), median = quartile(0.5), q3 = quartile(0.75);
  const fence = 1.5 * (q3 - q1);
  const lower = sorted.findIndex((value) => value >= q1 - fence);
  const upper = sorted.findLastIndex((value) => value <= q3 + fence);
  return {
    q1, median, q3,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: values.reduce((sum, value) => sum + value / values.length, 0),
    low: sorted[lower],
    high: sorted[upper],
    outliers: sorted.slice(0, lower).concat(sorted.slice(upper + 1)),
  };
}

function drawBoxplot(ctx, { q1, median, q3, low, high, outliers }, x, y, halfWidth, color) {
  const top = y(q3), bottom = y(q1);
  ctx.fillStyle = color + '33';
  ctx.fillRect(x - halfWidth, top, halfWidth * 2, bottom - top);
  ctx.strokeStyle = color;
  ctx.strokeRect(x - halfWidth, top, halfWidth * 2, bottom - top);
  ctx.beginPath();
  ctx.moveTo(x, y(high)); ctx.lineTo(x, top);
  ctx.moveTo(x, bottom); ctx.lineTo(x, y(low));
  for (const value of [low, high, median]) {
    const width = value === median ? halfWidth : halfWidth / 2;
    ctx.moveTo(x - width, y(value)); ctx.lineTo(x + width, y(value));
  }
  ctx.stroke();
  ctx.fillStyle = color;
  for (const value of outliers) {
    ctx.beginPath();
    ctx.arc(x, y(value), Math.min(2.5, halfWidth), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDashes(ctx, values, x, y, step, color, isDashAggregate) {
  const occurrences = new Map();
  const offsets = [0, -1, 1, -2, 2, -3, 3];
  const spacing = Math.min(24, step / 8);
  const halfWidth = Math.min(11, step / 7) * (isDashAggregate ? 1.5 : 1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = isDashAggregate ? 6 : 3;
  ctx.globalAlpha = 0.9;
  for (const value of values) {
    const count = occurrences.get(value) || 0;
    occurrences.set(value, count + 1);
    // 同じ値の線を左右にずらし、数値軸上の位置は揃える。
    const center = x + offsets[count % offsets.length] * spacing;
    ctx.beginPath();
    ctx.moveTo(center - halfWidth, y(value));
    ctx.lineTo(center + halfWidth, y(value));
    ctx.stroke();
  }
  ctx.restore();
}

function drawDistribution(ctx, { groupBy, groups, valueLabel, isDashAggregate, boxStats }, w, h) {
  const left = 76, right = w - 18, top = 18, bottom = h - 56;
  if (right <= left || bottom <= top) return;
  let min = Infinity, max = -Infinity;
  for (const [, values] of groups) {
    for (const value of values) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const divisor = max - min === Infinity ? 2 : 1;
  const range = max / divisor - min / divisor;
  const y = range
    ? (value) => bottom - ((value / divisor - min / divisor) / range) * (bottom - top)
    : () => (top + bottom) / 2;
  const step = (right - left) / groups.length;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#718087';
  ctx.strokeStyle = '#e6edec';
  const ticks = range ? [0, 0.25, 0.5, 0.75, 1] : [0];
  for (const fraction of ticks) {
    const value = min * (1 - fraction) + max * fraction;
    const yy = y(value);
    ctx.beginPath();
    ctx.moveTo(left, yy); ctx.lineTo(right, yy);
    ctx.stroke();
    ctx.fillText(fmt(value), left - 8, yy + 4, left - 30);
  }
  groups.forEach(([name, values], i) => {
    const x = left + (i + 0.5) * step;
    const color = colors[i % colors.length];
    if (boxStats) drawBoxplot(ctx, boxStats[i], x, y, Math.min(23, step * 0.28), color);
    else drawDashes(ctx, values, x, y, step, color, isDashAggregate);
    ctx.fillStyle = '#526169';
    ctx.textAlign = 'center';
    ctx.fillText(name, x, h - 34, step * 0.9);
  });
  if (groupBy) ctx.fillText(groupBy, (left + right) / 2, h - 9, right - left);
  ctx.save();
  ctx.translate(15, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(valueLabel, 0, 0, bottom - top);
  ctx.restore();
}

function scatterSummary() {
  const pairs = filteredRows()
    .map((r) => ({ category: state.seriesBy ? r[state.seriesBy] || "(空白)" : "観測値", x: numericValue(r[state.groupBy]), y: numericValue(r[state.metric]) }))
    .filter((p) => p.x !== null && p.y !== null);
  const n = pairs.length;
  if (!n) return { pairs, n, r: null, slope: null, intercept: null };
  const meanX = pairs.reduce((s, p) => s + p.x, 0) / n;
  const meanY = pairs.reduce((s, p) => s + p.y, 0) / n;
  const sxx = pairs.reduce((s, p) => s + (p.x - meanX) ** 2, 0);
  const syy = pairs.reduce((s, p) => s + (p.y - meanY) ** 2, 0);
  const sxy = pairs.reduce((s, p) => s + (p.x - meanX) * (p.y - meanY), 0);
  const slope = sxx ? sxy / sxx : null;
  return {
    pairs,
    n,
    r: sxx && syy ? sxy / Math.sqrt(sxx * syy) : null,
    slope,
    intercept: slope === null ? null : meanY - slope * meanX,
  };
}

function renderScatterStats(summary) {
  $('scatterStats').hidden = state.chart !== 'scatter';
  if (state.chart !== 'scatter') return;
  const value = (x) => (x === null ? '算出不可' : fmt(x));
  $('scatterStats').innerHTML = `<div class="table-scroll"><table><thead><tr><th>X項目</th><th>Y項目</th><th>有効データ数</th><th>相関係数 r</th><th>単回帰係数</th><th>切片</th><th>回帰式（Y = aX + b）</th></tr></thead><tbody><tr><td>${escapeHtml(state.groupBy)}</td><td>${escapeHtml(state.metric)}</td><td>${summary.n.toLocaleString()}</td><td>${value(summary.r)}</td><td>${value(summary.slope)}</td><td>${value(summary.intercept)}</td><td>${value(summary.slope)} × X + ${value(summary.intercept)}</td></tr></tbody></table></div>`;
}

function drawScatter(ctx, summary, w, h) {
  if (!summary.pairs.length) return;
  const p = { l: 76, r: 22, t: 20, b: 64 };
  const xs = summary.pairs.map((v) => v.x), ys = summary.pairs.map((v) => v.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const xRange = maxX - minX || 1, yRange = maxY - minY || 1;
  const cw = w - p.l - p.r, ch = h - p.t - p.b;
  ctx.strokeStyle = '#e6edec'; ctx.fillStyle = '#718087'; ctx.font = '12px sans-serif';
  for (let i = 0; i <= 4; i++) {
    const x = p.l + cw * i / 4, y = p.t + ch * i / 4;
    ctx.beginPath(); ctx.moveTo(x, p.t); ctx.lineTo(x, h - p.b); ctx.moveTo(p.l, y); ctx.lineTo(w - p.r, y); ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillText(fmt(minX + xRange * i / 4), x, h - p.b + 17);
    ctx.textAlign = 'right'; ctx.fillText(fmt(maxY - yRange * i / 4), p.l - 8, y + 4);
  }
  const px = (x) => p.l + (x - minX) / xRange * cw;
  const py = (y) => p.t + (maxY - y) / yRange * ch;
  ctx.fillStyle = '#127873'; ctx.globalAlpha = 0.68;
  summary.pairs.forEach((v) => { ctx.fillStyle = summary.palette.get(v.category); ctx.beginPath(); ctx.arc(px(v.x), py(v.y), 4, 0, Math.PI * 2); ctx.fill(); });
  ctx.globalAlpha = 1;
  if (summary.slope !== null) {
    ctx.strokeStyle = '#dd6f71'; ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(px(minX), py(summary.slope * minX + summary.intercept));
    ctx.lineTo(px(maxX), py(summary.slope * maxX + summary.intercept)); ctx.stroke();
  }
  ctx.fillStyle = '#526169'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(state.groupBy, p.l + cw / 2, h - 8);
  ctx.save(); ctx.translate(16, p.t + ch / 2); ctx.rotate(-Math.PI / 2);
  ctx.fillText(state.metric, 0, 0); ctx.restore();
}

function formatRatio(ratio) {
  return ratio === null ? '—' : `${fmt(ratio * 100)}%`;
}

function renderChartData(headers, rows) {
  const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 15 });
  const head = headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('');
  const body = rows.length
    ? rows.map(([label, ...values]) => {
        const cells = values.map((value) =>
          `<td>${escapeHtml(typeof value === 'number' ? number.format(value) : value)}</td>`
        ).join('');
        return `<tr><th scope="row">${escapeHtml(label)}</th>${cells}</tr>`;
      }).join('')
    : `<tr><td class="no-data" colspan="${headers.length}">条件に一致するデータがありません</td></tr>`;
  $('chartDataTable').innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  $('chartData').hidden = false;
}

function draw({ distribution, scatter, model }) {
  const canvas = $('chart'), box = canvas.parentElement.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  canvas.width = box.width * dpr; canvas.height = box.height * dpr;
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const w = box.width, h = box.height;
  $('legend').replaceChildren();
  $('chartData').hidden = true;
  $('histogramTable').hidden = state.chart !== 'histogram';
  if (distribution) {
    $('emptyChart').style.display = distribution.groups.length ? 'none' : 'grid';
    $('emptyChart').innerHTML = '<div class="empty-icon">⌁</div><p>条件に一致する有効な数値データがありません</p>';
    const groupLabel = distribution.groupBy || '対象';
    if (distribution.boxStats) {
      renderChartData(
        [groupLabel, '最大値', '最小値', '平均値', '中央値（Q2）', '第1四分位数（Q1）', '第3四分位数（Q3）'],
        distribution.groups.map(([label], i) => {
          const { max, min, mean, median, q1, q3 } = distribution.boxStats[i];
          return [label, max, min, mean, median, q1, q3];
        })
      );
    } else if (distribution.isDashAggregate) {
      renderChartData([groupLabel, distribution.valueLabel], distribution.groups.map(([label, values]) => [label, values[0]]));
    }
    if (distribution.groups.length) drawDistribution(ctx, distribution, w, h);
    return;
  }
  const empty = $('emptyChart');
  empty.style.display = 'none';
  let legend = [];
  if (scatter) {
    const keys = [...new Set(scatter.pairs.map(p => p.category))];
    scatter.palette = new Map(keys.map((key,i) => [key, color(i)]));
    legend = keys.map((label,i) => [label,color(i)]);
    if (scatter.slope !== null) legend.push(['回帰直線（全体）','#dd6f71']);
    drawScatter(ctx, scatter, w, h);
  } else {
    const { rows, series, ratio, multi, heading, error } = model;
    const display = v => v == null ? '—' : ratio ? formatRatio(v) : v;
    if (state.chart === 'histogram' && !multi) renderHistogramTable(rows);
    else if (state.chart === 'histogram') {
      $('histogramTable').hidden = true;
      renderChartData([heading,...series, '全体'],rows.map(r=>[r.label,...r.values.map(display),display(r.total)]));
    }
    else renderChartData([heading, ...series, ...(multi ? ['全体（'+model.method+'）'] : [])],
      rows.map(r => [r.label,...r.values.map(display),...(multi ? [display(r.total)] : [])]));
    if (!error && rows.length) {
      if (state.chart === 'pie') drawPie(ctx,rows,w,h);
      else drawAxes(ctx,model,w,h);
      if (multi) legend = series.map((label,i)=>[label,color(i)]);
      else if (['pie','bar'].includes(state.chart)) legend = rows.map((r,i) =>
        [r.label+' ('+(ratio ? display(r.total) : fmt(r.total))+')',color(i)]);
    }
  }
  if (!(scatter?.n ?? model.rows.length) || model?.error) {
    empty.style.display = 'grid';
    empty.textContent = model?.error || '条件に一致する有効なデータがありません';
  }
  $('legend').innerHTML = legend.map(([label,c]) => '<span class="legend-item"><i class="legend-dot" style="background:'+c+'"></i>'+escapeHtml(label)+'</span>').join('');
}

function color(i) {
  return colors[i] || 'hsl('+((i*137.508)%360)+' 55% 45%)';
}

function renderHistogramTable(bins) {
  const total = bins.reduce((sum, bin) => sum + bin.value, 0);
  let cumulative = 0;
  $('histogramTable').innerHTML = `<div class="table-scroll"><table><thead><tr><th>階級（${escapeHtml(state.metric)}）</th><th>度数</th><th>相対度数</th><th>累積度数</th></tr></thead><tbody>${bins.map((bin) => {
    cumulative += bin.value;
    return `<tr><td>${escapeHtml(bin.label)}</td><td>${bin.value.toLocaleString()}</td><td>${total ? `${fmt(bin.value / total * 100)}%` : '—'}</td><td>${cumulative.toLocaleString()}</td></tr>`;
  }).join('')}<tr class="frequency-total"><th>合計</th><td>${total.toLocaleString()}</td><td>${total ? '100%' : '—'}</td><td>${cumulative.toLocaleString()}</td></tr></tbody></table></div>`;
}

function drawPie(ctx, slices, w, h) {
  const cx = w / 2,
    cy = h / 2,
    r = Math.min(w * 0.22, h * 0.34);
  let a = -Math.PI / 2;
  slices.forEach(({ ratio }, i) => {
    const z = ratio * Math.PI * 2;
    ctx.fillStyle = color(i);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, a, a + z);
    ctx.closePath();
    ctx.fill();
    a += z;
  });
}

function summarize(values) {
  if (!values.length) return null;
  switch (state.aggregation) {
    case 'count': return values.length;
    case 'min': return values.reduce((a,b) => Math.min(a,b));
    case 'max': return values.reduce((a,b) => Math.max(a,b));
    case 'median': {
      values.sort((a,b) => a-b);
      const m = Math.floor(values.length/2);
      return values.length % 2 ? values[m] : (values[m-1]+values[m])/2;
    }
    default: return values.reduce((a,b) => a+b,0) / (state.aggregation === 'average' ? values.length : 1);
  }
}

function isDateColumn(key) {
  if (!key) return false;
  const values = state.rows.map(r=>r[key]).filter(hasValue);
  return values.length>0 && values.every(v=>dateKey(v));
}

function buildModel(multi, ratio, stacked, method) {
  const {chart, groupBy, seriesBy, metric} = state;
  if (chart === 'histogram') return histogram(ratio);
  const line = chart === 'line';
  const time = line && isDateColumn(groupBy);
  const continuous = line && (time || numeric(groupBy));
  const axis = label => time ? Date.parse(label) : numericValue(label);
  const groups = new Map(), keys = new Set();
  for (const r of filteredRows()) {
    if (metric && !hasValue(r[metric])) continue;
    const label = groupBy ? groupLabel(r,groupBy) : '全体';
    if (continuous && !Number.isFinite(axis(label))) continue;
    const key = multi ? r[seriesBy] || '(空白)' : '';
    keys.add(key);
    if (!groups.has(label)) groups.set(label,{label,all:[],cells:new Map()});
    const {all,cells} = groups.get(label);
    if (!cells.has(key)) cells.set(key,[]);
    const v = num(r);
    all.push(v);
    cells.get(key).push(v);
  }
  const additive = ['sum','count'].includes(state.aggregation);
  const rows = [...groups.values()].map(({label,all,cells}) => ({
      label, total:summarize(all), x:continuous ? axis(label) : null,
      values:[...keys].map(k => cells.has(k) ? summarize(cells.get(k)) : additive && !line ? 0 : null)
    }));
  if (continuous) rows.sort((a,b) => a.x-b.x);
  else {
    const order = $('order').value;
    if (order === 'name') rows.sort((a,b)=>a.label.localeCompare(b.label,'ja',{numeric:true}));
    if (order === 'asc' || order === 'desc') rows.sort((a,b)=>(a.total-b.total)*(order==='asc'?1:-1));
  }
  const total = rows.reduce((s,r)=>s+r.total,0);
  const within = stacked && ratio;
  let error = '';
  if (ratio || chart === 'pie') {
    if (rows.length && (total <= 0 || rows.some(r=>r.values.some(v=>v<0)))) {
      error = '割合・円グラフには、負の値がなく合計が正のデータが必要です';
    }
    for (const r of rows) {
      const base = within ? r.total : total;
      r.ratio = error ? null : r.total/total;
      if (ratio) {
        r.values = r.values.map(v=>error || !base || v===null ? null : v/base);
        r.total = error || !base ? null : r.total/base;
      }
    }
  }
  return {rows,multi,ratio,stacked,continuous,error,method,
    heading:(groupBy || '対象')+(multi ? ' × '+seriesBy : ''),
    series:multi ? [...keys] : [(metric ? metric+' の' : '')+method+(ratio?'（%）':'')]};
}

function drawAxes(ctx, model, w, h) {
  const {rows,ratio,stacked,continuous,multi,series} = model;
  const line = state.chart === 'line', hist = state.chart === 'histogram';
  const horizontal = state.chart === 'band' || (state.chart === 'bar' && $('direction').value === 'horizontal');
  const left = horizontal ? Math.min(110,w*.3) : 66, top = 16;
  const width = w-left-24, height = h-top-38;
  let lo = line ? Infinity : 0, hi = line ? -Infinity : 0;
  for (const row of rows) {
    let pos = 0, neg = 0;
    for (const v of row.values) {
      if (v === null) continue;
      if (v>0) pos += v; else neg += v;
      hi = Math.max(hi,stacked ? pos : v);
      lo = Math.min(lo,stacked ? neg : v);
    }
  }
  if (ratio && stacked) hi = 1;
  if (hi === lo) { lo = Math.min(0,lo); hi = Math.max(0,hi) || 1; }
  const scale = v => horizontal ? left+width*(v-lo)/(hi-lo) : top+height*(hi-v)/(hi-lo);
  const step = (horizontal ? height : width)/rows.length;
  const start = rows[0].x, range = rows.at(-1).x-start;
  const position = i => continuous && range ? left+width*(rows[i].x-start)/range
    : (horizontal ? top : left)+step*(i+.5);
  ctx.font = '11px sans-serif';
  ctx.fillStyle = '#526169';
  function grid(v,tick) {
    const p = scale(v);
    ctx.strokeStyle = v===0 ? '#9faeb0' : '#e6edec';
    ctx.beginPath();
    ctx.moveTo(horizontal?p:left,horizontal?top:p);
    ctx.lineTo(horizontal?p:left+width,horizontal?top+height:p);
    ctx.stroke();
    if (!tick) return;
    ctx.textAlign = horizontal?'center':'right';
    ctx.fillText(ratio?formatRatio(v):fmt(v),horizontal?p:left-7,horizontal?h-16:p+4,horizontal?width/4:58);
  }
  for (let i=0;i<=4;i++) grid(lo+(hi-lo)*i/4,true);
  if (lo<0 && hi>0) grid(0,false);
  ctx.textAlign = horizontal?'right':'center';
  let previous = -Infinity;
  rows.forEach((r,i)=>{
    const p = position(i);
    if (p-previous < (horizontal?16:56)) return;
    previous = p;
    ctx.fillText(r.label,horizontal?left-7:p,horizontal?p+4:h-16,horizontal?left-12:48);
  });
  if (line) {
    series.forEach((_,j)=>{
      ctx.strokeStyle = ctx.fillStyle = color(j);
      ctx.lineWidth = 2;
      ctx.beginPath();
      let connected = false;
      rows.forEach((r,i)=>{
        const v = r.values[j];
        if (v===null) { connected=false; return; }
        if (connected) ctx.lineTo(position(i),scale(v));
        else ctx.moveTo(position(i),scale(v));
        connected=true;
      });
      ctx.stroke();
      rows.forEach((r,i)=>{
        if (r.values[j]===null) return;
        ctx.beginPath();
        ctx.arc(position(i),scale(r.values[j]),3,0,2*Math.PI);
        ctx.fill();
      });
    });
    return;
  }
  const size = hist ? step : Math.min(step*.78,64*(stacked?1:series.length));
  const bar = size/(stacked?1:series.length);
  rows.forEach((r,i)=>{
    let pos=0, neg=0;
    r.values.forEach((v,j)=>{
      if (v===null) return;
      const base = stacked ? (v>=0?pos:neg) : 0;
      if (v>=0) pos+=v; else neg+=v;
      const p = position(i)-size/2+(stacked?0:j*bar);
      const a = scale(base), b = scale(base+v);
      ctx.fillStyle = color(multi?j:hist?0:i);
      if (horizontal) ctx.fillRect(a,p,b-a,bar);
      else ctx.fillRect(p,a,bar,b-a);
    });
  });
}

function render() {
  if (!state.rows.length) return;
  const {groupBy,metric,seriesBy} = state;
  const quantitative = numeric(metric);
  const available = {
    bar:true, line:true, pie:true, histogram:quantitative,
    band:!!(groupBy && seriesBy), scatter:quantitative && (state.chart !== 'scatter' || numeric(groupBy)),
    boxplot:quantitative, dashplot:quantitative
  };
  if (!available[state.chart]) state.chart = 'bar';
  const chart = state.chart;
  const bar = chart==='bar', band = chart==='band', line = chart==='line';
  const scatter = chart==='scatter' ? scatterSummary() : null;
  const hist = chart==='histogram', dash = chart==='dashplot', box = chart==='boxplot';
  const grouped = !!groupBy;
  const multi = grouped && !!seriesBy && (bar || line || band);
  const dashAggregate = dash && grouped && $('dashMode').value==='aggregate';
  const aggregate = !(scatter || hist || box || (dash && !dashAggregate));
  const show = (id,on) => $(id).parentElement.hidden = !on;
  document.querySelectorAll('[data-chart]').forEach(b=>{
    b.disabled = !available[b.dataset.chart];
    b.classList.toggle('active',b.dataset.chart===chart);
  });
  show('groupBy',true);
  show('period',!scatter && isDateColumn(groupBy));
  $('groupBy').options[0].disabled = line || !!scatter;
  for (const group of $('groupBy').querySelectorAll('optgroup')) {
    group.hidden = !!scatter && group.label === '質的変数';
  }
  $('groupByTypeBadges').hidden = !!scatter;
  document.querySelector('label[for=groupBy]').textContent = line ? '横軸（数値・日付・項目）' : scatter ? '横軸（X）' : hist || dash ? '分類項目（任意）' : '分類項目・説明変数';
  document.querySelector('label[for=seriesBy]').textContent = scatter ? '色分け' : line ? '系列' : '第二分類項目';
  document.querySelector('label[for=metric]').textContent = scatter ? '縦軸（Y）' : '集計対象・目的変数';
  updateGroupBySelectColor();
  show('seriesBy',grouped && (bar || line || band || scatter));
  show('binCount',hist);
  show('dashMode',dash && grouped);
  show('aggregation',aggregate && quantitative);
  if (!quantitative) state.aggregation = 'count';
  const additive = ['count','sum'].includes(state.aggregation);
  if (band && !additive) state.aggregation = 'count';
  for (const opt of $('aggregation').options) opt.hidden = band && !['sum','count'].includes(opt.value);
  $('aggregation').value = state.aggregation;
  const method = $('aggregation').selectedOptions[0].textContent;
  $('aggregationHint').hidden = state.aggregation !== 'count';
  show('direction',bar);
  show('layout',bar && multi && additive);
  const stacked = band || (bar && multi && additive && $('layout').value !== 'group');
  const full = !band && stacked && $('layout').value === 'full';
  const canRatio = hist || band || chart==='pie' || (bar && additive && (grouped || multi));
  const showUnit = canRatio && (!stacked || band);
  show('unit',showUnit);
  const ratio = full || (showUnit && $('unit').value==='ratio');
  show('order',grouped && (bar || band || chart==='pie' || dashAggregate || (line && !numeric(groupBy) && !isDateColumn(groupBy))));
  const model = scatter || box || (dash && !dashAggregate) ? null : buildModel(multi,ratio,stacked,method);
  let distribution = null;
  if (box || dash) {
    const groups = dashAggregate ? model.rows.map(r=>[r.label,[r.total]]) : distributionGroups(groupBy);
    distribution = {groups,groupBy,isDashAggregate:dashAggregate,
      boxStats:box ? groups.map(([,v])=>boxplotStats(v)) : null,
      valueLabel:metric+(dashAggregate?' の'+method:'')};
  }
  renderTable();
  renderSummary();
  renderScatterStats(scatter);
  $('rowCount').textContent = state.rows.length.toLocaleString();
  $('filteredCount').textContent = filteredRows().length.toLocaleString();
  $('groupCount').textContent = (scatter?.n ?? distribution?.groups.length ?? model.rows.length).toLocaleString();
  const names = {bar:($('direction').value==='horizontal'?'横棒':'棒')+'グラフ',band:'帯グラフ',
    line:'折れ線グラフ',pie:'円グラフ',scatter:'散布図',histogram:'ヒストグラム',boxplot:'箱ひげ図',dashplot:'ダッシュプロット'};
  const subject = (metric ? metric+' の' : '')+method;
  $('chartTitle').textContent = scatter ? groupBy+' × '+metric :
    (grouped ? groupBy+(multi?' × '+seriesBy:'')+' 別 ':'')+(aggregate ? subject : metric+' の分布');
  $('chartNote').textContent = (stacked ? (ratio?'100％積み上げ':'積み上げ'):'')+names[chart]+
    (ratio && hist && grouped?' ・ 分類内の割合':ratio && !stacked?' ・ 全体に占める割合':'')+' ・ '+$('filteredCount').textContent+' 件';
  draw({model,distribution,scatter});
  const ready = $('emptyChart').style.display === 'none';
  $('savePng').hidden = !ready;
  $('saveCsv').hidden = !ready || !resultTable();
}

function newFilter(column) {
  const type = isDateColumn(column) ? 'date' : numeric(column) ? 'number' : 'list';
  return {column,type,mode:type,values:new Set(),low:'',high:''};
}

function renderFilters() {
  const box = $('filters');
  box.replaceChildren();
  state.filters.forEach((f,i)=>{
    const row = document.createElement('div');
    row.className = 'filter-row';
    row.innerHTML = '<select class="filter-column" aria-label="絞り込み列">'+options(state.headers,f.column)+'</select>'+
      '<button class="remove-filter" title="条件を削除">×</button>';
    box.append(row);
    row.firstChild.onchange = e=>{
      state.filters[i] = newFilter(e.target.value);
      renderFilters();
      render();
    };
    row.querySelector('button').onclick = ()=>{
      state.filters.splice(i,1);
      renderFilters();
      render();
    };
    if (f.type !== 'list') {
      const mode = document.createElement('select');
      mode.className = 'filter-mode';
      mode.setAttribute('aria-label','絞り込み方法');
      mode.add(new Option(f.type==='date'?'期間を指定':'範囲を指定',f.type));
      mode.add(new Option('値を選択（複数可）','list'));
      mode.value = f.mode;
      mode.onchange = ()=>{
        f.mode = mode.value;
        renderFilters();
        render();
      };
      row.append(mode);
    }
    if (f.mode !== 'list') {
      for (const key of ['low','high']) {
        const label = document.createElement('label');
        label.textContent = (f.type==='date' ? ['開始日','終了日'] : ['下限','上限'])[key==='low'?0:1];
        const input = document.createElement('input');
        input.type = f.type;
        if (f.type==='number') input.step='any';
        input.value = f[key];
        input.oninput = ()=>{ f[key]=input.value; render(); };
        label.append(input);
        row.append(label);
      }
      return;
    }
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const list = document.createElement('div');
    const update = ()=>summary.textContent = f.values.size ? [...f.values].map(v=>v||'(空白)').join('、') : 'すべて（複数選択可）';
    update();
    details.append(summary,list);
    row.append(details);
    const reset = document.createElement('button');
    reset.textContent = 'すべてに戻す';
    reset.onclick = ()=>{
      f.values.clear();
      list.querySelectorAll('input').forEach(el=>el.checked=false);
      update();
      render();
    };
    list.append(reset);
    for (const v of new Set(state.rows.map(r=>r[f.column]))) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = f.values.has(v);
      input.onchange = ()=>{
        if (input.checked) f.values.add(v);
        else f.values.delete(v);
        update();
        render();
      };
      label.append(input,v||'(空白)');
      list.append(label);
    }
  });
}

function resultTable() {
  for (const id of ['chartDataTable','histogramTable','scatterStats']) {
    if (!$(id).closest('[hidden]')) return $(id).querySelector('table');
  }
  return null;
}

function download(blob, ext) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = $('chartTitle').textContent.replace(/[\\/:*?"<>|]/g,'_').slice(0,90)+'.'+ext;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

$('saveCsv').onclick = ()=>{
  const quote = cell=>{
    let text = cell.textContent;
    if (cell.tagName==='TD' && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text=text.replaceAll(',','');
    if (/^\s*[=+@-]/.test(text) && !/^-?\d+(\.\d+)?%?$/.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  const csv = [...resultTable().rows].map(row=>[...row.cells].map(quote).join(',')).join('\r\n');
  download(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}),'csv');
};

$('savePng').onclick = ()=>{
  const source = $('chart');
  const {width,height} = source.getBoundingClientRect();
  const out = document.createElement('canvas');
  const ctx = out.getContext('2d');
  const items = [];
  let x=16,y=height+84;
  ctx.font='12px sans-serif';
  for (const item of $('legend').children) {
    const text=item.textContent;
    const size=ctx.measureText(text).width+34;
    if (x>16 && x+size>width) { x=16; y+=22; }
    items.push({x,y,text,color:item.firstChild.style.background});
    x+=size;
  }
  const scale = Math.max(1,devicePixelRatio);
  out.width=(width+32)*scale;
  out.height=(y+20)*scale;
  ctx.scale(scale,scale);
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,width+32,y+20);
  ctx.fillStyle='#22343c';
  ctx.font='bold 17px sans-serif';
  ctx.fillText($('chartTitle').textContent,16,25,width);
  ctx.font='12px sans-serif';
  ctx.fillText($('chartNote').textContent,16,46,width);
  ctx.drawImage(source,16,56,width,height);
  for (const item of items) {
    ctx.fillStyle=item.color;
    ctx.fillRect(item.x,item.y-9,9,9);
    ctx.fillStyle='#42515a';
    ctx.fillText(item.text,item.x+15,item.y,width-16);
  }
  out.toBlob(blob=>download(blob,'png'));
};

$('csvFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const matrix = parseCSV(await file.text());
  if (matrix.length < 2) {
    alert('ヘッダーと1行以上のデータを含むCSVを選択してください。');
    return;
  }
  state.headers = matrix[0].map((h, i) => h || `列${i + 1}`);
  state.rows = matrix
    .slice(1)
    .map((r) =>
      Object.fromEntries(
        state.headers.map((h, i) => {
          const value = r[i] ?? '';
          return [h, /^NA$/i.test(value.trim()) ? '' : value];
        })
      )
    );
  state.filters = [];
  populateControls();
  renderFilters();
  $('statusText').textContent = `${file.name} を読み込みました`;
  render();
});

$('groupBy').onchange = (e) => {
  state.groupBy = e.target.value;
  updateGroupBySelectColor();
  render();
};
$('metric').onchange = (e) => {
  state.metric = e.target.value;
  render();
};
$('seriesBy').onchange = (e) => {
  state.seriesBy = e.target.value;
  render();
};
$('binCount').oninput = () => render();
$('dashMode').onchange = () => render();

$('aggregation').onchange = e => {
  state.aggregation = e.target.value;
  render();
};
for (const id of ['layout','direction','unit','order','period']) $(id).onchange = render;
document.querySelectorAll('[data-chart]').forEach(b => b.onclick = () => {
  state.chart = b.dataset.chart;
  if (state.chart === 'line' && !state.groupBy) {
    state.groupBy = state.headers.find(isDateColumn) || state.headers.find(h => h !== state.metric && numeric(h)) || state.headers[0];
    $('groupBy').value = state.groupBy;
  }
  if (state.chart === 'scatter' && !numeric(state.groupBy)) {
    state.groupBy = state.headers.find(h => h !== state.metric && numeric(h)) || state.metric;
    $('groupBy').value = state.groupBy;
  }
  $('unit').value = ['pie','band'].includes(state.chart) ? 'ratio' : 'raw';
  render();
});

$('addFilter').onclick = () => {
  state.filters.push(newFilter(state.headers[0]));
  renderFilters();
};

$('clearFilters').onclick = () => {
  state.filters = [];
  renderFilters();
  render();
};

window.addEventListener('resize', () => render());
