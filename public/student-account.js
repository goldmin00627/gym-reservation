/* Embedded into index.html by tools/embed-student-auth.py for GAS compatibility. */
let editTicket=null;
let studentAccountMode='login';
let studentSession = null, studentAuthSettings = {enabled:false,registrationEnabled:false};
function studentRequestPayload(payload) {
  if(studentAuthSettings.enabled && ['reserve','teamConsent','teamStatus','lookup','cancel','updateMembers'].includes(payload.action)) {
    if(!studentSession || studentSession.expiresAt <= Date.now()) {studentSession=null;paintStudentAccount();throw Error('학생 계정으로 다시 로그인하세요.');}
    return {...payload,studentToken:studentSession.idToken};
  }
  return payload;
}
function paintStudentAccount() {
  const panel=document.getElementById('studentAccountPanel');
  const signed=!!studentSession;
  panel.querySelector('[data-account-form=login]').hidden=studentAccountMode!=='login';
  panel.querySelector('[data-account-form=signup]').hidden=studentAccountMode!=='signup';
  document.getElementById('studentAccountTitle').textContent=signed?'나의 페이지':studentAccountMode==='signup'?'회원가입':'로그인';
  panel.querySelector('[data-account-close]').disabled=[...panel.querySelectorAll('form')].some(f=>f.dataset.busy==='true');
  panel.querySelector('[data-account-forms]').hidden=signed;
  panel.querySelector('[data-account-logout]').hidden=!signed;
  panel.querySelector('[data-profile]').hidden=!signed;
  panel.querySelector('[data-verify]').hidden=!!editTicket;
  panel.querySelector('[data-edit]').hidden=!editTicket;
  document.getElementById('studentAccountButton').setAttribute('aria-label',signed?'나의 페이지':'학생 로그인');
  for(const [key,value] of Object.entries({name:studentSession?.student.name,school:signed?(studentSession.student.school==='중'?'중학교':'고등학교'):'',number:studentSession?.student.id}))
    panel.querySelector('[data-my-'+key+']').textContent=value||'';
  panel.querySelector('[data-account-status]').textContent=signed ? '학번이 바뀌었다면 비밀번호 확인 후 수정하세요.' : studentAuthSettings.enabled?'학생 계정으로 체육관 예약을 이용하세요.':'학생 계정 기능 준비 중';
  panel.querySelector('[name=card]').disabled=!studentAuthSettings.registrationEnabled;
  panel.querySelector('[data-account-signup-submit]').disabled=!studentAuthSettings.registrationEnabled;
  panel.querySelector('[data-account-login-submit]').disabled=!studentAuthSettings.enabled;
}
function acceptStudentSession(result) {
  if(!result.idToken||!result.student)throw Error('로그인 응답을 확인할 수 없습니다.');
  studentSession={idToken:result.idToken,expiresAt:Date.now()+Number(result.expiresIn)*1000,student:result.student};
  // Session tokens live only in memory; never persist credentials or student IDs.
  state.members[0]={...state.members[0],...result.student};renderMembers();paintStudentAccount();
}
async function studentFileData(file) {
  if(!studentAuthSettings.registrationEnabled)throw Error('학생증 제출이 비활성 상태입니다.');
  if(!file||!['image/jpeg','image/png'].includes(file.type)||file.size>2*1024*1024)throw Error('2MB 이하 JPG 또는 PNG 학생증을 선택하세요.');
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('파일을 읽지 못했습니다.'));r.readAsDataURL(file);});
}
function showStudentAccount(mode='login') {
  editTicket=null;
  if(studentSession?.expiresAt<=Date.now())studentSession=null;
  studentAccountMode=mode;
  const panel=document.getElementById('studentAccountPanel');
  panel.querySelector('[data-account-message]').textContent='';paintStudentAccount();
  if(!panel.open){if(typeof panel.showModal==='function')panel.showModal();else panel.setAttribute('open','');}
  const field=panel.querySelector('[data-account-form='+mode+'] [name=name]');
  if(!studentSession)field?.focus();
}
function closeStudentAccount() {
  const panel=document.getElementById('studentAccountPanel');
  if([...panel.querySelectorAll('form')].some(f=>f.dataset.busy==='true'))return;
  editTicket=null;panel.querySelector('[data-edit]').reset();
  panel.querySelectorAll('[name=password],[name=card]').forEach(input=>{input.value='';});
  if(typeof panel.close==='function')panel.close();else panel.removeAttribute('open');
  document.getElementById('studentAccountButton').focus();
}
function initStudentAccount() {
  const panel=document.getElementById('studentAccountPanel');
  const message=panel.querySelector('[data-account-message]');
  document.getElementById('studentAccountButton').onclick=()=>showStudentAccount();
  panel.querySelector('[data-account-close]').onclick=closeStudentAccount;
  panel.querySelector('[data-account-go-signup]').onclick=()=>showStudentAccount('signup');
  panel.querySelector('[data-account-go-login]').onclick=()=>showStudentAccount('login');
  panel.addEventListener('cancel',e=>{e.preventDefault();closeStudentAccount();});
  panel.querySelector('[data-account-logout]').onclick=()=>{editTicket=null;studentSession=null;panel.querySelectorAll('form').forEach(f=>f.reset());state.members[0]=blankMember();renderMembers();studentAccountMode='login';message.textContent='로그아웃했습니다.';paintStudentAccount();};
  panel.querySelectorAll('[data-profile] form').forEach(form=>form.onsubmit=async e=>{
    e.preventDefault();
    if(!studentSession||form.dataset.busy==='true')return;
    const verify=form.hasAttribute('data-verify'),submit=form.querySelector('button');
    const logout=panel.querySelector('[data-account-logout]');
    const current=studentSession;
    submit.disabled=logout.disabled=true;form.dataset.busy='true';paintStudentAccount();
    message.textContent=verify?'비밀번호 확인 중…':'학번 저장 중…';
    try{
      const payload=verify?{action:'studentRecheck',password:form.elements.password.value}
        :{action:'studentChangeNumber',ticket:editTicket,newId:form.elements.newId.value};
      const r=await api({...payload,studentToken:current.idToken});
      if(current!==studentSession)return;
      if(verify){
        editTicket=r.ticket;message.textContent='5분 이내에 새 학번을 저장하세요.';
      }else{
        editTicket=null;current.student=r.student;
        state.members[0]={...r.student,ban:''};banCache.clear();renderMembers();checkBan(0);
        el.lookupResult.replaceChildren();form.reset();
        message.textContent='학번을 변경했습니다. 다음부터 새 학번으로 로그인하세요.';
      }
    }catch(err){editTicket=null;message.textContent=err.message;}
    finally{
      if(verify)form.reset();
      submit.disabled=logout.disabled=false;form.dataset.busy='false';paintStudentAccount();
      if(editTicket)panel.querySelector('[name=newId]').focus();
    }
  });
  panel.querySelectorAll('[data-account-form]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();if(form.dataset.busy==='true')return;
    const signup=form.dataset.accountForm==='signup';
    if(!studentAuthSettings.enabled || signup&&!studentAuthSettings.registrationEnabled){message.textContent='실제 학생증 수집이 비활성 상태입니다.';return;}
    form.dataset.busy='true';const button=form.querySelector('[type=submit]');button.disabled=true;form.setAttribute('aria-busy','true');message.textContent=signup?'학생증 이름 확인 중…':'로그인 중…';
    try{
      const payload={action:signup?'studentSignup':'studentLogin',name:form.elements.name.value.trim(),school:form.elements.school.value,studentId:form.elements.studentId.value.trim(),password:form.elements.password.value};
      if(signup){payload.name=form.elements.name.value.trim();payload.consent=form.elements.consent.checked;payload.card=await studentFileData(form.elements.card.files[0]);}
      const result=await api(payload);acceptStudentSession(result);message.textContent=signup?'가입이 완료되어 로그인되었습니다.':'로그인되었습니다.';form.reset();
    }catch(error){message.textContent=error.message;}
    finally{form.elements.password.value='';if(signup)form.elements.card.value='';form.dataset.busy='false';form.setAttribute('aria-busy','false');paintStudentAccount();}
  }));
  paintStudentAccount();
  api({action:'studentAuthConfig'}).then(data=>{studentAuthSettings={enabled:data.enabled===true,registrationEnabled:data.registrationEnabled===true};paintStudentAccount();}).catch(()=>{message.textContent='학생 계정 연결 준비 중입니다. 기존 메뉴는 계속 이용할 수 있습니다.';});
}
initStudentAccount();
