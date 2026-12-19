// Synthetic 999,999-cell source. No new datasets or settings are saved.
const assert = (ok, msg) => { if (!ok) throw Error(msg); };
const original = await Mac.call('load');
const x = Array.from({length:47619},(_,i)=>i);
const d = {id:uid(),name:'二十通道压力测试',xLabel:'采样序号',x,
  series:Array.from({length:20},(_,k)=>({
    name:'测点 '+String(k+1).padStart(2,'0'),unit:'mV',
    values:x.map(i=>i%149===0?null:Math.round((200+4*k+Math.sin(i/510+k)*12+Math.cos(i/176)*3)*100)/100)
  }))};
const p=makeProject('模拟采样 · 二十通道','#ae5936',true);
p.datasets=[d];
p.cards=groupCharts(d);
state=lockSources({version:1,active:p.id,projects:[p],collapsed:false});
const t=performance.now();
const profile=await TZSInsights.request(d);
const a=performance.now();
await PageEditor.openSmart(d.id);
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
await frame();await frame();
const b=performance.now();
const plot=$('.pg-basic');
assert(profile.groups.length===1 && profile.groups[0].indices.length===20,'压力测试曲线被拆开');
assert($$('[data-curve]',plot).length===20,'通道没有显示完整');
assert($$('svg *',plot).length<190,'稀疏曲线生成节点过多');
assert(!plot.innerHTML.includes('NaN') && !plot.innerHTML.includes('Infinity'),'坐标非有限');
const points=$$('[data-curve] path:first-child',plot);
assert(points.length===20 && points.every(q=>q.getAttribute('d').split('M').length>200),'错误连接缺测段');
const legend=$('.pg-legend');
assert(legend.scrollHeight<=legend.clientHeight+1,'宽屏图例被裁剪');
const rect=plot.getBoundingClientRect();
plot.dispatchEvent(new PointerEvent('pointermove',{clientX:rect.right-1,clientY:rect.top+20}));
assert($$('.tooltip strong',plot).length===20,'悬停读数遗漏');
assert($$('.tooltip strong',plot).at(-1).textContent.includes(String(d.series[19].values.at(-1))),'第 20 列取值错误');
plot.dispatchEvent(new PointerEvent('pointerleave'));
const last=$('button:last-child',legend);
const shift=()=>last.dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));
shift();
assert($$('[data-curve]',plot).length===1,'单独查看失败');
shift();
assert($$('[data-curve]',plot).length===20,'恢复失败');
await frame();
const wrap=$('.pg-data-table .pg-table-scroll');
assert(wrap.scrollHeight-wrap.scrollTop-wrap.clientHeight<=2,'宽表未对齐到最新一行');
for (const type of ['smooth','area','step']) {
  Chart.plot(plot,{...p.cards[0],type},d,new Set());
  assert($$('[data-curve]',plot).length===20 && $$('svg *',plot).length<260,'密集曲线图形节点过多 '+type);
  assert(!plot.innerHTML.includes('NaN'),'非有限坐标 '+type);
}
assert(original===await Mac.call('load'),'统计改写了实际存储');
return '二十通道 × 47,619 行，分析 '+Math.round(a-t)+' ms，布局及两帧等待 '+Math.round(b-a)+' ms。';
