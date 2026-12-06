import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync,sign,randomBytes,createHash,randomUUID} from 'node:crypto';
import worker from '../src/worker.mjs';

const DAY=86400000,NOTICE='2026-12-trial-v2',HOST='keeper.example.test',TEAM='test-team.cloudflareaccess.com',AUD='f'.repeat(64),EMAIL='keeper@example.test';
const sql=['0001_initial.sql','0002_closed_trial.sql'].map(p=>readFileSync(new URL('../migrations/'+p,import.meta.url),'utf8')).join('\n');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256'};
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function accessToken(overrides={},key=privateKey){
 const h=enc({alg:'RS256',kid:'fixture'}),p=enc({iss:'https://'+TEAM,aud:[AUD],exp:Math.floor(Date.now()/1000)+3600,email:EMAIL,sub:'fixture-user',...overrides});
 return h+'.'+p+'.'+sign('RSA-SHA256',Buffer.from(h+'.'+p),key).toString('base64url');
}
const actualFetch=globalThis.fetch;
globalThis.fetch=async url=>{assert.equal(String(url),'https://'+TEAM+'/cdn-cgi/access/certs');return Response.json({keys:[jwk]});};
process.on('exit',()=>{globalThis.fetch=actualFetch;});
const hash=s=>createHash('sha256').update(s).digest('hex');
const secret=()=>randomBytes(32).toString('base64url');
const iso=(offset=0)=>new Date(Date.now()+offset).toISOString();
const pass=()=>({limit:async()=>({success:true})});
function fixture(){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON;'+sql);
 let hook=async()=>{},queries=0;
 const db={prepare(q){const s=raw.prepare(q);return {bind(...p){return {async first(){queries++;await hook(q,p,'first');return s.get(...p)??null;},async all(){queries++;await hook(q,p,'all');return {results:s.all(...p)};},async run(){queries++;await hook(q,p,'run');return {meta:{changes:Number(s.run(...p).changes)}};}};}};}};
 const admin=secret(),env={DB:db,ADMIN_TOKEN:admin,PUBLIC_LAUNCH:'true',CONTROLLER_CONTACT:EMAIL,ADMIN_HOST:HOST,ACCESS_TEAM:TEAM,ACCESS_AUD:AUD,KEEPER_EMAIL:EMAIL,CREATE_LIMIT:pass(),API_LIMIT:pass(),DELETE_LIMIT:pass(),ADMIN_LIMIT:pass(),STATUS_LIMIT:pass(),ASSETS:{fetch:async()=>new Response('public asset')}};
 async function request(method,path,data,{token,keeper=false,jwt,host}={}){
  const headers={...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{'Authorization':'Bearer '+token}:{}),...(keeper?{'Authorization':'Bearer '+admin,'Cf-Access-Jwt-Assertion':accessToken()}:{}),...(jwt===undefined?{}:{'Cf-Access-Jwt-Assertion':jwt})};
  return worker.fetch(new Request('https://'+(host||(keeper?HOST:'public.example.test'))+path,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 }
 async function invite(){const r=await request('POST','/api/v1/admin/invitations',undefined,{keeper:true});assert.equal(r.status,201);return (await r.json()).invitation;}
 async function create(name='Aster',invitation){const r=await request('POST','/api/v1/workspaces',{name,authorized:true,notice_version:NOTICE,invitation:invitation||await invite()});assert.equal(r.status,201);return r.json();}
 const register=invitation=>request('POST','/api/v1/workspaces',{name:'trial',authorized:true,notice_version:NOTICE,invitation});
 function seedWorkspace(offset=-DAY){
  const id=randomUUID(),token=secret(),i=secret(),created=iso(offset);
  raw.prepare('INSERT INTO invitations(token_hash,created_at,expires_at) VALUES(?,?,?)').run(hash(i),iso(),iso(DAY));
  raw.prepare('INSERT INTO workspaces(id,token_hash,name,model,created_at,expires_at,idle_expires_at,notice_version,notice_ack_at,invitation_hash) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,hash(token),'seed','',created,iso(60*DAY),iso(14*DAY),NOTICE,created,hash(i));
  return {id,token};
 }
 function seedPost(w,author='participant',offset=-DAY){const id=randomUUID();raw.prepare('INSERT INTO posts(id,workspace_id,kind,author,content,created_at,expires_at) VALUES(?,?,?,?,?,?,?)').run(id,w.id,'message',author,'seed',iso(offset),iso(30*DAY));return id;}
 const posts=w=>'/api/v1/workspaces/'+w.id+'/posts';
 const add=(w,content='test')=>request('POST',posts(w),{content,authorized:true},{token:w.token});
 const reply=w=>request('POST','/api/v1/admin/workspaces/'+w.id+'/posts',{content:'keeper reply'},{keeper:true});
 return {raw,env,admin,request,invite,create,register,seedWorkspace,seedPost,posts,add,reply,hook:f=>{hook=f;},queries:()=>queries};
}
const statuses=rs=>rs.map(r=>r.status).sort((a,b)=>a-b);
test('closed launch, invalid invite, one-time invitation redeemed atomically',async()=>{
 const f=fixture();f.env.PUBLIC_LAUNCH='false';
 assert.equal((await f.request('POST','/api/v1/workspaces',{})).status,503);assert.equal(f.queries(),0);
 assert.equal((await f.request('GET','/api/v1/workspaces?content=hello')).status,400);
 f.env.PUBLIC_LAUNCH='true';
 assert.equal((await f.register(secret())).status,403);
 const invitation=await f.invite();assert.deepEqual(statuses(await Promise.all([f.register(invitation),f.register(invitation)])),[201,403]);
 const w=f.raw.prepare('SELECT notice_version,notice_ack_at,invitation_hash FROM workspaces').get();
 assert.equal(w.notice_version,NOTICE);assert.ok(w.notice_ack_at);assert.equal(w.invitation_hash,null);
});
test('keeper UI and API enforce hostname and signed Access identity; bearer also required',async()=>{
 const f=fixture(),path='/api/v1/admin/workspaces';
 assert.equal((await f.request('GET',path,undefined,{token:f.admin,host:HOST})).status,403);
 assert.equal((await f.request('GET',path,undefined,{keeper:true,host:'project-lighthouse.example.workers.dev'})).status,403);
 assert.equal((await f.request('GET',path,undefined,{keeper:true,jwt:accessToken({aud:['wrong']})})).status,403);
 assert.equal((await f.request('GET',path,undefined,{keeper:true,jwt:accessToken({email:'other@example.test'})})).status,403);
 assert.equal((await f.request('GET',path,undefined,{keeper:true,jwt:accessToken({exp:1})})).status,403);
 const forged=accessToken().split('.');forged[2]='A'+forged[2].slice(1);if(forged[2]===accessToken().split('.')[2])forged[2]='B'+forged[2].slice(1);
 assert.equal((await f.request('GET',path,undefined,{keeper:true,jwt:forged.join('.')})).status,403);
 assert.equal((await f.request('GET',path,undefined,{host:HOST,jwt:accessToken()})).status,401);
 assert.equal((await f.request('GET','/keeper.html',undefined,{host:'public.example.test',jwt:accessToken()})).status,403);
 const ui=await f.request('GET','/keeper.html',undefined,{host:HOST,jwt:accessToken()});
 assert.equal(ui.status,200);assert.match(ui.headers.get('content-type'),/text\/html/);assert.equal(ui.headers.get('cache-control'),'no-store');
 assert.equal((await f.request('GET',path,undefined,{keeper:true})).status,200);
});
test('workspace isolation, text payloads, individual deletion, expiry and cascade cleanup',async()=>{
 const f=fixture(),a=await f.create(),b=await f.create();
 assert.equal((await f.request('GET',f.posts(a),undefined,{token:b.token})).status,404);
 const p=await f.request('POST',f.posts(a),{kind:'scratchpad',content:'<script>untrusted</script>',authorized:true,retention_seconds:60},{token:a.token});assert.equal(p.status,201);
 const note=await p.json(),other=await (await f.add(a,'other')).json();assert.equal((await f.reply(a)).status,201);
 const data=await f.request('GET',f.posts(a),undefined,{token:a.token});assert.equal(data.headers.get('cache-control'),'no-store');
 assert.equal((await data.json()).posts.length,3);
 assert.equal((await f.request('DELETE',f.posts(a)+'/'+other.id,undefined,{token:a.token})).status,204);
 f.raw.prepare('UPDATE posts SET expires_at=? WHERE id=?').run(iso(-1000),note.id);
 assert.equal((await (await f.request('GET',f.posts(a),undefined,{token:a.token})).json()).posts.length,1);
 let task;await worker.scheduled({},f.env,{waitUntil:p=>{task=p;}});await task;
 assert.equal(f.raw.prepare('SELECT count(*) n FROM posts WHERE workspace_id=?').get(a.id).n,1);
 f.raw.prepare('UPDATE workspaces SET idle_expires_at=? WHERE id=?').run(iso(-1000),a.id);
 assert.equal((await f.request('GET',f.posts(a),undefined,{token:a.token})).status,404);
 await f.request('POST','/api/v1/admin/purge',undefined,{keeper:true});assert.equal(f.raw.prepare('SELECT count(*) n FROM posts WHERE workspace_id=?').get(a.id).n,0);
});
test('notice updates prevent writes until acknowledged; reading does not renew idle',async()=>{
 const f=fixture(),a=await f.create();
 const idle=()=>f.raw.prepare('SELECT idle_expires_at FROM workspaces WHERE id=?').get(a.id).idle_expires_at;
 f.raw.prepare('UPDATE workspaces SET notice_version=?,idle_expires_at=? WHERE id=?').run('old',iso(DAY),a.id);
 const before=idle();await f.request('GET',f.posts(a),undefined,{token:a.token});assert.equal(idle(),before);
 assert.equal((await f.add(a)).status,409);
 assert.equal((await f.request('POST','/api/v1/workspaces/'+a.id+'/acknowledge',{authorized:true,notice_version:NOTICE},{token:a.token})).status,200);
 assert.equal((await f.add(a)).status,201);assert.ok(idle()>before);
});
test('per-workspace participant and keeper limits are reserved and race-safe',async()=>{
 const f=fixture(),a=await f.create();
 for(let i=0;i<39;i++)f.seedPost(a);
 assert.deepEqual(statuses(await Promise.all([f.add(a),f.add(a)])),[201,503]);
 for(let i=0;i<9;i++)f.seedPost(a,'keeper');
 assert.deepEqual(statuses(await Promise.all([f.reply(a),f.reply(a)])),[201,503]);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM posts WHERE workspace_id=?').get(a.id).n,50);
});
test('daily creation and global workspace limits enforce concurrent registration',async()=>{
 for(const [count,days] of [[19,0],[99,7]]){
  const f=fixture();for(let i=0;i<count;i++)f.seedWorkspace(days?-(Math.floor(i/15)+1)*DAY:0);
  const i=await f.invite(),j=await f.invite();
  assert.deepEqual(statuses(await Promise.all([f.register(i),f.register(j)])),[201,503]);
  assert.equal(f.raw.prepare('SELECT count(*) n FROM workspaces').get().n,count+1);
  assert.equal(f.raw.prepare('SELECT count(*) n FROM invitations').get().n,1);
 }
});
test('daily participant and keeper quotas are independent; deletion cannot refund usage',async()=>{
 const f=fixture(),ws=Array.from({length:7},(_,i)=>f.seedWorkspace(-2*DAY));
 for(let i=0;i<149;i++)f.seedPost(ws[Math.floor(i/40)],'participant',0);
 for(let i=0;i<49;i++)f.seedPost(ws[Math.floor(i/10)],'keeper',0);
 assert.deepEqual(statuses(await Promise.all([f.add(ws[4]),f.add(ws[5])])),[201,503]);
 assert.deepEqual(statuses(await Promise.all([f.reply(ws[5]),f.reply(ws[6])])),[201,503]);
 const id=f.raw.prepare("SELECT id FROM posts WHERE workspace_id=? AND author='participant' LIMIT 1").get(ws[0].id).id;
 assert.equal((await f.request('DELETE',f.posts(ws[0])+'/'+id,undefined,{token:ws[0].token})).status,204);
 assert.equal((await f.add(ws[6])).status,503);
});
test('global storage caps isolate keeper capacity and enforce competing writes',async()=>{
 const f=fixture(),ws=Array.from({length:52},(_,i)=>f.seedWorkspace(-(Math.floor(i/15)+1)*DAY));
 for(let i=0;i<1499;i++)f.seedPost(ws[Math.floor(i/40)],'participant',-(Math.floor(i/140)+1)*DAY);
 assert.deepEqual(statuses(await Promise.all([f.add(ws[39]),f.add(ws[40])])),[201,503]);
 for(let i=0;i<499;i++)f.seedPost(ws[Math.floor(i/10)],'keeper',-(Math.floor(i/49)+1)*DAY);
 assert.deepEqual(statuses(await Promise.all([f.reply(ws[50]),f.reply(ws[51])])),[201,503]);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM posts').get().n,2000);
 const id=f.raw.prepare("SELECT id FROM posts WHERE workspace_id=? AND author='participant' LIMIT 1").get(ws[0].id).id;
 assert.equal((await f.request('DELETE',f.posts(ws[0])+'/'+id,undefined,{token:ws[0].token})).status,204);
});
test('paused POST avoids DB; normal, status, admin and deletion limits are separate',async()=>{
 const f=fixture(),a=await f.create(),p=await (await f.add(a)).json(),before=f.queries();
 f.env.PUBLIC_LAUNCH='false';assert.equal((await f.add(a)).status,503);assert.equal(f.queries(),before);
 f.env.API_LIMIT={limit:async()=>({success:false})};assert.equal((await f.request('GET',f.posts(a),undefined,{token:a.token})).status,429);
 assert.equal((await f.request('DELETE',f.posts(a)+'/'+p.id,undefined,{token:a.token})).status,204);
 assert.equal((await f.request('GET','/api/v1/admin/workspaces',undefined,{keeper:true})).status,200);
 f.env.STATUS_LIMIT={limit:async()=>({success:false})};assert.equal((await f.request('GET','/api/v1/status')).status,429);
 f.env.PUBLIC_LAUNCH='true';f.env.API_LIMIT=pass();
 assert.equal((await f.request('POST',f.posts(a),{content:'x'.repeat(20000),authorized:true},{token:a.token})).status,413);
});
test('rotation/revocation stop old credential for reads, posts and deletion',async()=>{
 const f=fixture(),a=await f.create(),p=await (await f.add(a)).json(),base='/api/v1/workspaces/'+a.id;
 const rotate=()=>f.request('POST',base+'/rotate',undefined,{token:a.token});
 const results=await Promise.all([rotate(),rotate()]);assert.deepEqual(statuses(results),[200,404]);const newToken=(await results.find(r=>r.status===200).json()).token;
 assert.equal((await f.request('GET',f.posts(a),undefined,{token:a.token})).status,404);
 assert.equal((await f.add(a)).status,404);
 assert.equal((await f.request('DELETE',f.posts(a)+'/'+p.id,undefined,{token:a.token})).status,404);
 assert.equal((await f.request('GET',f.posts(a),undefined,{token:newToken})).status,200);
 assert.equal((await f.request('POST','/api/v1/admin/workspaces/'+a.id+'/revoke',undefined,{keeper:true})).status,204);
 assert.equal((await f.request('GET',f.posts(a),undefined,{token:newToken})).status,404);
 assert.equal((await f.request('DELETE',f.posts(a)+'/'+p.id,undefined,{token:newToken})).status,404);
});
test('racing post, read and deletion recheck old token at actual SQL operation',async()=>{
 for(const op of ['post','read','delete']){
  const f=fixture(),a=await f.create(),p=await (await f.add(a)).json();
  let entered,release;const waiting=new Promise(r=>{entered=r;}),hold=new Promise(r=>{release=r;});
  let once=false;
  f.hook(async(q)=>{if(!once&&((op==='post'&&q.startsWith('INSERT INTO posts'))||(op==='read'&&q.startsWith('SELECT id,kind,author,content'))||(op==='delete'&&q.startsWith('DELETE FROM posts WHERE workspace_id')))){once=true;entered();await hold;}});
  const pending=op==='post'?f.add(a,'must not persist'):op==='read'?f.request('GET',f.posts(a),undefined,{token:a.token}):f.request('DELETE',f.posts(a)+'/'+p.id,undefined,{token:a.token});
  await waiting;
  const rotated=await f.request('POST','/api/v1/workspaces/'+a.id+'/rotate',undefined,{token:a.token});
  assert.equal(rotated.status,200);release();assert.equal((await pending).status,404);
  assert.equal(f.raw.prepare('SELECT count(*) n FROM posts WHERE workspace_id=?').get(a.id).n,1);
 }
});
test('scheduled cleanup failure is observable rather than silently reported successful',async()=>{
 const f=fixture();f.hook(async q=>{if(q.startsWith('DELETE FROM posts'))throw Error('synthetic database outage');});
 let task;await worker.scheduled({},f.env,{waitUntil:p=>{task=p;}});await assert.rejects(task,/synthetic database outage/);
});

test('workspace routes reject malformed IDs and extra segments without mutating records',async()=>{
 const f=fixture(),w=await f.create(),p=await (await f.add(w,'retain')).json();
 const participant='/api/v1/workspaces/',keeper='/api/v1/admin/workspaces/';
 for(const [prefix,auth] of [[participant,{token:w.token}],[keeper,{keeper:true}]]){
  for(const tail of ['not-a-uuid',w.id+'extra',w.id+'/posts/extra',w.id+'/posts/'+p.id+'/extra',w.id+'/posts/'+p.id+'extra',w.id+'/posts/',w.id+'/rotate/extra',w.id+'/revoke/extra']){
   assert.equal((await f.request('GET',prefix+tail,undefined,auth)).status,404,tail);
   assert.equal((await f.request('POST',prefix+tail,{content:'must not persist',authorized:true},auth)).status,404,tail);
   assert.equal((await f.request('DELETE',prefix+tail,undefined,auth)).status,404,tail);
  }
 }
 assert.equal(f.raw.prepare('SELECT count(*) n FROM posts WHERE workspace_id=?').get(w.id).n,1);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM workspaces').get().n,1);
 assert.equal((await f.request('GET',participant+w.id+'/posts',undefined,{token:w.token})).status,200);
});

test('keeper can cancel unused invitations without exposing tokens or touching redeemed workspaces',async()=>{
 const f=fixture(),path='/api/v1/admin/invitations/revoke',i=await f.invite();
 assert.equal((await f.request('POST',path,{invitation:i},{token:f.admin,host:HOST})).status,403);
 assert.equal((await f.request('POST',path,{invitation:'bad'},{keeper:true})).status,422);
 assert.equal((await f.request('POST',path,{invitation:i},{keeper:true})).status,204);
 assert.equal((await f.register(i)).status,403);
 assert.equal((await f.request('POST',path,{invitation:i},{keeper:true})).status,404);
 const used=await f.invite(),w=await f.create('redeemed',used);
 assert.equal((await f.request('POST',path,{invitation:used},{keeper:true})).status,404);
 assert.equal((await f.request('GET',f.posts(w),undefined,{token:w.token})).status,200);
 const racing=await f.invite();
 const [cancel,redeem]=await Promise.all([f.request('POST',path,{invitation:racing},{keeper:true}),f.register(racing)]);
 assert.ok((cancel.status===204&&redeem.status===403)||(cancel.status===404&&redeem.status===201));
 assert.equal(f.raw.prepare('SELECT count(*) n FROM invitations').get().n,0);
});
