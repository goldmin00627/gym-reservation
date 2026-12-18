const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({console,Date,PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}});
vm.runInContext(fs.readFileSync('apps-script/StudentAuth.gs','utf8'),ctx);
let cardSaves=0,cardDeletes=0;
let enabled=true,allowed=true,ocrCalls=0,writes=0,authCalls=0,counter=0,failWrite=false;
const users=new Map(),profiles=new Map(),tokens=new Map();
const deps={saveCard(card,uid){cardSaves++;return {id:'virtual-card-'+uid};},deleteCard(){cardDeletes++;},config:()=>({enabled,registrationEnabled:allowed}),ocr(card){ocrCalls++;return Buffer.from(card.split(',')[1],'base64').toString()},identity(method,p){authCalls++;
 if(method==='signUp'){assert(!users.has(p.email));const r={localId:'u'+(++counter),idToken:'token'+counter,expiresIn:'3600'};users.set(p.email,{...r,password:p.password,email:p.email});tokens.set(r.idToken,p.email);return r;}
 if(method==='signInWithPassword'){const u=users.get(p.email);if(!u||u.password!==p.password)throw Error('invalid login');return u;}
 if(method==='lookup'){const u=users.get(tokens.get(p.idToken));if(!u)throw Error('expired/forged');return {users:[u]};}
 if(method==='delete'){const email=tokens.get(p.idToken);users.delete(email);tokens.delete(p.idToken);return {};}
},read:uid=>profiles.get(uid),write(uid,p){if(failWrite)throw Error('offline');writes++;profiles.set(uid,p);}};
let ticket;
Object.assign(deps,{
 find:c=>[...profiles.values()].find(a=>a.id===c.id&&a.school===c.school),
 address:()=>('virtual'+counter+'@students.invalid'),
 issue:a=>ticket='grant-'+a.uid,
 consume:(a,t)=>{if(!ticket||ticket!==t)return false;ticket=null;return true},
 change:(a,id)=>profiles.set(a.uid,{...a,id})
});
const svc=ctx.studentAccountService_(deps);
const base={school:'중',studentId:'30101',name:'가상학생',password:'virtual-password-2026',consent:true};
const card=text=>'data:image/png;base64,'+Buffer.from(text).toString('base64');
const input={...base,card:card('가상 학생증\n이름: 가상학생\n학번: 99999')};
function error(fn,code){assert.throws(fn,e=>!code||e.code===code)}
allowed=false;error(()=>svc.signup(input),'STUDENT_ID_DISABLED');assert.equal(ocrCalls+authCalls+writes+cardSaves,0);
enabled=false;error(()=>svc.signup(input),'STUDENT_AUTH_DISABLED');assert.equal(ocrCalls+authCalls+writes+cardSaves,0);enabled=true;allowed=true;
error(()=>svc.signup({...input,card:card('이름: 다른학생')}),'STUDENT_NAME_MISMATCH');assert.equal(users.size,0);assert.equal(profiles.size,0);
error(()=>svc.signup({...input,card:card('일반 텍스트 가상학생')}),'CARD_UNREADABLE');
error(()=>svc.signup({...input,card:card('이름: 가상학생\n이름: 다른학생')}),'CARD_UNREADABLE');
error(()=>svc.signup({...input,card:'data:image/svg+xml;base64,AAAA'}),'CARD_INVALID');
const signed=svc.signup(input);assert(signed.idToken);assert.equal(signed.student.id,'30101','entered number deliberately differs from card number');assert.equal(profiles.size,1);assert.equal(cardSaves,1);assert.equal(profiles.get('u1').cardFileId,'virtual-card-u1');
for(const p of profiles.values()){assert(!JSON.stringify(p).includes('99999'));assert(!('card' in p));assert(!('password' in p));assert(!('ocr' in p));assert.equal(p.state,'nameMatched')}
const calls=ocrCalls;allowed=false;const logged=svc.login(base);assert.equal(ocrCalls,calls,'login never asks for card');assert.equal(cardSaves,1,'login does not save the card again');assert.equal(logged.idToken,signed.idToken);
assert.equal(svc.guard({studentToken:signed.idToken},{school:'중',id:'30101',name:'가상학생'}).uid,'u1');
error(()=>svc.guard({studentToken:signed.idToken},{school:'중',id:'30102',name:'가상학생'}),'STUDENT_ACCOUNT_MISMATCH');
error(()=>svc.guard({studentToken:signed.idToken},{school:'고',id:'30101',name:'가상학생'}),'STUDENT_ACCOUNT_MISMATCH');
error(()=>svc.guard({},{school:'중',id:'30101',name:'가상학생'}),'STUDENT_LOGIN_REQUIRED');
error(()=>svc.login({...base,name:'다른학생'}),'STUDENT_ACCOUNT_MISMATCH');
error(()=>svc.me({studentToken:'forged'}));error(()=>svc.login({...base,password:'incorrect-password'}));
const saved=profiles.get('u1');profiles.delete('u1');error(()=>svc.login(base),'STUDENT_AUTH_FAILED');profiles.set('u1',saved);
allowed=true;failWrite=true;error(()=>svc.signup({...input,school:'고'}),'STUDENT_SAVE_FAILED');assert.equal(users.size,1,'provider identity rolled back');assert.equal(cardDeletes,1,'failed account profile write trashes newly created student ID file');failWrite=false;
error(()=>svc.signup({...input,password:'short'}),'STUDENT_INPUT');error(()=>svc.signup({...input,consent:false}),'STUDENT_INPUT');
// No request payload can enable disabled server settings or inject an OCR result.
allowed=false;error(()=>svc.signup({...input,enabled:true,registrationEnabled:true,ocrText:'이름: 가상학생'}),'STUDENT_ID_DISABLED');
console.log('PASS virtual-card signup/name-only comparison, mismatch/no account, retry, no approvals, immediate session, later login/no card, disabled before external effects, token/profile/identity enforcement, rollback and minimal persistence');
module.exports={svc,deps,setFlags:(a,b)=>{enabled=a;allowed=b;}};
