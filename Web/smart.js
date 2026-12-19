'use strict';
// Controls for the ephemeral smart reader. A copy becomes editable only
// through PageEditor's insert operation, with the same undo and draft history.
const SmartUI = (() => {
  function controls(s) {
    const b = PageUI.button;
    return `<div class="si-view" role="group" aria-label="展示与导出">
    ${window.Mac ? b('image', 'download', '', '导出整页 PNG') : ''}
    ${b('fullscreen', 'expand', '', '切换全屏')}
    ${b('show-all', 'play', '', '轮播页面，每 15 秒切换一次')}
    ${b('present', 'fit', '演示', '隐藏工具栏演示，Esc 返回')}</div>`;
  }
  function header(s) {
    const b = PageUI.button,
      { parent } = s.smart;
    const inside = parent && parent.mode !== 'read';
    const back = inside
      ? '返回编辑'
      : parent
        ? '返回我的页面'
        : s.from === 'stage'
          ? '返回看台'
          : s.from === 'data'
            ? '返回数据'
            : '返回看板';
    const picker =
      !inside && state.projects.length > 1
        ? PageUI.select(
            'project',
            state.projects.map((p) => [p.id, p.name]),
            state.active,
            '切换项目'
          )
        : `<span>${esc(project().name)}</span>`;
    return `<header class="pe-header drag"><div class="pe-header-left"><div class="pe-product"><img src="gate.svg" width="26" alt=""><strong>智能看板</strong></div>
      ${b('exit', 'left', back, back + '  Esc')}</div>
      <div class="pe-header-id" title="${esc(project().name)}">${icon('folder', 14)}${picker}<i></i>${icon('lock', 13)}原始数据只读</div>
      <div class="pe-header-right">
      ${inside ? '' : b('smart-home', 'home', '', '选择项目首页，记住这组指标与配色', '', 'si-home' + (PageRepo.automatic(project()) ? ' active' : ''))}
      ${b('why', 'magic', '选图依据', '查看识别结果、选图依据与缺测情况')}
      <div class="si-adopt">${b('adopt', 'edit', inside ? '加入此页' : '编辑此页', '在编辑器中追加此页副本 ⌘E', '', 'pe-primary')}
      ${s.book.pages.length > 1 ? b('choose-pages', 'chevron', '', '选择多页加入编辑器', '', 'pe-primary') : ''}</div></div></header>`;
  }
  function tabs(s) {
    const { profile, index, skin } = s.smart,
      b = PageUI.button,
      sel = PageUI.select;
    const d = dataFor(s.sourceId),
      g = profile.groups[index];
    const sets = project().datasets;
    const pick = (label, symbol, title, body) =>
      `<label class="si-pick" title="${esc(label + ' · ' + title)}">${icon(symbol, 15)}${body}</label>`;
    const fields =
      pick(
        '数据集',
        'data',
        d.name,
        sets.length > 1
          ? sel(
              'smart-data',
              sets.map((a) => [a.id, a.name]),
              d.id,
              '选择数据集'
            )
          : `<span>${esc(d.name)}</span>`
      ) +
      (profile.groups.length > 1
        ? pick(
            '指标分组',
            'layers',
            g.title,
            sel(
              'smart-group',
              profile.groups.map((a, i) => [i, a.title]),
              index,
              '选择指标分组'
            )
          )
        : '');
    const skins = Object.entries(PageModel.skins).map(([k, v]) => [k, v.name]);
    return `<div class="si-source">${fields}${d.series.length > 1 ? b('smart-find', 'search', '', '查找指标或单位 ⌘F', '', 'si-find') : ''}</div>
    <div class="pe-page-scroll">${s.book.pages.map((p, i) => b('tab', '', esc(p.name), p.name + '　← → 切页', `data-id="${p.id}" aria-pressed="${p.id === s.book.active}"`, p.id === s.book.active ? 'is-on' : '')).join('')}</div>
    ${b('xy-new','xy','二维图','任选两列绘制二维图并加入草稿')}
    <div class="si-palette">${pick('配色', 'palette', PageModel.skins[skin].name, sel('smart-skin', skins, skin, '切换配色'))}</div>${controls(s)}`;
  }
  function why(s) {
    const { profile: p, reasons, index } = s.smart,
      g = p.groups[index],
      d = dataFor(s.sourceId);
    const n = (v) => v.toLocaleString('zh-CN');
    const blocks = reasons
      .map(({ title, body }) => `<div class="si-reason"><b>${esc(title)}</b><p>${esc(body)}</p></div>`)
      .join('');
    const rows = g.indices
      .map((k) => {
        const a = p.stats[k],
          name = seriesLabel(d.series[k]),
          pct = (a.count / p.rows) * 100;
        return `<tr><td title="${esc(name)}">${esc(name)}</td><td>${a.identifier ? '标识' : !a.count ? '空列' : a.constant ? '常量' : a.sparse ? '稀疏' : a.nonnegative ? '非负' : '含负值'}</td>
      <td>${n(a.count)}</td><td>${n(a.missing)}</td><td><span class="si-bar"><i style="width:${pct}%"></i></span> ${+pct.toFixed(1)}%</td></tr>`;
      })
      .join('');
    const info =
      p.cols > g.indices.length
        ? '当前分组列出 ' + g.indices.length + ' 个指标，其余指标可从分组菜单查看。'
        : '';
    dialog(
      '选图依据',
      `<div class="si-analysis"><div class="si-id-row">${icon('magic', 24)}<div><h3>${esc(d.name)}</h3>
      <span>${p.label}　·　${n(p.rows)} 行　·　${n(p.cols)} 个数值列　·　${n(p.groups.length)} 组</span></div></div>
      ${blocks}<h3>${esc(g.title)} <small>实测覆盖</small></h3>
      <table><thead><tr><th>指标</th><th>类型</th><th>有效</th><th>缺测</th><th>完整率</th></tr></thead><tbody>${rows}</tbody></table>
      <p>${info}分析与排版在此 Mac 本地完成。自动页随数据刷新，已保存的版式保持不变。</p>
      <div class="si-actions">${PageUI.button('smart-raw', 'lock', '查看原始数据')}${btn('check', 'close', '知道了', 'primary')}</div></div>`,
      '',
      null,
      'wide pe-dialog si-dialog'
    );
  }
  function choose(s, space, adopt) {
    const items = s.book.pages
      .map(
        (
          p
        ) => `<label class="si-choice"><input type="checkbox" value="${p.id}" ${space >= s.book.pages.length || p.id === s.book.active ? 'checked' : ''}>
      <span>${esc(p.name)}</span><small>${p.items.length} 个组件</small></label>`
      )
      .join('');
    dialog(
      '加入页面编辑器',
      `<p>在已有页面后追加可编辑的副本。原页面保留，还能加入 ${space} 页。</p>
    <div class="si-choices">${items}</div>`,
      '加入所选页面',
      () => {
        const ids = $$('.si-choice input:checked', modal).map((e) => e.value);
        if (!ids.length || ids.length > space) throw Error('请选择 1 至 ' + space + ' 个页面。');
        close();
        adopt(ids);
      },
      'pe-dialog si-dialog'
    );
  }
  function home(s, saveChoice) {
    const p = project(),
      record = PageRepo.get(),
      { data, profile, index, skin } = s.smart,
      g = profile.groups[index];
    const original = PageRepo.personal(p) ? 'personal' : PageRepo.automatic(p) ? 'smart' : 'normal';
    const choice = (k, title, description) =>
      `<label class="si-choice"><input type="radio" name="si-start" value="${k}" ${k === original ? 'checked' : ''}><div><b>${esc(title)}</b><p>${esc(description)}</p></div></label>`;
    dialog(
      '项目首页',
      `<p>进入「${esc(p.name)}」时打开哪一页？切换首页会保留已发布的页面和草稿。</p>${choice('smart', '当前智能看板', data.name + '　·　' + g.title + '　·　' + PageModel.skins[skin].name)}
      ${record.published ? choice('personal', '我的页面', '使用已保存的个人版式。') : ''}
      ${choice('normal', '常规看板', '沿用项目的基础看板或全景看台。')}`,
      '保存设置',
      async () => {
        const option = $('input[name="si-start"]:checked', modal).value;
        const smart =
          option === 'smart'
            ? { dataId: data.id, skin, kind: g.kind, indices: g.indices }
            : option === 'personal' && record.smart
              ? record.smart
              : null;
        await saveChoice({ home: option === 'personal', smart });
      },
      'pe-dialog si-dialog'
    );
  }
  function find(s, onChoose) {
    const { data: d, profile } = s.smart;
    const names = d.series.map((v, i) => [v.name, v.unit, String(i + 1)].join(' ').toLocaleLowerCase());
    dialog(
      '查找指标',
      `<div class="si-search"><label>${icon('search', 17)}
      <input type="search" autofocus autocomplete="off" spellcheck="false" maxlength="104" aria-label="查找指标或单位" placeholder="输入指标名、单位或列号"></label>
      <div class="si-count-line"><span role="status"></span><small>↑ ↓ 选择　回车聚焦</small></div>
      <div class="si-results" aria-label="可查看的指标"></div></div>`,
      '',
      null,
      'pe-dialog si-dialog'
    );
    const input = $('.si-search input', modal),
      result = $('.si-results', modal),
      count = $('.si-count-line span', modal);
    let index = 0;
    function highlight() {
      $('.is-on', result)?.classList.remove('is-on');
      const row = result.children[index];
      row?.classList.add('is-on');
      row?.scrollIntoView({ block: 'nearest' });
    }
    function list() {
      const words = input.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      const matches = names.flatMap((title, i) => (words.every((word) => title.includes(word)) ? [i] : []));
      if (/^\d+$/.test(input.value.trim()))
        matches.sort((i, j) => Number(j + 1 === +input.value) - Number(i + 1 === +input.value));
      count.textContent = matches.length + ' / ' + names.length + ' 个指标';
      result.innerHTML =
        matches
          .map((i) => {
            const label = seriesLabel(d.series[i]),
              stats = profile.stats[i];
            return `<button type="button" title="${esc(label)}" data-focus-col="${i}"><small>${i + 1}</small><span>${esc(label)}</span><small>${stats.identifier ? '标识列' : stats.count + ' 条实测'}</small>${icon('right', 14)}</button>`;
          })
          .join('') || '<p>没有匹配项，可换用单位或部分名称。</p>';
      index = 0;
      result.scrollTop = 0;
      highlight();
    }
    function choose(row) {
      if (!row?.matches('button[data-focus-col]')) return;
      const key = +row.dataset.focusCol;
      close();
      onChoose(key);
    }
    result.onclick = (e) => choose(e.target.closest('button'));
    input.oninput = list;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        choose(result.children[index]);
        return;
      }
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        index = PageGrid.bound(index + (e.key === 'ArrowUp' ? -1 : 1), 0, result.children.length - 1);
        highlight();
      }
    };
    list();
    input.focus();
  }
  return { controls, header, tabs, why, choose, home, find };
})();
