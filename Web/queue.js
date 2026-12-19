'use strict';

// A single consumer serializes automatic changes with the dashboard's normal save path.
// A result is published only after both data and the request ID are durable.
const Intake = (() => {
  let current, writing, latest, fault;
  const live = () => !state.autoPaused && !fault;
  const label = () => (state.autoPaused ? '已暂停' : fault ? '等待重试' : '接收中');
  const text = (entry) => {
    if (!entry) return '数据由外部接口更新，可在这里查看或导出副本。';
    if (entry.status === 'rejected') return '已退回 · ' + entry.name + ' · ' + entry.message;
    const summary = entry.status === 'duplicate' ? '已忽略重复请求' : '已导入 ' + entry.rows + ' 行';
    return entry.project + ' / ' + entry.dataset + ' · ' + summary;
  };
  const badge = () => `<span class="intake-state ${live() ? '' : 'idle'}"><i></i>${label()}</span>`;
  function strip() {
    return `<section class="sheet intake row">
      <div class="intake-symbol">${icon('lock', 21)}</div>
      <div class="intake-copy"><div class="actions"><h2>原始数据只读</h2><span class="intake-badge">${badge()}</span></div>
      <div class="intake-detail">${esc(fault || text(latest))}</div></div>
      ${btn('copy', 'copy-id', '复制项目 ID')}
    </section>`;
  }
  function update() {
    for (const node of $$('.intake-badge')) node.innerHTML = badge();
    for (const node of $$('.intake-detail')) {
      node.textContent = fault || text(latest);
      node.title = node.textContent;
      node.classList.toggle('issue', Boolean(fault) || latest?.status === 'rejected');
    }
  }

  function available() {
    return (
      window.Mac &&
      state &&
      !state.autoPaused &&
      !saveJob &&
      !saveError &&
      !dragging &&
      !PageEditor.busy &&
      !document.body.classList.contains('taking') &&
      (!modal.open || modal.matches('.enlarged'))
    );
  }
  function redraw(result, added) {
    const affected = result.projectId === state.active;
    if (!affected && !added) return;
    if (view === 'pages') {
      PageEditor.refresh(affected);
      return;
    }
    const draft = $('#css')?.value;
    const enlarged = modal.open && modal.matches('.enlarged') ? $('article', modal).dataset.card : null;
    if (affected) {
      const target = project().datasets.find((d) => d.name === result.dataset);
      for (const c of project().cards)
        if (c.dataId === target?.id && ['replace', 'snapshot'].includes(result.mode)) delete zoom[c.id];
    }
    render();
    if (draft !== undefined && $('#css')) $('#css').value = draft;
    if (enlarged) refreshCard(cardFor(enlarged));
  }
  async function commitBatch(next, result, digest) {
    const added = next.projects.length !== state.projects.length;
    const raw = JSON.stringify(next);
    if (
      raw.length > 256 * 1024 * 1024 ||
      (raw.length > 85 * 1024 * 1024 && new TextEncoder().encode(raw).length > 256 * 1024 * 1024)
    ) {
      return {
        status: 'rejected',
        requestId: result.requestId,
        code: 'WORKSPACE_FULL',
        message: '本次导入会使工作区超过 256 MiB。',
      };
    }
    await Mac.call('importBatch', { text: raw, digest });
    state = lockSources(next);
    redraw(result, added);
    const imported = state.projects
      .find((p) => p.id === result.projectId)
      ?.datasets.find((d) => d.name === result.dataset);
    if (imported) TZSInsights.request(imported).catch(() => {});
    return result;
  }
  async function handle(job) {
    if (job.error) return { status: 'rejected', code: 'INVALID_FILE', message: job.error };
    let plan;
    try {
      plan = TZSAuto.plan(state, job.text, job.digest);
    } catch (e) {
      if (!e.code) throw e;
      const rejection = { status: 'rejected', code: e.code, message: e.message };
      if (e.requestId) rejection.requestId = e.requestId;
      return rejection;
    }
    if (plan.next === state) return plan.result;
    try {
      writing = commitBatch(plan.next, plan.result, job.digest);
      return await writing;
    } finally {
      writing = null;
    }
  }
  async function consume() {
    let accepted = 0,
      rejected = 0,
      changed = false;
    for (let i = 0; i < 12 && available(); i++) {
      const job = await Mac.call('inboxNext');
      if (!job || !available()) break;
      const result = await handle(job);
      const receipt = { name: job.name, ...result, finishedAt: new Date().toISOString() };
      if (!(await Mac.call('inboxFinish', job.digest ? { ...receipt, digest: job.digest } : receipt)))
        throw Error('回执未能写入，将自动重试。');
      latest = receipt;
      changed = true;
      if (result.status === 'imported') accepted++;
      if (result.status === 'rejected') rejected++;
    }
    if (fault || changed) {
      fault = null;
      update();
    }
    if (!modal.open) {
      if (rejected) toast('自动导入 · ' + rejected + ' 份已退回，请检查接入回执。', true);
      else if (accepted)
        toast(
          accepted === 1 && latest.status === 'imported' ? text(latest) : '已自动导入 ' + accepted + ' 份数据'
        );
    }
  }
  function drain() {
    if (current) return current;
    if (!available()) return;
    current = consume()
      .catch((e) => {
        fault = '自动导入暂缓 · ' + (e.message || String(e));
        update();
      })
      .finally(() => (current = null));
    return current;
  }
  return {
    strip,
    drain,
    update,
    get pending() {
      return current;
    },
    get write() {
      return writing;
    },
  };
})();
window.drainInbox = Intake.drain;
