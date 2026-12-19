"""Exercise live page refresh with the real v1/v2 producer in a disposable Mac workspace."""
import json
from pathlib import Path
import subprocess
import tempfile
import time

from report_integration import APP, ROOT, fixture, push

SCRIPT = """
const check=(ok,msg)=>{if(!ok)throw Error(msg+' '+$('#toast').textContent)};
const until=async(q,msg)=>{
  for(let i=0;i<145;i++){if(q())return;await new Promise(r=>setTimeout(r,80))}
  check(false,msg);
};
const fill=(key,value,phase='change')=>{
  const input=$('[data-field="'+key+'"]');
  check(input,'没有'+key);
  input.value=value;input.dispatchEvent(new Event(phase,{bubbles:true}));
};
const act=key=>$('[data-op="'+key+'"]').click();
await until(()=>$$('.project').length===4,'等待第一个快照');
$('.project:first-child button').click();
await until(()=>$('.pe-mode-smart'),'打开智能看板');
act('exit');
await until(()=>$('.rs-heat'),'打开报告');
$('#toolbar [data-act=page-edit]').click();
check($('.pg-report .rs-heat .rs-blank')&&$('.pg-report .rs-bars .missing'),'空值与附表未显示');
check($$('.pg-legend button').length===9,'九条线未保留');
let titleField=$('[data-field=title]');
titleField.focus();
fill('title','更新中保留光标','input');
titleField.setSelectionRange(1,4);
await window.flushDashboard();
await until(()=>$('.pg-report .rs-heat')?.textContent.includes('n=3'),'编辑时快照未刷新');
check(document.activeElement===titleField&&titleField.value==='更新中保留光标'&&titleField.selectionStart===1&&titleField.selectionEnd===4,'刷新干扰输入');
check($('.pg-report .rs-bars').textContent.includes('3.5'),'实测更新未同步附表');
check(!$('.dc-panel'),'不应在编辑器中增加布局组件');
titleField.blur();
await until(()=>$$('[data-field=source] option').length===2,'不能查看新接入的数据集');
const id=project().datasets.find(d=>d.name==='电源测试').id;
const original=project().datasets.find(d=>d.name==='分组').id;
fill('source',id);
$('[data-insert=metric]').click();
check($('[data-field=bind]').value===id,'没有从组件栏继承来源');
fill('bind',original);
check($('.pg-stat strong').textContent.includes('75'),'不能改为引用另一数据集');
fill('bind',id);
fill('title','电压观测','input');
act('publish');
await until(()=>$('.pe-mode-read'),'没有保存页面');
check($$('.dc-panel').length===1&&$('.dc-number').textContent.includes('+25.0'),'已发布页面缺少对比');
$('.dc-panel [data-dc=mean]').click();
const before=(await Mac.call('pagesLoad'))[state.active].text;
await until(()=>$('.pg-stat strong')?.textContent.includes('4.123'),'外部追加没有更新已发布页面');
const after=(await Mac.call('pagesLoad'))[state.active].text;
check(before===after,'自动更新改写了页面配置');
check($('.dc-before').textContent.includes('1/5 次'),'新数据到达后未保留对比方式');
check($('.pg-block[data-kind=chart] h3').textContent.includes('更新中保留光标'),'自定义标题丢失');
const baseline=await Mac.call('load');
const p=JSON.parse(baseline).projects[0];
const data=p.datasets.find(d=>d.id===id);
check(data.x.length===22&&data.series[0].values[21]===4.123,'追加内容不符');
act('edit');act('new-page');$('[data-template=report]').click();$('#modal [data-act=submit]').click();
await window.flushDashboard();await start();
check($('.pe-mode-read')&&$('.pg-stat strong').textContent.includes('4.123'),'重启时误用未发布的草稿');
act('edit');
check($$('[data-op=tab]').length===2&&$('.pe-mode-edit'),'重启后不能恢复草稿');
act('exit');act('discard');
await until(()=>$('.pe-mode-read'),'放弃草稿');
check($('.pg-stat strong').textContent.includes('4.123'),'丢弃草稿恢复成旧读数');
check(baseline===await Mac.call('load'),'页面保存写入原始工作区');
return 'live-page-ok';
"""


def run():
    assert b"--print-test-workspace" in APP.read_bytes(), "请先构建独立调试版"
    with tempfile.TemporaryDirectory() as tmp:
        test = Path(tmp) / "test.js"
        test.write_text(SCRIPT, encoding="utf8")
        with subprocess.Popen([APP, "--smoke-test", Path(tmp)/"page.png", test, "--print-test-workspace"],
                              stdout=subprocess.PIPE, text=True) as proc:
            loc = Path(proc.stdout.readline().strip())
            assert loc.is_absolute() and loc.parent.samefile(tempfile.gettempdir())
            inbox = loc / "自动导入"

            def send(req):
                result = push(req, root=inbox, wait=7)
                assert result["status"] == "imported", result
                return result

            first = send(fixture(False))
            pid = first["projectId"]
            page = loc / "页面" / (pid.lower() + ".json")

            def wait_for(kind):
                for _ in range(125):
                    if page.exists() and json.loads(page.read_bytes())[kind]:
                        return
                    if proc.poll() is not None:
                        raise AssertionError(proc.stdout.read())
                    time.sleep(.05)
                raise RuntimeError("页面保存未完成 " + kind)
            wait_for("draft")
            send(fixture(True))
            req = json.loads((ROOT / "Examples/自动导入示例.json").read_bytes())
            req.pop("project")
            req.pop("createProject")
            req.update(projectId=pid)
            send(req)
            wait_for("published")
            req.update(requestId="page-append", rows=[[21, 4.123, 3.3, 1.1]])
            send(req)
            output = proc.communicate(timeout=20)[0]
            assert proc.returncode == 0 and "live-page-ok" in output, output
            print("编辑时接收 v2 快照、保留光标、切换来源、发布后自动追加、重启恢复草稿与只读检查通过。")


if __name__ == "__main__":
    run()
