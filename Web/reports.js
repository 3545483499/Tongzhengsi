'use strict';
// An annotated snapshot is still data. No markup, file access or executable templates from a sender.
((root) => {
  function check(ok, message) {
    if (!ok) throw Object.assign(new Error(message), {code: 'INVALID_REPORT'});
  }
  function shape(item, names) {
    const keys = names.split(' ');
    check(item && typeof item === 'object' && !Array.isArray(item) &&
      Object.keys(item).length === keys.length && keys.every(k => Object.hasOwn(item, k)),
      '报告字段应为 ' + keys.join('、'));
  }
  function list(a, max, min = 0) {
    check(Array.isArray(a) && a.length >= min && a.length <= max, '报告数组长度不符合要求。');
    return a;
  }
  function text(s, max, blank = false) {
    check(typeof s === 'string' && s.length <= max && (blank || s.trim()) && !/[\uD800-\uDFFF]/u.test(s),
          '报告文本为空、过长或编码有误。');
  }
  const iso = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  function validate(r, d, previous, extendFrom) {
    shape(r, 'panels');
    for (const panel of list(r.panels, 20, 1)) {
      const trend = panel.kind === 'trend';
      let fields = trend ? 'groups' : 'maximum columns rows empty';
      if (trend) for (const key of ['connectNulls', 'dailyTicks']) {
        if (!Object.hasOwn(panel, key)) continue;
        check(typeof panel[key] === 'boolean', '趋势图显示选项须为布尔值。');
        fields += ' ' + key;
      }
      shape(panel, 'kind title caption width ' + fields);
      check(['trend','bars','matrix'].includes(panel.kind) && [1,2].includes(panel.width), '图表类型或宽度有误。');
      text(panel.title, 60); text(panel.caption, 600, true);
      if (trend) {
        for (const group of list(panel.groups, 6, 1)) {
          const estimates = Object.hasOwn(group, 'estimates');
          const compare = Object.hasOwn(group, 'comparison');
          const notes = Object.hasOwn(group, 'showNotes');
          if (notes) check(typeof group.showNotes === 'boolean', 'showNotes 须为布尔值。');
          shape(group, 'title indices cells' + (estimates ? ' estimates' : '') + (compare ? ' comparison' : '')
            + (notes ? ' showNotes' : ''));
          text(group.title, 60);
          check(Array.isArray(group.indices) && group.indices.length >= 1 && group.indices.length <= TZSSeries.max,
            '趋势图每组支持 1 至 ' + TZSSeries.max + ' 条曲线，更多曲线请分组提供。');
          const sel = group.indices;
          check(new Set(sel).size === sel.length && sel.every(i => Number.isInteger(i) && i >= 0 && i < d.series.length),
                '折线图必须指向不同且有效的数值列。');
          if (compare) {
            const options = group.comparison;
            shape(options, 'label order digits note');
            text(options.label, 30);
            text(options.note, 120, true);
            check(Number.isInteger(options.order) && options.order >= 0 && options.order <= 999 &&
              Number.isInteger(options.digits) && options.digits >= 0 && options.digits <= 6,
              '对比排序或小数位数无效。');
            check(panel.dailyTicks && d.x.every((s, i) => iso(s) && (!i || s >= d.x[i - 1])),
              '对比需要按日期排列的逐日横轴。');
          }
          if (estimates) {
            check(panel.dailyTicks && d.x.every((s, i) => iso(s) && (!i || s > d.x[i - 1])),
                  '试算需要严格递增的逐日日期轴。');
            const actual = new Map(d.x.map((s, i) => [s, i]));
            let previous = '';
            for (const row of list(group.estimates, 10000, 1)) {
              shape(row, 'date cells');
              check(iso(row.date) && row.date >= d.x[0] && row.date > previous, '试算日期应递增且不早于起点。');
              previous = row.date;
              const i = actual.get(row.date);
              list(row.cells, sel.length, sel.length).forEach((cell, j) => {
                if (cell === null) return;
                shape(cell, 'value note'); text(cell.note, 120);
                check(Number.isFinite(cell.value) && (i === undefined || d.series[sel[j]].values[i] === null),
                      '试算必须为有限数值，不能覆盖实测。');
              });
            }
          }
          list(group.cells, d.x.length, d.x.length).forEach((row, i) => {
            list(row, sel.length, sel.length).forEach((meta, k) => {
              if (meta === null) {
                check(d.series[sel[k]].values[i] === null, '有数值的点须有读数标注。');
                return;
              }
              const counted = compare && Object.hasOwn(meta, 'samples');
              shape(meta, counted ? 'note samples' : 'note'); text(meta.note, 120, true);
              if (counted) check(Number.isSafeInteger(meta.samples) && meta.samples >= 0 &&
                (!meta.samples || Number.isFinite(d.series[sel[k]].values[i])), '对比样本数无效。');
            });
          });
        }
      } else {
        const matrix = panel.kind === 'matrix';
        check(Number.isFinite(panel.maximum) && panel.maximum > 0, '量表上限有误。');
        text(panel.empty, 300);
        list(panel.columns, matrix ? d.x.length : 8, matrix ? d.x.length : 1).forEach(c => text(c, 80));
        if (matrix) check(panel.columns.every((s, i) => s === String(d.x[i])), '矩阵列与横轴不一致。');
        for (const row of list(panel.rows, 1000)) {
          shape(row, 'label cells'); text(row.label, 150);
          for (const cell of list(row.cells, panel.columns.length, panel.columns.length)) {
            if (cell === null) continue;
            shape(cell, 'value note'); text(cell.note, 120, true);
            check(cell.value === null || (Number.isFinite(cell.value) && cell.value >= 0 &&
                  cell.value <= panel.maximum), '单元格数值须在量表范围内。');
          }
        }
      }
    }
    if (!previous) return;
    const mismatch = '报告原有图表、分组与列对应关系须保持不变。';
    check(previous.panels.length === r.panels.length, mismatch);
    // Only opt-in full snapshots can append columns. New groups must bind the
    // entire suffix exactly once, in column order. Existing bindings never move.
    let next = extendFrom ?? d.series.length;
    previous.panels.forEach((panel, i) => {
      const incoming = r.panels[i];
      check(incoming.kind === panel.kind, mismatch);
      if (panel.kind !== 'trend') return;
      panel.groups.forEach((group, j) => {
        check(JSON.stringify(incoming.groups[j]?.indices) === JSON.stringify(group.indices), mismatch);
      });
      for (const group of incoming.groups.slice(panel.groups.length)) {
        for (const column of group.indices) check(column === next++, mismatch);
      }
    });
    check(next === d.series.length, '新增列须按顺序且仅一次绑定到末尾新增的趋势分组。');
  }
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  }
  function availableGroup(p,d) {
    const i = p.groups?.findIndex(g=>g.indices.some(k=>d.series[k].values.some(Number.isFinite)));
    return i > 0 ? i : 0;
  }
  function cards(d) {
    return d.report.panels.map((panel, i) => {
      const groupIndex = availableGroup(panel,d);
      return {
        ...makeCard(d, panel.title, panel.kind === 'trend' ? 'line' : panel.kind,
                    panel.groups?.[groupIndex].indices || [], panel.kind === 'matrix' ? 0 : i % 8, panel.width),
        panelIndex: i, groupIndex, display: 'visual', followData: true,
      };
    });
  }
  function refresh(c,d) {
    const p=panel(c,d);
    if(!p?.groups || !c.followData) return c;
    const i=availableGroup(p,d);
    return i===c.groupIndex?c:{...c,groupIndex:i,indices:[...p.groups[i].indices]};
  }
  const panel = (c,d) => d?.report?.panels[c.panelIndex];
  // A cross-group view stores only the chosen column IDs in the card. Look
  // up notes in their original positions, including after a new snapshot.
  const custom = new WeakMap();
  function group(c,d) {
    const p = panel(c,d);
    if (c.groupIndex !== -1 || !p?.groups) return p?.groups?.[c.groupIndex];
    const cached = custom.get(c);
    if (cached?.panel === p && cached.indices === c.indices) return cached;
    const refs = new Map(), forecasts = new Map();
    const g = { title:'自选曲线', panel:p, indices:c.indices, refs, showNotes:false };
    for (const source of p.groups) {
      const pairs = [];
      source.indices.forEach((key,j) => {
        const pos = c.indices.indexOf(key);
        if (pos < 0 || refs.has(key)) return;
        refs.set(key, {source,j});
        pairs.push([pos,j]);
      });
      if (!pairs.length) continue;
      g.showNotes ||= !!source.showNotes;
      for (const row of source.estimates || []) {
        for (const [pos,j] of pairs) {
          if (!row.cells[j]) continue;
          if (!forecasts.has(row.date)) forecasts.set(row.date, Array(c.indices.length).fill(null));
          forecasts.get(row.date)[pos] = row.cells[j];
        }
      }
    }
    if (forecasts.size) g.estimates = [...forecasts.keys()].sort().map(date=>({date,cells:forecasts.get(date)}));
    custom.set(c,g);
    return g;
  }
  const cell = (c,d,index,key) => {
    const g = group(c,d);
    if (g?.refs) {
      const ref = g.refs.get(key);
      return ref?.source.cells[index]?.[ref.j];
    }
    return g?.cells[index]?.[g.indices.indexOf(key)];
  };

  // Read-only calendar projection for display. Never put an estimate in a measured series.
  const projections = new WeakMap();
  function projectDates(c,d) {
    const g = group(c,d);
    if (!g?.estimates || c.type !== 'line' || c.hideEstimates) return d;
    if (projections.has(g)) return projections.get(g);
    const actual = new Map(d.x.map((s,i)=>[s,i]));
    const forecasts = new Map(g.estimates.map(r=>[r.date,r.cells]));
    const x = [...new Set([...d.x,...forecasts.keys()])].sort();
    const series = d.series.map((s,k)=>g.indices.includes(k)
      ? {...s,values:x.map(t=>s.values[actual.get(t)] ?? null)} : s);
    const estimateRows = x.map(t=>forecasts.get(t));
    const projection = {...d,x,series,estimateRows,actual,original:d};
    projections.set(g,projection);
    return projection;
  }
  function reading(c,d,i,k) {
    const index = d.original ? d.actual.get(d.x[i]) : i;
    const observed = index === undefined ? undefined : cell(c,d.original||d,index,k);
    const estimate = d.estimateRows?.[i]?.[group(c,d).indices.indexOf(k)];
    return {estimate, note:estimate?.note || observed?.note || ''};
  }
  function inspect(c,d,index) {
    d = projectDates(c,d);
    const g=group(c,d);
    if (!g || index < 0 || index >= d.x.length) return;
    const sections=g.indices.map((key,j)=>{
      const s=d.series[key], v=s.values[index], info=reading(c,d,index,key);
      const title=esc(s.name), detail=esc(info.note);
      const label=info.estimate?'试算 '+esc(info.estimate.value)+' '+esc(s.unit):v===null?'未评估':esc(v)+' '+esc(s.unit);
      return `<div class="rs-point"><b>${title}</b><span>${label}</span><small>${detail}</small></div>`;
    }).join('');
    dialog(esc(g.title)+' · '+esc(d.x[index]),`<div class="rs-points">${sections}</div>`,'',null,'wide');
  }
  function panelCell(d,c,block,row,col,visual) {
    const p=panel(c,d);
    if (block===null) return '<span class="rs-blank" aria-label="未测"></span>';
    const heat=p.kind==='matrix', number=block.value;
    const value=number===null?'':String(number);
    const percent=number===null?0:100*(number/p.maximum);
    const tone=heat ? Chart.col(c,percent >= 60 ? 1 : 0) : Chart.col(c,col);
    const bg=visual&&heat&&number!==null?'background:color-mix(in srgb,'+tone+' '+(14+Math.abs(percent-50)*.55)+'%,var(--card));':'';
    const caption=value+(value&&block.note?' · ':'')+block.note;
    return `<div class="rs-cell ${number===null?'rs-unrated':''}" title="${esc(p.rows[row].label+' · '+p.columns[col]+' · '+caption)}" style="${bg}">
      ${!heat&&visual?`<i class="rs-track ${number===null?'missing':''}"><b style="width:${percent}%;background:${tone}"></b></i>`:''}
      <span>${esc(caption||'未评估')}</span></div>`;
  }
  function panelBody(c,d,p) {
    if (!p.rows.length) return `<div class="rs-empty">${esc(p.empty)}</div>`;
    const heat=p.kind==='matrix', visual=c.display!=='table';
    const start=heat && c.range ? Math.max(0,p.columns.length-c.range) : 0;
    const body=p.rows.map((row,i)=>`<tr><th>${esc(row.label)}</th>${row.cells.slice(start).map((x,col)=>
      `<td>${panelCell(d,c,x,i,col+start,visual)}</td>`).join('')}</tr>`).join('');
    return `<div class="rs-grid ${heat?'rs-heat':'rs-bars'}"><table><thead><tr><th>项目</th>${p.columns.slice(start).map(k=>`<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function tile(c,d,big,h,grip,actions) {
    const p=panel(c,d), groupNow=group(c,d);
    const toggle=groupNow?.estimates && c.type==='line'?`<div class="segments">${['实测＋试算','仅实测'].map((t,i)=>
      `<button data-act="estimates" data-index="${i}" class="${!!c.hideEstimates===!!i?'active':''}">${t}</button>`).join('')}</div>`:'';
    if (groupNow) d=projectDates(c,d);
    const options=groupNow && (p.groups.length>1 || c.groupIndex===-1)?`<div class="segments">${p.groups.map((g,i)=>
      `<button data-act="report-group" data-index="${i}" class="${c.groupIndex===i?'active':''}">${esc(g.title)}</button>`).join('')}</div>`:'';
    const choose=groupNow && (p.groups.length>1 || p.groups[0].indices.length>9)
      ? btn('line','report-lines',c.groupIndex===-1?'自选 '+c.indices.length+' 条':'选线','small') : '';
    const ranges=groupNow && zoom[c.id] ? btn('reset','unzoom','还原','small'):
      groupNow || p.kind==='matrix'?Chart.ranges(c,d):'';
    const xIndex=d.x.length-1;
    const secondary=groupNow?`<div class="rs-trend">
        <div class="legends${c.indices.length>9?' many-lines':''}">${Chart.legend(c,d,h)}</div>
        <div class="plot" aria-label="${esc(c.title)}"></div>
        <div class="rs-dates"><span>按日期查看</span>
        <select aria-label="按横轴查询" data-query="${c.id}">${opts(d.x.map((x,i)=>[i,x]),xIndex)}</select>
        ${btn('book','report-sample','查看读数','small')}</div>
      </div>`:panelBody(c,d,p);
    return `<article data-card="${c.id}" class="sheet chart rs-panel ${!big&&c.width===1?'half':''} ${big?'big':''}">
      <div class="chart-head" ${grip}><h2>${headingSymbol(c)}<span title="${esc(c.title)}">${esc(c.title)}</span></h2>
      <div class="chart-actions">${options}${choose}${toggle}${ranges}${big?'':ico('expand','expand','放大查看')}${actions}</div></div>
      <p class="rs-caption">${esc(p.caption)}</p>${secondary}</article>`;
  }
  function form(c,d) {
    const p=panel(c,d),trend=p.kind==='trend';
    const modes=trend?[['line','折线'],['scatter','散点'],['bar','柱状']]:
      [['visual',p.kind==='matrix'?'热力图':'条形图'],['table','数值表']];
    dialog('调整卡片样式',
      `<div class="field">数据来源 <span class="source-lock">${icon('lock',12)}只读</span><p>${esc(d.name+' · '+p.title)}</p></div>
      <div class="form-grid"><label class="field">展示方式<select id="rs-mode">${opts(modes,trend?c.type:c.display)}</select></label>
      <label class="field">卡片宽度<select id="rs-width">${opts([[2,'整行'],[1,'半行']],c.width)}</select></label></div>
      <label class="field">标题<input type="text" maxlength="60" id="ctitle" value="${esc(c.title)}"></label>
      <div class="field">卡片图标${symbolPicker(c.symbol)}</div>
      <div class="field">起始颜色${swatches(Array.from({length:9},(_,i)=>'var(--color-'+(i+1)+')'),c.color)}</div>`,
      '保存',()=>{
        if(trend)c.type=$('#rs-mode').value;
        else c.display=$('#rs-mode').value;
        c.color=+$('[name=tone]:checked').value;
        c.symbol=$('[name=symbol]:checked').value;
        c.title=$('#ctitle').value.trim()||p.title;
        c.width=+$('#rs-width').value;
        close();commit();
      },'wide');
  }
  function select(c,d,i) {
    const panelNow=panel(c,d);
    if(!panelNow?.groups?.[i])return;
    c.groupIndex=i;c.indices=[...panelNow.groups[i].indices];c.followData=false;
    delete hiddenSeries[c.id];delete zoom[c.id];save();refreshCard(c);
  }
  function chooseLines(c,d,big) {
    const p = panel(c,d), seen = new Set();
    const lists = p.groups.map(g => {
      const choices = g.indices.filter(k => !seen.has(k) && seen.add(k));
      if (!choices.length) return '';
      return `<section><h3>${esc(g.title)}</h3><div class="checks">${choices.map(k => {
        const label = esc(seriesLabel(d.series[k]));
        return `<label class="inline" title="${label}"><input type="checkbox" value="${k}" ${c.indices.includes(k)?'checked':''}><span>${label}</span></label>`;
      }).join('')}</div></section>`;
    }).join('');
    dialog('选择曲线', `<div class="field">${linePickerHeader()}<div id="ys" class="rs-choices">${lists}</div></div>`,
      '应用到图表', () => {
        const keys = selectedKeys($('#ys'));
        if (!keys.length || keys.length>TZSSeries.max || keys.some(k=>!seen.has(k))) throw Error('请选择 1 至 '+TZSSeries.max+' 条曲线。');
        const match = p.groups.findIndex(g=>g.indices.join()===keys.join());
        close();
        if (match >= 0) select(c,d,match);
        else {
          c.groupIndex=-1; c.indices=keys; c.followData=false;
          delete hiddenSeries[c.id]; delete zoom[c.id]; save(); refreshCard(c);
        }
        if (big) expandChart(c);
      },'wide');
    $('#ys').onchange=()=>updatePicker(d);
    updatePicker(d);
  }
  function restore(d) {
    const p=project(), missing=cards(d).filter(c=>!p.cards.some(old=>old.dataId===d.id&&old.panelIndex===c.panelIndex));
    if(!missing.length){toast('报告图表已全部显示');return}
    p.cards.push(...missing);view='dashboard';commit(true);
  }
  root.TZSReports=Object.freeze({validate,freeze,cards,refresh,panel,group,cell,reading,projectDates,panelBody,tile,inspect,form,select,chooseLines,restore});
})(globalThis);
