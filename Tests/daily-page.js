// Ordinary v1 sources can be opted in explicitly without annotating any cells.
const check = (ok,msg) => { if (!ok) throw Error(msg + ' ' + ($('#problem')?.textContent || '')); };
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
const until = async fn => {
  for (let i=0;i<120;i++) { if (fn()) return; await wait(40); }
  check(false,'页面未就绪');
};
const click = sel => {
  const el = $(sel);
  check(el && !el.disabled && el.offsetWidth>0,'找不到 ' + sel);
  el.click();
};
const op = k => click('[data-op="'+k+'"]');
const before = await Mac.call('load');
check(!$('.dc-panel'),'普通数据不应自动增加对比');
click('[data-act=page-edit]');
check(!$('.dc-panel'),'旧页面不应被改变');
click('[data-insert=comparison]');
check($('.pe-selected[data-kind=comparison]') && $$('.dc-number').length===5,'普通逐日表不能添加对比');
op('organize');
check($$('.oa-groups [data-pick]').length===2 && $('[data-oa=auto]').hidden,'逐日来源识别错误');
click('.oa-groups [data-row="1"] input');
click('.oa-groups [data-row="0"] [data-oa=inspect]');
click('.oa-fields [data-row="1"] input');
click('[data-oa=format][data-format=compact]');
click('#modal [data-act=submit]');
await until(()=>!modal.open);
op('publish');
await until(()=>$('.pe-mode-read'));
check($$('.dc-group option').length===2 && $$('.dc-number').length===4 && $('.dc-panel').dataset.format==='compact','选项丢失');
check($('.dc-number strong').textContent==='31.2' && $('.dc-body').textContent.includes('个百分点'),'测量值或单位错误');
const first = document.querySelector('.dc-group').value;
click('.dc-tabs [data-choice]:nth-child(2)');
check($('.dc-group').value!==first && $$('.dc-number').length===1,'不能切换普通表');
click('.dc-raw');
check($('.si-raw-table [aria-current=true] td').textContent===project().datasets[1].x.at(-1),'未定位到对应数据源');
click('#modal [data-act=close]');
await window.flushDashboard();
await start();
check($$('.dc-number').length===4,'重启后选择丢失');
check(await Mac.call('load')===before,'选组回写工作区');
return '普通表手动对比、跨表选列、百分点、原始行定位及重启验证通过';
