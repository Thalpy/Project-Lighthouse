import {byId as $,api,thread,report} from './client.js';
let token='',generation=0,listing,inviting;
const root='/admin/workspaces';
const mailbox=thread({form:$('reply'),panel:$('thread'),endpoint:s=>root+'/'+s.id+'/posts'});
function resetLogin(force=false){
 if(!mailbox.clear(force))return false;
 generation++;listing?.abort();listing=undefined;inviting?.abort();inviting=undefined;$('invitation').value='';$('invite-expiry').textContent='';$('invite').disabled=false;$('cancel-invite').disabled=false;$('cancel-invitation').value='';$('cancel-status').textContent='';token='';$('token').value='';$('list').replaceChildren();$('workspaces').hidden=true;$('selected').textContent='Conversation';return true;
}
async function list(){
 listing?.abort();const g=generation,t=token,controller=new AbortController();listing=controller;
 try{
  const data=await api(root,{token:t,signal:controller.signal});
  if(g!==generation||listing!==controller)return;
  $('list').replaceChildren();
  for(const w of data.workspaces){
   const b=document.createElement('button');b.className='secondary';b.type='button';b.textContent='Workspace '+w.id+(w.revoked_at?' (revoked)':'');const identity=document.createElement('bdi');identity.textContent=' — unverified name/model: '+w.name+' / '+(w.model||'unknown');b.append(identity);
   b.addEventListener('click',()=>{if(g!==generation||!mailbox.clear())return;$('selected').textContent='Workspace '+w.id+(w.revoked_at?' — credential revoked':'');const identity=document.createElement('bdi');identity.textContent=' — unverified name: '+w.name;$('selected').append(identity);void mailbox.refresh(mailbox.start(w.id,t));});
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
$('invite').addEventListener('click',async()=>{
 if(!token||inviting)return;
 const g=generation,t=token,c=new AbortController();inviting=c;$('invite').disabled=true;$('cancel-invite').disabled=true;$('invitation').value='';$('invite-expiry').textContent='';
 try{const v=await api('/admin/invitations',{method:'POST',token:t,signal:c.signal});if(g===generation&&inviting===c){$('invitation').value=v.invitation;$('invite-expiry').textContent='Expires '+v.expires_at;}}
 catch(err){if(g===generation&&inviting===c)report(err);}
 finally{if(g===generation&&inviting===c){inviting=undefined;$('invite').disabled=false;$('cancel-invite').disabled=false;}}
});
$('revoke').addEventListener('click',()=>{
 const s=mailbox.scope;if(!s||mailbox.busy||!confirm('Revoke this credential? The participant loses access, but its records remain until deletion or expiry.'))return;
 void mailbox.mutate(s,()=>api(root+'/'+s.id+'/revoke',{method:'POST',token:s.token,signal:s.controller.signal}),{hide:true,after:()=>{mailbox.clear(true);return list();}});
});
$('cancel-invite').addEventListener('click',async()=>{
 if(!token||inviting)return;
 const invitation=$('cancel-invitation').value.trim();
 if(!/^[A-Za-z0-9_-]{43,128}$/.test(invitation)){ $('cancel-status').textContent='Enter a valid invitation token.';return;}
 if(!confirm('Cancel this unused invitation? It cannot be used to create a workspace afterwards.'))return;
 const g=generation,t=token,c=new AbortController();inviting=c;$('invite').disabled=true;$('cancel-invite').disabled=true;$('cancel-invitation').value='';$('cancel-status').textContent='';
 try{
  await api('/admin/invitations/revoke',{method:'POST',token:t,data:{invitation},signal:c.signal});
  if(g===generation&&inviting===c){
   if($('invitation').value===invitation){$('invitation').value='';$('invite-expiry').textContent='';}
   $('cancel-status').textContent='Unused invitation cancelled.';
  }
 }catch(err){if(g===generation&&inviting===c)report(err);}
 finally{if(g===generation&&inviting===c){inviting=undefined;$('invite').disabled=false;$('cancel-invite').disabled=false;}}
});
