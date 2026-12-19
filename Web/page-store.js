'use strict';
const PageRepo = (() => {
  const cache = new Map(),
    errors = new Map(),
    recovered = new Set();
  let chain = Promise.resolve();
  const empty = (id) => ({ version: 1, projectId: id, published: null, draft: null, home: false });
  const get = (id = state.active) => cache.get(id) || empty(id);
  const failed = (id = state.active) => errors.get(id);
  const personal = (p) => Boolean(get(p.id).published && get(p.id).home);
  const automatic = (p) => {
    const row = get(p.id);
    return (
      !personal(p) && p.datasets.length > 0 && (Object.hasOwn(row, 'smart') ? !!row.smart : !!p.autoHome)
    );
  };
  async function load() {
    cache.clear();
    errors.clear();
    recovered.clear();
    let rows = {};
    try {
      if (window.Mac) rows = await Mac.call('pagesLoad');
      else
        for (const p of state.projects) {
          const text = localStorage.getItem('tzs.pages.' + p.id);
          if (text) rows[p.id] = { text };
        }
    } catch (e) {
      for (const p of state.projects) errors.set(p.id, e.message);
      toast('自定义页面暂不可用，原看板仍可查看。', true);
      return;
    }
    for (const p of state.projects) {
      const row = rows[p.id];
      if (!row) continue;
      try {
        if (row.error) throw Error(row.error);
        const doc = JSON.parse(row.text);
        if (doc.projectId !== p.id || doc.version !== 1) throw Error('自定义页面的项目或版本不匹配。');
        for (const book of [doc.published, doc.draft])
          if (book) {
            if (
              !book.pages.some((pg) => pg.id === book.active) ||
              book.pages.some((pg) => !PageGrid.valid(pg.items))
            )
              throw Error('页面布局已损坏。');
          }
        if (row.recovered) recovered.add(p.id);
        cache.set(p.id, doc);
      } catch (e) {
        errors.set(p.id, e.message || '自定义页面无法读取。');
      }
    }
    if (failed()) toast(failed(), true);
    else if (recovered.has(state.active)) toast('自定义页面已从上次备份恢复。');
  }
  // Serialize snapshots before queuing. Draft writes cannot capture later
  // mutations and finishing an old save cannot overwrite a newer layout.
  function update(id, patch) {
    const fixed = PageModel.clone(patch);
    const task = chain.then(async () => {
      if (failed(id)) throw Error(failed(id));
      const next = { ...get(id), ...fixed };
      const text = JSON.stringify(next);
      if (window.Mac) await Mac.call('pagesSave', { projectId: id, text });
      else localStorage.setItem('tzs.pages.' + id, text);
      cache.set(id, next);
      return next;
    });
    chain = task.then(
      () => {},
      () => {}
    );
    return task;
  }
  return { load, get, failed, update, personal, automatic, flush: () => chain };
})();
