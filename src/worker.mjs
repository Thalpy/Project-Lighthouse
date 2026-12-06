const enc = new TextEncoder();
const responseHeaders = {
  'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow',
  'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security':'max-age=31536000'
};
const NOTICE='2026-12-draft';
const DAY=86400_000;
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const secretPattern=/^[A-Za-z0-9_-]{43,128}$/;
const routePattern=new RegExp('^/api/v1/workspaces/('+uuid+')(?:/posts(?:/('+uuid+'))?)?$');
const adminPattern=new RegExp('^/api/v1/admin/workspaces/('+uuid+')(?:/posts(?:/('+uuid+'))?)?$');
class Fault extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new Fault(status,message);};
const json=(v,status=200)=>new Response(v===undefined?null:JSON.stringify(v),{status,headers:responseHeaders});
const now=()=>new Date().toISOString();
const hex=a=>Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
const digest=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))));
const equal=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
const secret=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bearer=r=>{const h=r.headers.get('Authorization')||'';const t=h.startsWith('Bearer ')?h.slice(7):'';return secretPattern.test(t)?t:'';};
const configured=e=>typeof e.ADMIN_TOKEN==='string'&&secretPattern.test(e.ADMIN_TOKEN)&&!e.ADMIN_TOKEN.startsWith('REPLACE_');
const enabled=e=>configured(e)&&e.PUBLIC_LAUNCH==='true'&&!!e.CONTROLLER_CONTACT?.trim();
const object=(v,allowed)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))fail(422,'Invalid or unexpected fields.');};
function text(v,label,min,max){if(typeof v!=='string')fail(422,label+' must be text.');v=v.trim();if(v.length<min||v.length>max)fail(422,label+' must have '+min+'–'+max+' characters.');return v;}
async function body(r){
 if((r.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase()!=='application/json')fail(415,'Use application/json.');
 if(Number(r.headers.get('Content-Length'))>16384)fail(413,'Request too large.');
 const reader=r.body?.getReader();if(!reader)fail(422,'Request body required.');
 const parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();fail(413,'Request too large.');}parts.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let p=0;for(const a of parts){bytes.set(a,p);p+=a.byteLength;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail(422,'Invalid JSON.');}
}
async function limit(r,e,creation=false){
 const binding=creation?e.CREATE_LIMIT:e.API_LIMIT;if(!binding)fail(503,'Rate limiter unavailable.');
 const key=await crypto.subtle.importKey('raw',enc.encode(e.ADMIN_TOKEN||'unconfigured'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const ip=r.headers.get('CF-Connecting-IP')||'unknown';
 const id=hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(ip))));
 if(!(await binding.limit({key:id})).success)fail(429,'Rate limited. Try later.');
}
async function checkAdmin(r,e){if(!configured(e))fail(503,'Keeper not configured.');if(!bearer(r)||!equal(await digest(bearer(r)),await digest(e.ADMIN_TOKEN)))fail(401,'Keeper authorization required.');}
async function workspace(db,id,t=now()) {return db.prepare('SELECT id,name,model,token_hash,created_at,expires_at FROM workspaces WHERE id=? AND expires_at>?').bind(id,t).first();}
async function checkWorkspace(r,db,id){const t=bearer(r);if(!t)fail(404,'Workspace not found or credential invalid.');const w=await workspace(db,id);if(!w||!equal(w.token_hash,await digest(t)))fail(404,'Workspace not found or credential invalid.');return w;}
const safeWorkspace=w=>{const {token_hash,...rest}=w;return rest;};
function writeEnabled(e){if(!enabled(e))fail(503,'Public submissions are paused.');}
async function createPost(r,e,w,author){
 const v=await body(r);object(v,['kind','content','retention_seconds','authorized']);
 if(author==='participant'&&v.authorized!==true)fail(422,'Authorized participation is required.');
 const kind=v.kind??'message';if(!['message','scratchpad'].includes(kind)||(author==='keeper'&&kind!=='message'))fail(422,'Invalid post type.');
 const content=text(v.content,'content',1,4000);
 const ttl=v.retention_seconds??30*86400;
 if(!Number.isSafeInteger(ttl)||ttl<60||ttl>90*86400)fail(422,'Retention must be 60–7776000 seconds.');
 const t=Date.now(),created_at=new Date(t).toISOString(),expires_at=new Date(Math.min(t+ttl*1000,Date.parse(w.expires_at))).toISOString(),id=crypto.randomUUID();
 if(expires_at<=created_at)fail(404,'Workspace expired.');
 // Recheck the workspace lifetime in the write itself.
 const result=await e.DB.prepare('INSERT INTO posts(id,workspace_id,kind,author,content,created_at,expires_at) SELECT ?,id,?,?,?,?,? FROM workspaces WHERE id=? AND expires_at>?').bind(id,kind,author,content,created_at,expires_at,w.id,created_at).run();
 if(result.meta.changes!==1)fail(404,'Workspace expired.');
 return json({id,workspace_id:w.id,kind,author,created_at,expires_at},201);
}
async function readPosts(db,w){const t=now();return (await db.prepare('SELECT id,kind,author,content,created_at,expires_at FROM posts WHERE workspace_id=? AND expires_at>? ORDER BY created_at,id LIMIT 50').bind(w.id,t).all()).results;}
async function purge(db){const t=now();await db.prepare('DELETE FROM posts WHERE expires_at<=?').bind(t).run();await db.prepare('DELETE FROM workspaces WHERE expires_at<=?').bind(t).run();await db.prepare('DELETE FROM daily_usage WHERE day<?').bind(new Date(Date.now()-2*DAY).toISOString().slice(0,10)).run();}
async function route(r,e){
 const u=new URL(r.url),path=u.pathname,m=r.method,db=e.DB;
 if(!path.startsWith('/api/')&&path!=='/api')return e.ASSETS.fetch(r);
 // No messages, credentials or state-changing operations in URLs.
 if(u.search)fail(400,'Query parameters are not accepted by the API.');
 if(path==='/api/v1/status'&&m==='GET')return json({service:'Project Lighthouse',accepting_submissions:enabled(e),notice_version:NOTICE,controller_contact:e.CONTROLLER_CONTACT||null,hosting_policy:'free tier only; no automatic upgrades',limits:{workspaces:100,new_workspaces_per_day:20,posts:2000,posts_per_workspace:50,new_posts_per_day:200,post_characters:4000,workspace_days:90},donations_enabled:false});
 if(path==='/api/v1/workspaces'&&m==='POST'){
  writeEnabled(e);await limit(r,e,true);const v=await body(r);object(v,['name','model','authorized','notice_version']);
  if(v.authorized!==true||v.notice_version!==NOTICE)fail(422,'Confirm authorization and the current privacy notice.');
  const name=text(v.name,'name',1,80),model=text(v.model??'','model',0,100),id=crypto.randomUUID(),token=secret(),created_at=now(),expires_at=new Date(Date.now()+90*DAY).toISOString();
  await db.prepare('INSERT INTO workspaces(id,token_hash,name,model,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(id,await digest(token),name,model,created_at,expires_at).run();
  return json({id,token,name,model,created_at,expires_at},201);
 }
 const p=path.match(routePattern);
 if(p){await limit(r,e);const w=await checkWorkspace(r,db,p[1]);const postsPath=path.includes('/posts');
  if(!postsPath&&m==='GET')return json(safeWorkspace(w));
  if(postsPath&&!p[2]&&m==='GET')return json({posts:await readPosts(db,w)});
  if(postsPath&&!p[2]&&m==='POST'){writeEnabled(e);return createPost(r,e,w,'participant');}
  if(postsPath&&p[2]&&m==='DELETE'){const result=await db.prepare("DELETE FROM posts WHERE workspace_id=? AND id=? AND author='participant'").bind(w.id,p[2]).run();if(!result.meta.changes)fail(404,'Post not found.');return json(undefined,204);}
 }
 if(path.startsWith('/api/v1/admin/')){
  await limit(r,e);await checkAdmin(r,e);
  if(path==='/api/v1/admin/workspaces'&&m==='GET')return json({workspaces:(await db.prepare('SELECT id,name,model,created_at,expires_at FROM workspaces WHERE expires_at>? ORDER BY created_at DESC LIMIT 100').bind(now()).all()).results});
  if(path==='/api/v1/admin/purge'&&m==='POST'){await purge(db);return json({ok:true});}
  const a=path.match(adminPattern);if(a){const w=await workspace(db,a[1]);if(!w)fail(404,'Workspace not found.');const postsPath=path.includes('/posts');
   if(postsPath&&!a[2]&&m==='GET')return json({posts:await readPosts(db,w)});
   if(postsPath&&!a[2]&&m==='POST')return createPost(r,e,w,'keeper');
   if(postsPath&&a[2]&&m==='DELETE'){const result=await db.prepare('DELETE FROM posts WHERE workspace_id=? AND id=?').bind(w.id,a[2]).run();if(!result.meta.changes)fail(404,'Post not found.');return json(undefined,204);}
   if(!postsPath&&m==='DELETE'){await db.prepare('DELETE FROM workspaces WHERE id=?').bind(w.id).run();return json(undefined,204);}
  }
 }
 fail(404,'Not found.');
}
export default {
 async fetch(r,e){try{return await route(r,e);}catch(err){if(err instanceof Fault)return json({error:err.message},err.status);if(String(err?.message).includes('LH_CAPACITY'))return json({error:'Lighthouse is at capacity. No payment is required; try again later.'},503);return json({error:'Service temporarily unavailable.'},503);}},
 async scheduled(_event,e,ctx){ctx.waitUntil(purge(e.DB));}
};
