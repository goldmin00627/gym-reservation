/* Use the existing form and its single submit button; no alternate booking path. */
function initIntegratedLayout() {
  const form=el.reserveForm, layout=document.createElement('div');layout.id='integratedReservationLayout';
  form.before(layout);layout.append(form);
  const aside=document.createElement('aside');aside.id='integratedSummary';aside.setAttribute('aria-label','예약 요약');
  aside.innerHTML='<h2>예약 요약</h2><dl><div><dt>이용일</dt><dd data-summary="date"></dd></div><div><dt>장소</dt><dd data-summary="place"></dd></div><div><dt>인원</dt><dd data-summary="count"></dd></div></dl><ol data-summary-steps aria-label="입력 진행 상태"></ol><p>내용을 확인한 뒤 예약 화면의 예약 버튼을 눌러 주세요.</p>';
  layout.append(aside);
  const update=()=>{
    aside.hidden=form.classList.contains('hidden')||form.classList.contains('skeleton-loading');
    const members=visibleMembers();
    aside.querySelector('[data-summary=date]').textContent=state.pub.date?fmtDate(state.pub.date):'날짜 선택 전';
    aside.querySelector('[data-summary=place]').textContent=state.place?placeLabel(state.place):'장소 선택 전';
    aside.querySelector('[data-summary=count]').textContent=members.length+'명';
    const steps=[['날짜 선택',!!state.pub.date&&state.pub.bookable],['장소 선택',!!state.place],['학생 정보',members.length>0&&members.every(m=>/^\d{5}$/.test(m.id)&&!!m.name.trim())],['필수 동의',el.agreePrivacy.checked&&el.agreePenalty.checked],['규정 확인',ruleMatches('reserve',el.reserveRule.value)]];
    aside.querySelector('[data-summary-steps]').replaceChildren(...steps.map(([label,done],i)=>{
      const li=document.createElement('li'),mark=document.createElement('span');li.dataset.done=String(done);
      mark.className='summary-step-mark';mark.setAttribute('aria-hidden','true');mark.textContent=done?'✓':String(i+1);
      li.append(mark,document.createTextNode(label));li.setAttribute('aria-label',label+(done?' 완료':' 미완료'));return li;
    }));
  };
  form.addEventListener('input',update);form.addEventListener('change',update);
  new MutationObserver(update).observe(form,{subtree:true,attributes:true,childList:true,characterData:true});update();
}
initIntegratedLayout();
