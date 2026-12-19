// Exercise the actual ECharts data store in WKWebView, including packed points.
const check = (test,msg) => { if(!test) throw Error(msg); };
const el = document.createElement('div');
el.style.cssText = 'position:fixed;inset:8px;width:850px;height:520px;background:var(--card);z-index:10';
document.body.append(el);
const n=100000, ids=Array.from({length:n},(_,i)=>i);
const d={id:'probe',name:'实验',xLabel:'编号',x:ids,series:[
  {name:'时间',unit:'ms',values:ids},
  {name:'相位',unit:'°',values:ids.map(i=>i===8 ? null : 30*Math.sin(i/3000))},
]};
const result=TZSXYData.build([d],[{dataId:d.id,index:0},{dataId:d.id,index:1}]);
const options={ink:'#192524',muted:'#576767',card:'#fffffa',grid:'#d3d4d6',accent:'#d39422',color:'#177771',interactive:true};
let focus;
const dispose=TZSXYPlot.render(el,result,{...options,mode:'path',onPoint:p=>{focus=p;}});
const chart=echarts.getInstanceByDom($('.xy-plot-canvas',el));
function verify() {
  const model=chart.getModel();
  const path=model.getSeriesByIndex(0).getData(), scatter=model.getSeriesByIndex(1).getData();
  check(scatter.count()===n-1 && path.count()===n,'长表点数错误');
  check(Number.isNaN(path.get('x',8)) && path.get('x',9)===9,'长表缺测处没有断开');
  check(scatter.get('x',8)===9 && scatter.get('y',8)===d.series[1].values[9],'扁平坐标损失数值');
  check(scatter.get('x',n-2)===n-1,'末点不正确');
}
verify();
chart.trigger('click',{seriesId:'xy-points',dataIndex:n-2});
check(focus.i===n-1 && focus.j===n-1,'长表点与行失配');
el.style.width='640px';
await new Promise(r=>setTimeout(r,250));
verify();
dispose();
check(chart.isDisposed(),'未释放旧图');
const release=TZSXYPlot.render(el,result,{...options,mode:'density'});
const cells=echarts.getInstanceByDom($('.xy-plot-canvas',el)).getModel().getSeriesByIndex(0).getData();
check(cells.count()>1 && cells.count()<n,'密度分箱错误');
release();
const labels=['甲','乙','甲','<img src=x>'];
const cat={...d,x:labels,series:[{name:'<b>观测</b>',unit:'',values:[1,2,3,4]}]};
const pairs=TZSXYData.build([cat],[{dataId:d.id,index:0},{dataId:d.id,index:-1}]);
const done=TZSXYPlot.render(el,pairs,{...options,mode:'scatter'});
const widget=echarts.getInstanceByDom($('.xy-plot-canvas',el));
const series=widget.getOption().series[0];
check(widget.getOption().yAxis[0].type==='category' && series.data.map(row=>row[1]).join()==='0,1,0,2',
  '分类纵轴顺序出错');
const tooltip=widget.getOption().tooltip[0].formatter({dataIndex:3});
check(!tooltip.querySelector('img,b') && tooltip.textContent.includes('<img src=x>'),'来源文本被执行');
done(); el.remove();
return '十万行双轴散点、断线、密度、缩放、分类轴和文本转义通过。';
