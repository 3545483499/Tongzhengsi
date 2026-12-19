"""Run after ./build.sh --debug. Exercise the native file consumer with a real CLI producer."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "build/通政司.app/Contents/MacOS/Tongzhengsi"
PRODUCER = ROOT / "Examples/tzs_push.py"
EXAMPLE = ROOT / "Examples/自动导入示例.json"

# Wait for the external producer without calling drainInbox manually. This checks
# that the native scheduler runs and that a newly imported chart really redraws.
SCRIPT = """
const until = async fn => {
  for(let i=0; i<110; i++){
    if(fn())return;
    await new Promise(r=>setTimeout(r,150));
  }
  throw Error('等待自动导入超时');
};
const find = sel=>document.querySelector(sel);
find('[data-act=collapse]').click();
find('[data-act=chart]').click();
await window.flushDashboard();
await new Promise(r=>setTimeout(r,2000));
if (findAll().length!==3)throw Error('图表编辑时写入数据');
function findAll(){return document.querySelectorAll('.project')}
find('[data-act=collapse]').click();
find('#modal [data-act=close]').click();
await until(()=>findAll().length===4);
if(!find('.project.picked').textContent.includes('御苑'))throw Error('自动切换了当前项目');
find('.project:first-child button').click();
await until(()=>find('.pe-mode-smart .pg-surface .pg-block'));
find('[data-op=exit]').click();
await until(()=>document.querySelectorAll('.chart .plot svg').length===2);
await until(()=>find('.meta').textContent.includes('2 组数据'));
await until(()=>document.querySelectorAll('.chart .plot svg').length===4);
await window.flushDashboard();
const saved=JSON.parse(await Mac.call('load'));
const p=saved.projects.find(item=>item.id===saved.active);
if(p.datasets.find(item=>item.name==='电源测试').x.length!==2)throw Error('替换数据未保存');
find('[data-act=stage]').click();
const dataset=find('#st-data');
dataset.value=p.datasets.find(item=>item.name==='电源测试').id;
dataset.dispatchEvent(new Event('change'));
const type=find('.st-type');
type.value='comet';
type.dispatchEvent(new Event('change'));
await window.flushDashboard();
await until(()=>find('.st-value strong')?.textContent.includes('5.61'));
if(find('.st-type').value!=='comet' || !find('.st-panel canvas'))throw Error('更新后丢失看台样式');
return 'ok';
"""


def run():
    if b'--print-test-workspace' not in APP.read_bytes():
        raise RuntimeError('请先执行 ./build.sh --debug')
    with tempfile.TemporaryDirectory() as t:
        test = Path(t) / 'scenario.js'
        test.write_text(SCRIPT, encoding='utf-8')
        with subprocess.Popen([APP, '--smoke-test', Path(t)/'test.png', test, '--print-test-workspace'],
                              stdout=subprocess.PIPE, text=True) as app:
            workspace = Path(app.stdout.readline().strip())
            assert workspace.is_absolute() and workspace.parent.samefile(tempfile.gettempdir())
            folder = workspace / '自动导入'
            db = workspace / 'dashboard.json'
            for _ in range(120):
                if db.exists() and json.loads(db.read_bytes()).get('collapsed'):
                    break
                time.sleep(.05)
            else:
                raise RuntimeError('等待打开图表编辑器超时')

            def send(source, *args, expected='imported', body=None):
                result = subprocess.run([sys.executable, '-B', PRODUCER, source, '--wait', '8',
                                         '--root', folder, *args], capture_output=True, text=True,
                                        input=json.dumps(body) if body else None, timeout=12)
                receipt = json.loads(result.stdout)
                assert receipt['status'] == expected, receipt
                if expected=='rejected':
                    assert (folder/'退回'/receipt['returnedName']).exists()
                return receipt

            first = send(EXAMPLE)
            assert first['totalRows'] == 21
            send(EXAMPLE, expected='duplicate')
            batch = json.loads(EXAMPLE.read_bytes())
            batch['rows'] = [[21, 3.28, 3.3, 1]]
            assert send('-', body=batch, expected='rejected')['code']=='REQUEST_CONFLICT'
            batch.pop('createProject')
            batch.pop('project')
            batch.update(projectId=first['projectId'], requestId='append-2')
            assert send('-', body=batch)['totalRows']==22
            batch.update(requestId='broken', rows=[[0, 2]])
            assert send('-', body=batch, expected='rejected')['code']=='ROW_WIDTH'
            batch.update(mode='replace', requestId='replace-1', rows=[[0,3.3,3.3,.1],[1,3.28,3.3,1]])
            assert send('-', body=batch)['totalRows']==2
            send(ROOT/'Examples/电源负载阶跃.csv', '--project-id',first['projectId'],
                 '--dataset','实测数据','--request-id','csv_001')
            for _ in range(110):
                snapshot=json.loads(db.read_bytes())
                if any(p.get('stage',{}).get('choices') for p in snapshot['projects']):
                    break
                time.sleep(.06)
            else:
                raise RuntimeError('看台展示设置未保存')
            batch.update(mode='append', requestId='append-stage', rows=[[2,5.61,3.4,1]])
            assert send('-', body=batch)['totalRows']==3
            out=app.communicate(timeout=20)[0]
            assert app.returncode==0 and 'ok' in out, out
            print('原生队列、编辑后恢复、自动刷新、重复请求、错误退回、追加、替换、CSV 投递和看台选图保留均通过。')


if __name__ == '__main__':
    run()
