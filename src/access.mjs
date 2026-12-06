// Verify Access's signed application JWT, not a spoofable identity header.
// MFA is enforced by the external Access application policy; the JWT alone does not prove MFA.
const enc=new TextEncoder();
const HOST=/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
const TEAM=/^[a-z0-9-]+\.cloudflareaccess\.com$/;
const cache=new Map();
export function accessConfigured(e){
 return typeof e.ADMIN_HOST==='string'&&HOST.test(e.ADMIN_HOST)&&e.ADMIN_HOST.includes('.')&&!e.ADMIN_HOST.endsWith('.workers.dev')&&
 typeof e.ACCESS_TEAM==='string'&&TEAM.test(e.ACCESS_TEAM)&&
 typeof e.ACCESS_AUD==='string'&&/^[a-f0-9]{64}$/.test(e.ACCESS_AUD)&&
 typeof e.KEEPER_EMAIL==='string'&&e.KEEPER_EMAIL.includes('@');
}
function decode(s){
 if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Invalid encoding');
 const b=atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'='));
 return Uint8Array.from(b,c=>c.charCodeAt(0));
}
function parse(s){return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(s)));}
async function keys(team){
 const previous=cache.get(team);
 if(previous&&Date.now()<previous.expires)return previous.keys;
 // Cache only the configured issuer's public keys. No token-provided URL is ever fetched.
 const response=await fetch('https://'+team+'/cdn-cgi/access/certs',{redirect:'error',headers:{Accept:'application/json'}});
 if(!response.ok)throw Error('Access keys unavailable');
 const data=await response.json();
 if(!Array.isArray(data.keys)||data.keys.length>20)throw Error('Invalid Access keys');
 cache.set(team,{keys:data.keys,expires:Date.now()+300000});return data.keys;
}
export async function verifyKeeperAccess(request,e){
 try{
  if(!accessConfigured(e)||new URL(request.url).hostname!==e.ADMIN_HOST)return false;
  const jwt=request.headers.get('Cf-Access-Jwt-Assertion');
  if(!jwt||jwt.length>12000)return false;
  const parts=jwt.split('.');if(parts.length!==3)return false;
  const header=parse(parts[0]),claims=parse(parts[1]),t=Math.floor(Date.now()/1000);
  if(header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>128)return false;
  if(claims.iss!=='https://'+e.ACCESS_TEAM||!Array.isArray(claims.aud)||!claims.aud.includes(e.ACCESS_AUD)||
    !Number.isSafeInteger(claims.exp)||claims.exp<=t||
    (claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>t))||
    claims.email!==e.KEEPER_EMAIL||typeof claims.sub!=='string'||!claims.sub)return false;
  const jwk=(await keys(e.ACCESS_TEAM)).find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256'));
  if(!jwk)return false;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(parts[2]),enc.encode(parts[0]+'.'+parts[1]));
 }catch{return false;}
}
