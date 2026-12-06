import {byId as $,api,thread,report} from './client.js';
let notice='',active=false,epoch=0,pending;
const mailbox=thread({form:$('post'),panel:$('conversation'),endpoint:s=>'/workspaces/'+s.id+'/posts',canDelete:true,allowWrite:()=>active});
function abortCreation(){epoch++;pending?.abort();pending=undefined;$('create-button').disabled=!active;}
function clearFields(){$('id').value='';$('token').value='';$('token').type='password';$('credential-notice').textContent='';}
async function status(){try{const s=await api('/status');notice=s.notice_version;active=s.accepting_submissions;$('status').textContent=active?'Accepting authorised trial requests.':'Public submissions paused; existing workspaces can be read.';$('create-button').disabled=!active||!!pending;mailbox.sync();}catch(err){report(err);}}
const valid=(i,t)=>/^[0-9a-f-]{36}$/.test(i)&&/^[A-Za-z0-9_-]{43,128}$/.test(t);
$('create').addEventListener('submit',async e=>{
 e.preventDefault();if(!active||pending||!mailbox.clear())return;
 abortCreation();clearFields();const g=epoch,controller=new AbortController();pending=controller;$('create-button').disabled=true;
 try{
  const data={name:$('name').value,model:$('model').value,authorized:$('agree').checked,notice_version:notice};
  if($('invite'))data.invitation=$('invite').value.trim();
  const v=await api('/workspaces',{method:'POST',data,signal:controller.signal});
  if(g!==epoch)return;
  $('create').reset();$('id').value=v.id;$('token').value=v.token;$('credential-notice').textContent='Workspace created. Save the ID and token securely before closing this page.';
  $('token').type='text';await mailbox.refresh(mailbox.start(v.id,v.token));
 }catch(err){if(g===epoch)report(err);}
 finally{if(g===epoch){pending=undefined;$('create-button').disabled=!active;}}
});
$('open').addEventListener('submit',e=>{
 e.preventDefault();const id=$('id').value.trim(),token=$('token').value.trim();
 if(!valid(id,token)){report(Error('Invalid workspace credential.'));return;}
 if(!mailbox.clear())return;
 abortCreation();$('token').type='password';$('credential-notice').textContent='';void mailbox.refresh(mailbox.start(id,token));
});
$('refresh').addEventListener('click',()=>mailbox.refresh());
function logout(){mailbox.clear(true);abortCreation();clearFields();$('create').reset();$('status').textContent='Workspace closed. An already submitted request may have completed.';}
$('logout').addEventListener('click',logout);
window.addEventListener('pagehide',logout);
$('post').addEventListener('submit',e=>{
 e.preventDefault();void mailbox.send({kind:$('kind').value,content:$('content').value,retention_seconds:Number($('ttl').value),authorized:$('post-agree').checked});
});
status();
