import os, time, tempfile, subprocess, pathlib, json, base64, struct, zlib, uuid, re
P=pathlib.Path(__file__).resolve().parent
bun=os.getenv('CAM_BUN') or str(pathlib.Path.home()/'.cache/magpie/bun/1.4.5/magpie-bun.exe')
host=P.parent/'magpie-6343/internal/plugin/host.js'
def png(n,large=False):
 if large:
  import random
  pixels=b"".join(b"\0"+random.Random(n*1000+i).randbytes(512*3) for i in range(384))
 def field(t,x):return struct.pack('>I',len(x))+t+x+struct.pack('>I',zlib.crc32(t+x))
 return base64.b64encode(b'\x89PNG\r\n\x1a\n'+field(b'IHDR',struct.pack('>IIBBBBB',512 if large else 1,384 if large else 1,8,2,0,0,0))+field(b'IDAT',zlib.compress(pixels if large else bytes([0,n,40,90])))+field(b'IEND',b'')).decode()
def start():
 global proc
 proc=subprocess.Popen([bun,host],cwd=root,env=dict(os.environ,MAGPIE_CAM_HOME=str(root),CAM_DATA_DIR=str(root/'data'),CODEX_HOME=str(root)),stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding='utf8')
 call('init',dict(directory=str(root),authPath=str(root/'empty.json'),plugins=[dict(spec='cam',target=str(P/"cam"),gateway=str(P/"cam"/'hooks.ts'))]))
def call(method,params):
 proc.stdin.write(json.dumps(dict(id=1,method=method,params=params))+'\n');proc.stdin.flush()
 while True:
  line=proc.stdout.readline();assert line
  msg=json.loads(line)
  if 'id' in msg:
   if 'error' in msg:raise RuntimeError(str(msg['error']))
   return msg['result']
  print(msg)
def stop():proc.stdin.close();proc.wait(timeout=5)
def run(n,compact=False,count=0,variant=""):
 thread=str(uuid.uuid5(uuid.NAMESPACE_URL,f"{n}-{count}-{variant}"));day=root/'sessions'/time.strftime('%Y/%m/%d');day.mkdir(parents=True,exist_ok=True)
 records=[]
 def rec(t,**kw):records.append(dict(type=t,payload=kw,timestamp='2026-12-12T11:00:00Z'))
 rec('session_meta',id=thread);rec('event_msg',type='task_started',turn_id='a')
 def img(k):return dict(type='input_image',image_url='data:image/png;base64,'+png(k,count==25))
 if count:
  items=[dict(type='function_call_output',call_id=f'call_unique_{count}_{i}',output=[img(i)]) for i in range(count)]
  for item in items:rec('response_item',**item)
 else:
  items=[dict(type='message',role='user',id='msg1',content=[img(n)]),dict(type='message',role='assistant',content=[dict(type='output_text',text='[//]: # (cam IMG-001 red roof)')])]
  for item in items:rec('response_item',**item)
  if compact:
   items=[dict(type='compaction',id='c',encrypted_content='opaque')];rec('compacted',replacement_history=items)
  rec('event_msg',type='task_started',turn_id='b');items.append(dict(type='message',role='user',content=[dict(type='input_text',text='recall')]))
 with (day/f'rollout-2026-12-12T11-00-00-{thread}.jsonl').open('a') as f:
  f.writelines(json.dumps(r)+'\n' for r in (records[4:] if compact else records))
 
 started=time.perf_counter();r=call('gatewayRequest',dict(operation='begin',context=dict(protocol='responses',agent='codex',session=thread),body=dict(input=items,model='test')))
 if 'body' not in r:
  import sqlite3
  print(sqlite3.connect(root/'catalog.sqlite').execute('select * from diagnostics').fetchall()); raise AssertionError('unchanged')
 result=r['body']['input'];s=json.dumps(result);refs=re.findall(r'IMG-\d{3,}@R-[0-9a-f]+',str(result));print('images',s.count('input_image'),'refs',len(refs),'compact',compact,'note','red roof' in s,flush=True)
 if count:
  assert s.count('input_image')==count-((count-5)//10)*10
  assert len(set(refs))==count
  if count==15:
   via_call=call('gatewayRequest',dict(operation='begin',context=dict(protocol='responses',agent='codex',session=''),body=dict(input=items,model='test')))
   assert via_call['body']['input']==result
  print('input/output bytes',len(json.dumps(items)),len(json.dumps(result)), 'elapsed ms',round((time.perf_counter()-started)*1000))
 else:assert 'red roof' in s and 'IMG-001' in s and 'input_image' not in s
 if n==1 and not compact and not variant:
  for agent,session in [('claude',thread),('codex','missing')]:
   skipped=call('gatewayRequest',dict(operation='begin',context=dict(protocol='responses',agent=agent,session=session),body=dict(input=items,model='test')))
   assert skipped['unchanged']
  (root/'example.json').write_text(json.dumps(dict(input=items,model='test')))
 return refs[0]
with tempfile.TemporaryDirectory() as d:
 root=pathlib.Path(d);(root/'selection').mkdir();start()
 try:
  a=run(1);b=run(2);assert a!=b and run(1,True)==a and run(1,variant='duplicate')==a;run(0,count=14);run(0,count=15);run(0,count=25)
 finally:stop()
 start()
 try:
  r=call('tool',dict(spec='cam',name='cam_view_image',agent='codex',args=dict(ids=[b,a])))
  assert r['content'][0]['text'].startswith('[图片 IMG-001 取回的原图')
  assert [p['data'] for p in r['content'] if p['type']=='image']==[png(2),png(1)],r
  try:call('tool',dict(spec='cam',name='cam_view_image',agent='codex',args=dict(ids=['R-000000000000'])))
  except RuntimeError as e:assert '未登记' in str(e)
  else:raise AssertionError('unknown reference accepted')
  print('PASS restarted host, exact reverse-order recall, missing ID rejected')
 finally:stop()

 env=dict(os.environ,MAGPIE_CAM_HOME=str(root),CODEX_HOME=str(root))
 archive=root/'test.json'
 for action in ['Backup','Restore']:
  subprocess.run([bun,P/'manager/archive.ts',action,archive],env=env,check=True)
 import urllib.request as web
 srv=subprocess.Popen([bun,P/'manager/server.ts','--no-open'],stdout=subprocess.PIPE,env=env,text=True)
 try:
  url=srv.stdout.readline().strip();base,token=url.split('#')
  def api(route,body=None):
   with web.urlopen(web.Request(base+route,data=json.dumps(body).encode() if body is not None else None,headers={'x-cam':token}),timeout=4) as r:return json.load(r)
  assert len(api('list')['sessions'])==6
  thread=str(uuid.uuid5(uuid.NAMESPACE_URL,'2-0-'))
  def verify(action,expected):
   api('session',dict(thread=thread,action=action,id='IMG-001'))
   r=call('gatewayRequest',dict(operation='begin',context=dict(protocol='responses',agent='codex',session=thread),body=example))
   assert json.dumps(r.get('body',example)).count('input_image')==expected,action
  example=json.loads((root/'example.json').read_text());example['input'][0]['content'][0]['image_url']='data:image/png;base64,'+png(2)
  start()
  try:
   verify('check',1);verify('uncheck',0);verify('pause',1);verify('resume',0);verify('manual',1);verify('uncheck',0);verify('reset',1);verify('auto',0)
   print('PASS live pin/unpin, pause/resume and manual controls')
  finally:stop()
  if os.environ.get('PLAYWRIGHT_CORE'):subprocess.run(['node',P/'tests/gallery.cjs',url],check=True,timeout=30)
  api('quit',{} )
  srv.wait(timeout=4)
 finally:
  if srv.poll() is None:srv.terminate();srv.wait()
