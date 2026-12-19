"""Generate two synthetic v2 snapshots. Printing them does not modify any workspace."""
from datetime import date, timedelta
import json
import math


def snapshots(days=18, extra=False):
    """Return two import requests describing the same fictional observation site."""
    places = ["东门", "西廊", "南池", "北苑", "中庭"]
    sets = [
        ("园林气象站", [("气温", "°C", 22), ("空气湿度", "%", 63), ("风速", "m/s", 3)]),
        ("水土观测站", [("土壤温度", "°C", 17), ("土壤水分", "%", 42),
                       ("水位", "cm", 68), ("日照时长", "h", 7)]),
    ]
    if extra:
        sets[1][1].append(("水温", "°C", 15))
    for site, (name, signals) in enumerate(sets):
        columns, groups = ["日期"], []
        rows = [[(date(2026, 4, 1) + timedelta(days=i)).isoformat()] for i in range(days)]
        for g, (label, unit, base) in enumerate(signals):
            offset = len(columns) - 1
            columns.extend(f"{place} · {label} ({unit})" for place in places)
            cells = []
            for i, row in enumerate(rows):
                cell = []
                for j, place in enumerate(places):
                    t = i * 0.42 + g * 0.83 + j * 0.52
                    value = base * (1 + .15 * math.sin(t) + .05 * math.cos(t * 2.6 + j))
                    row.append(round(value, 2))
                    cell.append(dict(samples=12+j, note=f"{place} · 日观测"))
                cells.append(cell)
            groups.append(dict(title=f"各站{label}", indices=list(range(offset, offset+len(places))),
                               cells=cells, comparison=dict(label=label, order=site*3+g, digits=2,
                               note="模拟观测　·　n 为有效采样次数。")))
        panel = dict(kind="trend", title=name, width=2, dailyTicks=True,
                     caption="只读示例，全部为模拟数据。", groups=groups)
        yield dict(version=2, project="园林观测 · 示例", dataset=name, createProject=True,
                   requestId=f"garden_{site}_{days}_{int(extra)}", mode="snapshot",
                   columns=columns, rows=rows, report=dict(panels=[panel]), extendGroups=True)


if __name__ == "__main__":
    for request in snapshots():
        print(json.dumps(request, ensure_ascii=False, separators=(",", ":")))
