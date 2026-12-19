// Automatic import uses explicit column types. The caller persists the proposed
// workspace in a single write before acknowledging the source file.
((root) => {
  'use strict';

  const fields = new Set([
    'version',
    'requestId',
    'projectId',
    'project',
    'createProject',
    'dataset',
    'mode',
    'columns',
    'rows',
    'autoChart',
  ]);
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const validString = (s) => typeof s === 'string' && s.trim() !== '' && !/[\uD800-\uDFFF]/u.test(s);
  const name = (s, size) => validString(s) && s === s.trim() && s.length <= size;

  function fail(code, message) {
    throw Object.assign(new Error(message), { code });
  }

  function resolveProject(state, req) {
    if (has(req, 'projectId') === has(req, 'project')) {
      fail('INVALID_PROJECT', 'project 和 projectId 必须且只能填写一个。');
    }
    const byId = has(req, 'projectId');
    if (byId) {
      if (typeof req.projectId !== 'string' || !uuid.test(req.projectId))
        fail('INVALID_PROJECT', 'projectId 必须是项目的 UUID。');
      if (has(req, 'createProject')) fail('INVALID_PROJECT', '使用 projectId 时请去掉 createProject。');
    } else if (!name(req.project, 40)) {
      fail('INVALID_PROJECT', 'project 须为 1 至 40 个字符的项目名，首尾不能留空格。');
    }
    const matches = state.projects.filter((p) =>
      byId ? p.id.toLowerCase() === req.projectId.toLowerCase() : p.name === req.project
    );
    if (matches.length > 1) fail('AMBIGUOUS_PROJECT', '匹配到多个项目，请核对 projectId。');
    if (matches.length) return matches[0];
    if (!req.createProject) fail('PROJECT_NOT_FOUND', '找不到目标项目，请核对名称或项目 ID。');
    return makeProject(req.project, '#73bbad');
  }

  function convert(req, old) {
    const { columns, rows } = req;
    if (!Array.isArray(columns) || columns.length < 2 || columns.length > 256)
      fail('INVALID_COLUMNS', 'columns 需要包含横轴及数值列，共 2 至 256 列。');
    if (columns.some((s) => !name(s, 100)) || new Set(columns).size !== columns.length)
      fail('INVALID_COLUMNS', '列名须唯一、非空、首尾无空格，每列最多 100 个字符。');
    if (!Array.isArray(rows) || !rows.length) fail('INVALID_ROWS', 'rows 需要至少一行数据。');
    const append = old && req.mode === 'append';
    const count = rows.length + (append ? old.x.length : 0);
    if (count > 100000 || count * columns.length > 1000000)
      fail('DATA_LIMIT', '更新后数据不能超过 10 万行或 100 万个数据格。');

    // Reuse the manual importer's unit syntax, but never infer or coerce values.
    const { labels, units } = root.TZSImport.suggest({ columns, rows: [] });
    if (
      old &&
      (old.xLabel !== columns[0] ||
        (old.series.length !== columns.length - 1 &&
          !(req.extendGroups === true && old.series.length < columns.length - 1)) ||
        old.series.some((s, i) => s.name !== labels[i + 1] || s.unit !== units[i + 1]))
    ) {
      fail('COLUMN_MISMATCH', '横轴、数值列的名称、单位和顺序必须与原数据一致。');
    }
    const x = new Array(rows.length);
    const series = columns.slice(1).map((_, j) => ({
      name: labels[j + 1],
      unit: units[j + 1],
      values: new Array(rows.length),
    }));
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length !== columns.length)
        fail('ROW_WIDTH', '第 ' + (i + 1) + ' 行必须恰有 ' + columns.length + ' 列。');
      if (!Number.isFinite(row[0]) && !validString(row[0]))
        fail('INVALID_X', '第 ' + (i + 1) + ' 行的横轴必须为有限数字或非空字符串。');
      x[i] = row[0];
      for (let j = 1; j < columns.length; j++) {
        if (row[j] !== null && !Number.isFinite(row[j]))
          fail('INVALID_VALUE', '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列只能填有限数字或 null。');
        series[j - 1].values[i] = row[j];
      }
    }
    series.forEach((s, j) => {
      if (req.version === 1 && !s.values.some(Number.isFinite))
        fail('EMPTY_SERIES', '本批次的第 ' + (j + 2) + ' 列缺少有效数字。');
      if (append) s.values = old.series[j].values.concat(s.values);
    });
    return {
      ...old,
      id: old?.id ?? uid(),
      name: req.dataset,
      xLabel: columns[0],
      x: append ? old.x.concat(x) : x,
      series,
    };
  }

  function applyRequest(state, req, digest) {
    const { requestId, dataset, mode } = req;
    // The request ID namespace spans all projects and persists across renames.
    // Computed keys and own-property checks also support IDs such as "__proto__".
    const receipts = state.receipts ?? {};
    if (has(receipts, requestId)) {
      const prior = receipts[requestId];
      if (prior.digest !== digest)
        fail('REQUEST_CONFLICT', '该 requestId 已用于不同内容，请为新批次生成新 ID。');
      return { next: state, result: { ...prior.result, status: 'duplicate' } };
    }

    const snapshot = req.version === 2;
    if (req.version !== 1 && !snapshot) fail('UNSUPPORTED_VERSION', '自动导入支持 v1 表格和 v2 只读报告。');
    if (snapshot && !has(req, 'report')) fail('UNSUPPORTED_VERSION', 'v2 只接收带 report 的快照。');
    const extra = Object.keys(req).find((k) =>
      !fields.has(k) && !(snapshot && (k === 'report' || k === 'extendGroups')));
    if (extra !== undefined) fail('UNKNOWN_FIELD', '不支持字段「' + extra.slice(0, 100) + '」。');
    if (has(req, 'extendGroups') && req.extendGroups !== true)
      fail('INVALID_FLAG', '如需追加趋势分组，请将 extendGroups 设为 true。');
    for (const flag of ['autoChart', 'createProject']) {
      if (has(req, flag) && typeof req[flag] !== 'boolean') fail('INVALID_FLAG', flag + ' 必须为布尔值。');
    }
    if (!name(dataset, 60)) fail('INVALID_DATASET', 'dataset 须为 1 至 60 个字符的数据名，首尾不能留空格。');
    if (snapshot ? mode !== 'snapshot' : !['create', 'append', 'replace'].includes(mode))
      fail('INVALID_MODE', 'v1 可用 create、append、replace。v2 仅接受 snapshot。');
    if (snapshot && has(req, 'autoChart')) fail('INVALID_FLAG', 'v2 使用 report.panels 指定初始图表。');

    const p = resolveProject(state, req);
    const matches = p.datasets.filter((d) => d.name === dataset);
    if (matches.length > 1) fail('AMBIGUOUS_DATASET', '项目中存在多组同名数据。');
    const old = matches[0];
    if (old && Boolean(old.report) !== snapshot) fail('DATASET_TYPE', '报告快照与普通数据集不能相互覆盖。');
    if (mode === 'create' && old) fail('DATASET_EXISTS', '此项目中已存在同名数据，无法新建。');
    if (mode === 'replace' && !old) fail('DATASET_NOT_FOUND', '此项目中没有可替换的同名数据。');
    const data = convert(req, old);
    if (snapshot) {
      root.TZSReports.validate(req.report, data, old?.report, req.extendGroups ? old?.series.length : undefined);
      data.report = req.report;
    }
    const added =
      old || req.autoChart === false
        ? []
        : snapshot
          ? root.TZSReports.cards(data)
          : groupCharts(data).slice(0, 20);
    const updated = {
      ...p,
      ...(!state.projects.includes(p) ? { autoHome: req.autoChart !== false, openStage: false } : {}),
      datasets: old ? p.datasets.map((d) => (d === old ? data : d)) : [data, ...p.datasets],
      cards: old
        ? p.cards.map((c) => {
            // A paired view always keeps its chosen X window, including on short snapshots.
            if (c.dataId !== data.id || c.type === 'xy') return c;
            const updated = c.range >= data.x.length ? { ...c, range: 0 } : c;
            return snapshot ? root.TZSReports.refresh(updated, data) : updated;
          })
        : [...added, ...p.cards],
    };
    const projects = state.projects.includes(p)
      ? state.projects.map((item) => (item === p ? updated : item))
      : [updated, ...state.projects];
    const result = {
      status: 'imported',
      requestId,
      projectId: p.id,
      project: p.name,
      dataset,
      mode,
      rows: req.rows.length,
      totalRows: data.x.length,
    };
    return {
      next: { ...state, projects, receipts: { ...receipts, [requestId]: { digest, result: { ...result } } } },
      result,
    };
  }

  function plan(state, text, digest) {
    let req;
    if (typeof text !== 'string') fail('INVALID_JSON', '请提供 UTF-8 JSON 请求。');
    try {
      req = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      fail('INVALID_JSON', 'JSON 格式有误，请检查引号、逗号和括号。');
    }
    if (!req || typeof req !== 'object' || Array.isArray(req))
      fail('INVALID_REQUEST', '每个文件须包含一个 JSON 对象。');
    if (typeof req.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(req.requestId))
      fail('INVALID_REQUEST_ID', 'requestId 须为 1 至 96 位英文字母、数字、下划线或连字符。');
    try {
      if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/i.test(digest))
        fail('INVALID_DIGEST', '缺少有效的文件校验值。');
      return applyRequest(state, req, digest.toLowerCase());
    } catch (err) {
      if (!err.code)
        err = Object.assign(new Error('自动导入处理异常，未更新数据。'), { code: 'IMPORT_ERROR' });
      err.requestId = req.requestId;
      throw err;
    }
  }
  root.TZSAuto = Object.freeze({ plan });
})(globalThis);
