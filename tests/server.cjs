const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = ['Code.gs','StudentAuth.gs'].map(name => fs.readFileSync(path.join(__dirname, '../apps-script', name), 'utf8')).join('\n');
const documents = new Map();
let version = 0;
let uploads = 0;
let uuidSequence = 0;
let rejectCommit = false;
const props = new Map([['ADMIN_PASSWORD', 'test-only-secret']]);
const clone = value => JSON.parse(JSON.stringify(value));
let clockNow = '2026-11-19T08:00:00Z';
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [clockNow])); }
}
function context(autoConfirm = true) {
  const c = vm.createContext({
    Date: Clock, console,
    LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
    PropertiesService: {getScriptProperties: () => ({getProperty: k => props.get(k), setProperty: (k,v) => props.set(k,v)})},
    ScriptApp: {getOAuthToken: () => 'fake-token'},
    DriveApp: {
      getFolderById(id) {
        assert.equal(id, '1p_ZujlcdwI_xyzIU75RxX74HXuqpfsS6');
        return {createFile() {uploads++; return {getId: () => 'photo-' + uploads, getUrl: () => 'https://drive.google.com/file/d/photo-' + uploads};}};
      },
      getFileById: () => ({setTrashed() {uploads--;}})
    },
    Utilities: {
      computeHmacSha256Signature:(body,key)=>Array.from(require('node:crypto').createHmac('sha256',key).update(body).digest()),
      sleep() {}, getUuid: () => String(++uuidSequence).padStart(5, '0') + '000-0123-4567-89ab-012345678901',
      base64Decode: s => Array.from(Buffer.from(s, 'base64')), newBlob: bytes => bytes,
      formatDate(d, timezone, pattern) {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
        }).formatToParts(d).map(p => [p.type,p.value]));
        return pattern.replace('yyyy',parts.year).replace('MM',parts.month).replace('dd',parts.day).replace('HH',parts.hour).replace('H',String(Number(parts.hour))).replace('mm',parts.minute).replace('ss',parts.second);
      }
    },
    UrlFetchApp: {fetch(url, options) {
      const name = decodeURIComponent(url.split('/v1/')[1].split('?')[0]);
      const reply = (status, body) => ({getResponseCode: () => status, getContentText: () => JSON.stringify(body)});
      if (options.method === 'post') {
        const writes = JSON.parse(options.payload).writes;
        const revision = writes.at(-1), current = documents.get(revision.update.name);
        if (rejectCommit || (revision.currentDocument.exists === false ? !!current : current?.updateTime !== revision.currentDocument.updateTime)) return reply(412, {});
        // Validate all preconditions before mutating any document.
        const updateTime = String(++version);
        writes.forEach(w => documents.set(w.update.name, {...clone(w.update),updateTime}));
        return reply(200, {});
      }
      if (name.endsWith('/internal/revision')) return reply(documents.has(name) ? 200 : 404, documents.get(name) || {});
      return reply(200, {documents:Array.from(documents.values()).filter(d => d.name.startsWith(name + '/') && !d.name.slice(name.length+1).includes('/'))});
    }}
  });
  vm.runInContext(source,c);
  // Legacy capacity tests now execute the complete team-consent protocol.
  {
    const raw = c.route_; c.routeRaw = raw;
    c.route_ = payload => {
      if (['reserve','teamConsent'].includes(payload.action) && payload.ruleText === '예약한 장소만 이용하겠습니다.' && !payload.ruleChallenge) {
        const challenge = raw({action:'ruleChallenge',scope:payload.action==='reserve'?'reserve':'consent'});
        payload={...payload,ruleText:challenge.text,ruleChallenge:challenge.token};
      }
      const result = raw(payload);
      if (autoConfirm && payload.action === 'reserve' && result.ok && result.reservation.status === '동의 대기') {
        for (const member of payload.members.slice(1)) {
          const challenge=raw({action:'ruleChallenge',scope:'consent'});
          const consent = raw({ruleChallenge:challenge.token,action:'teamConsent',teamCode:result.reservation.teamCode,school:member.school,studentId:member.id,name:member.name,agreePrivacy:true,agreePenalty:true,ruleText:challenge.text});
          if (!consent.ok) return consent;
        }
        result.reservation.status='예약';result.reservation.approvedCount=payload.members.length;
      }
      return result;
    };
  }
  return c;
}
const a = context(), b = context();
const request = {action:'reserve',ruleText:'예약한 장소만 이용하겠습니다.',date:'2026-11-20',place:'코트 1',type:'개인',members:[{id:'30101',name:'테스트'}],agreePrivacy:true,agreePenalty:true};
assert.equal(a.route_({action:'login',password:'test-only-secret'}).ok,true);
assert.equal(a.route_({action:'login',password:'1234'}).ok,false);
assert.equal(a.route_({action:'__proto__'}).ok,false);
const first = a.route_(request);
assert.equal(first.ok,true,first.error);
assert.equal(uploads,0);
// A second server instance reads the same reservation.
const publicView = b.route_({action:'public'});
assert.equal(publicView.days.find(d=>d.date==='2026-11-20').occupancy['코트 1'].people,1);
assert.equal(a.route_(request).ok,false);
assert.equal(uploads,0,'reservations never upload face images');
for (let i=2;i<=4;i++) {
 const result = a.route_({...request,members:[{id:'3010'+i,name:'테스트'+i}]});
 assert.equal(result.ok,true,result.error);
}
assert.equal(a.route_({...request,members:[{id:'30105',name:'정원초과'}]}).ok,false);
assert.equal(uploads,0);
const holiday = a.route_({...request,date:'2026-12-25'});
assert.equal(holiday.ok,false); assert.match(holiday.error,/성탄절/);
assert.equal(a.route_({action:'saveSettings',password:'bad',restCapacity:10,notices:[]}).ok,false);
assert.equal(a.route_({action:'saveSettings',password:'test-only-secret',restCapacity:10,notices:[{size:'long',text:'공유 공지'}]}).ok,true);
assert.equal(b.route_({action:'public'}).notices[0].text,'공유 공지');
assert.equal(a.route_({action:'inspection',password:'test-only-secret',date:'2026-11-18',inspector:'교사',items:{equipment:'양호',cleanliness:'양호',safety:'없음',other:'없음'},memo:''}).ok,true);
assert.equal(b.route_({action:'admin',password:'test-only-secret',date:'2026-11-18',dates:[]}).day.inspection.inspector,'교사');
assert.equal(b.route_({action:'admin',password:'bad',date:'2026-11-20'}).ok,false);
assert.equal(b.route_({action:'lookup',studentId:'30101',name:'테스트',code:first.reservation.code}).reservations.length,1);
const before = clone(Array.from(documents));
rejectCommit = true;
assert.equal(a.route_({action:'saveSettings',password:'test-only-secret',restCapacity:0,notices:[]}).ok,false);
assert.deepEqual(Array.from(documents),before,'failed commit must leave all documents unchanged');
rejectCommit = false;
// Two independent deployments cannot overwrite a concurrent committed change.
a.beginStore_(); b.beginStore_();
a.patchRow_('설정',2,1,['11']); b.patchRow_('설정',2,1,['12']);
a.commitStore_(); assert.throws(()=>b.commitStore_(),/다른 요청/);
console.log('PASS shared reservations, notices, inspections, private admin, holiday, capacity, duplicate, atomic rollback and concurrent revision checks');

const high = a.route_({...request,place:'휴식',members:[{school:'고',id:'30101',name:'테스트'}]});
assert.equal(high.ok,true,high.error);
assert.equal(high.reservation.members[0].school,'고');
const highQuery = {action:'lookup',school:'고',studentId:'30101',name:'테스트',code:high.reservation.code};
assert.equal(b.route_(highQuery).reservations[0].members[0].school,'고');
assert.equal(b.route_({...highQuery,school:'중'}).ok,false);
assert.equal(a.route_({...request,place:'휴식',members:[{school:'고',id:'30101',name:'테스트'}]}).ok,false);
const mixed = a.route_({...request,place:'휴식',type:'단체',members:[{school:'중',id:'30201',name:'중학생'},{school:'고',id:'30201',name:'고등학생'}]});
assert.equal(mixed.ok,true,mixed.error);
const storedMixed=b.route_({action:'admin',password:'test-only-secret',date:request.date,dates:[]}).day.reservations.find(r=>r.key===mixed.reservation.key);
assert.equal(storedMixed.members[0].school,'중'); assert.equal(storedMixed.members[1].school,'고');
assert.equal(a.route_({...request,members:[{school:'대',id:'30301',name:'잘못된 학교급'}]}).ok,false);
const ban=a.route_({action:'addBan',password:'test-only-secret',school:'고',studentId:'30101',name:'테스트',kind:'기간',days:1,reason:'테스트'});
assert.equal(ban.ok,true,ban.error);
assert.equal(b.route_({action:'checkBan',studentId:'30101',school:'고',date:request.date}).banned,true);
assert.equal(b.route_({action:'checkBan',studentId:'30101',school:'중',date:request.date}).banned,false);
assert.equal(b.route_({action:'admin',password:'test-only-secret',date:request.date,dates:[]}).day.reservations.find(r=>r.key===first.reservation.key).status,'예약');
console.log('PASS middle/high identity separation, mixed groups, persisted school, school-specific lookup and bans');

props.delete('ADMIN_LOGIN_STATE');
assert.match(a.route_({action:'login',password:'bad'}).error,/\[1\/3\]/);
assert.match(b.route_({action:'login',password:'bad'}).error,/\[2\/3\]/);
assert.match(a.route_({action:'login',password:'bad'}).error,/\[3\/3\]/);
const locked = props.get('ADMIN_LOGIN_STATE');
assert.equal(b.route_({action:'login',password:'test-only-secret'}).ok,false);
assert.equal(b.route_({action:'admin',password:'test-only-secret',date:request.date,dates:[]}).ok,false);
assert.equal(b.route_({action:'saveSettings',password:'test-only-secret',restCapacity:0,notices:[]}).ok,false);
assert.equal(b.route_({action:'public'}).ok,true);
assert.equal(props.get('ADMIN_LOGIN_STATE'),locked,'blocked requests must not extend lock');
clockNow = '2026-11-19T08:09:59.999Z';
assert.equal(a.route_({action:'login',password:'test-only-secret'}).ok,false);
clockNow = '2026-11-19T08:10:00Z';
assert.equal(a.route_({action:'login',password:'test-only-secret'}).ok,true);
assert.equal(JSON.parse(props.get('ADMIN_LOGIN_STATE')).failures,0);
assert.equal(a.route_({action:'login',password:'bad'}).ok,false);
assert.equal(a.route_({action:'login',password:'test-only-secret'}).ok,true);
assert.match(b.route_({action:'login',password:'bad'}).error,/\[1\/3\]/);
console.log('PASS three failures lock every admin endpoint across clients, student access, no lock extension, exact expiry and success reset');

// Every overlapping pair is checked in both directions, including a single badminton student.
for (const [half, courts] of [['농구 왼쪽 반코트',['코트 1','코트 3']],['농구 오른쪽 반코트',['코트 2','코트 4']]]) {
  for (const court of courts) {
    const other = courts.includes('코트 1') ? '코트 2' : '코트 1';
    const checks = vm.runInContext(`(() => {
      let occ=occupancy_([{place:${JSON.stringify(court)},type:'개인',members:[{}]}]);
      const forward=placeError_(${JSON.stringify(half)},'개인',1,occ,30);
      occ=occupancy_([{place:${JSON.stringify(half)},type:'개인',members:[{}]}]);
      return [forward,placeError_(${JSON.stringify(court)},'개인',1,occ,30),placeError_(${JSON.stringify(other)},'개인',1,occ,30),placeError_('코트 5','단체',4,occ,30),placeError_('배구','단체',10,occ,30)];
    })()`,a);
    assert.match(checks[0],/겹쳐/); assert.match(checks[1],/겹쳐/); assert.equal(checks[2],''); assert.equal(checks[3],''); assert.match(checks[4],/먼저/);
  }
}
props.delete('ADMIN_LOGIN_STATE');
const login1=a.route_({action:'login',password:'bad'});
assert.equal(login1.failures,1); assert.equal(login1.code,'ADMIN_LOGIN'); assert.equal(login1.lockedUntil,0);
b.route_({action:'login',password:'bad'});
const login3=a.route_({action:'login',password:'bad'});
assert.equal(login3.failures,3); assert.equal(login3.lockedUntil-login3.serverNow,600000);
props.delete('ADMIN_LOGIN_STATE');
// Full request route rejects a conflicting half before uploading a photo, across server instances.
const uploadsBeforeHalf=uploads;
const blockedHalf=b.route_({...request,place:'농구 왼쪽 반코트',type:'단체',members:Array.from({length:4},(_,i)=>({school:'중',id:String(30990+i),name:'충돌검증'+i}))});
assert.equal(blockedHalf.ok,false); assert.match(blockedHalf.error,/겹쳐/); assert.equal(uploads,uploadsBeforeHalf);
assert.equal(b.route_({action:'public'}).courtLayouts,true);
console.log('PASS both basketball halves conflict with both badminton courts, opposite half/small gym stay available, volleyball exclusion, safe error metadata and full-route collision rejection');

// Basketball boundaries apply to both booking and member updates via the shared validator.
for (const half of ['농구 왼쪽 반코트','농구 오른쪽 반코트']) {
  for (const n of [3,4,8,9]) {
    const members=Array.from({length:n},(_,i)=>({school:'중',id:String(31000+i),name:'농구'+i}));
    a.basketTest={half,members};
    if(n===4||n===8) assert.equal(vm.runInContext("validateMembers_('단체',basketTest.members,basketTest.half).length",a),n);
    else assert.throws(()=>vm.runInContext("validateMembers_('단체',basketTest.members,basketTest.half)",a),/4~8명/);
  }
  assert.throws(()=>a.validateMembers_('개인',[{school:'중',id:'31000',name:'개인'}],half),/4~8명/);
}
const basketballTeam=Array.from({length:8},(_,i)=>({school:'중',id:String(32000+i),name:'농구팀'+i}));
const basketball=a.route_({...request,place:'농구 오른쪽 반코트',type:'단체',members:basketballTeam});
assert.equal(basketball.ok,true,basketball.error);
assert.equal(basketball.reservation.members.length,8);
const changes={action:'updateMembers',school:'중',studentId:'32000',name:'농구팀0',code:basketball.reservation.code,key:basketball.reservation.key};
assert.equal(a.route_({...changes,members:basketballTeam.slice(0,3)}).ok,false);
assert.equal(a.route_({...changes,members:basketballTeam.slice(0,4)}).ok,false,'changing a team requires cancellation and fresh consent');
assert.equal(b.route_({...request,place:'코트 2',members:[{id:'32111',name:'배드민턴'}]}).ok,false);
console.log('PASS basketball 3/4/8/9 boundaries, no individual booking, eight-person persisted booking and member edit minimum');

props.delete('ADMIN_LOGIN_STATE');
const adminAudit=(action,extra={})=>a.route_({action,password:'test-only-secret',...extra});
const dayAudit=()=>adminAudit('admin',{date:request.date,dates:[request.date]}).day;
const firstCred={school:'중',studentId:'30101',name:'테스트',code:first.reservation.code,key:first.reservation.key};
assert.equal(a.route_({action:'cancel',...firstCred,name:'다른이름'}).ok,false);
assert.equal(a.route_({action:'cancel',...firstCred}).ok,true);
assert.equal(b.route_({action:'lookup',...firstCred}).reservations.find(r=>r.key===first.reservation.key).status,'취소');
assert.equal(a.route_({action:'cancel',...firstCred}).ok,false);
const adminTarget=dayAudit().reservations.find(r=>r.status==='예약' && r.place==='코트 1');
assert.equal(adminAudit('adminCancel',{key:adminTarget.key,reason:''}).ok,false);
assert.equal(adminAudit('adminCancel',{key:adminTarget.key,reason:'운영 점검'}).ok,true);
assert.equal(dayAudit().reservations.find(r=>r.key===adminTarget.key).reason,'운영 점검');
const beforeBan=dayAudit().reservations.find(r=>r.key===mixed.reservation.key);
assert.equal(beforeBan.status,'예약');
const auditBan=adminAudit('addBan',{school:'중',studentId:'30201',name:'중학생',kind:'기간',days:1,reason:'점검용'});
assert.equal(auditBan.ok,true,auditBan.error);
assert.equal(dayAudit().reservations.find(r=>r.key===mixed.reservation.key).status,'이용 제한 취소');
assert.equal(adminAudit('liftBan',{banId:auditBan.banId}).ok,true);
assert.equal(a.route_({action:'checkBan',studentId:'30201',school:'중',date:request.date}).banned,false);
const close=adminAudit('setClosed',{date:request.date,closed:true,memo:'시설점검'});
assert.equal(close.ok,true,close.error);
assert.equal(dayAudit().reservations.filter(r=>r.status==='예약').length,0);
assert.equal(b.route_({...request,members:[{id:'33001',name:'휴관검증'}]}).ok,false);
assert.equal(adminAudit('setClosed',{date:request.date,closed:false}).ok,true);
assert.equal(dayAudit().reservations.filter(r=>r.status==='예약').length,0,'reopening must not restore canceled bookings');
let studentSerial=34000;
const groupAudit=n=>Array.from({length:n},()=>({school:'중',id:String(++studentSerial),name:'가상검증'}));
const small= a.route_({...request,place:'코트 5',type:'단체',members:groupAudit(4)});
assert.equal(small.ok,true,small.error);
const volley=a.route_({...request,place:'배구',type:'단체',members:groupAudit(10)});
assert.equal(volley.ok,true,volley.error);
assert.equal(a.route_({...request,place:'코트 1',members:groupAudit(1)}).ok,false);
assert.equal(a.route_({...request,place:'농구 왼쪽 반코트',type:'단체',members:groupAudit(4)}).ok,false);
assert.equal(a.route_({...request,place:'배구',type:'단체',members:groupAudit(10)}).ok,false);
assert.equal(a.route_({...request,place:'배구',type:'단체',members:groupAudit(21)}).ok,false);
assert.equal(adminAudit('saveSettings',{restCapacity:10,notices:[]}).ok,true);
for(const n of [4,4,2]) assert.equal(a.route_({...request,place:'휴식',type:'단체',members:groupAudit(n)}).ok,true);
assert.equal(a.route_({...request,place:'휴식',members:groupAudit(1)}).ok,false);
assert.equal(adminAudit('inspection',{date:'2026-11-18',inspector:'검증',items:{equipment:'불량',cleanliness:'양호',safety:'없음',other:'없음'},memo:''}).ok,false);
assert.equal(adminAudit('inspection',{date:'2026-11-18',inspector:'검증',items:{equipment:'불량',cleanliness:'양호',safety:'없음',other:'없음'},memo:'용구 확인 필요'}).ok,true);
assert.equal(adminAudit('inspection',{date:'2026-11-20',inspector:'검증',items:{equipment:'양호',cleanliness:'양호',safety:'없음',other:'없음'},memo:''}).ok,false);
const jsonBefore=JSON.stringify(Array.from(documents));
assert.equal(adminAudit('saveSettings',{restCapacity:-1,notices:[]}).ok,false);
assert.equal(JSON.stringify(Array.from(documents)),jsonBefore);
assert.equal(a.route_({action:'not-a-real-action'}).ok,false);
clockNow='2026-11-22T07:59:59Z';
assert.equal(a.route_({action:'public'}).days[0].date,'2026-11-16');
clockNow='2026-11-22T08:00:00Z';
assert.equal(a.route_({action:'public'}).days[0].date,'2026-11-23');
clockNow='2026-12-20T08:00:00Z';
const christmas=a.route_({action:'public'}).days.find(d=>d.date==='2026-12-25');
assert.equal(christmas.closed,true);assert.match(christmas.closedMemo,/성탄절/);
assert.equal(a.route_({...request,date:'2026-12-25',members:groupAudit(1)}).ok,false);
console.log('PASS extended audit: student/admin cancellation, cancellation history, ban cancellation/lift, closure/reopen, small gym independence, volleyball exclusivity, rest capacity, inspection validation, settings validation and Sunday 17:00 holiday boundaries');
// Public reads must still work when a reservation owns the mutation lock.
const busy=context(); let waits=0,releases=0;
busy.LockService.getScriptLock=()=>({waitLock(){waits++;throw new Error('잠금 시간초과');},releaseLock(){releases++;}});
const beforePublic=JSON.stringify(Array.from(documents));
assert.equal(busy.route_({action:'public'}).ok,true);
assert.equal(waits,0);assert.equal(releases,0);
assert.equal(JSON.stringify(Array.from(documents)),beforePublic,'public cannot persist data');
assert.equal(busy.routeRaw(request).ok,false);assert.equal(waits,1);assert.equal(releases,0,'never release a lock that was not acquired');
const authOnly=context();let fetches=0;
authOnly.UrlFetchApp.fetch=()=>{fetches++;throw new Error('Firestore temporarily offline');};
assert.equal(authOnly.route_({action:'login',password:'test-only-secret'}).ok,true);
assert.equal(fetches,0,'login requires only script properties and its lock');
console.log('PASS public reads bypass a held mutation lock without writes; reservations remain locked; login avoids Firestore; unacquired locks are not released');
// Explicit cross-client team workflow (no legacy auto-confirm helper).
documents.clear();props.delete('ADMIN_LOGIN_STATE');clockNow='2026-11-19T08:00:00Z';
const creator=context(false), memberClient=context(false);
const teamMembers=[{school:'중',id:'35101',name:'대표'},{school:'고',id:'35102',name:'팀원'},{school:'중',id:'35103',name:'팀원2'},{school:'중',id:'35104',name:'팀원3'}];
const teamReq={...request,date:'2026-11-20',place:'코트 1',type:'단체',members:teamMembers};
assert.equal(creator.route_({...teamReq,ruleText:''}).ok,false,'server enforces typed rule even if UI bypassed');
const pending=creator.route_(teamReq);assert.equal(pending.ok,true,pending.error);
assert.equal(pending.reservation.status,'동의 대기');assert.match(pending.reservation.teamCode,/^[A-F0-9]{12}$/);
assert.equal(memberClient.route_({action:'public'}).days.find(d=>d.date===teamReq.date).occupancy['코트 1'].people,0);
assert.equal(creator.route_({...teamReq,place:'코트 2'}).ok,false,'same members cannot create four pending court reservations');
const consent=(m,extra={})=>memberClient.route_({action:'teamConsent',teamCode:pending.reservation.teamCode,school:m.school,studentId:m.id,name:m.name,agreePrivacy:true,agreePenalty:true,ruleText:request.ruleText,...extra});
assert.equal(consent(teamMembers[1],{name:'사칭다른이름'}).ok,false);
assert.equal(consent(teamMembers[1],{school:'중'}).ok,false);
assert.equal(consent(teamMembers[1],{ruleText:'다른 규정'}).ok,false);
assert.equal(consent(teamMembers[1],{agreePrivacy:false}).ok,false);
let view=consent(teamMembers[1]);assert.equal(view.team.approvedCount,2);assert.equal(view.team.status,'동의 대기');
assert.equal(consent(teamMembers[1]).team.approvedCount,2,'duplicate consent is idempotent');
assert.equal(view.team.members,undefined,'team code lookup does not expose the other students');
assert.equal(consent(teamMembers[2]).team.status,'동의 대기');
assert.equal(consent(teamMembers[3]).team.status,'예약');
assert.equal(memberClient.route_({action:'public'}).days.find(d=>d.date===teamReq.date).occupancy['코트 1'].people,4);
assert.equal(consent(teamMembers[3]).team.approvedCount,4);
const repCred={studentId:'35101',school:'중',name:'대표',code:pending.reservation.code,key:pending.reservation.key};
assert.equal(creator.route_({action:'updateMembers',...repCred,members:teamMembers.slice(0,2)}).ok,false);
// Another individual may book while consent is pending; the final team must recheck capacity.
const two=[{school:'중',id:'35201',name:'경쟁대표'},{school:'중',id:'35202',name:'경쟁팀원'}];
const race=creator.route_({...teamReq,place:'코트 2',members:two});assert.equal(race.ok,true);
assert.equal(creator.route_({...request,place:'코트 2',members:[{id:'35203',name:'다른예약'}]}).ok,true);
const conflict=memberClient.route_({action:'teamConsent',teamCode:race.reservation.teamCode,studentId:'35202',name:'경쟁팀원',agreePrivacy:true,agreePenalty:true,ruleText:request.ruleText});
assert.equal(conflict.ok,false);assert.match(conflict.error,/확정할 수 없습니다/);
// Expiry is enforced server-side even without a browser timer.
creator.beginStore_();let rr=creator.readReservations_(false).find(r=>r.key===race.reservation.key);rr.team.expiresAt=1;creator.patchRow_('예약',rr.row,16,[JSON.stringify(rr.team)]);creator.commitStore_();
assert.match(memberClient.route_({action:'teamConsent',teamCode:race.reservation.teamCode,studentId:'35202',name:'경쟁팀원',agreePrivacy:true,agreePenalty:true,ruleText:request.ruleText}).error,/만료/);
// Canceling a pending team prevents all later confirmations.
const canceledTeam=creator.route_({...teamReq,place:'코트 3',members:two});assert.equal(canceledTeam.ok,true,canceledTeam.error);
assert.equal(creator.route_({action:'cancel',studentId:two[0].id,name:two[0].name,code:canceledTeam.reservation.code,key:canceledTeam.reservation.key}).ok,true);
assert.equal(memberClient.route_({action:'teamConsent',teamCode:canceledTeam.reservation.teamCode,studentId:two[1].id,name:two[1].name,agreePrivacy:true,agreePenalty:true,ruleText:request.ruleText}).ok,false);
console.log('PASS manual team creation, private code lookup, exact server rule, all-member consent, idempotence, overlap recheck, duplicate pending prevention, expiry, cancellation and immutable consent roster');
const atomicMembers=[{school:'중',id:'35301',name:'원자대표'},{school:'중',id:'35302',name:'원자팀원'}];
const atomicTeam=creator.route_({...teamReq,place:'코트 4',members:atomicMembers});assert.equal(atomicTeam.ok,true);
rejectCommit=true;
const atomicConsent={action:'teamConsent',teamCode:atomicTeam.reservation.teamCode,studentId:'35302',name:'원자팀원',agreePrivacy:true,agreePenalty:true,ruleText:request.ruleText};
assert.equal(memberClient.route_(atomicConsent).ok,false);
rejectCommit=false;
let atomicView=memberClient.route_({...atomicConsent,action:'teamStatus'});assert.equal(atomicView.team.status,'동의 대기');assert.equal(atomicView.team.approvedCount,1,'failed final commit cannot persist consent or booking separately');
assert.equal(memberClient.route_(atomicConsent).team.status,'예약');
console.log('PASS failed final team commit rolls back status and consent together; retry confirms atomically');
// Rule challenges are selected from the managed pool and cryptographically checked.
const raw=creator.routeRaw;
const managed=raw({action:'public'}).regulations;
assert.equal(managed.length,29);assert.equal(managed.filter(r=>r.typing).length,4);
const challenge=raw({action:'ruleChallenge',scope:'reserve'});assert.equal(challenge.ok,true);
assert.ok(managed.some(r=>r.typing&&r.text===challenge.text));
const challengeMember=[{school:'중',id:'35401',name:'문항검증'}];
const challenged={...request,place:'코트 5',members:challengeMember,ruleText:challenge.text,ruleChallenge:challenge.token};
assert.equal(raw({...challenged,ruleChallenge:''}).ok,false);
assert.equal(raw({...challenged,ruleText:challenge.text+' '}).ok,false,'spaces must match exactly');
assert.equal(raw({...challenged,ruleChallenge:challenge.token.slice(0,-1)+(challenge.token.endsWith('a')?'b':'a')}).ok,false);
const consentChallenge=raw({action:'ruleChallenge',scope:'consent'});
assert.equal(raw({...challenged,ruleText:consentChallenge.text,ruleChallenge:consentChallenge.token}).ok,false,'scope cannot be substituted');
assert.equal(raw(challenged).ok,true);
const beforeRules=clone(Array.from(documents));
assert.equal(raw({action:'saveSettings',password:'bad',restCapacity:30,notices:[],regulations:managed}).ok,false);
assert.deepEqual(Array.from(documents),beforeRules);
props.delete('ADMIN_LOGIN_STATE');
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:[],regulations:[]}).ok,false);
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:[],regulations:managed.map(r=>({...r,typing:false}))}).ok,false);
const customRules=[{id:'custom1',text:'관리자 수정 타이핑 문구입니다.',typing:true},{id:'guide1',text:'안내 규정입니다.',typing:false}];
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:[],regulations:customRules}).ok,true);
assert.deepEqual(JSON.parse(JSON.stringify(memberClient.route_({action:'public'}).regulations)),customRules);
const editedChallenge=raw({action:'ruleChallenge',scope:'reserve'});assert.equal(editedChallenge.text,customRules[0].text);
assert.equal(raw({...challenged,members:[{id:'35402',name:'옛문구'}]}).ok,false,'edited/deleted rules invalidate outstanding old challenges');
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:[]}).ok,true);
assert.deepEqual(JSON.parse(JSON.stringify(raw({action:'public'}).regulations)),customRules,'older settings writes preserve managed rules');
const expiredParts=editedChallenge.token.split('.');expiredParts[2]='1';
assert.equal(raw({...challenged,ruleText:editedChallenge.text,ruleChallenge:expiredParts.join('.')}).ok,false);
const teacherNoticeFixture=[{size:'short',text:'삭제 테스트'},{size:'long',text:'유지 테스트'}];
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:teacherNoticeFixture,regulations:customRules}).ok,true);
assert.equal(memberClient.route_({action:'public'}).notices.length,2);
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:[teacherNoticeFixture[1]],regulations:customRules}).ok,true);
assert.deepEqual(JSON.parse(JSON.stringify(memberClient.route_({action:'public'}).notices)),[teacherNoticeFixture[1]]);
assert.equal(raw({action:'saveSettings',password:'test-only-secret',restCapacity:30,notices:[],regulations:customRules}).ok,true);
assert.equal(memberClient.route_({action:'public'}).notices.length,0);
console.log('PASS teacher notice deletion persists to other clients only through saveSettings, including empty list');
console.log('PASS 4 exact supplied typing rules +25 guides, authenticated CRUD, minimum one challenge, shared persistence, signed/scope/expiry checks, exact whitespace and changed-rule invalidation');

// Announcement history, server-side notice acknowledgement, same live storage.
props.delete('ADMIN_LOGIN_STATE');
props.set('ADMIN_PASSWORD1','test-only-secret');props.set('ADMIN_PASSWORD2','test-operator-secret');
const annPw={password:'test-operator-secret'};
assert.equal(raw({action:'login',password:'test-only-secret'}).role,'teacher');
assert.equal(raw({action:'login',...annPw}).role,'operator');
assert.equal(raw({action:'announcementAdmin',...annPw}).ok,true);
assert.match(raw({action:'announcementAdmin',password:'test-only-secret'}).error,/권한/);
for(const action of ['admin','adminCancel','inspection','saveSettings','addBan','liftBan','setClosed'])assert.match(raw({action,...annPw}).error,/권한/,action);
for(const action of ['publishAnnouncement','setMaintenance','setPopup'])assert.match(raw({action,password:'test-only-secret'}).error,/권한/,action);
const originalRules=raw({action:'public'}).regulations;
const ann=raw({action:'publishAnnouncement',...annPw,title:'승인 전 안내',text:'실제 웹앱 사용',popup:false,pause:true,image:'data:image/jpeg;base64,YQ=='});
assert.equal(ann.ok,true,ann.error);assert.equal(ann.reservationPaused,true);assert.equal(ann.announcements[0].popup,false);
for(const [popup,pause] of [[true,true],[false,false]])assert.match(raw({action:'publishAnnouncement',...annPw,title:'잘못된 옵션',text:'내용',popup,pause}).error,/하나만/);
assert.equal(ann.announcements[0].title,'승인 전 안내');assert.equal(ann.announcements[0].image,undefined);
assert.equal(raw({action:'announcementImage',id:ann.announcements[0].id}).image,'data:image/jpeg;base64,YQ==');
assert.match(raw({action:'reserve'}).error,/사용해보기/);
assert.match(raw({action:'teamConsent'}).error,/사용해보기/);
assert.equal(ann.pauseNoticeId,ann.announcements[0].id);
assert.ok(ann.pauseVersion);
assert.equal(raw({action:'reserve',previewAccepted:true}).code,'PREVIEW_REQUIRED');
assert.match(raw({action:'reserve',previewAccepted:true,previewVersion:ann.pauseVersion}).error,/규정/);
const ordinary=raw({action:'publishAnnouncement',...annPw,title:'일반 배포 소식',text:'일반 공지',popup:true,pause:false});
assert.equal(ordinary.pauseNoticeId,ann.pauseNoticeId);assert.equal(ordinary.pauseVersion,ann.pauseVersion);
assert.equal(raw({action:'deleteAnnouncement',...annPw,id:ordinary.announcements[0].id}).ok,true);
assert.equal(raw({action:'setPopup',...annPw,id:ann.announcements[0].id,popup:false}).announcements[0].popup,false);
assert.equal(raw({action:'setMaintenance',...annPw,paused:false}).reservationPaused,false);
assert.equal(raw({action:'public'}).announcements.length,1);
assert.deepEqual(raw({action:'public'}).regulations,originalRules);
assert.equal(raw({action:'publishAnnouncement',password:'wrong',title:'X',text:'Y'}).ok,false);
console.log('PASS announcement history, image, authentication, acknowledgment guard, existing settings');

props.delete('ADMIN_LOGIN_STATE');
assert.equal(raw({action:'admin',password:'test-only-secret',date:'2026-11-20',dates:[]}).ok,true);
console.log('PASS independent teacher and operator authentication and server authorization');

// Deletion is operator-only, clears image and retains the independent gate and other records.
props.delete('ADMIN_LOGIN_STATE');
const secondNews=raw({action:'publishAnnouncement',...annPw,title:'남길 공지',text:'내용',popup:false,pause:true});
assert.equal(secondNews.ok,true);
assert.match(raw({action:'deleteAnnouncement',password:'test-only-secret',id:ann.announcements[0].id}).error,/권한/);
assert.equal(raw({action:'deleteAnnouncement',...annPw,id:'missing'}).ok,false);
const deletedNews=raw({action:'deleteAnnouncement',...annPw,id:ann.announcements[0].id});
assert.equal(deletedNews.ok,true);assert.equal(deletedNews.reservationPaused,true);
assert.deepEqual(Array.from(deletedNews.announcements,n=>n.title),['남길 공지']);
assert.equal(raw({action:'announcementImage',id:ann.announcements[0].id}).ok,false);
assert.deepEqual(raw({action:'public'}).regulations,originalRules);
console.log('PASS operator-only announcement deletion preserves other records and gate');

// Explicitly select the required notice; reactivation invalidates old acknowledgments.
const selected=raw({action:'setMaintenance',...annPw,paused:true,noticeId:secondNews.announcements[0].id});
assert.equal(selected.pauseNoticeId,secondNews.announcements[0].id);
assert.notEqual(selected.pauseVersion,secondNews.pauseVersion);
assert.equal(raw({action:'reserve',previewAccepted:true,previewVersion:secondNews.pauseVersion}).code,'PREVIEW_REQUIRED');
assert.match(raw({action:'reserve',previewAccepted:true,previewVersion:selected.pauseVersion}).error,/규정/);
assert.equal(raw({action:'setMaintenance',...annPw,paused:true,noticeId:'missing'}).ok,false);
const fallback=raw({action:'deleteAnnouncement',...annPw,id:selected.pauseNoticeId});
assert.equal(fallback.reservationPaused,true);assert.equal(fallback.pauseNoticeId,selected.pauseNoticeId);
assert.equal(fallback.announcements.length,0);
assert.match(raw({action:'setMaintenance',...annPw,paused:false,expectedVersion:'old'}).error,/변경/);
assert.equal(raw({action:'setMaintenance',...annPw,paused:false,expectedVersion:fallback.pauseVersion}).pauseVersion,'');
console.log('PASS required notice identity, independent ordinary notices, reactivation and deleted-notice fallback');

// Editing preserves identity, original date and existing images; active changes require re-acknowledgment.
const publishedEdit=raw({action:'publishAnnouncement',...annPw,title:'수정 대상',text:'원래 내용',popup:false,pause:true,image:'data:image/jpeg;base64,YQ=='});
const en=publishedEdit.announcements[0], ep={action:'editAnnouncement',...annPw,id:en.id,expectedRevision:en.revision,expectedPauseVersion:publishedEdit.pauseVersion,title:'수정한 제목',text:'수정한 본문',popup:false,pause:true,imageAction:'keep'};
assert.match(raw({...ep,password:'test-only-secret'}).error,/권한/);
const changed=raw(ep);assert.equal(changed.ok,true,changed.error);assert.equal(changed.announcements.length,1);assert.equal(changed.announcements[0].id,en.id);assert.equal(changed.announcements[0].createdAt,en.createdAt);assert.equal(changed.announcements[0].title,'수정한 제목');assert.notEqual(changed.announcements[0].revision,en.revision);assert.ok(changed.announcements[0].editedAt);assert.notEqual(changed.pauseVersion,publishedEdit.pauseVersion);
assert.equal(raw({action:'announcementImage',id:en.id}).image,'data:image/jpeg;base64,YQ==');
assert.match(raw(ep).error,/변경/);
assert.equal(raw({action:'reserve',previewAccepted:true,previewVersion:publishedEdit.pauseVersion}).code,'PREVIEW_REQUIRED');
const replace=raw({...ep,expectedRevision:changed.announcements[0].revision,expectedPauseVersion:changed.pauseVersion,imageAction:'replace',image:'data:image/jpeg;base64,Yg=='});assert.equal(replace.ok,true,replace.error);assert.equal(raw({action:'announcementImage',id:en.id}).image,'data:image/jpeg;base64,Yg==');
const releasedEdit=raw({...ep,expectedRevision:replace.announcements[0].revision,expectedPauseVersion:replace.pauseVersion,popup:true,pause:false,imageAction:'remove'});assert.equal(releasedEdit.ok,true,releasedEdit.error);assert.equal(releasedEdit.reservationPaused,false);assert.equal(releasedEdit.announcements[0].popup,true);assert.equal(releasedEdit.announcements[0].hasImage,false);
const off=raw({action:'setPopup',...annPw,id:en.id,popup:false});
const keptOff=raw({...ep,expectedRevision:off.announcements[0].revision,expectedPauseVersion:'',popup:true,pause:false,imageAction:'keep'});assert.equal(keptOff.ok,true,keptOff.error);assert.equal(keptOff.announcements[0].popup,false);
assert.deepEqual(raw({action:'public'}).regulations,originalRules);
console.log('PASS editing announcement identity, original date, image keep/replace/remove, permissions, revision and required-mode transition');

// Actual route entry: feature enabled rejects missing/forged/wrong identities,
// while teacher/operator authentication and public reads remain independent.
props.set('STUDENT_AUTH_ENABLED','true');
props.delete('STUDENT_ID_COLLECTION_ALLOWED');
assert.equal(raw({action:'studentSignup',school:'중',studentId:'30101',name:'가상학생',password:'virtual-password-2026',card:'data:image/png;base64,AA=='}).code,'STUDENT_ID_DISABLED');
assert.equal(raw({action:'reserve',members:[{school:'중',id:'30101',name:'가상학생'}]}).code,'STUDENT_LOGIN_REQUIRED');
assert.equal(raw({action:'public'}).ok,true);
props.delete('STUDENT_AUTH_ENABLED');
console.log('PASS actual route signup collection gate and reservation login gate; public read remains accessible');
props.set('STUDENT_AUTH_ENABLED','true');
const guarded=context(false);
const originalIdentity=guarded.studentIdentityRequest_, originalRead=guarded.studentProfileRead_;
guarded.studentIdentityRequest_=(method,p)=>{
 if(method!=='lookup'||p.idToken!=='virtual-signed-token')throw new Error('invalid-token');
 return {users:[{localId:'virtual-uid',email:'middle.30101@students.invalid'}]};
};
guarded.studentProfileRead_=()=>({uid:'virtual-uid',email:'middle.30101@students.invalid',school:'중',id:'30101',name:'테스트',state:'nameMatched'});
const verifiedRequest={...request,members:[{school:'중',id:'30101',name:'테스트'}],studentToken:'virtual-signed-token'};
const validGuard=guarded.route_({action:'studentMe',studentToken:'virtual-signed-token'});assert.equal(validGuard.ok,true,validGuard.error);
assert.equal(guarded.route_({...verifiedRequest,studentToken:'forged'}).ok,false);
assert.equal(guarded.route_({...verifiedRequest,members:[{school:'中',id:'30101',name:'테스트'}]}).code,'STUDENT_ACCOUNT_MISMATCH');
assert.equal(guarded.route_({...verifiedRequest,members:[{school:'중',id:'30102',name:'테스트'}]}).code,'STUDENT_ACCOUNT_MISMATCH');
// A validated identity progresses into the unchanged reservation validators.
const passGuard=guarded.route_({...verifiedRequest,date:'not-a-date'});assert.equal(passGuard.ok,false);assert(!['STUDENT_LOGIN_REQUIRED','STUDENT_ACCOUNT_MISMATCH','STUDENT_AUTH_FAILED'].includes(passGuard.code));
props.delete('STUDENT_AUTH_ENABLED');
console.log('PASS actual route validates provider identity/profile and rejects token/representative spoofing before legacy booking validation');
