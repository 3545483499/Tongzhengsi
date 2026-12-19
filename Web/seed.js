'use strict';
function uid() {
  return crypto.randomUUID();
}
function makeProject(name, color, demo = false) {
  return { id: uid(), name, color, demo, theme: 'ming', css: '', datasets: [], cards: [] };
}
function makeCard(data, title, type, indices, color = 0, width = 2, range = 0) {
  return { id: uid(), dataId: data.id, title, type, indices, color, width, range };
}
function firstRun() {
  const garden = makeProject('御苑环境监测', '#dc7864', true);
  const solar = makeProject('光伏发电分析', '#d5b06d', true);
  const power = makeProject('电源纹波测试', '#70bfb3', true);
  const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  const round = (v) => Math.round(v * 10) / 10;
  const series = (name, unit, values) => ({ name, unit, values });
  const dates = seq(60, (i) => new Date(Date.UTC(2026, 3, i + 2)).toISOString().slice(0, 10));
  const extend = (recent, base, mag, phase) =>
    seq(30, (i) => round(base + mag * (Math.sin(0.6 * i + phase) + Math.cos(i * 1.8) * 0.5))).concat(recent);
  const hi = extend(
    [
      24, 25.4, 24.5, 27.5, 29.1, 28, 26, 27, 24, 23, 25.5, 29, 31.5, 30, 28, 29, 27, 25, 27, 28, 31, 33, 32, 30,
      28, 29, 27.5, 28, 30, 31.2,
    ],
    23,
    3,
    0
  );
  const lo = extend(
    [
      13, 14.5, 14, 16, 17.5, 16.5, 15, 13, 13.5, 12.5, 14.5, 15, 18, 19.5, 18, 16, 17, 14, 13.5, 15, 18, 20, 19,
      17.5, 18, 16, 16.5, 16, 18, 19.6,
    ],
    12,
    3,
    0.4
  );
  const avg = seq(60, (i) => round((hi[i] + lo[i]) / 2 + 0.7 * Math.sin(i * 1.6)));
  avg.splice(58, 2, 24.4, 25.6);
  const humid = extend(
    [
      70, 68, 72, 65, 64, 62, 68, 70, 68, 74, 69, 65, 59, 60, 64, 65, 71, 69, 72, 68, 65, 62, 58, 61, 66, 63, 69,
      67, 67, 64,
    ],
    66,
    9,
    2
  );
  const wind = extend(
    [
      2, 2.7, 2.4, 3.2, 2.6, 2.7, 2.1, 3.1, 3.3, 2.7, 2.9, 3.6, 2.3, 2.5, 1.7, 2.8, 2.4, 3.2, 2.8, 2.3, 3, 2.5,
      3.4, 4, 3.3, 2.7, 2.9, 3.6, 3.1, 3.6,
    ],
    2.9,
    0.8,
    3
  );
  const weather = {
    id: uid(),
    name: '御苑每日观测',
    x: dates,
    xLabel: '日期',
    series: [
      series('最高气温', '°C', hi),
      series('最低气温', '°C', lo),
      series('平均气温', '°C', avg),
      series('相对湿度', '%', humid),
      series('平均风速', 'm/s', wind),
    ],
  };
  const rain = {
    id: uid(),
    name: '雨量站记录',
    x: dates,
    xLabel: '日期',
    series: [
      series(
        '降水量',
        'mm',
        seq(30, (i) => round(Math.max(0, Math.sin(0.7 * i) * 10))).concat([
          1.7, 3, 6, 0, 0, 2.2, 4.3, 7.8, 5.6, 10.5, 3.7, 0, 0, 0, 2, 1.5, 3.4, 6.7, 8.2, 3.5, 0, 0, 0, 2.3, 3.4,
          5.1, 8, 3.1, 1.8, 0,
        ])
      ),
    ],
  };
  garden.datasets = [weather, rain];
  garden.cards = [
    ...[2, 3, 4].map((key, i) => makeCard(weather, weather.series[key].name, 'metric', [key], i, 1, 30)),
    makeCard(weather, '气温变化趋势', 'smooth', [0, 1], 0, 2, 30),
    makeCard(weather, '相对湿度变化', 'area', [3], 1, 1, 30),
    makeCard(rain, '每日降水量', 'bar', [0], 2, 1, 30),
  ];
  const daily = {
    id: uid(),
    name: '光伏阵列日报',
    x: dates,
    xLabel: '日期',
    series: [
      series(
        '实际发电量',
        'kWh',
        seq(60, (i) => round(68 + 16 * Math.sin(i * 0.63) + 12 * Math.cos(2 * i)))
      ),
      series(
        '预测发电量',
        'kWh',
        seq(60, (i) => round(71 + 15 * Math.sin(i * 0.63) + 7 * Math.cos(2 * i + 1)))
      ),
      series(
        '日照时长',
        'h',
        seq(60, (i) => round(7 + 2 * Math.sin(i * 0.63) + 1.7 * Math.cos(2 * i)))
      ),
    ],
  };
  solar.datasets = [daily];
  solar.cards = [
    ...daily.series.map((s, i) => makeCard(daily, s.name, 'metric', [i], i, 1, 30)),
    makeCard(daily, '发电量与预测值', 'bar', [0, 1], 1, 2, 30),
    makeCard(daily, '日照时长', 'area', [2], 2, 2, 30),
  ];
  const scope = {
    id: uid(),
    name: '示波器采样',
    x: seq(501, (i) => i / 10),
    xLabel: '时间 (μs)',
    series: [
      series(
        '通道 A',
        'mV',
        seq(501, (i) => round(15 * Math.sin(i * 0.13) + 3 * Math.sin(i * 1.57) + 1.2 * Math.cos(i * 2.43)))
      ),
      series(
        '通道 B',
        'mV',
        seq(501, (i) => round(4 * Math.sin(i * 0.13 + 0.5) + 2 * Math.sin(i * 1.57)))
      ),
    ],
  };
  power.datasets = [scope];
  power.cards = [
    makeCard(scope, '滤波前后纹波对比', 'line', [0, 1]),
    makeCard(scope, '通道 A', 'line', [0], 0, 1),
    makeCard(scope, '通道 B', 'scatter', [1], 1, 1),
  ];
  return { version: 1, active: garden.id, projects: [garden, solar, power], collapsed: false };
}
