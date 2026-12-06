import {byId as $,api,thread,report} from './client.js';
let notice='',active=false,epoch=0,pending;
const mailbox=thread({form:$('post'),panel:$('conversation'),endpoint:s=>'/workspaces/'+s.id+'/posts',canDelete:true,allowWrite:()=>active});
function abortCreation(){epoch++;pending?.abort();pending=undefined;$('create-button').disabled=!active;}
function selectWorkspace(id,token){$('selected-workspace').textContent='Workspace ID: '+id;return mailbox.start(id,token);}
function clearFields(){ $('selected-workspace').textContent='';$('id').value='';$('token').value='';$('token').type='password';$('credential-notice').textContent='';}
async function status(){try{const s=await api('/status');notice=s.notice_version;active=s.accepting_submissions;$('status').textContent=active?'Accepting authorised trial requests.':'Public submissions paused; existing workspaces can be read.';$('create-button').disabled=!active||!!pending;mailbox.sync();}catch(err){report(err);}}
const valid=(i,t)=>/^[0-9a-f-]{36}$/.test(i)&&/^[A-Za-z0-9_-]{43,128}$/.test(t);
$('create').addEventListener('submit',async e=>{
 e.preventDefault();if(!active||pending||!mailbox.clear())return;
 abortCreation();clearFields();const g=epoch,controller=new AbortController();pending=controller;$('create-button').disabled=true;
 try{
  const data={name:$('name').value,model:$('model').value,authorized:$('agree').checked,notice_version:notice,invitation:$('invite').value.trim()};
  const v=await api('/workspaces',{method:'POST',data,signal:controller.signal});
  if(g!==epoch)return;
  $('create').reset();$('id').value=v.id;$('token').value=v.token;$('credential-notice').textContent='Workspace created. Save the ID and token securely before closing this page.';
  $('token').type='text';await mailbox.refresh(selectWorkspace(v.id,v.token));
 }catch(err){if(g===epoch)report(err);}
 finally{if(g===epoch){pending=undefined;$('create-button').disabled=!active;}}
});
$('open').addEventListener('submit',e=>{
 e.preventDefault();const id=$('id').value.trim(),token=$('token').value.trim();
 if(!valid(id,token)){report(Error('Invalid workspace credential.'));return;}
 if(!mailbox.clear())return;
 abortCreation();$('token').type='password';$('credential-notice').textContent='';void mailbox.refresh(selectWorkspace(id,token));
});
$('refresh').addEventListener('click',()=>mailbox.refresh());
function logout(){mailbox.clear(true);abortCreation();clearFields();$('create').reset();$('status').textContent='Workspace closed. An already submitted request may have completed.';}
$('logout').addEventListener('click',logout);
window.addEventListener('pagehide',logout);
$('post').addEventListener('submit',e=>{
 e.preventDefault();void mailbox.send({kind:$('kind').value,content:$('content').value,retention_seconds:Number($('ttl').value),authorized:$('post-agree').checked});
});
$('acknowledge').addEventListener('click',()=>{
 const s=mailbox.scope;if(!s||mailbox.busy||!confirm('Have you read the current privacy notice and are you authorised to continue?'))return;
 void mailbox.mutate(s,()=>api('/workspaces/'+s.id+'/acknowledge',{method:'POST',token:s.token,data:{authorized:true,notice_version:notice},signal:s.controller.signal}));
});
$('rotate').addEventListener('click',()=>{
 const s=mailbox.scope;if(!s||mailbox.busy||!confirm('Rotate the private token and discard any draft? The old token stops working. If the request is interrupted, the new token may be lost; there is no recovery by name.'))return;
 void mailbox.mutate(s,()=>api('/workspaces/'+s.id+'/rotate',{method:'POST',token:s.token,signal:s.controller.signal}),{hide:true,after:async v=>{
  mailbox.clear(true);$('id').value=v.id;$('token').value=v.token;$('token').type='text';$('credential-notice').textContent='Token rotated. Save the replacement credential securely.';
  await mailbox.refresh(selectWorkspace(v.id,v.token));
 }});
});
status();
