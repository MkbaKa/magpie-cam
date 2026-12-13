# Run against an unconfigured release with its own home and a temporary gateway port.
import os,subprocess,pathlib,tempfile,shutil,socket,json,time,urllib.request as web,sys,hashlib
P=pathlib.Path(__file__).resolve().parents[1]
cli=pathlib.Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix='cam-cli-') as d:
 root=pathlib.Path(d);codex=root/'.codex';codex.mkdir();(codex/'config.toml').write_text('# test\n')
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0));addr='127.0.0.1:'+str(sock.getsockname()[1])
 env=dict(os.environ,HOME=d,USERPROFILE=d,APPDATA=d,LOCALAPPDATA=d,XDG_CONFIG_HOME=str(root/'.config'),XDG_CACHE_HOME=str(root/'.cache'),CODEX_HOME=str(codex),MAGPIE_ADDR=addr,MAGPIE_CAM_HOME=str(root/'store'),MAGPIE_BUN=str(pathlib.Path.home()/'.cache/magpie/bun/1.4.5/magpie-bun.exe'))
 cache=root/'.cache/magpie/bun';cache.mkdir(parents=True)
 for f in ['state.json','1.4.5/magpie-bun.exe']:
  (cache/f).parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(pathlib.Path.home()/'.cache/magpie/bun'/f,cache/f)
 def invoke(*args):
  out=subprocess.run(args,env=env,cwd=root,timeout=55,text=True,capture_output=True,encoding='utf8',errors='replace');print(out.returncode, out.stdout[:400],out.stderr[-650:],flush=True);out.check_returncode();return out.stdout
 def manage(action):invoke('pwsh','-NoProfile','-File',P/'manage.ps1',action,'-Magpie',cli)
 invoke(cli,'version');manage('Install');invoke(cli,'library');print('registered', (codex/'config.toml').read_text()[:480]);assert 'cam' in (codex/'config.toml').read_text()
 from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
 from threading import Thread
 received=[]
 class Model(BaseHTTPRequestHandler):
  def do_GET(self):
   data=b'{"data":[{"id":"probe","object":"model"}]}'
   self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(data)
  def do_POST(self):
   received.append(json.loads(self.rfile.read(int(self.headers['content-length']))))
   data=json.dumps(dict(id='resp-test',object='response',status='completed',model='probe',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text='ok')])])).encode()
   self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 mock=ThreadingHTTPServer(('127.0.0.1',0),Model);Thread(target=mock.serve_forever,daemon=True).start()
 invoke(cli,'provider','add','localcam','responses=http://127.0.0.1:'+str(mock.server_port)+'/v1','key=sample','models=probe')
 serve=subprocess.Popen([cli,'serve'],cwd=root,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 def rpc(method,params):
  request=web.Request('http://'+addr+'/mcp/magpie/tools/cam',data=json.dumps(dict(id=1,jsonrpc='2.0',method=method,params=params)).encode(),headers={'Accept':'application/json, text/event-stream','Content-Type':'application/json'})
  with web.urlopen(request,timeout=12) as r:return json.loads(r.read())['result']
 try:
  for i in range(40):
   try: tools=rpc('tools/list',{});break
   except web.URLError as e:
    if i==39:raise
    time.sleep(.25)
  print('MCP',str(tools)[:330]);assert tools['tools'][0]['name']=='cam_view_image'
  # Give this temporary Codex a real-shaped local history, and issue a request for a loopback model.
  tid='01a0d301-0000-7000-8000-00000000abcd';day=codex/'sessions/2026/12/12';day.mkdir(parents=True)
  img='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  item=dict(type='message',id='msg-1',role='user',content=[dict(type='input_image',image_url='data:image/png;base64,'+img)])
  records=[('session_meta',dict(id=tid)),('event_msg',dict(type='task_started',turn_id='t1')),('response_item',item),('event_msg',dict(type='task_started',turn_id='t2'))]
  (day/f'rollout-2026-12-12T11-00-00-{tid}.jsonl').write_text(''.join(json.dumps(dict(timestamp='2026-12-12T11:00:00Z',type=t,payload=p))+'\n' for t,p in records))
  request=web.Request('http://'+addr+'/v1/responses',data=json.dumps(dict(model='localcam/probe',input=[item,dict(type='message',role='user',content=[dict(type='input_text',text='probe')])])).encode(),headers={'session_id':tid,'User-Agent':'codex_cli_rs/0.174.0','originator':'codex_cli_rs','Content-Type':'application/json'})
  try:web.urlopen(request,timeout=8)
  except web.HTTPError as e:print('gateway',e.code,e.read()[:260]);raise
  import base64,sqlite3
  db=sqlite3.connect(root/'store/catalog.sqlite');print('diagnostics',db.execute('select * from diagnostics').fetchall(),db.execute('select * from activity').fetchall());db.close()
  ref='R-'+hashlib.sha256(base64.b64decode(img)).hexdigest()[:12]
  r=rpc('tools/call',dict(name='cam_view_image',arguments=dict(ids=['IMG-001@'+ref])))
  print('MCP image result',str(r)[:130]);assert r['content'][-1]['data']==img
  assert received and ref in json.dumps(received[-1]) and img not in json.dumps(received[-1]);print('PASS upstream got ID and no PNG')
  # Return the recalled image as a tool response. It must survive this turn but not the next.
  result=dict(type='function_call_output',call_id='call_original_recall',output=[dict(type='input_text',text=r['content'][0]['text']),item['content'][0]])
  fn=dict(type='function_call',call_id=result['call_id'],name='mcp__cam__cam_view_image',arguments=json.dumps(dict(ids=['IMG-001@'+ref])))
  for later in [False,True]:
   rows=[('event_msg',dict(type='task_started',turn_id='t3'))] if later else [('response_item',fn),('response_item',result)]
   with next(day.glob('*.jsonl')).open('a',encoding='utf8') as f:
    for t,p in rows:f.write(json.dumps(dict(timestamp='2026-12-12T11:00:00Z',type=t,payload=p))+'\n')
   body=dict(model='localcam/probe',input=[item,fn,result,dict(type='message',role='user',content=[dict(type='input_text',text='check')])])
   req=web.Request(request.full_url,data=json.dumps(body).encode(),headers=request.headers)
   with web.urlopen(req,timeout=8) as res:assert res.status==200
   assert json.dumps(received[-1]).count(img)==int(not later),later
  print('PASS fetched copy duration')
 finally:mock.shutdown();mock.server_close();serve.terminate();serve.wait(timeout=5)
 manage('Disable');manage('Enable');manage('Uninstall');assert 'cam' not in (codex/'config.toml').read_text() and '# test' in (codex/'config.toml').read_text()
