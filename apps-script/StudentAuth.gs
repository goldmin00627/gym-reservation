/** Student accounts. No face recognition. Student ID images use the existing photo folder only when collection is enabled. */
function studentAuthError_(code, message) { const e = new Error(message); e.code = code; throw e; }
function studentAuthConfig_() {
  const p = PropertiesService.getScriptProperties();
  return {enabled:p.getProperty('STUDENT_AUTH_ENABLED')==='true', registrationEnabled:p.getProperty('STUDENT_AUTH_ENABLED')==='true' && p.getProperty('STUDENT_ID_COLLECTION_ALLOWED')==='true'};
}
function studentName_(value) { return String(value||'').normalize('NFC').trim().replace(/\s+/g,' '); }
function studentCardName_(text) {
  const lines=String(text||'').normalize('NFC').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const found=[];
  lines.forEach((line,i)=>{
    const match=line.match(/^(?:성\s*명|이\s*름|Name)\s*[:：]?\s*(.*)$/i);
    if(match) found.push(studentName_(match[1] || lines[i+1]));
  });
  if(found.length!==1 || !found[0]) studentAuthError_('CARD_UNREADABLE','학생증의 이름을 읽지 못했습니다. 이름이 선명하게 보이는 사진을 다시 제출하세요.');
  return found[0];
}
function studentCredentials_(p) {
  if(!['중','고'].includes(p.school) || !/^\d{5}$/.test(String(p.studentId||''))) studentAuthError_('STUDENT_INPUT','학교급과 학번 5자리를 확인하세요.');
  if(typeof p.password!=='string' || p.password.length<12 || p.password.length>128) studentAuthError_('STUDENT_INPUT','비밀번호는 12~128자로 입력하세요.');
  return {school:p.school,id:p.studentId,email:(p.school==='중'?'middle':'high')+'.'+p.studentId+'@students.invalid'};
}
function studentAccountService_(d) {
  const on=()=>{if(!d.config().enabled)studentAuthError_('STUDENT_AUTH_DISABLED','학생 계정 기능을 준비 중입니다.');};
  const requireAccount=token=>{
    on(); if(typeof token!=='string'||!token)studentAuthError_('STUDENT_LOGIN_REQUIRED','학생 계정으로 로그인하세요.');
    const user=d.identity('lookup',{idToken:token}).users?.[0];
    if(!user||user.disabled)studentAuthError_('STUDENT_LOGIN_REQUIRED','다시 로그인하세요.');
    const profile=d.read(user.localId);
    if(!profile||profile.state!=='nameMatched'||profile.uid!==user.localId||profile.email!==user.email)studentAuthError_('STUDENT_NOT_REGISTERED','학생증 이름 확인을 마친 계정이 아닙니다.');
    return profile;
  };
  const session=(r,profile)=>({ok:true,idToken:r.idToken,expiresIn:Number(r.expiresIn)||3600,student:{school:profile.school,id:profile.id,name:profile.name}});
  return {
    signup(p){
      on();
      // Gate BEFORE reading the image or calling OCR/Auth/storage. No client override.
      if(!d.config().registrationEnabled)studentAuthError_('STUDENT_ID_DISABLED','학교 승인과 보관·삭제 기준 확정 전에는 학생증 제출을 받지 않습니다.');
      const c=studentCredentials_(p),name=studentName_(p.name);
      if(!name||name.length>50)studentAuthError_('STUDENT_INPUT','이름을 확인하세요.');
      if(p.consent!==true)studentAuthError_('STUDENT_INPUT','학생증 이름 확인 안내에 동의하세요.');
      if(typeof p.card!=='string'||p.card.length>2800000||!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(p.card))studentAuthError_('CARD_INVALID','2MB 이하 JPG 또는 PNG 학생증을 제출하세요.');
      const cardName=studentCardName_(d.ocr(p.card));
      // Intentionally compare ONLY the name, never the student number or school.
      if(cardName!==name)studentAuthError_('STUDENT_NAME_MISMATCH','입력한 이름과 학생증 이름이 다릅니다. 이름을 수정하거나 학생증을 다시 제출하세요.');
      if(d.find(c))studentAuthError_('NUMBER_USED','이미 사용 중인 학번입니다.');
      c.email=d.address();
      const r=d.identity('signUp',{email:c.email,password:p.password,returnSecureToken:true});
      const profile={uid:r.localId,email:c.email,school:c.school,id:c.id,name,state:'nameMatched',verifiedAt:new Date().toISOString()};
      let cardFile=null;
      try {cardFile=d.saveCard(p.card,r.localId);profile.cardFileId=cardFile.id;d.write(r.localId,profile);} catch(e) {
        if(cardFile){try{d.deleteCard(cardFile.id);}catch(ignored){}}
        try{d.identity('delete',{idToken:r.idToken});}catch(ignored){}
        studentAuthError_('STUDENT_SAVE_FAILED','가입 정보를 저장하지 못했습니다. 로그인은 완료되지 않았습니다. 다시 시도하거나 운영자에게 문의하세요.');
      }
      return session(r,profile);
    },
    login(p){on();const c=studentCredentials_(p);const name=studentName_(p.name);if(!name)studentAuthError_('STUDENT_INPUT','이름을 입력하세요.');const account=d.find(c);
      if(!account)studentAuthError_('STUDENT_AUTH_FAILED','학교급·이름·학번·비밀번호를 확인하세요.');
      const r=d.identity('signInWithPassword',{email:account.email,password:p.password,returnSecureToken:true});const profile=requireAccount(r.idToken);if(profile.school!==c.school||profile.id!==c.id||profile.name!==name)studentAuthError_('STUDENT_ACCOUNT_MISMATCH','가입한 이름·학번·비밀번호를 확인하세요.');return session(r,profile);},
    recheck(p){
      const a=requireAccount(p.studentToken);
      if(typeof p.password!=='string'||!p.password||p.password.length>128)studentAuthError_('BAD_PASSWORD','비밀번호를 입력하세요.');
      const r=d.identity('signInWithPassword',{email:a.email,password:p.password,returnSecureToken:true});
      if(r.localId!==a.uid)studentAuthError_('BAD_PASSWORD','다시 로그인하세요.');
      return {ok:true,ticket:d.issue(a)};
    },
    change(p){
      const a=requireAccount(p.studentToken);
      if(!d.consume(a,p.ticket))studentAuthError_('EDIT_EXPIRED','비밀번호를 다시 확인하세요.');
      const id=p.newId;
      if(typeof id!=='string'||!/^\d{5}$/.test(id)||id===a.id)studentAuthError_('BAD_NUMBER','다른 학번 5자리를 입력하세요.');
      if(d.find({school:a.school,id}))studentAuthError_('NUMBER_USED','이미 사용 중인 학번입니다.');
      d.change(a,id);
      return {ok:true,student:{school:a.school,name:a.name,id}};
    },
    me(p){const a=requireAccount(p.studentToken);return {ok:true,student:{school:a.school,id:a.id,name:a.name}};},
    guard(p,member){const a=requireAccount(p.studentToken);if(!member||a.school!==member.school||a.id!==member.id||a.name!==studentName_(member.name))studentAuthError_('STUDENT_ACCOUNT_MISMATCH','로그인한 학생의 학교급·학번·이름으로 진행하세요.');return a;}
  };
}
function studentIdentityRequest_(method,body) {
  const key=PropertiesService.getScriptProperties().getProperty('STUDENT_FIREBASE_API_KEY');
  if(!key)studentAuthError_('STUDENT_AUTH_CONFIG','학생 로그인 연결이 준비되지 않았습니다.');
  const r=UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+method+'?key='+encodeURIComponent(key),{method:'post',contentType:'application/json',payload:JSON.stringify(body),muteHttpExceptions:true});
  const data=JSON.parse(r.getContentText()||'{}');
  if(r.getResponseCode()!==200)studentAuthError_('STUDENT_AUTH_FAILED',method==='signUp'?'가입할 수 없습니다. 이미 가입한 계정이면 로그인하세요.':'학교급·학번·비밀번호를 확인하고 다시 로그인하세요.');
  return data;
}
function studentOcr_(card) {
  const r=UrlFetchApp.fetch('https://vision.googleapis.com/v1/images:annotate',{method:'post',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},contentType:'application/json',payload:JSON.stringify({requests:[{image:{content:card.split(',')[1]},features:[{type:'TEXT_DETECTION'}],imageContext:{languageHints:['ko']}}]}),muteHttpExceptions:true});
  if(r.getResponseCode()!==200)studentAuthError_('CARD_UNREADABLE','학생증 이름을 읽지 못했습니다. 다시 시도하세요.');
  const item=JSON.parse(r.getContentText()||'{}').responses?.[0];
  if(!item||item.error)studentAuthError_('CARD_UNREADABLE','학생증 이름을 읽지 못했습니다. 다시 시도하세요.');
  return item.fullTextAnnotation?.text||item.textAnnotations?.[0]?.description||'';
}
function studentProfileRead_(uid) {
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(String(uid)))studentAuthError_('STUDENT_AUTH_FAILED','다시 로그인하세요.');
  const doc=firestoreRequest_('get','/documents/studentAccounts/'+uid,undefined,true);
  if(!doc)return null;const result={};Object.keys(doc.fields||{}).forEach(k=>result[k]=doc.fields[k].stringValue);return result;
}
function studentProfileWrite_(uid,profile) {
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(String(uid)))studentAuthError_('STUDENT_AUTH_FAILED','가입 응답을 확인할 수 없습니다.');
  const fields={};Object.keys(profile).forEach(k=>fields[k]={stringValue:String(profile[k])});
  firestoreRequest_('patch','/documents/studentAccounts/'+uid+'?currentDocument.exists=false',{fields});
}
function studentSaveCard_(dataUrl,uid) {
  if(!studentAuthConfig_().registrationEnabled)studentAuthError_('STUDENT_ID_DISABLED','학생증 저장이 비활성 상태입니다.');
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(String(uid)))studentAuthError_('STUDENT_INPUT','가입 정보를 확인할 수 없습니다.');
  const match=String(dataUrl||'').match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!match)studentAuthError_('CARD_INVALID','학생증 이미지 형식을 확인하세요.');
  const bytes=Utilities.base64Decode(match[2]);
  const prefix=bytes.slice(0,8).map(b=>b&255);
  const valid=match[1]==='jpeg'?prefix[0]===255&&prefix[1]===216:[137,80,78,71,13,10,26,10].every((n,i)=>prefix[i]===n);
  if(!valid||bytes.length>2*1024*1024)studentAuthError_('CARD_INVALID','2MB 이하 JPG 또는 PNG 학생증을 제출하세요.');
  const name='student-id_'+uid+'_'+Utilities.formatDate(new Date(),CONFIG.TIMEZONE,'yyyyMMdd_HHmmss')+(match[1]==='jpeg'?'.jpg':'.png');
  const file=photoFolder_().createFile(Utilities.newBlob(bytes,'image/'+match[1],name));
  return {id:file.getId()};
}
function studentDeleteCard_(id){DriveApp.getFileById(id).setTrashed(true);}
// All writes pass through the existing script lock. Firebase UID and email stay stable.
function findStudentNumber_(c){
  const filters=['school','id'].map(k=>({fieldFilter:{field:{fieldPath:k},op:'EQUAL',value:{stringValue:c[k]}}}));
  const rows=firestoreRequest_('post','/documents:runQuery',{structuredQuery:{
    from:[{collectionId:'studentAccounts'}],where:{compositeFilter:{op:'AND',filters}},limit:2
  }}).filter(r=>r.document);
  if(rows.length>1)throw Error('학번이 중복되어 담당자 확인이 필요합니다.');
  return rows.length?{email:rows[0].document.fields.email.stringValue}:null;
}
function changeStudentNumber_(a,id){
  const date=today_(),matches=(school,n)=>schoolOf_(school)===a.school&&[a.id,id].includes(n);
  if(readBans_().some(b=>matches(b.school,b.studentId)&&b.status==='적용'&&(b.kind==='무기한'||b.end>=date)))
    throw Error('이용 제한이 연결된 학번입니다. 담당자에게 문의하세요.');
  if(readReservations_(false).some(r=>r.date>=date&&(r.status==='예약'||(r.team&&Number(r.team.expiresAt)>Date.now()))&&r.members.some(m=>matches(m.school,m.id))))
    throw Error('오늘 이후 예약이나 진행 중인 팀이 있습니다. 이용이 끝난 뒤 변경하세요.');
  firestoreRequest_('patch','/documents/studentAccounts/'+a.uid+'?updateMask.fieldPaths=id&currentDocument.exists=true',{fields:{id:{stringValue:id}}});
}
function studentRecheck_(p){return studentService_().recheck(p);}
function studentChangeNumber_(p){return studentService_().change(p);}
function studentService_(){return studentAccountService_({
  find:findStudentNumber_,change:changeStudentNumber_,address:()=>Utilities.getUuid()+'@students.invalid',
  issue(a){
    const key=Utilities.getUuid();
    CacheService.getScriptCache().put('edit:'+a.uid,JSON.stringify([key,a.id,Date.now()+300000]),300);
    return key;
  },
  consume(a,t){
    const cache=CacheService.getScriptCache(),key='edit:'+a.uid;
    const [ticket,id,end]=JSON.parse(cache.get(key)||'[]');
    if(!ticket||ticket!==t||id!==a.id||!(end>Date.now()))return false;
    cache.remove(key);return true;
  },
  config:studentAuthConfig_,identity:studentIdentityRequest_,ocr:studentOcr_,read:studentProfileRead_,write:studentProfileWrite_,saveCard:studentSaveCard_,deleteCard:studentDeleteCard_});}
function studentSignup_(p){return studentService_().signup(p);}
function studentLogin_(p){return studentService_().login(p);}
function studentMe_(p){return studentService_().me(p);}
function guardStudent_(p,member){
  // Feature-off keeps the existing reservation flow intact. Enabling accounts
  // always requires a server-validated registered identity; no client opt-out.
  if(studentAuthConfig_().enabled)studentService_().guard(p,member);
}
