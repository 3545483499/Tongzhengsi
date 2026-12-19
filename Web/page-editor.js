'use strict';
const PageEditor = (() => {
  const M = PageModel,
    G = PageGrid,
    A = TZSArrangement,
    U = PageUI,
    Scene = PageScene,
    R = PageRepo,
    B = U.button;
  let s = null,
    cycle;
  const current = () => s.book.pages.find((p) => p.id === s.book.active);
  const selected = () => current().items.find((q) => q.id === s.ids[0]);
  const source = () => M.binding(dataFor(s.sourceId) || project().datasets[0], s.columns);
  const active = () => view === 'pages' && s && s.projectId === state.active;
  const editing = () => active() && s.mode === 'edit';
  const smart = () => active() && s.mode === 'smart';
  let requestId = 0;
  const onFailure = (e) => problem(e instanceof Error ? e : Error(String(e)));
  let menuEnabled = false;
  function syncMenu() {
    if (!window.Mac) return;
    const canvas = Boolean(
      editing() && !modal.open && !document.activeElement?.matches('input,textarea,select')
    );
    if (menuEnabled === canvas) return;
    menuEnabled = canvas;
    Mac.call('editorKeys', { canvas }).catch(onFailure);
  }
  function scheduleMenu() {
    queueMicrotask(syncMenu);
  }
  function fromStage() {
    const stage = Stage.composition();
    const d = dataFor(stage?.dataId || project().stage?.dataset) || project().datasets[0];
    const cols = stage?.indices || (d && Stage.savedGroup(d)?.indices);
    return { stage, source: M.binding(d, cols) };
  }
  function initialize(book, mode, from, selection, stageShape) {
    const pg = book.pages.find((q) => q.id === book.active);
    const lead = pg.items.find((q) => ['chart','xy'].includes(q.kind) && !q.mute) || pg.items.find((q) => !q.mute);
    const row = R.get();
    return {
      projectId: state.active,
      mode,
      book: M.clone(book),
      from,
      stageShape,
      ids: lead ? [lead.id] : [],
      right: lead ? 'item' : 'page',
      left: 'components',
      sourceId: selection.d?.id,
      columns: selection.indices.slice(),
      showGrid: true,
      zoom: 0,
      scroll: 0,
      home: row.published ? row.home : !row.smart,
      leftHidden: false,
      rightHidden: false,
      dirty: false,
      undo: [],
      redo: [],
      clipboard: [],
      editGroup: null,
      revision: 0,
      persisted: 0,
      search: '',
      writing: false,
      error: '',
      timer: null,
      saving: null,
    };
  }
  // Keep the active editor (including an unsaved undo stack) suspended while
  // the user explores a generated book. Racing source changes can complete
  // out of order, so obsolete results must never replace the current screen.
  async function openSmart(id, options = {}) {
    if (s?.writing || PageDrag.busy || modal.open) return;
    const previous = active() ? s : null;
    const wasSmart = smart(),
      old = wasSmart ? s.smart : null;
    const parent = wasSmart ? old.parent : previous;
    const preference = R.get().smart;
    const session = s,
      originalView = view,
      projectId = state.active;
    const d =
      dataFor(id) ||
      (previous &&
        dataFor(
          selected()?.dataId || current().items.find((q) => q.dataId && !q.mute)?.dataId || s.sourceId
        )) ||
      (view === 'stage' && dataFor(Stage.composition()?.dataId)) ||
      dataFor(preference?.dataId) ||
      (options.landing ? null : dataFor(project().stage?.dataset)) ||
      project().datasets[0];
    if (!d) return toast('接入数据后即可生成智能看板。');
    const token = ++requestId;
    const unchanged = () =>
      token === requestId && state.active === projectId && s === session && view === originalView;
    if (editing()) s.scroll = $('.pe-desk').scrollTop;
    const busy = setTimeout(() => {
      if (unchanged()) document.body.classList.add('si-working');
    }, 120);
    try {
      let profile = TZSInsights.peek(d) || (await TZSInsights.request(d));
      if (!unchanged()) return;
      if (dataFor(d.id) !== d) return openSmart(d.id, options);
      const prior =
        options.refresh && old
          ? old.profile.groups[old.index]
          : d.id === preference?.dataId
            ? preference
            : null;
      profile = TZSInsights.restoreGroup(d, profile, prior);
      const k = options.focus ?? (options.index == null && prior?.kind === 'focus' ? prior.indices[0] : null);
      if (k != null) profile = TZSInsights.focus(d, profile, k);
      let index = profile.initial;
      if (prior) {
        const sameGroup = profile.groups.findIndex(
          (g) => g.kind === prior.kind && g.indices.join() === prior.indices.join()
        );
        const following = profile.groups.findIndex(
          (g) => g.kind === prior.kind && g.indices.includes(prior.indices[0])
        );
        if (sameGroup >= 0) index = sameGroup;
        else if (following >= 0) index = following;
      }
      if (profile.groups[options.index]) index = options.index;
      if (k != null && profile.groups.at(-1)?.kind === 'focus') index = profile.groups.length - 1;
      const group = profile.groups[index];
      const skin =
        old?.skin ||
        (d.id === preference?.dataId && preference?.skin) ||
        (previous && current().skin) ||
        M.skinFor[project().theme] ||
        'court';
      const result = SmartLayout.build(d, profile, index, skin);
      const info = { parent, profile, data: d, index, skin, reasons: result.reasons, recent: new Map() };
      if (wasSmart) {
        const prev = current();
        if (!options.refresh) stopCycle();
        const pg = result.book.pages.find((p) => p.name === prev.name);
        if (pg && (options.refresh || (k == null && old.data === d))) {
          result.book.active = pg.id;
          // Let the scene diff reuse the same rectangles on live updates.
          if (options.refresh)
            pg.items.forEach((q, i) => {
              if (prev.items[i]?.kind === q.kind) q.id = prev.items[i].id;
            });
        }
        Object.assign(s, {
          smart: info,
          sourceId: d.id,
          columns: [...group.indices],
          book: result.book,
          ids: [],
        });
        $('.pe-header').outerHTML = U.head(s);
        tabs();
        display();
        if (!options.refresh) $('.pe-reader').scrollTop = 0;
      } else {
        stopCycle();
        const next = initialize(
          result.book,
          'smart',
          originalView === 'pages' ? 'dashboard' : originalView,
          { d, indices: group.indices },
          null
        );
        next.smart = info;
        s = next;
        view = 'pages';
        render(true);
      }
    } catch (error) {
      if (!unchanged()) return;
      if (options.landing) leave('dashboard');
      if (wasSmart) tabs();
      onFailure(error);
    } finally {
      clearTimeout(busy);
      if (token === requestId || !document.querySelector('.si-wait'))
        document.body.classList.remove('si-working');
    }
  }
  function closeSmart() {
    if (!smart()) return;
    requestId++;
    stopCycle();
    document.body.classList.remove('si-working');
    const { parent } = s.smart;
    if (!parent) return leave(s.from);
    s = parent;
    if (s.mode === 'preview') s.mode = 'edit';
    show();
  }
  const existingBook = () =>
    s.smart.parent?.mode && s.smart.parent.mode !== 'read'
      ? s.smart.parent.book
      : R.get().draft || s.smart.parent?.book || R.get().published;
  const spaceForPages = () => G.maxPages - (existingBook()?.pages.length || 0);
  function adopt(ids, configure = null) {
    if (!smart()) return;
    if (R.failed()) return toast(R.failed(), true);
    const pages = ids ? s.book.pages.filter((pg) => ids.includes(pg.id)) : [current()];
    if (!pages.length || pages.length > spaceForPages())
      return toast('个人页面已达上限，请先在编辑器中整理。', true);
    const { parent, data: d } = s.smart,
      prior = existingBook();
    const selection = { d, indices: [...s.columns] };
    const names = new Set((prior?.pages || []).map((pg) => pg.name));
    const copies = M.clone(pages);
    for (const pg of copies) {
      A.materialize(pg, project());
      if (configure) configure(pg);
      const name = M.capped(pg.name + ' · ' + d.name, 42);
      let j = 1;
      pg.name = name;
      while (names.has(pg.name)) pg.name = name + ' ' + ++j;
      names.add(pg.name);
    }
    const preferred = copies.find((pg) => pg.id === s.book.active) || copies[0];
    const suspended = parent && parent.mode !== 'read';
    const from = parent ? 'read' : s.from;
    const next = suspended
      ? parent
      : initialize(prior || { pages: copies, active: preferred.id }, 'edit', from, selection, null);
    if (!suspended && R.get().draft) next.previousDraft = R.get().draft;
    stopCycle();
    requestId++;
    if (prior) {
      next.undo.push({ book: M.clone(next.book), ids: next.ids.slice(), right: next.right });
      if (next.undo.length > 60) next.undo.shift();
      next.book.pages.push(...copies);
      next.book.active = preferred.id;
    }
    const lead = preferred.items.find((q) => q.kind === 'chart') || preferred.items.find((q) => q.dataId);
    Object.assign(next, {
      mode: 'edit',
      scroll: 0,
      brush: null,
      ids: lead ? [lead.id] : [],
      right: lead ? 'item' : 'page',
      sourceId: d.id,
      columns: selection.indices,
      redo: [],
      editGroup: null,
    });
    s = next;
    mark();
    show();
    toast('已加入 ' + copies.length + ' 页草稿 · 保存并展示后生效');
  }
  function enter() {
    if (smart()) return adopt();
    if (R.failed()) return toast(R.failed(), true);
    if (active() && s.mode === 'edit') return;
    if (active() && s.mode === 'preview') return changeMode('edit');
    const record = R.get(),
      origin = active() ? 'read' : view;
    const { source: src, stage } = fromStage();
    const currentBook = active() && s.mode === 'read' ? s.book : record.published;
    const boardReady = project().cards.length > 0 && project().cards.length < G.maxItems;
    const initial =
      record.draft ||
      currentBook ||
      M.newBook(
        M.makePage(stage ? 'overview' : boardReady ? 'board' : src.d ? 'overview' : 'blank', src, stage)
      );
    const next = initialize(record.draft || initial, 'edit', origin, src, stage);
    A.materialize(next.book.pages.find(p => p.id === next.book.active), project(),
      !record.draft && !currentBook && !stage && boardReady ? record.boardComparison : null);
    if (record.draft) next.dirty = true;
    s = next;
    view = 'pages';
    render(true);
    if (record.draft) toast('已恢复上次的页面草稿。');
  }
  function read() {
    const record = R.get();
    if (!record.published) return enter();
    const src = fromStage();
    s = initialize(record.published, 'read', view, src.source, src.stage);
    view = 'pages';
    render(true);
  }
  function leave(destination) {
    requestId++;
    stopCycle();
    PageDrag.cancel();
    clearTimeout(s?.timer);
    s = null;
    view = destination || 'dashboard';
    render(true);
  }
  function resumeFrom() {
    if (s.from === 'read' && R.get().published) return read();
    leave(s.from === 'pages' ? 'dashboard' : s.from);
  }
  function show() {
    if (!s || s.projectId !== state.active) {
      stopCycle();
      const record = R.get();
      if (R.automatic(project())) {
        s = null;
        page.innerHTML =
          '<div class="si-wait" role="status"><img width="46" src="gate.svg" alt="">正在生成智能看板…</div>';
        openSmart(null, { landing: true });
        return;
      }
      if (!record.published) return leave('dashboard');
      const d = dataFor(project().stage?.dataset) || project().datasets[0];
      s = initialize(record.published, 'read', 'dashboard', M.binding(d), null);
    }
    observer.disconnect();
    deskObserver.disconnect();
    scheduleMenu();
    page.innerHTML = U.shell(s);
    scroller.scrollTop = 0;
    if (!editing()) {
      tabs();
      display();
      deskObserver.observe($('.pe-reader'));
      return;
    }
    const root = $('#pe-shell');
    root.classList.toggle('pe-no-left', s.leftHidden);
    root.classList.toggle('pe-no-right', s.rightHidden);
    left();
    right();
    tabs();
    display();
    status();
    deskObserver.disconnect();
    deskObserver.observe($('.pe-desk'));
    $('.pe-desk').scrollTop = s.scroll;
  }
  const deskObserver = new ResizeObserver(() => {
    if (editing() && $('.pe-desk')) fit();
    else if (active() && $('.pe-reader') && !s.capturing) fitReader();
  });
  function changeMode(to) {
    if (s.mode === 'edit') s.scroll = $('.pe-desk').scrollTop;
    s.brush = null;
    stopCycle();
    PageDrag.cancel();
    s.mode = to;
    show();
  }
  function refresh(affected = true) {
    if (!active()) return;
    if (smart()) {
      if (affected && s.smart.data !== dataFor(s.sourceId)) openSmart(s.sourceId, { refresh: true });
      else {
        $('.pe-header').outerHTML = U.head(s);
        tabs();
      }
      return;
    }
    if (
      s.mode === 'read' &&
      state.projects.length > 1 &&
      $$('.pe-header [data-field=project] option').length !== state.projects.length
    ) {
      $('.pe-header').outerHTML = U.head(s);
      tabs();
    }
    if (!affected) return;
    if (PageDrag.busy) {
      s.pendingRefresh = true;
      return;
    }
    if (!s.sourceId && project().datasets.length) {
      const src = M.binding(project().datasets[0]);
      s.sourceId = src.d.id;
      s.columns = src.indices;
    }
    if (editing()) {
      left();
      if (
        document.activeElement?.closest('.pe-properties input,.pe-properties textarea,.pe-properties select')
      )
        s.refreshProperties = true;
      else right(true);
    }
    display();
  }
  function left() {
    const el = $('.pe-left'),
      old = $('.pe-library,.pe-layers', el)?.scrollTop || 0;
    const datasets = project().datasets;
    const key = s.sourceId + '|' + s.columns.join(',') + '|' + s.search;
    if (s.left === 'components' && el._sources === datasets && el._library === key && $('.pe-library', el))
      return;
    el._sources = datasets;
    el._library = key;
    const target = document.activeElement?.matches('.pe-search input');
    el.innerHTML = U.left(s, current(), source());
    $('.pe-library,.pe-layers', el).scrollTop = old;
    if (target) $('.pe-search input', el)?.focus({ preventScroll: true });
  }
  function right(keep = false) {
    s.refreshProperties = false;
    const el = $('.pe-right'),
      scroll = keep ? $('.pe-properties', el)?.scrollTop : 0;
    el.innerHTML = U.right(s, current());
    $('.pe-properties', el).scrollTop = scroll || 0;
    const q = selected();
    if (q) {
      const colors = M.look(current());
      $$('.pe-colors button', el).forEach((b, i) => {
        b.style.background =
          q.paint && q.paint !== 'court' ? Visual.paints[q.paint][i + 1] : colors['color-' + (i + 1)];
      });
    }
  }
  function tabs(switchOnly = false) {
    const el = $('.pe-pages');
    if (switchOnly && smart()) {
      for (const button of $$('[data-op=tab]', el)) {
        const on = button.dataset.id === s.book.active;
        button.classList.toggle('is-on', on);
        button.setAttribute('aria-pressed', String(on));
      }
    } else el.innerHTML = U.pageTabs(s);
    $('.pe-page-scroll .is-on', el)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const controls = $('[data-op=show-all]');
    if (controls) controls.hidden = s.book.pages.length < 2;
    if (controls && cycle) {
      controls.innerHTML = 'Ⅱ 暂停';
      controls.title = '暂停轮播';
    }
  }
  function status() {
    if (!editing() || !$('.pe-status')) return;
    const label = $('.pe-status');
    label.textContent = s.error
      ? '草稿未保存 · 重试'
      : s.writing
        ? '正在保存…'
        : s.saving
          ? '正在保存草稿'
          : s.dirty
            ? s.persisted === s.revision
              ? '草稿已保存'
              : '草稿待保存'
            : R.get().published
              ? '已保存'
              : '尚未保存';
    label.classList.toggle('error', !!s.error);
    label.title = s.error || '草稿自动保存在此 Mac 的页面目录';
    $('[data-op=undo]').disabled = !s.undo.length || s.writing;
    $('[data-op=redo]').disabled = !s.redo.length || s.writing;
    $('[data-op=publish]').disabled = !!s.writing;
  }
  function fit() {
    const desk = $('.pe-desk');
    if (!desk) return;
    const plane = $('.pe-plane', desk),
      canvas = $('.pg-surface', desk),
      overlay = $('.pe-overlay', desk);
    const w = 1200,
      target = Math.min(1.5, (desk.clientWidth - 40) / w);
    const ratio = s.zoom || target;
    const h = parseFloat(canvas.style.height) || 780;
    s.scale = ratio;
    const px = (v) => v + 'px';
    plane.style.width = px(Math.round(w * ratio));
    plane.style.height = px(Math.ceil(h * ratio));
    for (const el of [canvas, overlay]) {
      el.style.width = px(w);
      el.style.transform = 'scale(' + ratio + ')';
      el.style.setProperty('--pg-step', px(current().step));
      el.style.setProperty('--pg-gap', px(current().gap));
    }
    canvas.classList.toggle('has-grid', s.showGrid);
    $('[data-op=grid]').classList.toggle('is-on', s.showGrid);
    $('[data-op=fit] span').textContent = (s.zoom ? '' : '适配 ') + Math.round(ratio * 100) + '%';
    $('[data-op=leftpanel]').classList.toggle('is-on', s.leftHidden);
    $('[data-op=rightpanel]').classList.toggle('is-on', s.rightHidden);
  }
  function display() {
    if (!active()) return;
    const pg = editing() ? current() : A.presented(current()),
      el = $('#pe-shell .pg-surface');
    if (!el) return;
    if (editing()) el.style.width = '1200px';
    // Size the grid before mounting any graph. A second resize after drawing
    // would recreate all canvases at their final reader dimensions.
    const sized = editing() ? pg : { ...pg, ...readerSize(pg, $('.pe-reader').clientHeight) };
    Scene.layout(el, sized, editing());
    if (editing()) {
      fit();
      selection();
    } else {
      TZSComparison.reader(el, project(), pg,
        smart() ? '编排为新页' : s.mode === 'preview' ? '' : '编排');
      s.readyAt = performance.now() + 1050;
      $('.pe-reader').style.background = M.look(pg).paper;
      $('#pe-shell').dataset.skin = pg.skin;
    }
  }
  // Fit nearly full-height overviews to the window, leaving tall reports
  // scrollable. Changing window size never rewrites the authored row height.
  function readerSize(pg, h) {
    const rows = Math.max(1, ...pg.items.filter((q) => !q.mute).map((q) => q.y + q.h));
    const fit = pg.step * rows > h && rows <= 38 && h / rows >= 17 && h / (pg.step * rows) >= 0.71;
    const step = fit ? h / rows : smart() && rows >= 29 ? Math.min(36, Math.max(pg.step, h / rows)) : pg.step;
    return { step, gap: Math.round((pg.gap * step) / pg.step), rows };
  }
  function fitReader() {
    const reader = $('.pe-reader'),
      el = $('.pg-surface', reader);
    const { step, gap, rows } = readerSize(A.presented(current()), reader.clientHeight);
    el.style.height = `calc(${step * rows}px + var(--dc-delta, 0px))`;
    el.style.setProperty('--pg-step', step + 'px');
    el.style.setProperty('--pg-gap', gap + 'px');
  }
  function present() {
    const shell = $('#pe-shell'),
      on = shell.classList.toggle('pe-present');
    const fly = $('.pe-flight');
    fly.classList.toggle('show', on);
    if (on) setTimeout(() => fly.classList.remove('show'), 2500);
    fitReader();
  }
  function nextPage(direction) {
    const pages = s.book.pages;
    tab(pages[(pages.indexOf(current()) + direction + pages.length) % pages.length].id);
  }
  async function exportPage() {
    if (!window.Mac || editing() || s.writing) return;
    if (!current().items.some((q) => !q.mute)) return toast('当前页面尚无可见组件。', true);
    const pendingDraft = s.dirty ? writeDraft() : Promise.resolve();
    const reader = $('.pe-reader'),
      surface = $('.pg-surface', reader),
      shell = $('#pe-shell');
    const width = surface.offsetWidth,
      height = surface.offsetHeight,
      offset = reader.scrollTop;
    const factor = Math.min(1, innerHeight / height, innerWidth / width);
    const session = s;
    function restore() {
      if (!session.capturing) return;
      session.capturing = false;
      window.removeEventListener('page-captured', restore);
      document.body.classList.remove('taking');
      reader.style.removeProperty('--export-w');
      reader.style.removeProperty('--export-h');
      reader.style.removeProperty('--export-scale');
      if (s === session) {
        fitReader();
        reader.scrollTop = offset;
      }
    }
    try {
      session.writing = session.capturing = true;
      await pendingDraft;
      shell.inert = true;
      reader.style.setProperty('--export-w', width + 'px');
      reader.style.setProperty('--export-h', height + 'px');
      reader.style.setProperty('--export-scale', String(factor));
      reader.scrollTop = 0;
      document.body.classList.add('taking');
      window.addEventListener('page-captured', restore);
      TZSECharts.prepareImage(surface);
      const delay = Math.max(230, (session.readyAt || 0) - performance.now());
      await new Promise((resolve) => setTimeout(resolve, delay));
      const name = M.capped(project().name, 40) + ' - ' + M.capped(current().name, 42) + '.png';
      const ok = await Mac.call('pageImage', { name, width, height, factor });
      if (ok) toast('已导出整页图片。');
    } finally {
      restore();
      session.writing = false;
      shell.inert = false;
    }
  }
  function selection() {
    for (const node of $$('.pe-plane .pg-block')) {
      node.classList.toggle('pe-selected', s.ids.includes(node.dataset.uid));
      node.classList.toggle('pe-single', s.ids.length === 1);
    }
    const q = selected(),
      summary = $('.pe-context>span');
    if (!summary) return;
    $('.pe-context [data-op=copy]').disabled = !s.ids.length;
    $('.pe-context [data-op=paste]').disabled = !s.clipboard.length;
    summary.textContent = s.brush
      ? '格式刷　·　点击目标组件　·　Shift 连续应用　·　Esc 取消'
      : s.ids.length > 1
        ? '已选 ' + s.ids.length + ' 项'
        : q
          ? M.gridName(q) + '　·　第 ' + (q.x + 1) + ' 列 ' + (q.y + 1) + ' 行　·　' + q.w + ' × ' + q.h
          : '12 列　·　' + current().items.length + ' 个组件';
  }
  function reveal(id) {
    const el = $('.pe-plane [data-uid="' + id + '"]');
    if (!el) return;
    const desk = $('.pe-desk'),
      a = desk.getBoundingClientRect(),
      b = el.getBoundingClientRect();
    if (b.height >= a.height || b.top < a.top + 8) desk.scrollTop += b.top - a.top - 16;
    else if (b.bottom > a.bottom - 8) desk.scrollTop += b.bottom - a.bottom + 16;
    if (b.left < a.left) desk.scrollLeft += b.left - a.left - 16;
    else if (b.right > a.right) desk.scrollLeft += b.right - a.right + 16;
  }
  function select(ids, scroll = false) {
    s.ids = ids;
    s.right = ids.length ? 'item' : 'page';
    s.editGroup = null;
    selection();
    right();
    if (s.left === 'layers') left();
    if (scroll && ids.length) reveal(ids[0]);
  }
  function mark() {
    s.dirty = true;
    s.revision++;
    clearTimeout(s.timer);
    const session = s;
    s.timer = setTimeout(() => writeDraft(session).catch(() => {}), 480);
    status();
  }
  function writeDraft(session = s) {
    if (!session || !session.dirty || session.writing || session.persisted >= session.revision)
      return session?.saving || Promise.resolve();
    if (session.saving && session.pending === session.revision) return session.saving;
    clearTimeout(session.timer);
    const rev = session.revision;
    session.pending = rev;
    const job = R.update(session.projectId, { draft: session.book });
    session.saving = job;
    session.error = '';
    status();
    job
      .then(
        () => {
          session.persisted = rev;
        },
        (err) => {
          session.error = err.message;
          if (s === session) toast('未能保存草稿 · ' + err.message, true);
        }
      )
      .finally(() => {
        if (session.saving === job) session.saving = null;
        if (s === session) status();
      });
    return job;
  }
  async function flush() {
    if (s?.smart?.parent?.dirty) await writeDraft(s.smart.parent);
    if (s?.dirty) await writeDraft();
    await R.flush();
  }
  function snapshot() {
    return { book: M.clone(s.book), ids: s.ids.slice(), right: s.right };
  }
  function change(effect, { group = '', update = 'full', keep = false } = {}) {
    if (s.writing) return;
    const now = performance.now();
    const newStep = !group || group !== s.editGroup || now - s.lastEdit > 1100;
    // A plain text change cannot alter geometry. Save a single undo snapshot
    // for the burst; the synchronous scene update keeps IME input responsive.
    if (update === 'typing') {
      if (newStep) {
        s.undo.push(snapshot());
        if (s.undo.length > 60) s.undo.shift();
      }
      effect();
      s.editGroup = group;
      s.lastEdit = now;
      s.redo = [];
      mark();
      if (group === 'page-name') tabs();
      else {
        Scene.layout($('#pe-shell .pg-surface'), current(), true);
        if (s.left === 'layers') left();
      }
      return;
    }
    const before = JSON.stringify(s.book),
      ids = s.ids.slice(),
      priorRight = s.right;
    try {
      effect();
      if (
        !G.valid(current().items) ||
        current().items.length > G.maxItems ||
        s.book.pages.length > G.maxPages
      )
        throw Error('排版有冲突或超过页面上限。');
    } catch (err) {
      s.book = JSON.parse(before);
      s.ids = ids;
      s.right = priorRight;
      display();
      right(true);
      throw err;
    }
    const changed = before !== JSON.stringify(s.book);
    if (changed) {
      if (newStep) {
        s.undo.push({ book: JSON.parse(before), ids, right: priorRight });
        if (s.undo.length > 60) s.undo.shift();
      }
      s.redo = [];
      s.editGroup = group;
      s.lastEdit = now;
      mark();
    }
    display();
    if (update === 'full') {
      left();
      right(keep);
      tabs();
    } else if (update === 'fields') {
      right(true);
      if (s.left === 'layers') left();
    }
    status();
  }
  function undo(reverse = false) {
    if (!editing() || s.writing) return;
    const a = reverse ? s.redo : s.undo,
      b = reverse ? s.undo : s.redo;
    if (!a.length) return;
    PageDrag.cancel();
    brush(null);
    b.push(snapshot());
    Object.assign(s, a.pop());
    s.editGroup = null;
    mark();
    left();
    right();
    tabs();
    display();
    status();
    if (s.ids.length) reveal(s.ids[0]);
  }
  function stopCycle() {
    clearInterval(cycle);
    cycle = null;
  }
  // Only transient, non-animated surfaces are reused. The cache belongs to
  // one immutable source snapshot and is dropped on any regeneration.
  function swapSmartSurface(id) {
    const outgoing = $('.pe-reader .pg-surface');
    if (!outgoing) return null;
    const cache = s.smart.recent;
    const incoming = cache.get(id);
    cache.delete(id);
    const eligible = current().items.every(
      (q) => q.kind !== 'clock' && q.kind !== 'report' && (q.kind !== 'chart' || !Visual.is(q.type))
    );
    if (eligible) {
      Scene.suspend(outgoing);
      cache.set(s.book.active, outgoing);
      while (cache.size > 2) cache.delete(cache.keys().next().value);
    }
    if (eligible || incoming) {
      const next = incoming || document.createElement('div');
      next.className = 'pg-surface';
      outgoing.replaceWith(next);
    }
    return incoming;
  }
  function tab(id) {
    if (!s.book.pages.some((pg) => pg.id === id) || s.book.active === id) return;
    const returning = smart() && swapSmartSurface(id);
    s.book.active = id;
    if (editing()) A.materialize(current(), project());
    s.ids = [];
    s.right = 'page';
    s.editGroup = null;
    s.scroll = 0;
    tabs(true);
    display();
    if (returning) Scene.resume(returning);
    if (editing()) {
      left();
      right();
      $('.pe-desk').scrollTop = 0;
    } else {
      $('.pe-reader').scrollTop = 0;
      if (s.mode === 'read' && !cycle) R.update(s.projectId, { published: s.book }).catch(onFailure);
    }
  }
  function beginCycle() {
    if (cycle) {
      stopCycle();
      $('.pe-header').outerHTML = U.head(s);
      tabs();
      return;
    }
    cycle = setInterval(() => {
      if (!active() || editing()) {
        stopCycle();
        return;
      }
      if (modal.open || document.hidden || s.writing) return;
      nextPage(1);
    }, 15000);
    const b = $('[data-op=show-all]');
    b.innerHTML = 'Ⅱ 暂停';
    b.title = '暂停轮播';
  }
  function jump(pageId, itemId) {
    if (modal.open) close();
    if (!editing()) changeMode('edit');
    if (s.book.active !== pageId) tab(pageId);
    s.rightHidden = false;
    $('#pe-shell').classList.remove('pe-no-right');
    select(itemId ? [itemId] : [], true);
  }
  function review() {
    const issues = [];
    for (const pg of s.book.pages) {
      if (!pg.items.some((q) => !q.mute)) {
        issues.push({ pg, reason: '这一页暂时没有可见组件。' });
        continue;
      }
      for (const q of pg.items) {
        if (!q.mute && q.kind === 'xy') {
          const reason = TZSXY.issue(TZSXY.data(q),q.mode);
          if (reason) issues.push({pg,q,reason});
          continue;
        }
        if (!q.mute && q.kind === 'comparison') {
          const found = A.resolve(TZSComparison.available(project().datasets), pg.items, q.refs);
          if (!found.length || q.refs?.length > found.length)
            issues.push({ pg, q, reason: '有对比组暂不可用，可重新编排或等待来源更新。' });
          continue;
        }
        if (q.mute || (!['breakdown', 'rank'].includes(q.kind) && (q.kind !== 'chart' || !Visual.is(q.type))))
          continue;
        const d = dataFor(q.dataId);
        let reason = '';
        if (!d) reason = '数据源暂不可用。';
        else if (q.kind === 'breakdown') {
          if (!TZSInsights.axis(d).groupable) reason = '首列需要有重复的分类标签，共 2 至 60 类。';
        } else if (q.kind === 'rank') {
          if (new Set(q.indices.map((k) => d.series[k].unit)).size > 1)
            reason = '请选择相同单位的指标进行对比。';
          else if (!InsightCharts.ranked(q, d).count) reason = '暂无可比较的有效读数。';
        } else reason = Visual.check(q.type, d, q.indices, q.range);
        if (reason) issues.push({ pg, q, reason });
      }
    }
    if (!issues.length) return false;
    const list = issues
      .slice(0, 10)
      .map(
        ({ pg, q, reason }) =>
          `<button type="button" data-op="review" data-page="${pg.id}" data-item="${q?.id || ''}"><span><b>${esc(pg.name)}${q ? ' · ' + esc(M.titleFor(q)) : ''}</b><small>${esc(reason)}</small></span>${icon('right', 17)}</button>`
      )
      .join('');
    dialog(
      '发布前检查',
      `<p>有 ${issues.length} 处内容暂时无法展示。点击下列项目返回调整，或保留当前设置，等待外部数据更新。</p>
      <div class="pe-review">${list}</div>${issues.length > 10 ? '<p>仅列出前 10 项。</p>' : ''}`,
      '按当前设置保存',
      () => {
        close();
        return publish(true);
      },
      'wide pe-dialog'
    );
    return true;
  }
  async function publish(confirmed = false) {
    if (smart()) return adopt();
    if (!active() || s.mode === 'read' || s.writing) return;
    const original = s;
    const issues = s.book.pages.find((pg) => !pg.name.trim() || M.readable(pg));
    if (issues) {
      jump(issues.id);
      if (!issues.name.trim()) $('.pe-right [data-field=name]').focus();
      return toast(!issues.name.trim() ? '请为页面填写名称。' : M.readable(issues), true);
    }
    if (!confirmed && review()) return;
    PageDrag.cancel();
    clearTimeout(s.timer);
    s.writing = true;
    status();
    const shell = $('#pe-shell');
    shell.inert = true;
    try {
      await R.update(s.projectId, { published: s.book, draft: null, home: s.home });
      if (s !== original) return;
      s.dirty = false;
      s.error = '';
      s.undo = [];
      s.redo = [];
      changeMode('read');
      toast(s.home ? '页面已保存为项目首页 · 原始数据只读' : '页面已保存 · 原始数据只读');
    } catch (e) {
      s.error = e.message;
      toast('页面未能保存 · ' + e.message, true);
    } finally {
      original.writing = false;
      shell.inert = false;
      status();
    }
  }
  function exit() {
    if (smart()) return closeSmart();
    if (s.mode === 'read') return leave('dashboard');
    if (s.mode === 'preview') return changeMode('edit');
    if (!s.dirty) return resumeFrom();
    dialog(
      '退出页面编辑',
      `<p>保留草稿后，下次编辑可接着调整。已展示的页面和原始数据都会保留。</p>
      <div class="pe-exit-row">${B('discard', '', '放弃修改', '仅丢弃当前草稿', '', 'danger')}${btn('', 'close', '继续编辑')}${B('keep', '', '保留草稿并退出', '', '', 'pe-primary')}</div>`
    );
  }
  async function finalExit(discard) {
    if (s.writing) return;
    clearTimeout(s.timer);
    if (!discard) await writeDraft();
    else await R.update(s.projectId, { draft: s.previousDraft || null });
    close();
    s.dirty = false;
    resumeFrom();
  }

  function copyName(pg) {
    const names = new Set((R.get().draft || s.book).pages.map(p => p.name));
    const prefix = M.capped(pg.name, 40) + ' 副本';
    let i = 1, name = prefix;
    while (names.has(name)) name = prefix + ' ' + ++i;
    return name;
  }
  function namedCopy(pg, value) {
    const book = R.get().draft || s.book;
    if (book.pages.length >= G.maxPages) throw Error('每个项目最多可保存 20 页。');
    const name = M.capped(value.trim(), 48);
    if (!name) throw Error('请填写新页面的名称。');
    if (book.pages.some(p => p.name === name)) throw Error('已有同名页面，请换一个名称。');
    return { ...M.duplicatePage(pg), name };
  }
  // Save an isolated copy. A failed native write leaves the current viewer,
  // the existing draft, local data and the modal untouched.
  async function saveReading(pg, copy = null) {
    if (s.mode !== 'read' || s.writing) return;
    if (R.get().draft && copy === null) throw Error('已有未发布草稿，请先继续编辑草稿。');
    const next = M.clone(s.book);
    if (copy !== null) {
      const added = namedCopy(pg, copy);
      if (R.get().draft) {
        close();
        enter();
        return addPage(added);
      }
      next.pages.push(added);
      next.active = added.id;
    } else next.pages[next.pages.findIndex(p => p.id === pg.id)] = pg;
    const session = s;
    session.writing = true;
    modal.inert = true;
    try {
      await R.update(session.projectId, { published: next });
      if (s !== session) return;
      close();
      stopCycle();
      s.book = next;
      tabs();
      display();
      if (copy) $('.pe-reader').scrollTop = 0;
      toast(copy ? '已另存为「' + current().name + '」· 原页保持不变' :
        '已保存「' + pg.name + '」的排布 · 其他页面保持不变');
    } finally {
      session.writing = false;
      modal.inert = false;
    }
  }
  function saveAs() {
    const pg = current(), draft = R.get().draft;
    if ((draft || s.book).pages.length >= G.maxPages) return toast('每个项目最多可保存 20 页。',true);
    dialog('另存为新页面',
      `<label class="field">新页面名称<input type="text" id="pe-copy-name" maxlength="48" value="${esc(copyName(pg))}"></label>
       <p>复制「${esc(pg.name)}」的布局、样式和指标选择。两页共享同一份只读来源，可分别编排。${draft ? '已有草稿，新页面会加入草稿。' : ''}</p>`,
      draft ? '加入草稿' : '另存并打开', () => saveReading(pg, $('#pe-copy-name').value), 'compact');
  }
  function organize(id, focus) {
    if (!active() || modal.open || s.writing || s.mode === 'preview') return;
    if (smart() && !spaceForPages()) return toast('个人页面已达 20 页，请先整理页面。', true);
    if (s.mode === 'read' && R.get().draft) {
      const pageID = current().id;
      enter();
      if (!editing()) return;
      tab(pageID);
      if (current().id !== pageID) return toast('草稿暂时没有此页，已保留原发布页。', true);
      if (!id) id = current().items.find(q => q.kind === 'comparison')?.id;
      if (!id || !current().items.some(q => q.id === id))
        return toast('草稿中已移除此组件。可从组件栏重新添加。');
      select([id],true);
    }
    const page = current(), item = page.items.find(q => q.id === id);
    if (item?.lock) return toast('请先在图层中解锁此组件。');
    const mode = s.mode;
    const apply = (pg, config) => {
      const target = id ? pg.items.find(q => q.id === id) : A.materialize(pg, project(), config);
      if (!target) throw Error('此页没有空间放入对比组件，请先在编辑器中腾出位置。');
      Object.assign(target, config);
    };
    TZSOrganizer.open({
      page, item, focus, mode,
      copy: mode === 'read' && s.book.pages.length < G.maxPages ? copyName(page) : '',
      submit: async (config, copy, topic) => {
        if (page !== current() || mode !== s.mode) throw Error('页面已切换，请重新打开编排。');
        if (editing()) {
          change(() => apply(current(),config), { keep:true });
          close();
          return;
        }
        if (smart()) {
          adopt(null, pg => {
            const q = pg.items.find(q => q.kind === 'comparison');
            if (!q) throw Error('请先为对比组件腾出位置。');
            Object.assign(q,config);
          });
          close();
          return;
        }
        if (topic) return saveReading(A.topic(page,copy,config,project()),copy);
        const next = M.clone(page);
        apply(next, config);
        await saveReading(next, copy || null);
      },
    });
  }
  function xyPlacement(pg, item, patch, dropped) {
    if (item) {
      const target = pg.items.find(q => q.id === item.id);
      if (!target || target.lock) throw Error('此图已锁定或不在当前页面。');
      return pg.items.map(q => q === target ? {...q,...patch} : q);
    }
    const list = dropped?.list || G.insert(pg.items, M.component('xy',{}, {}, patch));
    if (!list) throw Error('当前页面没有足够空间，请新建一页或移除部分组件。');
    return dropped ? list.map(q => q.id === dropped.id ? {...q,...patch} : q) : list;
  }
  // When coming from a raw table, add to a draft, preserving the published
  // page until the author chooses to save it. Never write over an older draft.
  function appendXY(patch, pageID, item = null) {
    const record = R.get();
    const pg = (record.draft || record.published)?.pages.find(p => p.id === pageID);
    if (!pg || R.failed()) throw Error('此页暂不可用，请重新打开页面。');
    const copy = M.clone(pg);
    A.materialize(copy,project());
    xyPlacement(copy,item,patch);
    close();
    enter();
    if (record.draft) s.previousDraft = record.draft;
    tab(pageID);
    const list = xyPlacement(current(),item,patch), id = item?.id || list.at(-1).id;
    stageItems(list,[id]);
    reveal(id);
    toast('二维图已加入草稿，按 ⌘S 保存并展示');
  }
  function newXY({d, keys, id, dropped, seed} = {}) {
    if (!active() || s.writing || s.mode === 'preview') return;
    if (smart() && !spaceForPages()) return toast('个人页面已满，请先整理页面。',true);
    const origin = current(), session = s;
    const draft = s.mode === 'read' && R.get().draft;
    const pg = draft ? draft.pages.find(p => p.id === origin.id) : origin;
    const item = id && pg?.items.find(q => q.id === id);
    if (!pg || (id && item?.kind !== 'xy'))
      return toast('草稿中已移除此页或图表，请先处理已有草稿。',true);
    if (item?.lock) return toast('请先解锁这张图。');
    stopCycle();
    const src = source();
    TZSXY.open({
      d: d || src.d, keys: keys || src.indices, seed, item, sheet:pg,
      destination: (draft || editing() || smart() ? '草稿 · ' : '当前页 · ') + pg.name,
      action: draft || editing() ? (item ? '应用到草稿' : '加入草稿') : smart() ? '加入页面草稿' : '保存到本页',
      submit: async patch => {
        if (session !== s || origin !== current()) throw Error('页面已切换，请重新打开二维图。');
        if (draft) return appendXY(patch,pg.id,item);
        if (smart()) {
          let added;
          adopt(null, copy => {
            copy.items = xyPlacement(copy,null,patch);
            added = copy.items.at(-1).id;
          });
          if (editing()) {
            close();
            select([added],true);
          }
          return;
        }
        const list = xyPlacement(pg,item,patch,dropped);
        const key = id || dropped?.id || list.at(-1).id;
        if (editing()) {
          stageItems(list,[key]);
          close();
          reveal(key);
        } else {
          await saveReading({...pg,items:list});
          $('.pe-reader [data-uid="' + key + '"]')?.scrollIntoView({block:'nearest'});
        }
      },
    });
  }
  function newPage() {
    if (s.book.pages.length >= G.maxPages)
      return toast('每个项目最多可保存 ' + G.maxPages + ' 个页面。', true);
    const src = source(),
      options = Object.entries(M.presetNames).filter(([k]) => k === 'blank' || !!src.d);
    const preview = (kind) =>
      `<span class="pe-schematic pe-scheme-${kind}">${Array.from({ length: kind === 'blank' ? 0 : 8 }, (_, i) => `<i class="part-${i}"></i>`).join('')}${kind === 'blank' ? icon('plus', 30) : ''}</span>`;
    const diagrams = options
      .map(
        ([type, name]) =>
          `<button data-template="${type}" data-op="template" class="pe-preset ${type === options[0][0] ? 'is-on' : ''}">${preview(type)}<span>${name}</span></button>`
      )
      .join('');
    dialog(
      '新建页面',
      `<div class="pe-template-grid">${diagrams}</div>
     <label class="field">页面名称<input id="pe-page-name" type="text" maxlength="48" placeholder="${options[0][1]}"></label>
     ${
       src.d
         ? `<div class="pe-template-bind"><label class="field">只读数据集${U.select(
             'template-source',
             project().datasets.map((d) => [d.id, d.name]),
             src.d.id,
             '只读数据集'
           )}</label>
     <label class="field">指标分组<select data-field="template-group"></select></label></div>`
         : ''
     }
     <div class="pe-hint" id="pe-template-hint">新页面独立保存，原有布局保持不变。仅引用实测数据。</div>`,
      '新建',
      () => {
        const type = $('.pe-preset.is-on', modal).dataset.template;
        const d = dataFor($('[data-field=template-source]', modal)?.value);
        const k = +$('[data-field=template-group]', modal)?.value;
        const ref = k === -1 && d === src.d ? src : M.binding(d, d ? Visual.groups(d)[k]?.indices : null);
        const sameStage =
          type === 'overview' &&
          s.stageShape?.dataId === d?.id &&
          s.stageShape?.indices.join() === ref.indices.join();
        const pg = M.makePage(type, ref, sameStage ? s.stageShape : null);
        pg.name = $('#pe-page-name').value.trim() || pg.name;
        s.sourceId = d?.id;
        s.columns = ref.indices.slice();
        close();
        addPage(pg);
      },
      'wide pe-dialog'
    );
    if (src.d) groupField(src);
  }
  function groupField(src) {
    const list = Visual.groups(src.d);
    const index = list.findIndex((g) => g.indices.join() === src.indices.join());
    $('[data-field=template-group]', modal).innerHTML = opts(
      [...(index < 0 ? [[-1,'自选列 · ' + src.indices.length + ' 项']] : []), ...list.map((g, i) => [i, g.title])],
      index
    );
  }
  function template(el) {
    $$('.pe-preset', modal).forEach((b) => b.classList.toggle('is-on', b === el));
    const type = el.dataset.template;
    $('#pe-page-name').placeholder = M.presetNames[type];
    if ($('.pe-template-bind', modal))
      $('.pe-template-bind', modal).hidden = ['blank', 'board'].includes(type);
    $('#pe-template-hint').textContent =
      type === 'board'
        ? '根据当前项目的看板卡片排版，曲线仅引用实测列，附表保留原有读数。'
        : type === 'blank'
          ? '空白画布可从组件栏自由搭建，现有页面保持不变。'
          : '新页面独立保存，原有布局保持不变。仅引用实测数据。';
  }
  function addPage(pg) {
    if (s.book.pages.length >= G.maxPages) throw Error('已达到 20 页上限。');
    change(() => {
      A.materialize(pg, project());
      pg.managed = true;
      s.book.pages.push(pg);
      s.book.active = pg.id;
      s.ids = [];
      s.right = 'page';
    });
    $('.pe-desk').scrollTop = 0;
  }
  function deletePage() {
    if (s.book.pages.length < 2) return;
    const index = s.book.pages.indexOf(current());
    dialog(
      '删除页面',
      `<p>从当前草稿中移除「${esc(current().name)}」。只会移除这一页的排版，原始数据和其他页面保持不变。保存前可撤销。</p>`,
      '移除页面',
      () => {
        close();
        change(() => {
          s.book.pages.splice(index, 1);
          s.book.active = s.book.pages[Math.max(0, index - 1)].id;
          s.ids = [];
          s.right = 'page';
        });
        $('.pe-desk').scrollTop = 0;
      },
      'compact'
    );
  }
  function css() {
    const prev = current(),
      code = M.cssText(prev);
    dialog(
      '页面 CSS 变量',
      `<div class="pe-hint">仅接受 .page 中的颜色和尺寸变量。六位十六进制颜色，间距 4–24px，圆角 0–32px，行高 22–36px。无法插入数据、脚本或外部资源。</div>
     <textarea id="pe-style" aria-label="CSS 样式变量" rows="18" spellcheck="false" maxlength="2500"></textarea><div class="pe-css-actions">${B('restore-css', 'refresh', '恢复主题默认值')}</div>`,
      '应用样式',
      () => {
        const next = M.parseCSS(prev, $('#pe-style').value);
        close();
        change(() => Object.assign(current(), next), { keep: true });
      },
      'wide pe-dialog'
    );
    $('#pe-style').value = code;
    $('#pe-style').setSelectionRange(0, 0);
  }
  function help() {
    dialog(
      '页面编辑器',
      `<div class="guide">
      <h3>按用途分开保存</h3><p>在阅读页点「另存为」，保留原页并复制一份独立排版。点「变化对比」旁的「编排」可挑选组和组内指标。另存时选「只用已选指标」会按勾选结果生成趋势图。</p>
      <h3>二维图</h3><p>点「二维图」分别选择 X、Y 两列，也可跨表按首列匹配。双击组件可重新选轴。查看时点锁形按钮核对两列的原始行。</p>
      <h3>拖放与调整</h3><p>从组件栏拖入，或单击自动放置。选中组件后可拖动边角调整尺寸，网格吸附到 12 列。相同尺寸的组件拖到对方位置可换位。其他组件会自动让位，已锁定组件保持原位。</p>
      <h3>图层和样式</h3><p>从空白处框选，或按住 Shift 多选，再用右侧工具对齐、分布或统一尺寸。双击变化对比可编排指标，双击其他组件编辑标题。用格式刷复制外观，按住 Shift 连续应用，Esc 结束。在「页面」中调整配色、纹理和 CSS 变量。选中图表后按 ⌘J 打开工坊试图。</p>
      <h3>保存与预览</h3><p>按 ⌘S 保存并展示，图表可以悬停查看读数。编辑时草稿会单独保存。「退出编辑」可保留草稿或放弃未发布的修改。</p>
      <h3>键盘</h3><p>⌘Z 撤销　⇧⌘Z 重做　⌘D 创建副本　⌘A 全选<br>⌘C 复制　⌘V 粘贴到此页，支持同一项目中跨页复用。<br>方向键移动　Shift ＋ 方向键缩放　Delete 移除<br>Esc 取消拖动、取消选择或退出预览。</p>
      <h3>原始数据只读</h3><p>数据集只能由接入接口更新。左侧选择新组件要引用的数据，右侧选择显示列。页面只保存引用和展示设置。标题与注记仅是页面文字。试算点请在原看板查看。</p>
    </div>`,
      '',
      null,
      'wide'
    );
  }
  function selectionItems(ids = s.ids) {
    return current().items.filter((q) => ids.includes(q.id));
  }
  function unlocked(ids = s.ids) {
    if (selectionItems(ids).some((q) => q.lock)) throw Error('所选组件已锁定，请先解锁。');
  }
  function mutate(ids, patch) {
    change(
      () => {
        for (const q of selectionItems(ids)) Object.assign(q, patch(q));
      },
      { keep: true }
    );
  }
  function stageItems(list, ids, opts = {}) {
    if (!list) throw Error('此处与锁定组件或已选组件冲突，请换一个位置。');
    change(() => {
      if (list.some(q => q.kind === 'comparison')) current().managed = true;
      current().items = list;
      s.ids = ids;
      s.right = ids.length ? 'item' : 'page';
    }, opts);
  }
  function remove() {
    if (!s.ids.length) return;
    unlocked();
    const kept = current().items.filter((q) => !s.ids.includes(q.id));
    const bands = selectionItems().filter(q => q.kind === 'comparison' && q.w === 12 &&
      !kept.some(t => t.lock && t.y > q.y));
    stageItems(kept.map(q => ({ ...q,
      y: q.y - bands.reduce((n,b) => b.y < q.y ? n + b.h : n, 0),
    })), []);
  }
  function copy() {
    if (!s.ids.length) return;
    s.clipboard = M.clone(selectionItems().sort(G.sort));
    selection();
    toast('已复制 ' + s.clipboard.length + ' 个组件，可切换页面后粘贴。');
  }
  function brush(source) {
    // Keep the brush payload independent of content, geometry and data bindings.
    if (!source) s.brush = null;
    else {
      const { kind, icon, color, frame, align, size, paint, glow, labels, motion, legend } = source;
      s.brush = { kind, icon, color, frame, align, size, paint, glow, labels, motion, legend };
    }
    $('#pe-shell').classList.toggle('pe-brush', !!s.brush);
    selection();
  }
  function paintStyle(item, repeat) {
    if (item.lock) return toast('组件已锁定，请先解锁。');
    const { kind, icon, color, frame, align, size, paint, glow, labels, motion, legend } = s.brush;
    const style = { icon, color, frame, align };
    if (kind === item.kind) {
      style.size = size;
      if (kind === 'chart') Object.assign(style, { paint, glow, labels, motion, legend });
    }
    if (!repeat) brush(null);
    change(() => {
      Object.assign(item, style);
      s.ids = [item.id];
      s.right = 'item';
    });
  }
  function duplicate(items = selectionItems().sort(G.sort)) {
    if (!items.length) return;
    if (current().items.length + items.length > G.maxItems) throw Error('单页最多 64 个组件。');
    const copies = items.map((q) => ({ ...M.clone(q), id: uid(), lock: false, mute: false }));
    const list = G.paste(current().items, copies);
    if (!list) throw Error('没有足够空间，请新建页面。');
    const ids = copies.map((q) => q.id);
    stageItems(list, ids);
    reveal(ids[0]);
  }
  function movePage(direction) {
    const pages = s.book.pages,
      i = pages.indexOf(current()),
      next = i + direction;
    if (!pages[next]) return;
    change(
      () => {
        [pages[i], pages[next]] = [pages[next], pages[i]];
      },
      { keep: true }
    );
  }
  function makeItem(el) {
    if (current().items.length >= G.maxItems) throw Error('单页最多 64 个组件。');
    const src = source(),
      code = el.dataset.insert;
    const props = code === 'report' ? { panel: +el.dataset.panel } : {};
    if (code === 'comparison') {
      const all = TZSComparison.available(project().datasets);
      const same = all.filter(g => g.d === src.d);
      props.refs = (same.length ? same : all).map(g => A.reference(g));
    }
    if (code === 'metric') {
      const used = current()
        .items.filter((q) => q.kind === 'metric' && q.dataId === src.d?.id)
        .map((q) => q.indices[0]);
      const first = src.indices.find((k) => !used.includes(k)) ?? src.indices[0];
      props.color = Math.max(0, src.indices.indexOf(first)) % 9;
      src.indices = [first];
    }
    const q = M.component(code, src, {}, props);
    return q;
  }
  function add(el) {
    if (el.dataset.insert === 'xy') return newXY();
    const q = makeItem(el);
    const list = G.insert(current().items, q);
    if (!list) throw Error('这一页已满，请添加新页面。');
    stageItems(list, [q.id]);
    reveal(q.id);
  }
  function gallery(create = false) {
    if (!create && selected()?.kind === 'xy' && s.ids.length === 1) return newXY({id:selected().id});
    const q = !create && selected()?.kind === 'chart' && s.ids.length === 1 ? selected() : null;
    if (q?.lock) throw Error('请先解锁这一组件。');
    const src = q ? M.binding(dataFor(q.dataId), q.indices) : source();
    if (!q && current().items.length >= G.maxItems) throw Error('单页最多 64 个组件。');
    if (!src.d) throw Error('请先通过接入接口提供数据。');
    studio(null, src.d, q || { indices: src.indices }, null, {
      page: current(),
      create: !q,
      apply: (patch) => {
        if (q) {
          if (q.type !== patch.type) patch.legend = defaultLegend(patch.type, patch.indices);
          change(() => Object.assign(q, patch), { update: 'fields' });
        } else {
          const item = M.component(patch.type, src, {}, patch);
          const list = G.insert(current().items, item);
          if (!list) throw Error('没有足够空间，请新建页面。');
          stageItems(list, [item.id]);
          reveal(item.id);
        }
      },
    });
  }
  function defaultLegend(type, keys) {
    return (
      keys.length > 1 &&
      [
        'line',
        'bar',
        'step',
        'smooth',
        'area',
        'scatter',
        'comet',
        'aurora',
        'stack',
        'stream',
        'mixed',
        'ribbon3d',
        'stars3d',
        'bars3d',
      ].includes(type)
    );
  }
  function zoom(sign) {
    s.zoom = sign === 0 ? 0 : Math.min(1.6, Math.max(0.35, Math.round(s.scale * 10 + sign) / 10));
    fit();
    if (s.ids.length) reveal(s.ids[0]);
  }
  function fieldValue(el, phase) {
    const k = el.dataset.field;
    if (!k || !editing()) return;
    if (modal.open) {
      if (k === 'template-source' && phase === 'change') groupField(M.binding(dataFor(el.value)));
      return;
    }
    if (el.type === 'text' || el.tagName === 'TEXTAREA') {
      if (phase !== 'input') return;
      const v = M.capped(el.value, k === 'text' ? 1200 : k === 'name' ? 48 : 120);
      if (k === 'name') {
        if (current().name === v) return;
        change(() => (current().name = v), { group: 'page-name', update: 'typing' });
      } else if (
        ['text', 'title'].includes(k) &&
        selected() &&
        !selected().lock &&
        selected()[k] !== v &&
        Object.hasOwn(selected(), k)
      ) {
        change(() => (selected()[k] = v), { group: s.ids[0] + k, update: 'typing' });
      }
      return;
    }
    if (phase !== 'change') return;
    const val =
      el.type === 'number'
        ? G.bound(el.value === '' ? el.defaultValue : +el.value, +el.min, +el.max)
        : el.type === 'checkbox'
          ? el.checked
          : el.value;
    if (k === 'source' || k === 'group') {
      if (k === 'group' && +val < 0) return;
      const d = dataFor(k === 'source' ? val : s.sourceId);
      const ref = M.binding(d, k === 'group' ? Visual.groups(d)[+val].indices : null);
      s.sourceId = d.id;
      s.columns = ref.indices;
      left();
      return;
    }
    if (['texture', 'font', 'gap', 'radius', 'step'].includes(k) || k.startsWith('tone-')) {
      change(
        () => {
          const pg = current();
          if (k.startsWith('tone-')) pg.colors[k.slice(5)] = val;
          else pg[k] = val;
          const issue = M.readable(pg);
          if (issue) throw Error(issue);
        },
        { update: 'fields' }
      );
      return;
    }
    const q = selected();
    if (!q || q.lock) return;
    if (['x', 'y', 'w', 'h'].includes(k)) {
      const request = { ...q, [k]: val - (k === 'x' || k === 'y' ? 1 : 0) };
      stageItems(G.arrange(current().items, [request]), s.ids, { update: 'fields' });
      reveal(q.id);
      return;
    }
    change(
      () => {
        const d = q.dataId && dataFor(q.dataId);
        if (
          k === 'bind' &&
          ['chart', 'metric', 'table', 'rank', 'stat', 'profile', 'breakdown'].includes(q.kind)
        ) {
          const next = dataFor(val);
          if (!next || next === d) return;
          const keys = M.binding(next).indices;
          if (q.title === d.name || (q.kind === 'metric' && q.title === d.series[q.indices[0]].name))
            q.title = q.kind === 'metric' ? '' : M.capped(next.name);
          q.dataId = next.id;
          q.range = 0;
          q.indices =
            q.kind === 'chart'
              ? M.chooseColumns(q.type, next, keys)
              : keys.slice(0, ['metric', 'stat'].includes(q.kind) ? 1 : TZSSeries.max);
        } else if (k === 'column') {
          const i = +el.value;
          const limit = ['metric', 'stat'].includes(q.kind)
            ? 1
            : q.kind === 'chart'
              ? Visual.limit(q.type)
              : TZSSeries.max;
          const keys =
            limit === 1 ? [i] : el.checked ? [...q.indices, i] : q.indices.filter((key) => key !== i);
          if (keys.length < 1) throw Error('请保留至少一个显示列。');
          if (keys.length > limit) throw Error('此组件最多显示 ' + limit + ' 列。');
          q.indices = keys;
        } else if (k === 'columns') {
          if (+val >= 0)
            q.indices = Visual.groups(d)[+val].indices.slice(
              0,
              q.kind === 'chart' ? Visual.limit(q.type) : TZSSeries.max
            );
        } else if (k === 'type') {
          const prior = q.type;
          const group = Visual.groups(d).find(
            (g) => g.indices.includes(q.indices[0]) && g.indices.length > 1
          );
          const keys =
            Visual.limit(prior) === 1 && Visual.limit(val) > 1 && group ? group.indices : q.indices;
          q.type = val;
          q.indices = M.chooseColumns(val, d, keys);
          q.legend = defaultLegend(val, q.indices);
        } else if (
          k === 'method' &&
          ['stat', 'breakdown'].includes(q.kind) &&
          Object.hasOwn(InsightCharts.methods, val)
        )
          q.method = val;
        else if (k === 'order' && q.kind === 'rank' && Object.hasOwn(InsightCharts.orders, val))
          q.order = val;
        else if (k === 'range' && ['chart', 'table'].includes(q.kind)) q.range = +val;
        else if (k === 'fit' && q.kind === 'comparison') q.fit = val;
        else if (
          ['icon', 'frame', 'align', 'size', 'paint', 'table', 'legend', 'glow', 'motion', 'labels'].includes(
            k
          )
        )
          q[k] = val;
      },
      { update: 'fields' }
    );
  }
  function align(key) {
    const list = G.align(current().items, s.ids, key);
    if (!list) throw Error('对齐后会重叠或越界，已保留原位。');
    stageItems(list, s.ids, { keep: true });
  }
  function tools(op, el, e) {
    const pg = current(),
      q = selected(),
      key = el?.dataset.key;
    switch (op) {
      case 'organize':
        if (q?.kind === 'comparison' && !q.lock) return organize(q.id);
        return;
      case 'column-shift': {
        if (!q?.indices || q.lock) return;
        const to = +key + Number(el.dataset.by);
        change(() => { q.indices = A.move(q.indices, +key, to); }, { update: 'fields' });
        const row = $$('.pe-column', $('.pe-right'))[to];
        row?.scrollIntoView({ block: 'nearest' });
        $('input', row)?.focus({ preventScroll: true });
        return;
      }
      case 'insert':
        return add(el);
      case 'undo':
        return undo();
      case 'redo':
        return undo(true);
      case 'help':
        return help();
      case 'gallery':
        return gallery();
      case 'css':
        return css();
      case 'restore-css':
        $('#pe-style').value = M.cssText({ ...current(), colors: {}, gap: 14, radius: 12, step: 24 });
        return;
      case 'template':
        return template(el);
      case 'left':
        s.left = key;
        left();
        return;
      case 'right':
        s.right = key;
        right();
        return;
      case 'select': {
        const id = el.dataset.id || el.closest('[data-id]').dataset.id;
        return select(e?.shiftKey ? toggleID(s.ids, id) : [id], true);
      }
      case 'leftpanel':
        s.leftHidden = !s.leftHidden;
        $('#pe-shell').classList.toggle('pe-no-left', s.leftHidden);
        fit();
        return;
      case 'rightpanel':
        s.rightHidden = !s.rightHidden;
        $('#pe-shell').classList.toggle('pe-no-right', s.rightHidden);
        fit();
        return;
      case 'grid':
        s.showGrid = !s.showGrid;
        fit();
        return;
      case 'fit':
        return zoom(0);
      case 'zoom-in':
        return zoom(1);
      case 'zoom-out':
        return zoom(-1);
      case 'arrange':
      case 'pack':
        return stageItems(G.compact(pg.items, op === 'pack' ? 'vertical' : 'dense'), s.ids);
      case 'color':
        if (q && !q.lock) return mutate([q.id], () => ({ color: +el.dataset.index }));
        return;
      case 'skin':
        return change(
          () => {
            pg.skin = key;
            pg.colors = {};
          },
          { update: 'fields' }
        );
      case 'align':
        return align(key);
      case 'new-page':
        return newPage();
      case 'copy-page':
        return addPage(M.duplicatePage(pg));
      case 'page-left':
        return movePage(-1);
      case 'page-right':
        return movePage(1);
      case 'delete-page':
        return deletePage();
      case 'raw':
        return preview(dataFor(q.dataId), 0, q.indices);
      case 'lock': {
        const lock = !selectionItems().some((t) => t.lock);
        return mutate(s.ids, () => ({ lock }));
      }
      case 'layer-mute':
      case 'layer-lock': {
        const id = el.closest('[data-id]').dataset.id;
        const field = op === 'layer-lock' ? 'lock' : 'mute';
        return mutate([id], (c) => ({ [field]: !c[field] }));
      }
      case 'remove':
        return remove();
      case 'brush':
        return brush(s.brush ? null : q);
      case 'copy':
        return copy();
      case 'paste':
        return duplicate(s.clipboard);
      case 'duplicate':
        return duplicate();
      case 'preview':
        return changeMode('preview');
      case 'keep':
        return finalExit(false);
      case 'discard':
        return finalExit(true);
    }
  }

  async function dispatch(op, el, e) {
    if (s.writing) return;
    switch (op) {
      case 'xy-new':
        return newXY();
      case 'xy-metrics': {
        const metrics = s.ids.map(id => current().items.find(q => q.id === id));
        if (editing() && metrics.length===2 && metrics.every(q=>q?.kind==='metric'))
          return newXY({seed:metrics.map(m=>({dataId:m.dataId,index:m.indices[0]}))});
        return;
      }
      case 'xy-edit':
        return newXY({id:el.closest('[data-uid]')?.dataset.uid || selected()?.id});
      case 'xy-raw':
        if (selected()?.kind === 'xy') return TZSXY.inspect(selected());
        return;
      case 'smart':
        return openSmart();
      case 'smart-find':
        if (smart()) return SmartUI.find(s, (k) => openSmart(s.sourceId, { focus: k }));
        return;
      case 'why':
        if (smart()) return SmartUI.why(s);
        return;
      case 'smart-home':
        if (smart() && (!s.smart.parent || s.smart.parent.mode === 'read')) {
          return SmartUI.home(s, async (patch) => {
            await R.update(s.projectId, patch);
            if (s.smart.parent) s.smart.parent.home = patch.home;
            close();
            $('.pe-header').outerHTML = U.head(s);
            toast('已更新此项目的首页设置');
          });
        }
        return;
      case 'smart-raw':
        if (smart()) {
          close();
          return preview(dataFor(s.sourceId));
        }
        return;
      case 'adopt':
        return adopt();
      case 'choose-pages':
        if (smart()) {
          const space = spaceForPages();
          if (!space) return toast('个人页面已达 20 页，可先在编辑器中整理。', true);
          return SmartUI.choose(s, space, adopt);
        }
        return;
      case 'exit':
        return exit();
      case 'edit':
        return enter();
      case 'save-as':
        if (s.mode === 'read') return saveAs();
        return;
      case 'hidden-items': {
        const id = current().id;
        enter();
        if (!editing()) return;
        tab(id);
        s.left = 'layers';
        left();
        const hidden = current().items.find(q => q.mute);
        if (hidden) select([hidden.id], true);
        return;
      }
      case 'publish':
        return publish();
      case 'review':
        return jump(el.dataset.page, el.dataset.item);
      case 'tab':
        if (cycle) {
          stopCycle();
          $('.pe-header').outerHTML = U.head(s);
          tabs();
        }
        return tab(el.dataset.id);
      case 'show-all':
        return beginCycle();
      case 'to-stage':
        return leave('stage');
      case 'to-source':
        return leave('data');
      case 'fullscreen':
        return Stage.act('fullscreen');
      case 'image':
        return exportPage();
      case 'present':
        return present();
      case 'prior':
        return nextPage(-1);
      case 'next':
        return nextPage(1);
      case 'pin': {
        const home = !s.home;
        await R.update(s.projectId, { home });
        if (active()) {
          s.home = home;
          $('.pe-header').outerHTML = U.head(s);
          tabs();
          toast(home ? '已设为项目首页' : '已恢复原来的项目首页');
        }
        return;
      }
    }
    if (editing()) return tools(op, el, e);
  }
  function toggleID(ids, id) {
    return ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id];
  }
  function pointer(e) {
    if (!editing() || s.writing || modal.open || e.button !== 0 || PageDrag.busy) return;
    const el = e.target.closest('[data-insert]'),
      block = e.target.closest('.pe-plane .pg-block');
    if (!el && !block) {
      const desk = e.target.closest('.pe-desk');
      if (desk) {
        if (s.brush) brush(null);
        if (
          e.clientX > desk.getBoundingClientRect().left + desk.clientWidth ||
          e.clientY > desk.getBoundingClientRect().top + desk.clientHeight
        )
          return;
        PageDrag.marquee(e, e.shiftKey ? s.ids.slice() : [], (ids) => {
          if (!editing()) return;
          if (ids) select(ids);
          if (s.pendingRefresh) {
            s.pendingRefresh = false;
            refresh();
          }
        });
      }
      return;
    }
    if (document.activeElement?.matches('input,textarea,select')) document.activeElement.blur();
    const pg = current();
    const item = el ? makeItem(el) : pg.items.find((q) => q.id === block.dataset.uid);
    if (!item) return;
    if (s.brush) {
      if (block) {
        e.preventDefault();
        return paintStyle(item, e.shiftKey);
      }
      brush(null);
    }
    const edge = e.target.closest('[data-edge]')?.dataset.edge;
    const mode = el ? 'new' : edge ? 'size' : 'move';
    if (!el) {
      if (e.shiftKey || e.metaKey) return select(toggleID(s.ids, item.id));
      if (!s.ids.includes(item.id) || s.right === 'page') select([item.id]);
      if (selectionItems().some((q) => q.lock)) return;
    }
    const ids = el ? [item.id] : s.ids;
    PageDrag.start(e, {
      mode,
      edge,
      item,
      items: pg.items,
      ids,
      step: pg.step,
      onCommit(list) {
        try {
          if (el && item.kind === 'xy') newXY({dropped:{list,id:item.id}});
          else stageItems(list, ids, { keep: !el });
        } catch (e) {
          onFailure(e);
        }
        if (s.pendingRefresh) {
          s.pendingRefresh = false;
          refresh();
        }
      },
      onCancel(started) {
        if (!active()) return;
        if (!started && !el && s.ids.length > 1) select([item.id]);
        if (started) fit();
        if (s.pendingRefresh) {
          s.pendingRefresh = false;
          refresh();
        }
      },
    });
  }
  function nudge(e) {
    const q = selected();
    if (!q) return;
    unlocked();
    const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    const requests = e.shiftKey
      ? selectionItems().map((box) => G.resize(box, 'se', dx, dy))
      : G.delta(current().items, s.ids, dx, dy);
    const list = G.arrange(current().items, requests);
    stageItems(list, s.ids, { group: 'nudge-' + s.ids.join(), update: 'fields' });
    reveal(q.id);
  }
  function focusTitle(id) {
    const q = current().items.find((c) => c.id === id);
    if (!q || q.lock) return;
    s.rightHidden = false;
    $('#pe-shell').classList.remove('pe-no-right');
    select([id]);
    const field = $('.pe-right [data-field="' + (q.kind === 'note' ? 'text' : 'title') + '"]');
    field?.focus();
    field?.select();
  }
  function keyboard(e) {
    if (!active() || modal.open || s.writing || e.isComposing) return;
    if (e.key === 'Escape') {
      if (s.brush) {
        brush(null);
        e.preventDefault();
        return;
      }
      if ($('.pe-present')) {
        present();
        return;
      }
      if (PageDrag.busy) {
        PageDrag.cancel();
        e.preventDefault();
        return;
      }
      if (e.target.matches('input,select,textarea')) {
        e.target.blur();
        return;
      }
      if (s.mode === 'preview') changeMode('edit');
      else if (editing()) select([]);
      else if (cycle) {
        stopCycle();
        $('.pe-header').outerHTML = U.head(s);
        tabs();
      } else if (smart()) closeSmart();
      return;
    }
    const meta = e.metaKey || e.ctrlKey,
      key = e.key.toLowerCase(),
      text = e.target.matches('input,select,textarea');
    if (!editing() && !text && !meta && ['arrowleft', 'arrowright'].includes(key)) {
      e.preventDefault();
      nextPage(key === 'arrowleft' ? -1 : 1);
      return;
    }
    if (meta && key === 's' && s.mode !== 'read') {
      e.preventDefault();
      publish().catch(onFailure);
      return;
    }
    if (meta && key === 'e' && s.mode !== 'edit') {
      e.preventDefault();
      enter();
      return;
    }
    if (text || !editing() || PageDrag.busy) return;
    if (meta && ['z', 'y', 'd', 'a', 'c', 'v', '0', '+', '=', '-'].includes(key)) {
      e.preventDefault();
      if (key === 'z' || key === 'y') return undo(e.shiftKey || key === 'y');
      if (key === 'd') return duplicate();
      if (key === 'c') return copy();
      if (key === 'v') return duplicate(s.clipboard);
      if (key === 'a') return select(current().items.map((q) => q.id));
      if (key === '0') return zoom(0);
      return zoom(key === '-' ? -1 : 1);
    }
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      remove();
      return;
    }
    if (key === 'enter' && e.target.closest('.pg-hit')) {
      e.preventDefault();
      return focusTitle(e.target.closest('[data-uid]').dataset.uid);
    }
    if (key.startsWith('arrow') && s.ids.length) {
      e.preventDefault();
      nudge(e);
    }
  }
  function command(key) {
    if (s?.writing) return;
    if (key === 'smart') return smart() ? closeSmart() : openSmart();
    if (key === 'smart-find') {
      if (!smart())
        return openSmart().then(() => {
          if (smart()) return dispatch('smart-find');
        });
      return dispatch('smart-find');
    }
    if (smart()) {
      if (['page-edit', 'page-publish', 'appearance', 'chart', 'studio'].includes(key)) return adopt();
      if (key === 'view-source') return preview(dataFor(s.sourceId));
      if (key === 'page-read') return closeSmart();
      if (key === 'stage' && !s.smart.parent?.dirty) return leave('stage');
      return;
    }
    if (key === 'page-edit') return enter();
    if (key === 'page-read') return read();
    if (!active()) return;
    if (key === 'page-undo' || key === 'page-redo') return undo(key === 'page-redo');
    if (editing() && !s.writing && !PageDrag.busy) {
      if (key === 'studio') return gallery();
      if (key === 'chart') return gallery(true);
      if (key === 'page-all') return select(current().items.map((q) => q.id));
      if (key === 'page-copy') return copy();
      if (key === 'page-paste') return duplicate(s.clipboard);
    }
    if (key === 'page-publish') {
      if (s.mode !== 'read') return publish();
      return toast('当前页面已保存。');
    }
    if (key === 'view-source') {
      if (s.mode === 'read') return leave('data');
      if (selected()?.kind === 'xy') return TZSXY.inspect(selected());
      const d = dataFor(selected()?.dataId) || source().d;
      return d ? preview(d) : toast('本项目还没有原始数据。');
    }
    if (s.mode === 'read') {
      if (key === 'stage') return leave('stage');
      if (key === 'appearance') return leave('palette');
      if (['chart', 'studio'].includes(key)) return enter();
    }
    if (key === 'appearance') {
      if (s.mode === 'preview') changeMode('edit');
      s.rightHidden = false;
      $('#pe-shell').classList.remove('pe-no-right');
      s.right = 'page';
      right();
      return;
    }
    toast('请先保存或退出页面编辑。');
  }
  function reset() {
    requestId++;
    PageDrag.cancel();
    stopCycle();
    deskObserver.disconnect();
    s = null;
    scheduleMenu();
  }
  document.addEventListener('focusin', scheduleMenu);
  document.addEventListener('focusout', scheduleMenu);
  document.addEventListener('focusout', () => {
    if (!s?.refreshProperties) return;
    setTimeout(() => {
      if (
        editing() &&
        s.refreshProperties &&
        !document.activeElement?.closest('.pe-properties') &&
        !modal.open
      )
        right(true);
    }, 100);
  });
  new MutationObserver(scheduleMenu).observe(document.getElementById('modal'), {
    attributes: true,
    attributeFilter: ['open'],
  });
  document.addEventListener('click', (e) => {
    if (!active()) return;
    const b = e.target.closest('button');
    if (b && b.disabled) return;
    if (b?.hasAttribute('data-organize') && !modal.open && !s.writing)
      return organize(b.closest('.pg-block')?.dataset.uid, b.closest('.dc-panel')?.querySelector('.dc-group')?.value);
    if (b?.dataset.pg) return Scene.interact(b, current());
    if (e.target.closest('.pe-status.error')) return writeDraft().catch(onFailure);
    if (!b) return;
    if (b.dataset.op) dispatch(b.dataset.op, b, e).catch(onFailure);
    if (b.dataset.insert) dispatch('insert', b, e).catch(onFailure);
  });
  document.addEventListener('dblclick', (e) => {
    if (!editing() || modal.open || s.writing) return;
    const node = e.target.closest('.pg-block');
    if (node?.dataset.kind === 'comparison') return organize(node.dataset.uid);
    if (node?.dataset.kind === 'xy') return newXY({id:node.dataset.uid});
    if (node) return focusTitle(node.dataset.uid);
    if (e.target.closest('[data-op=fit]')) {
      s.zoom = 1;
      fit();
    }
    if (e.target.closest('[data-op=tab]')) {
      s.rightHidden = false;
      $('#pe-shell').classList.remove('pe-no-right');
      select([]);
      const input = $('.pe-right [data-field=name]');
      input?.focus();
      input?.select();
    }
  });
  document.addEventListener('input', (e) => {
    if (!editing() || s.writing) return;
    if (e.target.matches('.pe-search input')) {
      s.search = e.target.value;
      $('.pe-library').innerHTML = U.library(s);
      $('.pe-library').scrollTop = 0;
      return;
    }
    try {
      fieldValue(e.target, 'input');
    } catch (err) {
      onFailure(err);
    }
  });
  document.addEventListener('change', (e) => {
    if (smart() && !s.writing) {
      const k = e.target.dataset.field,
        v = e.target.value;
      if (k === 'smart-data') return openSmart(v);
      if (k === 'smart-group') return openSmart(s.sourceId, { index: +v });
      if (k === 'smart-skin' && Object.hasOwn(M.skins, v)) {
        s.smart.skin = v;
        s.smart.recent.clear();
        for (const pg of s.book.pages) pg.skin = v;
        tabs();
        display();
        return;
      }
    }
    if (active() && (s.mode === 'read' || smart()) && e.target.matches('.pe-header [data-field=project]')) {
      const id = e.target.value;
      if (s.writing || Intake.write || !state.projects.some((p) => p.id === id)) {
        e.target.value = state.active;
        toast('请在当前保存完成后切换项目。');
        return;
      }
      if (id !== state.active) switchProject(id, smart());
      return;
    }
    if (!editing() || s.writing) return;
    try {
      fieldValue(e.target, 'change');
    } catch (err) {
      right(true);
      onFailure(err);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    try {
      pointer(e);
    } catch (err) {
      onFailure(err);
    }
  });
  document.addEventListener(
    'keydown',
    (e) => {
      try {
        keyboard(e);
      } catch (err) {
        onFailure(err);
      }
    },
    true
  );
  document.addEventListener('focusin', (e) => {
    if (!editing() || !e.target.matches('.pg-hit') || PageDrag.busy) return;
    const id = e.target.closest('[data-uid]').dataset.uid;
    if (!s.ids.includes(id)) select([id]);
  });
  return {
    newXY,
    appendXY,
    openSmart,
    smart,
    read,
    enter,
    show,
    refresh,
    flush,
    reset,
    command,
    active,
    editing,
    get busy() {
      return PageDrag.busy || !!s?.writing;
    },
  };
})();
