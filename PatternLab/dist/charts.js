/* SVG グラフ。描画に使う値は分析層から受け取る。 */
(function (root) {
  "use strict";
  const colors = ["#5347c0", "#008579", "#ad521a", "#a23270", "#2367a3", "#635431"];
  const number = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 });
  const fmt = value => Number.isFinite(value) ? number.format(Math.abs(value) < .00001 ? 0 : value) : "—";
  const rawNumber = new Intl.NumberFormat("ja-JP", { maximumSignificantDigits: 8 });
  const fmtRaw = value => !Number.isFinite(value) ? "—" :
    value !== 0 && (Math.abs(value) < .001 || Math.abs(value) >= 1e9)
      ? value.toExponential(4) : rawNumber.format(value);
  const pct = value => (value * 100).toFixed(1) + "%";
  const escape = value => String(value).replace(/[&<>"']/g, char =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

  function scatter(scores, components, labels, name, focus, selected, compact = false, centers = []) {
    const [pcX,pcY]=components.map(c=>c.factor || "PC"+c.number);
    const width = 650, height = compact ? 380 : 392;
    const left = 61, right = 627, top = 18, bottom = height - 55;
    const half = [(right - left) / 2, (bottom - top) / 2];
    const limits = [0, 1].map(axis => Math.max(1, ...scores.map(row => Math.abs(row[axis]))));
    const scale = .88 * Math.min(half[0] / limits[0], half[1] / limits[1]);
    const x = value => left + half[0] + value * scale;
    const y = value => top + half[1] - value * scale;
    const lines = [0, 1].flatMap(axis => {
      const range = half[axis] / scale;
      const power = 10 ** Math.floor(Math.log10(range / 2));
      const step = ([1, 2, 5, 10].find(candidate => candidate * power >= range / 3) || 10) * power;
      const count = Math.floor(range / step);
      return Array.from({ length: count * 2 + 1 }, (_, i) => {
        const tick = (i - count) * step;
        const stroke = tick ? "#e8ebf4" : "#aeb7ce";
        return axis === 0
          ? `<path d="M${x(tick)} ${top}V${bottom}" stroke="${stroke}"/><text x="${x(tick)}" y="${bottom + 19}" text-anchor="middle">${fmt(tick)}</text>`
          : `<path d="M${left} ${y(tick)}H${right}" stroke="${stroke}"/><text x="${left - 9}" y="${y(tick) + 4}" text-anchor="end">${fmt(tick)}</text>`;
      });
    });
    const order = scores.map((_, i) => i).sort((a, b) =>
      Number(labels?.[a] === focus && focus !== null) - Number(labels?.[b] === focus && focus !== null));
    if (selected !== null && scores[selected]) order.push(order.splice(order.indexOf(selected), 1)[0]);
    const points = order.map(i => {
      const [a, b] = scores[i], label = labels?.[i];
      const dim = focus !== null && label !== focus;
      return `<circle class="point${selected === i ? " selected" : ""}" data-point="${i}" cx="${x(a).toFixed(2)}" cy="${y(b).toFixed(2)}" r="${selected === i ? 6.5 : 4.7}" fill="${colors[label ?? 0]}" opacity="${dim ? .17 : .76}"><title>${escape(name(i))} · ${pcX} ${fmt(a)} · ${pcY} ${fmt(b)}</title></circle>`;
    });
    return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${pcX}と${pcY}の散布図">
      <rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" rx="4" fill="#fafbfe" stroke="#e1e5f0"/>
      ${lines.join("")}${points.join("")}
      ${centers.map(([a,b],i)=>`<g pointer-events="none" transform="translate(${x(a)} ${y(b)})" opacity="${focus===null||focus===i?1:.25}"><circle r="11" stroke="${colors[i]}" stroke-width="3" fill="white"/><text text-anchor="middle" y="4" font-weight="bold">${i+1}</text></g>`).join("")}
      <text x="${(left + right) / 2}" y="${height - 7}" text-anchor="middle">${pcX}${components[0].factor?"":"（"+pct(components[0].ratio)+"）"}</text>
      <text transform="translate(17 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle">${pcY}${components[1].factor?"":"（"+pct(components[1].ratio)+"）"}</text>
    </svg>`;
  }

  function histogram(values, name, unit, format = fmt) {
    const min = Math.min(...values), max = Math.max(...values);
    const bins = min === max ? 1 : 10;
    const counts = Array(bins).fill(0);
    values.forEach(value => { counts[Math.min(bins - 1, Math.floor((value - min) / (max - min || 1) * bins))]++; });
    const width = 620, left = 49, right = 598, top = 18, bottom = 194;
    const step = (right - left) / bins;
    const interval = Math.max(1, Math.ceil(Math.max(...counts) / 4));
    const y = count => bottom - count * (bottom - top) / (interval * 4);
    return `<svg class="chart" viewBox="0 0 ${width} 245" role="img" aria-label="${escape(name)}のヒストグラム">
      ${Array.from({ length: 5 }, (_, i) => `<path d="M${left} ${y(i * interval)}H${right}" stroke="#e1e5f0"/><text x="${left - 8}" y="${y(i * interval) + 4}" text-anchor="end">${i * interval}</text>`).join("")}
      ${counts.map((count, i) => `<rect x="${left + i * step + 2}" y="${y(count)}" width="${step - 4}" height="${bottom - y(count)}" rx="3" fill="#7768d6"><title>${format(min + i * (max - min) / bins)} ～ ${format(min + (i + 1) * (max - min) / bins)} · ${count}件</title></rect>`).join("")}
      <text x="${bins === 1 ? (left + right) / 2 : left}" y="${bottom + 20}" text-anchor="middle">${format(min)}</text>
      ${bins > 1 ? `<text x="${right}" y="${bottom + 20}" text-anchor="middle">${format(max)}</text>` : ""}
      <text x="${(left + right) / 2}" y="240" text-anchor="middle">${escape(name)}${unit ? "（" + escape(unit) + "）" : ""}</text>
    </svg>`;
  }

  function bars(names, values, mode, axis) {
    const width = 535, left = 168, right = 475, top = 15, rowHeight = 34;
    const zero = (left + right) / 2, half = (right - left) / 2;
    const height = top + values.length * rowHeight + 27;
    return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${axis}の${mode}">
      <path d="M${zero} 4V${height - 24}" stroke="#aeb7ce"/>
      ${values.map((value, i) => {
        const y = top + rowHeight * i;
        return `<text x="${left - 8}" y="${y + 13}" text-anchor="end">${escape(names[i])}</text>
          <rect x="${left}" y="${y}" width="${right - left}" height="18" rx="4" fill="#f0f2f8"/>
          ${value === null ? "" : `<rect x="${value < 0 ? zero + value * half : zero}" y="${y}" width="${Math.abs(value) * half}" height="18" rx="3" fill="${value < 0 ? "#3179b6" : "#6956cc"}"/>`}
          <text x="526" y="${y + 13}" text-anchor="end">${fmt(value)}</text>`;
      }).join("")}
      <text x="${left}" y="${height - 5}" text-anchor="middle">−1</text><text x="${zero}" y="${height - 5}" text-anchor="middle">0</text><text x="${right}" y="${height - 5}" text-anchor="middle">+1</text>
    </svg>`;
  }

  root.LabCharts = { colors, fmt, fmtRaw, pct, escape, scatter, histogram, bars };
})(globalThis);
