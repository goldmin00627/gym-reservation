const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');const {svc,deps,setFlags}=require('./student-auth.cjs');setFlags(true,true);
const fixtureMatch=fs.readFileSync('tests/fixtures/virtual-match.png'),fixtureMismatch=fs.readFileSync('tests/fixtures/virtual-mismatch.png');
deps.ocr=card=>card.split(',')[1]===fixtureMatch.toString('base64')?'Name: Virtual Student\nStudent Number: 88888':'Name: Other Student\nStudent Number: 88888';
const html=fs.readFileSync('public/index.html','utf8');const errors=[],calls=[];let allowCard=true;
const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
const dom=new JSDOM(html,{url:'https://gym.test/',runScripts:'dangerously',virtualConsole,beforeParse(w){
 w.tailwind={};w.scrollTo=()=>{};w.setTimeout=()=>0;w.setInterval=()=>0;w.GYM_CONFIG={GAS_URL:'https://script.google.com/macros/s/TEST-ONLY-NOT-A-DEPLOYMENT/exec'};
 w.eval(fs.readFileSync('public/board-media.js','utf8'));
 w.fetch=async(url,options)=>{assert.equal(url,'https://script.google.com/macros/s/TEST-ONLY-NOT-A-DEPLOYMENT/exec');const p=JSON.parse(options.body);calls.push(p);let result;
 try{if(p.action==='studentAuthConfig')result={ok:true,enabled:true,registrationEnabled:allowCard};
 else if(p.action==='studentSignup')result=svc.signup(p);
 else if(p.action==='studentRecheck')result=svc.recheck(p);
 else if(p.action==='studentChangeNumber')result=svc.change(p);
 else if(p.action==='studentLogin')result=svc.login(p);
 else if(p.action==='public')result={ok:true,today:'2026-12-18',days:[],announcements:[],teamConsent:true,randomRules:true,schoolLevels:true};
 else if(p.action==='ruleChallenge')result={ok:true,token:'fixture',text:'가상 규정'};
 else result={ok:true};}catch(e){result={ok:false,error:e.message,code:e.code}}return {ok:true,json:async()=>result};};
}});
const w=dom.window,$=s=>w.document.querySelector(s);const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
function submit(form){form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}))}
function showLogin(){$('[data-account-go-login]').click();}
function fill(form,name,value){form.elements.namedItem(name).value=value}
(async()=>{
 await tick();assert.deepEqual(errors,[],'actual inline entry scripts initialize');
 const panel=$('#studentAccountPanel');assert(panel);assert.equal(panel.open,false,'account panel is absent from initial screen');
 $('#studentAccountButton').click();assert.equal(panel.open,true);assert.equal($('#studentAccountTitle').textContent,'로그인');
 assert.equal($('[data-account-form=login]').hidden,false);assert.equal($('[data-account-form=signup]').hidden,true);
 assert.match($('.account-switch').textContent,/회원가입 안하셨나요/);
 $('[data-account-go-signup]').click();assert.equal($('#studentAccountTitle').textContent,'회원가입');assert.equal($('[data-account-form=login]').hidden,true);
 assert(!$('#installBanner'));assert(!$('#installMenuButton'));assert(!w.document.querySelector('[rel=manifest]'));
 const signup=$('[data-account-form=signup]'),login=$('[data-account-form=login]');
 assert.equal(signup.elements.card.disabled,false);
 fill(signup,'school','고');fill(signup,'studentId','30202');fill(signup,'name','Virtual Student');fill(signup,'password','virtual-password-2026');signup.elements.consent.checked=true;
 let fixture=new w.File([fixtureMismatch],'virtual-card.png',{type:'image/png'});
 Object.defineProperty(signup.elements.card,'files',{configurable:true,value:[fixture]});submit(signup);await tick();
 assert.match($('[data-account-message]').textContent,/이름.*다릅니다/);assert.equal(w.eval('studentSession'),null);assert.equal(signup.elements.name.value,'Virtual Student');assert.equal(signup.elements.password.value,'');
 fill(signup,'password','virtual-password-2026');fixture=new w.File([fixtureMatch],'virtual-card.png',{type:'image/png'});Object.defineProperty(signup.elements.card,'files',{configurable:true,value:[fixture]});submit(signup);await tick();
 assert.match($('[data-account-message]').textContent,/가입이 완료/);assert.equal(w.eval('studentSession.student.id'),'30202');assert.equal(w.eval('state.members[0].name'),'Virtual Student');assert($('[data-account-forms]').hidden);
 $('[data-account-logout]').click();assert.equal(w.eval('studentSession'),null);
 showLogin();fill(login,'name','Virtual Student');fill(login,'school','고');fill(login,'studentId','30202');fill(login,'password','virtual-password-2026');submit(login);await tick();assert.match($('[data-account-message]').textContent,/로그인되었습니다/);
 const loginCall=calls.findLast(p=>p.action==='studentLogin');assert(!('card' in loginCall));
 await w.eval("api({action:'reserve',members:[studentSession.student],place:'휴식'})");assert(calls.at(-1).studentToken);
 $('[data-account-close]').click();$('#studentAccountButton').click();
 assert.equal($('#studentAccountTitle').textContent,'나의 페이지');
 const verify=$('[data-verify]'),edit=$('[data-edit]');
 assert(edit.hidden);fill(verify,'password','wrong-password');submit(verify);await tick();assert(edit.hidden);
 fill(verify,'password','virtual-password-2026');submit(verify);await tick();assert(!edit.hidden);
 fill(edit,'newId','10307');submit(edit);await tick();
 assert.equal($('[data-my-number]').textContent,'10307');assert.equal(w.eval('state.members[0].id'),'10307');
 const req=calls.findLast(p=>p.action==='studentChangeNumber');
 assert.throws(()=>svc.change({...req,newId:'10308'}));
 const credentials={school:'고',name:'Virtual Student',password:'virtual-password-2026'};
 assert.throws(()=>svc.login({...credentials,studentId:'30202'}));
 assert.equal(svc.login({...credentials,studentId:'10307'}).student.id,'10307');
 assert.equal(calls.filter(p=>p.action==='studentSignup').length,2);
 console.log('PASS profile entry, password rejection, recheck, number change, replay rejection, old/new login');
 w.eval('studentSession.expiresAt=0');await assert.rejects(()=>w.eval("api({action:'reserve'})"),/다시 로그인/);
 w.eval('studentAuthSettings.registrationEnabled=false;paintStudentAccount()');assert(signup.elements.card.disabled);assert($('[data-account-signup-submit]').disabled);
 // Existing notice list/detail runs in the same actual page, preserving navigation.
 w.eval("state.pub.announcements=[{id:'a',title:'가상 공지1',text:'내용1',createdAt:'2026.12.18'},{id:'b',title:'가상 공지2',text:'내용2'}];navigateStudent('news')");
 assert.equal($('#newsList').querySelectorAll('.nb-row').length,2);$('#newsList .nb-row').click();assert.match($('#newsList').textContent,/내용1/);assert.match($('#newsList').textContent,/이전글/);assert.match($('#newsList').textContent,/다음글/);
 assert($('#publicSkeleton'));assert($('#pwModal'));assert($('#viewOperator'));assert(!$('#snapshot'));assert(!$('#nativeCam'));assert(!html.includes('getUserMedia')); assert($('#screenBoard'));
 assert.equal(calls.filter(p=>p.action==='reserve').length,1);
 $('[data-account-close]').click();assert.equal(panel.open,false);assert.equal(w.document.activeElement,$('#studentAccountButton'));assert.deepEqual(errors,[]);dom.window.close();
 console.log('PASS actual account menu/forms -> mismatch -> retry -> signup/auto-login -> logout -> later login -> attached/expired token; collection disabled; notice navigation and legacy UI preserved (mock API only)');
})().catch(e=>{dom.window.close();throw e});
