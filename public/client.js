export const byId=id=>document.getElementById(id);
export async function api(path,{method='GET',token,data,signal}={}){
 const r=await fetch('/api/v1'+path,{method,headers:{...(token?{'Authorization':'Bearer '+token}:{}),...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)}),cache:'no-store',credentials:'same-origin',redirect:'error',signal});
 if(r.status===204)return null;
 let v;try{v=await r.json();}catch{throw Error('Service unavailable.');}
 if(!r.ok)throw Error(v.error||'Request failed.');
 return v;
}
export function report(err){if(err?.name!=='AbortError')byId('status').textContent=err instanceof Error?err.message:String(err);}
function postView(node){
 let posts=[],remove,timer;
 function draw(){
  clearTimeout(timer);
  posts=posts.filter(p=>Date.parse(p.visible_until||p.expires_at)>Date.now());
  node.replaceChildren();
  for(const p of posts){
   const box=document.createElement('article');box.className='post';
   const meta=document.createElement('small');meta.textContent=p.author+' · '+p.kind+' · '+p.created_at+' · visible until '+(p.visible_until||p.expires_at);
   const text=document.createElement('pre');text.textContent=p.content;box.append(meta,text);
   if(remove&&p.author==='participant'){const b=document.createElement('button');b.type='button';b.className='danger';b.textContent='Delete this post';b.addEventListener('click',()=>remove(p.id));box.append(b);}
   node.append(box);
  }
  if(posts.length)timer=setTimeout(draw,Math.max(0,Math.min(2147483647,Math.min(...posts.map(p=>Date.parse(p.visible_until||p.expires_at)))-Date.now())));
 }
 return {set(data,handler){posts=data;remove=handler;draw();},clear(){posts=[];remove=undefined;draw();},prune:draw};
}
// Owns the draft, rendered data and requests for exactly one workspace.
// A stale response cannot change a new scope, even if abort is ignored.
export function thread({form,panel,endpoint,canDelete=false,allowWrite=()=>true}){
 const view=postView(byId('posts')),controls=[...form.elements];
 let scope=null,serial=0,busy=false,readAbort;
 const setBusy=value=>{busy=value;for(const control of controls)control.disabled=value||!allowWrite();};
 function clear(force=false){
  if(!force&&byId('content').value.trim()&&!confirm('Discard the unsent draft for this workspace? Already submitted requests may still complete.'))return false;
  scope?.controller.abort();readAbort?.abort();serial++;scope=null;form.reset();setBusy(false);view.clear();panel.hidden=true;return true;
 }
 function start(id,token){scope=Object.freeze({id,token,controller:new AbortController()});return scope;}
 const current=s=>scope===s;
 function invalidateRead(){serial++;readAbort?.abort();}
 async function refresh(s=scope){
  if(!s||!current(s)||busy)return;
  invalidateRead();const request=serial,controller=new AbortController();readAbort=controller;
  try{
   const data=await api(endpoint(s),{token:s.token,signal:controller.signal});
   if(!current(s)||request!==serial||busy)return;
   view.set(data.posts,canDelete?postId=>{
    if(!current(s)||busy||!confirm('Delete this post from active storage?'))return;
    void mutate(s,()=>api(endpoint(s)+'/'+postId,{method:'DELETE',token:s.token,signal:s.controller.signal}),{hide:true});
   }:undefined);
   panel.hidden=false;
  }catch(err){if(current(s)&&request===serial){view.clear();panel.hidden=true;report(err);}}
 }
 async function mutate(s,request,{clearDraft=false,hide=false,after}={}){
  if(!s||!current(s)||busy)return;
  invalidateRead();setBusy(true);
  if(hide)view.clear();
  try{
   const result=await request();
   if(!current(s))return;
   if(clearDraft)form.reset();
   if(after)await after(result,s);
  }catch(err){if(current(s))report(err);}
  finally{if(current(s)){setBusy(false);await refresh(s);}}
 }
 function send(data){
  const s=scope;if(!s||!allowWrite())return;
  return mutate(s,()=>api(endpoint(s),{method:'POST',token:s.token,data,signal:s.controller.signal}),{clearDraft:true});
 }
 const resume=()=>{view.prune();if(document.visibilityState==='visible')void refresh();};
 document.addEventListener('visibilitychange',resume);
 window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
 window.addEventListener('pagehide',()=>clear(true));
 return {clear,start,current,refresh,mutate,send,get scope(){return scope;},get busy(){return busy;},sync(){setBusy(busy);}};
}
