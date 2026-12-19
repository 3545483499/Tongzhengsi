"""Test annotated graphs in a disposable native workspace. Run after ./build.sh --debug."""
from pathlib import Path
import json
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "build/通政司.app/Contents/MacOS/Tongzhengsi"
sys.path.insert(0, str(ROOT / "Examples"))
from tzs_push import push

SCRIPT = """
const find = s => document.querySelector(s);
const many = s => document.querySelectorAll(s);
const check = (ok,msg) => { if(!ok)throw Error(msg) };
const until = async fn => {
  for(let i=0;i<140;i++){if(fn())return;await new Promise(r=>setTimeout(r,100))}
  throw Error('等待报告超时');
};
await until(()=>many('.project').length===4);
check(find('.project.picked').textContent.includes('御苑'),'意外切换原项目');
find('.project:first-child button').click();
await until(()=>find('.pe-mode-smart'));
check(find('.si-summary')&&find('.pg-data-table'),'空报告没有回退至原始明细');
Array.from(many('[data-op=tab]')).find(b=>b.textContent.includes('报告附表')).click();
check(find('.pg-report .rs-heat')&&find('.pg-report .rs-bars'),'自动页没有保留来源附表');
find('[data-op=exit]').click();
await until(()=>many('.rs-panel').length===3 && find('.rs-panel .plot svg'));
check(many('.rs-trend .legend').length===9, '九线图例');
check(!find('.rs-trend .plot text').textContent.includes('1 M'),'缺测标尺');
check(find('.rs-heat .rs-blank') && find('.rs-bars .missing'), '缺测未留空');
check(!find('.dc-panel'), '旧快照不应显示对比');
find('.rs-panel [data-act=card-menu]').click();
find('#popover [data-act=edit-card]').click();
find('#modal .symbols [value=chip]').click();
find('#modal [data-act=submit]').click();
await window.flushDashboard();
const current=JSON.parse(await Mac.call('load'));
const p=current.projects[0];
check(p.cards[0].symbol==='chip','样式未保存');
p.datasets[0].report.panels[1].rows[0].cells[0].value=1;
let denied=false;
try{await Mac.call('save',{text:JSON.stringify(current)})}catch{denied=true}
check(denied,'未拒绝原始图表读数更改');
await until(()=>find('.rs-heat').textContent.includes('n=3'));
await until(()=>many('.rs-panel .plot svg path[stroke-width]').length===9);
check(many('.rs-panel').length===3 && many('.project').length===4, '重复创建');
check(many('.dc-panel').length===1&&many('.dc-number').length===9,'对比未随快照出现');
check(find('.dc-number').textContent.includes('+25.0'),'逐日差值');
check(!find('.dc-panel img')&&find('.dc-note').textContent.includes('<img>'),'说明被解析成标记');
const rawBefore=await Mac.call('load');
const n=find('.dc-window input');
n.focus();n.value='3';n.dispatchEvent(new Event('input',{bubbles:true}));n.blur();
check(find('.dc-before').textContent.includes('1/3 次')&&find('.dc-note').textContent.includes('不足'),'均值样本数');
const date=find('.dc-date select');
date.value='2026-01-01';date.dispatchEvent(new Event('change',{bubbles:true}));
check(!find('.dc-number b')&&find('.dc-before').textContent.includes('无历史实测'),'误用了未来值');
find('.dc-fold').click();
check(find('.dc-body').hidden&&rawBefore===await Mac.call('load'),'对比设置不应回写工作区');
find('.dc-fold').click();
check(find('.rs-panel .card-symbol') && find('.rs-bars').textContent.includes('3.5'),'样式丢失或未刷新');
find('.rs-trend [data-act=report-sample]').click();
await until(()=>many('.rs-point').length===9);
check(find('#modal').textContent.includes('n=3')&&!find('#modal input,#modal textarea'),'只读数据点');
find('#modal [data-act=close]').click();
await window.flushDashboard();
const saved=JSON.parse(await Mac.call('load'));
check(saved.projects[0].datasets[0].series[0].values[1]===75,'快照未持久化');
check(saved.projects[0].datasets[0].report.panels[1].rows[0].cells[0].value===3.5,'错误更改被保存');
check(saved.projects[0].datasets[0].series.length===11 && saved.projects[0].cards.length===3,'追加组改变原有卡片');
many('.dc-tabs button')[1].click();
const latest=find('.dc-date select');
latest.value='auto';latest.dispatchEvent(new Event('change',{bubbles:true}));
find('[data-dc=day]').click();
check(many('.dc-detail').length===2 && find('.dc-detail').textContent.includes('3/4 <img>') &&
  !find('.dc-detail img') && find('.dc-number').textContent.includes('+25.00 个百分点'),'新增组标注和百分点');
find('[data-act=report-group][data-index="1"]').click();
find('[data-act=stage]').click();
await until(()=>many('.st-value-note').length===2);
check(find('.st-value-note').textContent.includes('3/4 <img>')&&!find('.st-value-note img'),'看台标注');
check(find('.st-values').textContent.includes('25 个百分点'),'看台差值');
find('[data-act=stage-back]').click();
find('.project:nth-child(2) button').click();
check(!find('.dc-panel'),'对比泄漏到其他项目');
return 'snapshot-ok';
"""


def fixture(updated):
    xs = ["2026-01-01", "2026-01-02"]
    rows = [[x, *([75 if i else 50] * 9 if updated else [None] * 9)] for i, x in enumerate(xs)]
    trend = {"kind": "trend", "title": "趋势", "width": 2, "caption": "示例",
             "groups": [{"title": "读数", "indices": list(range(9)),
                         "cells": [[{"note": "n=3"} if updated else None] * 9 for x in xs]}]}
    if updated:
        trend["dailyTicks"] = True
        trend["groups"][0]["comparison"] = {"label": "日读数", "digits": 1, "order": 0, "note": "<img>"}
    bars = {"kind": "bars", "title": "分组", "width": 1, "caption": "", "columns": ["得分"],
            "rows": [{"label": "一", "cells": [{"value": 3.5 if updated else None, "note": "分"}]}],
            "maximum": 4, "empty": "无记录"}
    matrix = {"kind": "matrix", "title": "分布", "width": 1, "caption": "", "columns": xs,
              "rows": [{"label": "二", "cells": [None, {"value": 75, "note": "n=3"} if updated else None]}],
              "maximum": 100, "empty": "无记录"}
    request = {"version": 2, "project": "独立回归样例", "createProject": True, "dataset": "分组",
            "requestId": "updated" if updated else "initial", "mode": "snapshot",
            "columns": ["日期", *[f"列{i} (M)" for i in range(9)]], "rows": rows,
            "report": {"panels": [trend, bars, matrix]}}
    if updated:
        request["extendGroups"] = True
        request["columns"].extend(["比例甲 (%)", "比例乙 (%)"])
        rows[0].extend([50, None])
        rows[1].extend([75, 0])
        trend["groups"].append({"title": "比例", "indices": [9, 10], "showNotes": True,
            "cells": [[{"note": "1/2", "samples": 2}, None],
                      [{"note": "3/4 <img>", "samples": 4}, {"note": "0/2", "samples": 2}]],
            "comparison": {"label": "比例", "order": 1, "digits": 2, "note": "按日观测"}})
    return request


def run():
    assert b"--print-test-workspace" in APP.read_bytes(), "请先构建独立调试版"
    with tempfile.TemporaryDirectory() as t:
        test = Path(t) / "script.js"
        test.write_text(SCRIPT, encoding="utf8")
        with subprocess.Popen([APP, "--smoke-test", Path(t)/"test.png", test, "--print-test-workspace"],
                              stdout=subprocess.PIPE, text=True) as proc:
            loc = Path(proc.stdout.readline().strip())
            assert loc.is_absolute() and loc.parent.samefile(tempfile.gettempdir())
            inbox = loc / "自动导入"
            def send(req, status):
                result = push(req, root=inbox, wait=7)
                assert result["status"] == status, result
                return result
            a, b = fixture(False), fixture(True)
            first = send(a, "imported")
            for _ in range(100):
                db = json.loads((loc / "dashboard.json").read_bytes())
                if db["projects"][0]["cards"][0].get("symbol") == "chip":
                    break
                time.sleep(.05)
            else:
                raise RuntimeError("原生样式测试未通过")
            send(a, "duplicate")
            invalid = fixture(True)
            invalid["report"]["panels"][1]["rows"][0]["cells"][0]["value"] = 6
            assert send(invalid, "rejected")["code"] == "INVALID_REPORT"
            assert send(b, "imported")["projectId"] == first["projectId"]
            output = proc.communicate(timeout=18)[0]
            assert proc.returncode == 0 and "snapshot-ok" in output, output
            print("v2 快照、九线、空值、矩阵、自动刷新、原生只读校验和样式保留通过。")


if __name__ == "__main__":
    run()
