"""Feed the real WKWebView only through its disposable native inbox."""
import json
from pathlib import Path
import subprocess
import tempfile
from copy import deepcopy

from report_integration import APP, ROOT, push


def requests():
    sample = json.loads((ROOT / "Examples/二十条曲线.json").read_bytes())
    wider = deepcopy(sample)
    wider.update(requestId="twenty_one", dataset="宽表")
    wider["columns"].append("加测 (m)")
    for i, row in enumerate(wider["rows"]):
        row.append(i + 25)

    def trend(*parts):
        groups = []
        for j, part in enumerate(parts):
            indices = list(part)
            groups.append(dict(title="分组" + str(j + 1), indices=indices, showNotes=True,
                               cells=[[dict(note=f"实测{i}-{k}") for k in indices] for i in range(3)],
                               estimates=[dict(date="2026-04-04",
                                               cells=[dict(value=90+k, note=f"估计{k}") if k in [1,19] else None
                                                      for k in indices])]))
        return dict(kind="trend", title="趋势", width=2, caption="合看与单组",
                    dailyTicks=True, connectNulls=True, groups=groups)

    report = dict(wider, version=2, mode="snapshot", dataset="观测报告", requestId="annotated",
                  rows=wider["rows"][:3], report={"panels":[trend(range(20)),
                  trend(range(6), range(6,11), range(11,21))]})
    report["report"]["panels"][0]["groups"][0]["comparison"] = dict(
        label="实测", order=0, digits=2, note="变化")
    invalid = dict(report, requestId="over_limit", report={"panels":[trend(range(21))]})
    return sample, wider, invalid, report


def run():
    assert b"--print-test-workspace" in APP.read_bytes(), "请先构建独立调试版"
    script = Path(__file__).with_name("lines.js")
    with tempfile.TemporaryDirectory() as tmp:
        with subprocess.Popen([APP, "--smoke-test", Path(tmp) / "lines.png", script,
                               "--print-test-workspace"], stdout=subprocess.PIPE, text=True) as proc:
            path = Path(proc.stdout.readline().strip())
            assert path.is_absolute() and path.parent.samefile(tempfile.gettempdir())
            for req in requests():
                result = push(req, root=path/"自动导入", wait=7)
                if req["requestId"] == "over_limit":
                    assert result["status"] == "rejected" and result["code"] == "INVALID_REPORT", result
                    assert "20" in result["message"]
                else:
                    assert result["status"] == "imported", result
            out = proc.communicate(timeout=38)[0]
            assert proc.returncode == 0 and "20-lines-ok" in out, out
            print("二十线自动导入、分图、同图读数、跨组备注、工坊、看台、页面保存与重启通过。")


if __name__ == "__main__":
    run()
