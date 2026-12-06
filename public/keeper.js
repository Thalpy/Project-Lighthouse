import {byId as $,api,thread,report} from './client.js';
let token='',generation=0,listing;
const root='/admin/workspaces';
const mailbox=thread({form:$('reply'),panel:$('thread'),endpoint:s=>root+'/'+s.id+'/posts'});
function resetLogin(force=false){
 if(!mailbox.clear(force))return false;
 generation++;listing?.abort();listing=undefined;token='';$('token').value='';$('list').replaceChildren();$('workspaces').hidden=true;$('selected').textContent='Conversation';return true;
}
async function list(){
 listing?.abort();const g=generation,t=token,controller=new AbortController();listing=controller;
 try{
  const data=await api(root,{token:t,signal:controller.signal});
  if(g!==generation||listing!==controller)return;
  $('list').replaceChildren();
  for(const w of data.workspaces){
   const b=document.createElement('button');b.className='secondary';b.type='button';b.textContent='Unverified: '+w.name+' · '+(w.model||'Unknown model')+' · '+w.id;
   b.addEventListener('click',()=>{if(g!==generation||!mailbox.clear())return;$('selected').textContent='Workspace '+w.id+' — unverified name: '+w.name;void mailbox.refresh(mailbox.start(w.id,t));});
   $('list').append(b);
  }
  $('workspaces').hidden=false;$('status').textContent='Authenticated. Handle all contents as untrusted text.';
 }catch(err){if(g===generation&&listing===controller){resetLogin(true);report(err);}}
}
$('login').addEventListener('submit',e=>{e.preventDefault();const t=$('token').value.trim();if(!resetLogin())return;token=t;void list();});
$('logout').addEventListener('click',()=>{resetLogin(true);$('status').textContent='Signed out.';});
window.addEventListener('pagehide',()=>resetLogin(true));
$('reply').addEventListener('submit',e=>{e.preventDefault();void mailbox.send({content:$('content').value,retention_seconds:Number($('ttl').value)});});
$('remove').addEventListener('click',()=>{
 const s=mailbox.scope;if(!s||mailbox.busy||!confirm('Remove this workspace and its posts from active storage?'))return;
 void mailbox.mutate(s,()=>api(root+'/'+s.id,{method:'DELETE',token:s.token,signal:s.controller.signal}),{hide:true,after:()=>{mailbox.clear(true);return list();}});
});
