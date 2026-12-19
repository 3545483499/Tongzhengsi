"""Exercise real external feeds and the smart reader in an isolated WKWebView."""
import json
from pathlib import Path
import subprocess
import tempfile
import time

from report_integration import APP, push

SCRIPT = """
const check=(test,msg)=>{if(!test)throw Error(msg+' '+$('#toast').textContent)};
const until=async(test,msg)=>{
  for(let i=0;i<170;i++){
    if(test())return;
    await new Promise(r=>setTimeout(r,70));
  }
  check(false,msg);
};
const op=k=>$('[data-op="'+k+'"]').click();
const change=(k,v)=>{
  const select=$('[data-field="'+k+'"]');
  check(select,'控件不存在 '+k);
  select.value=v;select.dispatchEvent(new Event('change',{bubbles:true}));
};
const dataset=name=>project().datasets.find(d=>d.name===name);
await until(()=>$$('.project').length===4,'没有收到外部宽表');
$('.project:first-child button').click();
await until(()=>$('.pe-mode-smart .pg-data-table'),'导入默认页');
check(project().cards.length===20&&project().datasets[0].series.length===24,'宽表数量');
check($$('[data-field=smart-group] option').length===25,'遗漏指标组');
change('smart-group',24);
await until(()=>$('.pg-data-table')?.textContent.includes('指标24'),'末组不可访问');
check($('.si-rank') && !$('.pg-basic path[stroke-linejoin]'),'分类误用折线');
op('smart-find');
const search=$('.si-search input');
search.value='单位24';search.dispatchEvent(new Event('input',{bubbles:true}));
check($$('.si-results button').length===1,'单位匹配结果错误');
search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
await until(()=>$('.pg-subtitle')?.textContent.includes('聚焦'),'没有进入单列视图');
$('.pg-block[data-kind=stat] [data-pg=raw]').click();
check($$('#modal th').length===2&&$('#modal .table-wrap').textContent.includes('指标24'),'只读列引用不正确');
check(!$('#modal input,#modal textarea'),'原始数据含输入框');
const cols=$('#si-raw-columns');
cols.value='1';cols.dispatchEvent(new Event('change',{bubbles:true}));
check($$('#modal th').length===13&&!$('#modal .table-wrap').textContent.includes('指标24'),'宽表切换显示列失败');
$('#modal [data-act=close]').click();
op('smart-home');$('#modal [value=smart]').click();$('#modal [data-act=submit]').click();
await until(()=>!modal.open,'记住单列');
await window.flushDashboard();await start();
await until(()=>$('.pg-subtitle')?.textContent.includes('聚焦')&&$('.pg-data-table')?.textContent.includes('指标24'),'重启丢失单列引用');
const heading=$('.pg-headline').textContent;
await until(()=>dataset('区域汇总')&&dataset('站点坐标')&&dataset('本次快照')&&dataset('实测过程'),'等待附加数据集');
check($('.pg-headline').textContent===heading,'外部新数据抢占当前视图');
change('smart-data',dataset('区域汇总').id);
await until(()=>$('.si-aggregate'),'没有分组汇总');
check($$('.si-aggregate tbody tr').length===2,'重复标签未分组');
check($('.si-aggregate tbody tr td:nth-child(3)').textContent==='-1.5','分组均值错误');
check(!$('.si-aggregate img,.si-aggregate textarea,.si-aggregate input'),'分组标签含非文本内容');
$('.pg-block[data-kind=breakdown] [data-pg=enlarge]').click();
check($('.pg-large .si-aggregate td'),'分组统计无法放大');
$('#modal [data-act=close]').click();
change('smart-data',dataset('站点坐标').id);
await until(()=>$('.pg-graph canvas')&&$('.pg-headline').textContent.includes('站点坐标'),'经纬度列不在开头');
op('why');
check($('.si-analysis').textContent.includes('超出范围的 1 对'),'坐标过滤说明');
$('#modal [data-act=close]').click();
change('smart-data',dataset('本次快照').id);
await until(()=>$('.pg-headline').textContent.includes('本次快照'),'切换单行');
check($('.pg-stat')&& !$('.pg-graph'),'单行数据生成趋势');
change('smart-data',dataset('实测过程').id);
await until(()=>$('.pg-headline').textContent.includes('实测过程'),'分组切换');
check($('.pg-block[data-kind=stat]') && $('.pg-basic'),'稀疏读数布局');
check(!$('.pg-body img,.pg-body input,.pg-body textarea'),'来源标签被当成代码执行');
const trend=$('.pg-headline').textContent;
change('smart-skin','jade');
const oldGraph=$('.pg-graph svg');
$$('[data-op=tab]').find(b=>b.textContent==='数据明细').click();
check($('.si-summary')&&!$('.pg-graph'),'未切换到明细');
op('smart-home');$('#modal [value=smart]').click();$('#modal [data-act=submit]').click();
await until(()=>!modal.open,'智能首页未写入');
await until(()=>$('.pg-data-table')?.textContent.includes('717'),'翻页后没有收到实时数据');
op('tab');
await until(()=>$('.pg-block[data-kind=metric] .pg-stat')?.textContent.includes('717'),'未刷新最新读数');
check($('.pg-graph svg')!==oldGraph,'仍然显示上一批数据的图形');
check($('.pg-surface').dataset.skin==='jade'&&$('.pg-headline').textContent===trend,'实时追加后丢失查看设置');
check($('.pg-data-table').textContent.includes('717'),'原始明细缺少追加行');
op('adopt');op('publish');
await until(()=>$('.pe-mode-read'),'发布');
await window.flushDashboard();
const id=state.active, before=(await Mac.call('pagesLoad'))[id].text;
await until(()=>$('.pg-block[data-kind=metric] .pg-stat')?.textContent.includes('823'),'发布后没有跟随更新');
check((await Mac.call('pagesLoad'))[id].text===before,'外部数据改写了发布页面');
const doc=JSON.parse(before);
check(!doc.home&&doc.smart.skin==='jade'&&doc.smart.dataId===dataset('实测过程').id,'智能首页引用错误');
await start();
await until(()=>$('.pe-mode-smart')&&$('.pg-stat')?.textContent.includes('823'),'重启未恢复智能首页');
check($('.pg-surface').dataset.skin==='jade','重启丢失智能配色');
check(!$('.pg-body input,.pg-body textarea,[contenteditable=true]'),'页面包含编辑数据的入口');
change('smart-data',dataset('区域汇总').id);
await until(()=>$('.si-aggregate'),'重启后没有分类统计');
const immutable=await Mac.call('load');
op('adopt');
check($('[data-field=method]'),'分类统计属性无法修改');
change('method','coverage');
check($('.si-agg-info').textContent.includes('完整率')&&$('.si-aggregate').textContent.includes('50%'),'分组完整率');
op('publish');
await until(()=>$('.pe-mode-read'),'发布汇总');
const saved=(await Mac.call('pagesLoad'))[state.active].text;
check(saved.includes('"method":"coverage"')&&!saved.includes('"rows":')&&!saved.includes('"values":'),'汇总写入非法数据');
check(immutable===await Mac.call('load'),'汇总更改原始工作区');
op('exit');
check($('.chart'),'无法返回常规看板');
return 'smart-feed-ok';
"""


def run():
    assert b"--print-test-workspace" in APP.read_bytes(), "请先构建调试版"
    with tempfile.TemporaryDirectory() as tmp:
        test = Path(tmp) / 'scenario.js'
        test.write_text(SCRIPT, encoding="utf8")
        with subprocess.Popen([APP, "--smoke-test", Path(tmp)/"feed.png", test, "--print-test-workspace"],
                              stdout=subprocess.PIPE, text=True) as proc:
            loc = Path(proc.stdout.readline().strip())
            assert loc.is_absolute() and loc.parent.samefile(tempfile.gettempdir())
            inbox = loc / "自动导入"

            def send(req):
                result = push(req, root=inbox, wait=8)
                assert result["status"] == "imported", result
                return result

            wide = dict(version=1, project='数据组织验证', createProject=True, dataset='宽表', mode='create',
                        columns=['分类']+[f'指标{i} (单位{i})' for i in range(1,25)],
                        rows=[[f'记录{i}', *[i*k-43 for k in range(1,25)]] for i in range(20)],
                        requestId="wide")
            pid = send(wide)["projectId"]
            page = loc / "页面" / (pid.lower() + ".json")

            def wait_for(kind):
                for _ in range(295):
                    if page.exists():
                        doc=json.loads(page.read_bytes())
                        if doc.get(kind) and doc['smart']['kind']!='focus':
                            return
                    if proc.poll() is not None:
                        raise AssertionError(proc.stdout.read())
                    time.sleep(.05)
                raise RuntimeError("未写入页面配置 " + kind)

            base = dict(version=1, projectId=pid, mode="append")
            send(dict(base, requestId="pivot", dataset="区域汇总", columns=["区域","差值","读数"],
                      rows=[["甲",-5,None],["<img src=x>",8,9],["甲",2,6]]))
            send(dict(base, requestId="geo", dataset="站点坐标", columns=["站点","数量","纬度","经度"],
                      rows=[["甲",3,30,114],["乙",8,120,110],["丙",12,32,116]]))
            send(dict(base, requestId="snapshot", dataset="本次快照", columns=["时刻","电流 (A)","功率 (W)"],
                      rows=[["16:20",3.5,14.1]]))
            process = dict(base, dataset="实测过程", columns=["日期","<img src=x> (V)"])
            send(dict(process, requestId="process", rows=[[f"2026-10-0{i}", 110 if i==1 else 210 if i==3 else None]
                                                         for i in range(1,6)]))
            wait_for("smart")
            send(dict(process,requestId="next",rows=[["2026-10-06",717]]))
            wait_for("published")
            send(dict(process,requestId="last",rows=[["2026-10-07",823]]))
            output = proc.communicate(timeout=20)[0]
            assert proc.returncode==0 and "smart-feed-ok" in output,output
            print("原生宽表、分类、坐标筛选、快照、稀疏实测、首页设定、自动刷新和重启通过。")


if __name__ == "__main__":
    run()
