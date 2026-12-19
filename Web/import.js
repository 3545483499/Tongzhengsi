// The file boundary is independent of the app's project storage and chart UI.
((root) => {
  'use strict';

  const MAX_BYTES = 10 * 1024 * 1024;
  const MAX_ROWS = 100000;
  const MAX_COLUMNS = 256;
  const MAX_CELLS = 1000000;

  function requireThat(ok, message) {
    if (!ok) throw new Error(message);
  }

  function checkSize(width, height) {
    requireThat(width > 0, '没有找到数据列。');
    requireThat(width <= MAX_COLUMNS, '单次导入最多 256 列，请拆分文件。');
    requireThat(height <= MAX_ROWS, '单次导入最多 10 万行数据，请分段导入。');
    requireThat(width * height <= MAX_CELLS, '数据超过 100 万个单元格，请减少行数或列数。');
  }

  const empty = (value) => value == null || value === '';
  const missing = (value) => empty(value) || /^(?:na|n\/a|null|nan|--|—)$/i.test(value);
  const numericPattern = /^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?$/;
  function numeric(value) {
    if (Number.isFinite(value)) return value;
    if (typeof value !== 'string' || !value) return null;
    const text = value
      .replace(/[０-９．，＋－％Ｅｅ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/^−/, '-');
    if (!numericPattern.test(text)) return null;
    const n = Number(text.replace(/[,%]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  // Headers retain their original units in the preview and on the horizontal axis.
  function fieldParts(header) {
    const match = /(?:\(([^()]+)\)|（([^（）]+)）|\[([^\[\]]+)\]|【([^【】]+)】)$/.exec(header);
    if (!match || !match.index) return [header, ''];
    return [header.slice(0, match.index).trim(), match.slice(1).find(Boolean).trim()];
  }
  const headerWithUnit = (name, unit) => (unit ? name + ' (' + unit + ')' : name);

  function normalizeHeaders(raw, warnings) {
    const used = new Set();
    let changed = false;
    const headers = raw.map((v, i) => {
      requireThat(typeof v === 'string' || v == null || Number.isFinite(v), '表头必须是文字或数字。');
      let label = String(v ?? '').trim();
      if (!label) {
        label = '列 ' + (i + 1);
        changed = true;
      }
      if (used.has(label)) {
        const [base, unit] = fieldParts(label);
        let n = 2;
        do {
          label = headerWithUnit(base + ' · ' + n++, unit);
        } while (used.has(label));
        changed = true;
      }
      used.add(label);
      return label;
    });
    if (changed) warnings.push('已为缺少列名或同名的列补充编号。');
    return headers;
  }

  function sniff(text, name) {
    // Count separators outside quoted fields on the first logical line.
    const choices = name.endsWith('.tsv') ? ['\t', ',', ';', '，', '；'] : [',', '\t', ';', '，', '；'];
    const counts = new Map(choices.map((c) => [c, 0]));
    let quoted = false;
    for (const ch of text.replace(/^(?:[ \t]*[\r\n])+/, '')) {
      if (ch === '"') quoted = !quoted;
      if (quoted) continue;
      if (ch === '\r' || ch === '\n') break;
      if (counts.has(ch)) counts.set(ch, counts.get(ch) + 1);
    }
    const best = choices.sort((a, b) => counts.get(b) - counts.get(a))[0];
    if (counts.get(best)) return best;
    if (name.endsWith('.txt') || !name) {
      const lines = text.trim().split(/\r\n?|\n/, 2);
      if (lines.length === 2 && lines.every((line) => /\S +\S/.test(line))) return ' ';
    }
    return ',';
  }

  function delimited(text, separator) {
    const rows = [];
    let row = [],
      field = '',
      quoted = false,
      closed = false;
    function pushCell() {
      row.push(field.trim() || null);
      requireThat(row.length <= MAX_COLUMNS, '单次导入最多 256 列，请检查分隔符。');
      field = '';
      closed = false;
    }
    function pushRow() {
      if (!row.length && !field.trim() && !closed) {
        field = '';
        return;
      }
      if (separator !== ' ' || field || closed) pushCell();
      // One extra line is allowed here for the optional header.
      checkSize(rows.length ? rows[0].length : row.length, rows.length);
      requireThat(
        !rows.length || row.length <= rows[0].length,
        '第 ' + (rows.length + 1) + ' 行的列数超过首行，请检查分隔符或用双引号包住含分隔符的字段。'
      );
      rows.push(row);
      row = [];
    }
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') field += ch;
        else if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else if (ch === '\n' || ch === '\r') {
        pushRow();
        if (ch === '\r' && text[i + 1] === '\n') i++;
      } else if (ch === separator) {
        if (separator !== ' ' || field || closed) pushCell();
      } else if (closed) {
        requireThat(/\s/.test(ch), '第 ' + (rows.length + 1) + ' 行的引号后存在多余字符。');
      } else if (ch === '"' && !field.trim()) {
        field = '';
        quoted = true;
      } else {
        field += ch;
      }
    }
    requireThat(!quoted, '第 ' + (rows.length + 1) + ' 行缺少结束双引号。');
    pushRow();
    return { rows };
  }

  function columnTable(columns, vectors) {
    requireThat(vectors.length && vectors.every(Array.isArray), '请为每一列提供一个数值数组。');
    const count = vectors[0].length;
    checkSize(columns.length, count);
    requireThat(
      vectors.every((v) => v.length === count),
      '各列的数据长度必须一致。'
    );
    return { columns, rows: Array.from({ length: count }, (_, i) => vectors.map((v) => v[i])) };
  }

  const record = (obj) => obj !== null && typeof obj === 'object' && !Array.isArray(obj);
  function jsonTable(data) {
    if (record(data)) {
      if (Array.isArray(data.columns) && Array.isArray(data.rows)) {
        return { columns: data.columns, rows: data.rows };
      }
      if (Array.isArray(data.x) && Array.isArray(data.series) && data.series.every(record)) {
        const columns = [data.xLabel || 'X'];
        const vectors = [data.x];
        for (const s of data.series) {
          requireThat(
            typeof s.name === 'string' && (!s.unit || typeof s.unit === 'string'),
            '每条曲线应包含文字名称 name，单位 unit 可省略。'
          );
          columns.push(headerWithUnit(s.name, s.unit));
          vectors.push(s.values);
        }
        return columnTable(columns, vectors);
      }
      const keys = Object.keys(data);
      if (keys.length === 1 && Array.isArray(data.data) && (record(data.data[0]) || Array.isArray(data.data[0]))) {
        return jsonTable(data.data);
      }
      return columnTable(keys, Object.values(data));
    }
    requireThat(Array.isArray(data) && data.length, 'JSON 请提供非空数据数组或包含 columns 和 rows 的对象。');
    if (Array.isArray(data[0])) return { rows: data };
    if (!record(data[0])) {
      checkSize(1, data.length);
      return { columns: ['数值'], rows: data.map((v) => [v]) };
    }
    const names = new Set();
    for (const obj of data) {
      requireThat(record(obj), 'JSON 记录数组中每一项都应是对象。');
      for (const key of Object.keys(obj)) names.add(key);
      if (names.size) checkSize(names.size, data.length);
    }
    const columns = [...names];
    const rows = data.map((obj) =>
      columns.map((key) => (Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : null))
    );
    return { columns, rows };
  }

  function parse(text, fileName = '') {
    requireThat(typeof text === 'string' && text.trim(), '没有数据，请选择文件或粘贴表格内容。');
    requireThat(
      text.length <= MAX_BYTES && new TextEncoder().encode(text).length <= MAX_BYTES,
      '文件超过 10 MiB，请分段导入。'
    );
    requireThat(!text.includes('\0'), '请将文件另存为 UTF-8 编码的 CSV、TSV、TXT 或 JSON。');
    text = text.replace(/^\uFEFF/, '');
    const name = String(fileName).toLowerCase();
    const warnings = [];
    let source;
    if (name.endsWith('.json') || (/^\s*[\[{]/.test(text) && !/^\s*\[[^\[\]\r\n]+\]\s*[,;，；\t]/.test(text))) {
      try {
        source = JSON.parse(text);
      } catch (_) {
        throw new Error('JSON 格式有误，请检查双引号、逗号和括号。');
      }
      source = jsonTable(source);
    } else {
      source = delimited(text, sniff(text, name));
    }

    const { rows } = source;
    let { columns } = source;
    requireThat(rows.length && Array.isArray(rows[0]), '没有数据行，请提供二维表格。');
    if (!columns) {
      const temporal = /^\d{1,4}[-/:年]\d{1,2}([:/月-]\d{1,2})?/;
      const firstIsData = rows[0].every(
        (v, i) => missing(v) || numeric(v) !== null || (i === 0 && temporal.test(v))
      );
      if (firstIsData) {
        columns = rows[0].map((_, i) => '列 ' + (i + 1));
        warnings.push('未检测到表头，已按列编号。');
      } else {
        columns = rows.shift();
      }
    }
    requireThat(rows.length, '文件只有表头，请至少提供一行数据。');
    checkSize(columns.length, rows.length);
    columns = normalizeHeaders(columns, warnings);
    let short = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length > columns.length)
        throw new Error('第 ' + (i + 1) + ' 条数据应是数组，且列数不能超过表头。');
      if (row.length < columns.length) short++;
      for (let j = 0; j < columns.length; j++) {
        const v = row[j];
        if (v == null) row[j] = null;
        else if (typeof v === 'string') row[j] = v.trim() || null;
        else if (!Number.isFinite(v))
          throw new Error('第 ' + (i + 1) + ' 条数据的第 ' + (j + 1) + ' 列只能填写文字、有限数字或 null。');
      }
    }
    if (short) warnings.push(short + ' 行数据列数不足，末尾已补为空值。');
    return { columns, rows, warnings };
  }

  function suggest(table) {
    const labels = [],
      units = [],
      candidates = [];
    const counts = [];
    table.columns.forEach((header, i) => {
      const [label, unit] = fieldParts(header);
      labels.push(label);
      let present = 0,
        count = 0,
        percent = 0;
      for (const row of table.rows) {
        if (missing(row[i])) continue;
        present++;
        if (numeric(row[i]) !== null) {
          count++;
          if (/[%％]$/.test(row[i])) percent++;
        }
      }
      counts.push(present);
      units.push(unit || (percent && percent === count ? '%' : ''));
      if (count > 0 && count * 2 >= present) candidates.push(i);
    });
    const axis =
      /^(?:x|t|time|date|datetime|timestamp|index|sample|freq(?:uency)?|时间(?:戳)?|日期(?:时间)?|采[样集]时间|时刻|样本序号|序号|编号|频率|横坐标)$/i;
    let x = -1;
    if (labels.length > 1) {
      x = labels.findIndex((label, i) => counts[i] && axis.test(label));
      if (x < 0) x = counts.findIndex((n) => n);
      if (candidates.length === 1 && candidates[0] === x) {
        x = counts.findIndex((n, i) => n && i !== candidates[0]);
      }
    }
    return { x, ys: candidates.filter((i) => i !== x), labels, units };
  }

  function toDataset(table, mapping) {
    const defaults = suggest(table);
    const { labels, units } = defaults;
    const { x, ys } = mapping ?? defaults;
    const valid = (i) => Number.isInteger(i) && i >= 0 && i < table.columns.length;
    requireThat(x === -1 || valid(x), '请选择有效的横轴列或使用行号。');
    requireThat(Array.isArray(ys) && ys.length > 0 && ys.every(valid), '请至少选择一列数值作为曲线。');
    requireThat(!ys.includes(x) && new Set(ys).size === ys.length, '横轴和数值列不能重复选择。');
    const warnings = [...table.warnings];
    const xs = [];
    const series = ys.map((i) => ({ name: labels[i], unit: units[i], values: [] }));
    let skipped = 0,
      invalid = 0;
    for (let i = 0; i < table.rows.length; i++) {
      const row = table.rows[i];
      let key = x < 0 ? i + 1 : row[x];
      if (empty(key)) {
        skipped++;
        continue;
      }
      if (typeof key === 'string' && !/^[-+]?0\d/.test(key) && !/[%％]$/.test(key)) {
        const n = numeric(key);
        if (n !== null && Math.abs(n) <= Number.MAX_SAFE_INTEGER) key = n;
      }
      xs.push(key);
      ys.forEach((col, k) => {
        const value = numeric(row[col]);
        if (value === null && !missing(row[col])) invalid++;
        series[k].values.push(value);
      });
    }
    requireThat(xs.length, '所选横轴全为空值，请改用行号或选择其他列。');
    for (const s of series) {
      if (!s.values.some(Number.isFinite))
        throw new Error('“' + s.name + '”没有可绘制的数字，请检查数据或取消勾选。');
    }
    if (skipped) warnings.push('已跳过横轴为空的 ' + skipped + ' 行。');
    if (invalid) warnings.push(invalid + ' 个非数字值已按缺失值处理。');
    return { x: xs, xLabel: x < 0 ? '序号' : table.columns[x], series, warnings };
  }

  function csv(dataset) {
    const { x, xLabel, series } = dataset;
    requireThat(
      Array.isArray(x) &&
        Array.isArray(series) &&
        series.length &&
        series.every((s) => Array.isArray(s.values) && s.values.length === x.length),
      '导出时各列的长度必须与横轴相同。'
    );
    function quote(value) {
      if (value == null) return '';
      if (Number.isFinite(value)) return String(value);
      let text = String(value);
      // Prevent a spreadsheet from executing imported labels as formulas.
      if (/^[\t\r\n]|^\s*[=+@-]/.test(text) && numeric(text) === null) text = "'" + text;
      return /[",\r\n;，；\t]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }
    const lines = [[xLabel || 'X', ...series.map((s) => headerWithUnit(s.name, s.unit))].map(quote).join(',')];
    x.forEach((value, i) => lines.push([value, ...series.map((s) => s.values[i])].map(quote).join(',')));
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  root.TZSImport = Object.freeze({ parse, suggest, toDataset, csv });
})(globalThis);
