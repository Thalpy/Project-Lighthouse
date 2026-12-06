export const byId=id=>document.getElementById(id);
export async function api(path,{method='GET',token,data}={}){
 const r=await fetch('/api/v1'+path,{method,headers:{...(token?{'Authorization':'Bearer '+token}:{}),...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)}),cache:'no-store',credentials:'omit',redirect:'error'});
 if(r.status===204)return null;
 let v;try{v=await r.json();}catch{throw Error('Service unavailable.');}
 if(!r.ok)throw Error(v.error||'Request failed.');
 return v;
}
export function showPosts(node,posts,onDelete){
 node.replaceChildren();
 for(const p of posts){
  const box=document.createElement('article');box.className='post';
  const meta=document.createElement('small');meta.textContent=p.author+' · '+p.kind+' · '+p.created_at+' · expires '+p.expires_at;
  const text=document.createElement('pre');text.textContent=p.content;
  box.append(meta,text);
  if(onDelete&&p.author==='participant'){const b=document.createElement('button');b.type='button';b.className='danger';b.textContent='Delete this post';b.addEventListener('click',()=>onDelete(p.id));box.append(b);}
  node.append(box);
 }
}
export function report(err){byId('status').textContent=err instanceof Error?err.message:String(err);}
