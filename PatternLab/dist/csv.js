/* CSV の読み書きと、読み込んだ列の型判定。 */
(function (root) {
  "use strict";

  const limits = { bytes: 2 * 1024 * 1024, rows: 2000, columns: 50 };
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const missing = /^(?:|NA|N\/A|NULL|NaN)$/i;

  function parse(source) {
    const records = [];
    let row = [], field = "", quoted = false, closed = false, started = false;
    const finishField = () => {
      row.push(field);
      if (row.length > limits.columns) throw new Error("列数は50列以内にしてください。");
      field = "";
      closed = false;
    };
    const finishRecord = () => {
      if (!started) return;
      finishField();
      records.push(row);
      if (records.length > limits.rows + 1) throw new Error("データは2,000件以内にしてください。");
      row = [];
      started = false;
    };

    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      if (quoted) {
        if (char !== '"') field += char;
        else if (source[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (char === ",") {
        started = true;
        finishField();
      } else if (char === "\r" || char === "\n") {
        finishRecord();
        if (char === "\r" && source[i + 1] === "\n") i++;
      } else {
        started = true;
        if (closed || (char === '"' && field)) throw new Error("引用符の位置が正しくありません。");
        if (char === '"') quoted = true;
        else field += char;
      }
    }
    if (quoted) throw new Error("閉じていない引用符があります。");
    finishRecord();
    return records;
  }

  function read(bytes) {
    if (bytes.byteLength > limits.bytes) throw new Error("ファイルサイズは2 MB以内にしてください。");
    let source;
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch {
      try { source = new TextDecoder("shift_jis", { fatal: true }).decode(bytes); }
      catch { throw new Error("UTF-8 または Shift_JIS で保存した CSV を選んでください。"); }
    }
    const [headers, ...original] = parse(source);
    if (!headers || !original.length) throw new Error("先頭行に列名を書き、その下にデータを1件以上入れてください。");
    const titles = headers.map(header => header.trim());
    if (titles.some(title => !title) || new Set(titles).size !== titles.length) {
      throw new Error("先頭行の列名は空欄を避け、列ごとに異なる名前を付けてください。");
    }
    const uneven = original.findIndex(row => row.length !== headers.length);
    if (uneven >= 0) throw new Error("データ " + (uneven + 1) + " 件目の列数が見出しと一致しません。");

    const columns = headers.map((_, j) => {
      const values = original.map(row => row[j].trim()).filter(value => !missing.test(value));
      const missingCount = original.length - values.length;
      const numbers = values.map(Number);
      if (!values.length) return { numeric: false, selectable: false, note: "全件が欠損" };
      if (values.some(value => !decimal.test(value))) {
        return { numeric: false, selectable: false, note: "文字列を含むため分析対象外" };
      }
      // 極端な値で分散や距離の計算精度が失われる列は除外する。
      if (numbers.some((value, i) => !Number.isFinite(value) || Math.abs(value) > 1e150 ||
          (Math.abs(value) < 1e-150 && /[1-9]/.test(values[i].split(/e/i)[0])))) {
        return { numeric: false, selectable: false, note: "数値が計算できる範囲を超えています" };
      }
      const constant = numbers.every(value => value === numbers[0]);
      return { numeric: true, selectable: !constant,
        note: (constant ? "有効な値が一定のため分析対象外" : "数値") + " · 欠損 " + missingCount + " 件" };
    });
    const rows = original.map(row => row.map((cell, j) =>
      columns[j].numeric && !missing.test(cell.trim()) ? Number(cell) : NaN));
    return { headers, titles, original, columns, rows };
  }

  function cell(value) {
    let string = String(value ?? "");
    // 表計算ソフトが元の文字列を数式として実行するのを防ぐ。
    if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@]/.test(string) &&
        !(decimal.test(string.trim()) && Number.isFinite(Number(string)))) string = "'" + string;
    return '"' + string.replaceAll('"', '""') + '"';
  }

  function write(headers, rows) {
    return "\uFEFF" + [headers, ...rows].map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  function result(headers, rows, rowIndices, labels, scores, id, extra=[]) {
    const used = new Set(headers.map(header => header.trim()));
    function unique(title) {
      let name = title;
      for (let i = 2; used.has(name); i++) name = title + "_" + i;
      used.add(name);
      return name;
    }
    const pcNames=Array.from({length:scores?.[0]?.length ?? 2},(_,i)=>"PC"+(i+1));
    const added = ["データID", "クラスタ番号", ...pcNames,...extra.map(col=>col.title)].map(unique);
    const positions = new Map(rowIndices.map((index, position) => [index, position]));
    const records = rows.map((row, i) => {
      const position = positions.get(i);
      const label = labels?.[position];
      return [id(i), ...row, label === undefined ? "" : label + 1, ...(scores?.[position] ?? pcNames.map(()=>"")), ...extra.map(col=>col.values[position]??"")];
    });
    return write([added[0], ...headers, ...added.slice(1)], records);
  }

  const api = { read, write, result, limits };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LabCsv = api;
})(globalThis);
