/**
 * Firebase Firestore + Google Drive reservation server.
 * Deploy once as a Google Apps Script web app, executing as the owner.
 * Add appsscript.json, then run setup().
 * The original field order is kept to preserve reservation rules and responses.
 */

const CONFIG = {
  MAX_GROUP: 4,                    // 코트·휴식 단체 최대 인원
  BASKET_MIN: 4,
  BASKET_MAX: 8,
  COURT_MAX: 4,                    // 코트 하나당 최대 인원
  VOLLEY_MIN: 10,                  // 배구 최소 인원
  VOLLEY_MAX: 20,                  // 배구 최대 인원
  DEFAULT_REST_CAPACITY: 30,       // 휴식 최대 인원 기본값 (관리자 페이지에서 변경 가능)
  PHOTO_FOLDER_NAME: '체육관 예약 사진',
  OPEN_WEEKDAY: 0,                 // 다음 주 예약이 열리는 요일 (0 = 일요일)
  OPEN_HOUR: 17,                   // 열리는 시각 (17 = 오후 5시)
  TIMEZONE: 'Asia/Seoul',
  SHEET_RESERVE: '예약',
  SHEET_INSPECTION: '점검기록',
  SHEET_BAN: '이용제한',
  SHEET_CLOSED: '휴관일',
  SHEET_SETTINGS: '설정'
};
const DEFAULT_REGULATIONS = [{"id": "R01", "text": "실내화 착용 필수입니다. 외부 신발은 입구 신발장에 둡니다.", "typing": true}, {"id": "R02", "text": "음식물,음료 반입 금지 인 것을 알고 있습니다.", "typing": true}, {"id": "R03", "text": "공용 교구 사용 하지 않겠습니다.", "typing": true}, {"id": "R04", "text": "다음 수업에 방해되지 않게 정리하고 나가겠습니다.", "typing": true}, {"id": "R05", "text": "예약한 코트와 정해진 이용 시간만 이용합니다.", "typing": false}, {"id": "R06", "text": "다른 팀이 예약한 코트에 허락 없이 들어가지 않습니다.", "typing": false}, {"id": "R07", "text": "운동 전 주변에 사람이 있는지 확인하고 공을 던집니다.", "typing": false}, {"id": "R08", "text": "다른 사람을 향해 공을 세게 던지거나 발로 차지 않습니다.", "typing": false}, {"id": "R09", "text": "농구대·골대·네트에 매달리지 않습니다.", "typing": false}, {"id": "R10", "text": "무대·난간·창틀에 올라가지 않습니다.", "typing": false}, {"id": "R11", "text": "체육관 안에서 밀치기·몸싸움·장난을 하지 않습니다.", "typing": false}, {"id": "R12", "text": "바닥이 젖었거나 미끄러우면 즉시 이용을 멈추고 관리자에게 알립니다.", "typing": false}, {"id": "R13", "text": "시설이나 교구가 파손되면 숨기지 않고 즉시 알립니다.", "typing": false}, {"id": "R14", "text": "다친 학생이 생기면 운동을 멈추고 가까운 선생님께 알립니다.", "typing": false}, {"id": "R15", "text": "출입문과 비상구 앞에 가방이나 물건을 놓지 않습니다.", "typing": false}, {"id": "R16", "text": "화재경보기·소화기·비상 설비를 장난으로 만지지 않습니다.", "typing": false}, {"id": "R17", "text": "전기 콘센트·조명·방송 장비를 허락 없이 조작하지 않습니다.", "typing": false}, {"id": "R18", "text": "허락 없이 창고나 교구 보관함을 열지 않습니다.", "typing": false}, {"id": "R19", "text": "코트 선을 훼손하거나 바닥·벽에 낙서하지 않습니다.", "typing": false}, {"id": "R20", "text": "날카로운 물건이나 바닥을 손상시키는 신발을 사용하지 않습니다.", "typing": false}, {"id": "R21", "text": "침을 뱉거나 쓰레기를 바닥에 버리지 않습니다.", "typing": false}, {"id": "R22", "text": "물은 지정된 곳에서 마시고 흘렸다면 즉시 닦습니다.", "typing": false}, {"id": "R23", "text": "다른 사람의 소지품을 허락 없이 사용하거나 가져가지 않습니다.", "typing": false}, {"id": "R24", "text": "타인의 얼굴을 동의 없이 촬영하거나 영상을 공유하지 않습니다.", "typing": false}, {"id": "R25", "text": "욕설·비하·위협적인 말로 다른 이용자를 불편하게 하지 않습니다.", "typing": false}, {"id": "R26", "text": "선생님이나 관리자의 안전·퇴장 안내에 즉시 따릅니다.", "typing": false}, {"id": "R27", "text": "다른 학생의 학번·이름으로 예약하거나 동의하지 않습니다.", "typing": false}, {"id": "R28", "text": "이용하지 못하게 되면 예약을 취소해 다른 학생이 이용할 수 있게 합니다.", "typing": false}, {"id": "R29", "text": "마지막 이용자는 주변 쓰레기와 개인 물건을 확인하고 질서 있게 퇴장합니다.", "typing": false}];
const TEAM_TTL_MS = 30 * 60 * 1000;
const CLOSED_REASON = '체육관 개방하지 않음';

const COURTS = ['코트 1', '코트 2', '코트 3', '코트 4', '코트 5'];
const BIG_COURTS = ['코트 1', '코트 2', '코트 3', '코트 4'];   // 대체육관
const REST = '휴식';
const VOLLEY = '배구';
const BASKET = ['농구 왼쪽 반코트', '농구 오른쪽 반코트'];
const BIG_PLACES = BIG_COURTS.concat(BASKET);
const OVERLAPS = { '농구 왼쪽 반코트': ['코트 1', '코트 3'], '농구 오른쪽 반코트': ['코트 2', '코트 4'], '코트 1': ['농구 왼쪽 반코트'], '코트 3': ['농구 왼쪽 반코트'], '코트 2': ['농구 오른쪽 반코트'], '코트 4': ['농구 오른쪽 반코트'] };
const PLACES = COURTS.concat(BASKET, [REST, VOLLEY]);

const HEADERS = {
  reserve: ['예약번호', '이용일', '접수일시', '장소', '구분', '인원', '대표 학번', '대표 이름', '함께하는 학생',
            '상태', '변경일시', '취소 사유', '대표 사진', '사진 파일 ID', '썸네일(앱 표시용)', '학교급', '팀 동의 정보'],
  closed: ['날짜', '메모', '등록일시', '상태', '변경일시'],
  inspection: ['이용일', '점검일시', '점검자', '용구 정리', '쓰레기·청결', '안전 문제', '그 밖의 문제', '종합', '특이사항'],
  ban: ['제한번호', '학번', '이름', '구분', '시작일', '종료일', '일수', '사유', '등록일시', '상태', '해제일시', '학교급'],
  settings: ['종류', '내용', '크기']
};
// 열 위치 (0부터)
const RC = { CODE: 0, DATE: 1, CREATED: 2, PLACE: 3, TYPE: 4, COUNT: 5, REP_ID: 6, REP_NAME: 7, OTHERS: 8, STATUS: 9, UPDATED: 10, REASON: 11, PHOTO: 12, PHOTO_ID: 13, THUMB: 14, SCHOOL: 15, TEAM: 16 };
const BC = { ID: 0, SID: 1, NAME: 2, KIND: 3, START: 4, END: 5, DAYS: 6, REASON: 7, CREATED: 8, STATUS: 9, LIFTED: 10, SCHOOL: 11 };

// 관리 점검 항목 — good(문제 없음) / bad(문제 있음) 답 (index.html의 INSPECT_ITEMS와 같게)
const INSPECT_ITEMS = [
  { key: 'equipment',   good: '양호', bad: '불량' },  // 1. 용구 정리 상태
  { key: 'cleanliness', good: '양호', bad: '불량' },  // 2. 쓰레기 및 청결 상태
  { key: 'safety',      good: '없음', bad: '있음' },  // 3. 안전 문제가 있었는가?
  { key: 'other',       good: '없음', bad: '있음' }   // 4. 그 밖의 문제가 있었는가?
];
const NOTICE_MAX = { short: 60, long: 500 };
const SIZE_LABEL = { short: '작은 바', long: '긴 바' };

const DEFAULT_NOTICES = [
  { size: 'short', text: '실내화 착용 필수, 외부 신발은 입구 신발장에' },
  { size: 'short', text: '음식물·음료 반입 금지 (물은 허용)' },
  { size: 'short', text: '사용한 공과 용구는 제자리에 정리' },
  { size: 'short', text: '점심시간 종료 5분 전까지 퇴실' },
  { size: 'long',  text: '예약한 곳만 사용할 수 있습니다. 예약번호는 꼭 기억해 두고, 못 오게 되면 [내 예약 확인]에서 취소해 주세요.\n학교 사정이나 관리자 판단에 따라 예약이 임의로 취소될 수 있으며, 취소 사유는 [내 예약 확인]에서 볼 수 있습니다.' }
];

/* =========================================================
   최초 1회 실행: 편집기 상단에서 함수 'setup' 선택 → 실행
   ========================================================= */
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!adminPasswords_().teacher) throw new Error('스크립트 속성 ADMIN_PASSWORD1에 선생님 비밀번호를 설정하세요.');
  const folder = photoFolder_();
  const result = route_({ action: 'public' });
  if (!result.ok) throw new Error(result.error);
  Logger.log('Firestore 연결 완료. 사진 폴더: ' + folder.getUrl());
}

/* ---------- 웹 앱 진입점 ---------- */
// 배포 주소를 열면 예약 화면(HTML 파일 'index')을 보여 줌
function doGet() {
  try {
    return HtmlService.createHtmlOutputFromFile('index')
      .setTitle('체육관 예약')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover') // 폰 화면 맞춤 (HTML 안의 meta는 무시됨)
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);                   // 구글 사이트 등에 넣을 수 있게
  } catch (err) {
    // 'index' 파일 없이 서버로만 쓰는 경우 (화면을 Netlify 등에 올렸을 때)
    return json_({ ok: true, message: '체육관 예약 API가 작동 중입니다.' });
  }
}

// 화면(같은 구글 프로젝트 안)에서 google.script.run.api(...)로 호출
function api(p) {
  return route_(p);
}

// 화면을 다른 곳에 올렸을 때 GAS_URL로 들어오는 요청
function doPost(e) {
  let p;
  try { p = JSON.parse((e && e.postData && e.postData.contents) || ''); }
  catch (err) { return json_({ ok: false, error: '요청 데이터가 올바르지 않습니다.' }); }
  return json_(route_(p));
}

function route_(p) {
  const lock = LockService.getScriptLock();
  let lockHeld = false;
  try {
    // Public occupancy is advisory. Only writes require the serialized mutation lock;
    // every reservation still revalidates capacity and overlaps under that lock.
    const publicRead = p && p.action === 'public';
    if (!publicRead) { lock.waitLock(30000); lockHeld = true; }
    const handlers = {
      ruleChallenge: handleRuleChallenge_, teamStatus: handleTeamStatus_, teamConsent: handleTeamConsent_, public: handlePublic_, checkBan: handleCheckBan_, reserve: handleReserve_,
      lookup: handleLookup_, cancel: handleCancel_, updateMembers: handleUpdateMembers_,
      login: handleLogin_, admin: handleAdmin_, adminCancel: handleAdminCancel_, inspection: handleInspection_,
      announcementImage: announcementImage_, announcementAdmin: announcementAdmin_, publishAnnouncement: publishAnnouncement_, editAnnouncement: editAnnouncement_, setMaintenance: setMaintenance_, setPopup: setPopup_, deleteAnnouncement: deleteAnnouncement_, saveSettings: handleSaveSettings_, addBan: handleAddBan_, liftBan: handleLiftBan_, setClosed: handleSetClosed_
    };
    const fn = handlers[p && p.action];
    if (!Object.prototype.hasOwnProperty.call(handlers, p && p.action)) throw new Error('알 수 없는 요청입니다.');
    if (publicRead) storeRequest_ = { tables: {}, dirty: {}, revision: null };
    else if (p.action !== 'login') beginStore_(); // Password checks do not need Firestore.
    const result = fn(p);
    if (storeRequest_) commitStore_();
    return result;
  } catch (err) {
    return { ok: false, error: errMsg_(err), code: err.code || '', failures: err.failures || 0, lockedUntil: err.lockedUntil || 0, serverNow: new Date().getTime() };
  } finally {
    storeRequest_ = null;
    if (lockHeld) lock.releaseLock();
  }
}

// 관리자 로그인 — 비밀번호는 서버에서만 확인
function handleLogin_(p) {
  return { ok: true, role: checkPassword_(p.password, 'any') };
}

/* ---------- 장소 점유와 규칙 ---------- */
function occupancy_(active) {
  const occ = {};
  PLACES.forEach(function (p) { occ[p] = { people: 0, group: false }; });
  active.forEach(function (r) {
    const o = occ[r.place];
    if (!o) return;
    o.people += r.members.length;
    if (r.type === '단체') o.group = true;
  });
  return occ;
}

// 예약할 수 없으면 이유를, 가능하면 '' 를 돌려줌
function placeError_(place, type, n, occ, restCap) {
  if (place === VOLLEY) {
    if (type !== '단체') return '배구는 단체로만 예약할 수 있습니다.';
    if (occ[VOLLEY].people > 0) return '이 날은 이미 배구 예약이 있습니다.';
    if (BIG_PLACES.some(function (c) { return occ[c].people > 0; })) return '대체육관 코트에 먼저 들어온 예약이 있어 배구를 예약할 수 없습니다.';
    if (n < CONFIG.VOLLEY_MIN) return '배구는 ' + CONFIG.VOLLEY_MIN + '명 이상이어야 예약할 수 있습니다.';
    return '';
  }
  if (place === REST) {
    const left = restCap - occ[REST].people;
    if (n > left) return left > 0 ? '휴식 자리가 ' + left + '명 남아 ' + n + '명은 예약할 수 없습니다.' : '휴식 자리가 마감되었습니다.';
    return '';
  }
  if (BIG_PLACES.indexOf(place) >= 0 && occ[VOLLEY].people > 0) return '배구 예약이 먼저 들어와 대체육관 전체를 사용합니다.';
  const overlap = (OVERLAPS[place] || []).filter(function (c) { return occ[c].people > 0; });
  if (overlap.length) return overlap.join('·') + ' 예약과 구역이 겹쳐 예약할 수 없습니다.';
  if (BASKET.indexOf(place) >= 0 && (type !== '단체' || n < CONFIG.BASKET_MIN || n > CONFIG.BASKET_MAX)) return '농구는 단체 4~8명으로 예약해야 합니다.';
  const o = occ[place];
  if (type === '단체') return o.people > 0 ? place + ' 자리에 이미 다른 학생이 예약되어 단체로 쓸 수 없습니다. 비어 있는 코트를 고르세요.' : '';
  if (o.group || o.people >= CONFIG.COURT_MAX) return place + ' 자리가 마감되었습니다.';
  return '';
}

function schoolOf_(value) {
  if (value === undefined || value === null || value === '') return '중';
  if (value !== '중' && value !== '고') throw new Error('중학교 또는 고등학교를 선택하세요.');
  return value;
}
function sameStudent_(a, b) { return a.id === b.id && schoolOf_(a.school) === schoolOf_(b.school); }

function validateMembers_(type, members, place) {
  if (type !== '개인' && type !== '단체') throw new Error('예약 구분을 선택하세요.');
  const list = (Array.isArray(members) ? members : []).map(function (m) {
    return { school: schoolOf_(m && m.school), id: String((m && m.id) || '').trim(), name: String((m && m.name) || '').replace(/[,\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20) };
  });
  if (place === VOLLEY) {
    if (type !== '단체') throw new Error('배구는 단체로만 예약할 수 있습니다.');
    if (list.length < CONFIG.VOLLEY_MIN || list.length > CONFIG.VOLLEY_MAX) throw new Error('배구는 ' + CONFIG.VOLLEY_MIN + '~' + CONFIG.VOLLEY_MAX + '명이어야 합니다.');
  } else if (BASKET.indexOf(place) >= 0) {
    if (type !== '단체' || list.length < CONFIG.BASKET_MIN || list.length > CONFIG.BASKET_MAX) throw new Error('농구는 단체 4~8명으로 예약해야 합니다.');
  } else {
    if (type === '개인' && list.length !== 1) throw new Error('개인 예약은 1명만 등록합니다.');
    if (type === '단체' && (list.length < 2 || list.length > CONFIG.MAX_GROUP)) throw new Error('단체 예약은 2~' + CONFIG.MAX_GROUP + '명입니다.');
  }
  const seen = {};
  list.forEach(function (m, i) {
    if (!/^\d{5}$/.test(m.id)) throw new Error((i + 1) + '번째 학생의 학번을 5자리 숫자로 입력하세요.');
    if (!m.name) throw new Error((i + 1) + '번째 학생의 이름을 입력하세요.');
    if (seen[schoolOf_(m.school) + ':' + m.id]) throw new Error('학번 ' + m.id + '이(가) 두 번 입력되었습니다.');
    seen[schoolOf_(m.school) + ':' + m.id] = true;
  });
  return list;
}

/* ---------- 예약 기간: 매주 일요일 오후 5시에 다음 주(월~금)가 열림 ---------- */
function openWeek_() {
  const now = new Date();
  const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const hour = Number(Utilities.formatDate(now, CONFIG.TIMEZONE, 'H'));
  const w = utc_(today).getUTCDay();
  const sinceOpen = (w - CONFIG.OPEN_WEEKDAY + 7) % 7;                 // 가장 최근 오픈 요일로부터 지난 날 수
  let openDay = addDays_(today, -sinceOpen);
  if (sinceOpen === 0 && hour < CONFIG.OPEN_HOUR) openDay = addDays_(openDay, -7); // 오픈 시각 전이면 지난주 오픈 기준
  // 오픈 요일 다음에 오는 월요일부터 금요일까지
  let monday = addDays_(openDay, 1);
  while (utc_(monday).getUTCDay() !== 1) monday = addDays_(monday, 1);
  const days = [0, 1, 2, 3, 4].map(function (i) { return addDays_(monday, i); });
  const nextOpen = addDays_(openDay, 7);
  return { today: today, days: days, nextOpen: nextOpen, nextOpenLabel: fmtKo_(nextOpen) + ' 오후 ' + (CONFIG.OPEN_HOUR > 12 ? CONFIG.OPEN_HOUR - 12 : CONFIG.OPEN_HOUR) + '시' };
}

// 날짜가 예약 가능한지 — 불가능하면 이유
// 대한민국 공휴일 및 대체공휴일, 2026–2027. 임시공휴일 추가 지정 시 갱신 필요.
// https://astro.kasi.re.kr/life/post/calendarData?year=2026
// https://astro.kasi.re.kr/life/post/calendarData?year=2027
const PUBLIC_HOLIDAYS = {
  "2026-01-01": "신정",
  "2026-02-16": "설날 연휴",
  "2026-02-17": "설날 연휴",
  "2026-02-18": "설날 연휴",
  "2026-03-01": "삼일절",
  "2026-03-02": "대체공휴일(삼일절)",
  "2026-05-05": "어린이날",
  "2026-05-24": "부처님오신날",
  "2026-05-25": "대체공휴일(부처님오신날)",
  "2026-06-03": "전국동시지방선거",
  "2026-06-06": "현충일",
  "2026-07-17": "제헌절",
  "2026-08-15": "광복절",
  "2026-08-17": "대체공휴일(광복절)",
  "2026-09-24": "추석 연휴",
  "2026-09-25": "추석 연휴",
  "2026-09-26": "추석 연휴",
  "2026-10-03": "개천절",
  "2026-10-05": "대체공휴일(개천절)",
  "2026-10-09": "한글날",
  "2026-12-25": "성탄절",
  "2027-01-01": "신정",
  "2027-02-06": "설날 연휴",
  "2027-02-07": "설날 연휴",
  "2027-02-08": "설날 연휴",
  "2027-02-09": "대체공휴일(설날)",
  "2027-03-01": "삼일절",
  "2027-05-01": "노동절",
  "2027-05-03": "대체공휴일(노동절)",
  "2027-05-05": "어린이날",
  "2027-05-13": "부처님오신날",
  "2027-06-06": "현충일",
  "2027-07-17": "제헌절",
  "2027-07-19": "대체공휴일(제헌절)",
  "2027-08-15": "광복절",
  "2027-08-16": "대체공휴일(광복절)",
  "2027-09-14": "추석 연휴",
  "2027-09-15": "추석 연휴",
  "2027-09-16": "추석 연휴",
  "2027-10-03": "개천절",
  "2027-10-04": "대체공휴일(개천절)",
  "2027-10-09": "한글날",
  "2027-10-11": "대체공휴일(한글날)",
  "2027-12-25": "성탄절",
  "2027-12-27": "대체공휴일(성탄절)"
};

function dateError_(date, week, closed) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return '예약할 날짜를 선택하세요.';
  if (PUBLIC_HOLIDAYS[date]) return PUBLIC_HOLIDAYS[date] + '에는 예약할 수 없습니다.';
  if (date <= week.today) return '지난 날짜나 오늘은 예약할 수 없습니다.';
  if (week.days.indexOf(date) < 0) return '아직 예약할 수 없는 날짜입니다. 다음 주 예약은 ' + week.nextOpenLabel + '에 열립니다.';
  if (closed[date]) return fmtKo_(date) + '은 체육관을 열지 않습니다.';
  return '';
}

/* ---------- 학생: 예약 현황 (이번 예약 주간 5일) ---------- */
function handlePublic_() {
  const week = openWeek_();
  const settings = readSettings_();
  const closed = readClosed_();
  const all = readReservations_(false).filter(function (r) { return r.status === '예약'; });
  const days = week.days.map(function (d) {
    return {
      date: d, past: d <= week.today, closed: !!PUBLIC_HOLIDAYS[d] || !!closed[d], closedMemo: PUBLIC_HOLIDAYS[d] || (closed[d] ? closed[d].memo : ''),
      occupancy: occupancy_(all.filter(function (r) { return r.date === d; }))
    };
  });
  return { ok: true, today: week.today, days: days, nextOpen: week.nextOpenLabel, restCapacity: settings.restCapacity, notices: settings.notices, regulations: settings.regulations, ...annPublic_(), teamConsent: true, randomRules: true, schoolLevels: true, adminLockout: true, courtLayouts: true };
}

/* ---------- 학생: 이용 제한 확인 ---------- */
function handleCheckBan_(p) {
  const id = String(p.studentId || '').trim();
  if (!/^\d{5}$/.test(id)) return { ok: true, banned: false };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? p.date : nextSchoolDay_(today_());
  const ban = activeBanFor_(readBans_(), id, date, p.school);
  return ban ? { ok: true, banned: true, message: banMessage_(ban) } : { ok: true, banned: false };
}

function checkBans_(members, date) {
  const bans = readBans_();
  members.forEach(function (m) {
    const ban = activeBanFor_(bans, m.id, date, m.school);
    if (ban) throw new Error(m.id + ' ' + m.name + ' 학생은 ' + banMessage_(ban).replace(/학생이에요.*$/, '학생이라 예약할 수 없습니다.'));
  });
}

/* ---------- 학생: 예약 ---------- */
function handleReserve_(p) {
  ensureOpen_(p);
  checkRule_(p.ruleText, p.ruleChallenge, 'reserve');
  const target = String(p.date || '');
  const dErr = dateError_(target, openWeek_(), readClosed_());
  if (dErr) throw new Error(dErr);
  if (PLACES.indexOf(p.place) < 0) throw new Error('예약할 장소를 선택하세요.');
  const members = validateMembers_(p.type, p.members, p.place);
  if (p.agreePrivacy !== true || p.agreePenalty !== true) throw new Error('동의 항목에 모두 체크해야 예약할 수 있습니다.');
  if (!p.photo || !p.thumb) throw new Error('대표 학생 얼굴 사진을 촬영하세요.');
  const thumb = checkImage_(p.thumb, 45000, '썸네일');
  checkBans_(members, target);

  // 사진 업로드는 잠금 밖에서 (동시 접속 대기 최소화) — 예약이 거절되면 지움
  let photo = null;
  try {
    return withLock_(function () {
      const error = dateError_(target, openWeek_(), readClosed_());
      if (error) throw new Error(error);
      checkBans_(members, target);
      const all = readReservations_(false);
      const active = all.filter(function (r) { return r.date === target && r.status === '예약'; });
      members.forEach(function (m) {
        const dup = all.filter(function(r) { return r.date === target && (r.status === '예약' || r.status === '동의 대기'); }).some(function (r) { return r.members.some(function (x) { return sameStudent_(x, m); }); });
        if (dup) throw new Error(m.id + ' ' + m.name + ' 학생은 이미 ' + fmtKo_(target) + '에 예약되어 있습니다.');
      });
      const err = placeError_(p.place, p.type, members.length, occupancy_(active), readSettings_().restCapacity);
      if (err) throw new Error(err);

      photo = savePhoto_(p.photo, target, members[0]);
      const code = newCode_(all, target, p.place === VOLLEY);
      const created = stamp_();
      const team = p.type === '단체' ? { code: Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase(), expiresAt: Date.now() + TEAM_TTL_MS, approvals: [studentIdentity_(members[0])], createdAt: Date.now() } : null;
      const status = team ? '동의 대기' : '예약';
      appendText_(sheet_(CONFIG.SHEET_RESERVE, HEADERS.reserve), [
        code, target, created, p.place, p.type, members.length, members[0].id, safe_(members[0].name), safe_(othersText_(members)),
        status, '', '', photo.url, photo.id, thumb, members[0].school, team ? JSON.stringify(team) : ''
      ]);
      return { ok: true, reservation: { key: target + '#' + code, code: code, createdAt: created, date: target, place: p.place, type: p.type, members: members, status: status, updatedAt: '', teamCode: team ? team.code : '', approvedCount: team ? 1 : members.length, expiresAt: team ? team.expiresAt : 0 } };
    });
  } catch (err) {
    try { if (photo) DriveApp.getFileById(photo.id).setTrashed(true); } catch (e) { /* 무시 */ }
    throw err;
  }
}

function ruleSignature_(body) {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('RULE_CHALLENGE_SECRET');
  if (!key) { key = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('RULE_CHALLENGE_SECRET', key); }
  return Utilities.computeHmacSha256Signature(body, key).map(function(n) { return ('0' + ((n + 256) % 256).toString(16)).slice(-2); }).join('');
}
function handleRuleChallenge_(p) {
  const scope = p.scope === 'consent' ? 'consent' : 'reserve';
  const pool = readSettings_().regulations.filter(function(r) { return r.typing; });
  if (!pool.length) throw new Error('타이핑 문구가 설정되지 않았습니다. 관리자에게 문의하세요.');
  const rule = pool[Math.floor(Math.random() * pool.length)];
  const expiresAt = Date.now() + 30 * 60000;
  const body = [scope, rule.id, expiresAt, Utilities.getUuid().replace(/-/g,'')].join('.');
  return {ok:true, text:rule.text, expiresAt:expiresAt, token:body + '.' + ruleSignature_(body + '.' + rule.text)};
}
function checkRule_(text, token, scope) {
  const parts = String(token || '').split('.');
  const expired = Number(parts[2]);
  if (parts.length !== 5 || parts[0] !== scope || !Number.isFinite(expired) || expired <= Date.now() || expired > Date.now() + 30 * 60000 + 1000) throw new Error('규정 문항이 만료되었거나 올바르지 않습니다. 새 문항을 불러오세요.');
  const rule = readSettings_().regulations.find(function(r) { return r.id === parts[1] && r.typing; });
  if (!rule || String(text || '') !== rule.text || parts[4] !== ruleSignature_(parts.slice(0,4).join('.') + '.' + rule.text)) throw new Error('화면의 규정 문구를 띄어쓰기와 문장부호까지 정확히 입력하세요. 문구가 변경되면 새로 불러오세요.');
}
function normRegulations_(list) {
  if (!Array.isArray(list) || list.length > 80) throw new Error('규정은 최대 80개까지 저장할 수 있습니다.');
  const ids = {};
  const rules = list.map(function(r) {
    if (!r || typeof r !== 'object') throw new Error('규정 데이터 형식을 확인하세요.');
    const text = String(r.text || '').trim();
    if (!text || text.length > 300 || /[\r\n]/.test(text)) throw new Error('규정 문구는 줄바꿈 없이 1~300자로 입력하세요.');
    const id = /^[A-Za-z0-9_-]{1,40}$/.test(String(r.id || '')) ? String(r.id) : Utilities.getUuid();
    if (ids[id]) throw new Error('규정 식별자가 중복되었습니다.'); ids[id] = true;
    return {id:id, text:text, typing:r.typing === true};
  });
  if (!rules.some(function(r) { return r.typing; })) throw new Error('타이핑 출제 문구를 최소 1개 남겨 주세요.');
  return rules;
}

function studentIdentity_(m) { return schoolOf_(m.school) + ':' + m.id; }
function teamMember_(p) {
  const code = String(p.teamCode || '').trim().toUpperCase();
  if (!/^[A-F0-9]{12}$/.test(code)) throw new Error('팀 예약 코드 12자리를 확인하세요.');
  const r = readReservations_(false).find(function(x) { return x.team && x.team.code === code; });
  const who = { school: schoolOf_(p.school), id: String(p.studentId || '').trim(), name: String(p.name || '').trim() };
  if (!r || !r.members.some(function(m) { return sameStudent_(m, who) && m.name === who.name; })) throw new Error('코드와 팀원 정보가 일치하지 않습니다.');
  return { r: r, who: who };
}
function teamView_(r, who) {
  return { ok: true, team: { date: r.date, place: r.place, status: r.status, total: r.members.length, approvedCount: r.team.approvals.length, expiresAt: r.team.expiresAt, myApproved: r.team.approvals.indexOf(studentIdentity_(who)) >= 0 } };
}
function handleTeamStatus_(p) { const t = teamMember_(p); return teamView_(t.r, t.who); }
function handleTeamConsent_(p) {
  ensureOpen_(p);
  const t = teamMember_(p), r = t.r;
  if (r.status === '예약') return teamView_(r, t.who);
  if (r.status !== '동의 대기') throw new Error('동의 기간이 만료되었거나 취소된 팀입니다.');
  checkRule_(p.ruleText, p.ruleChallenge, 'consent');
  if (p.agreePrivacy !== true || p.agreePenalty !== true) throw new Error('이용 규정과 개인정보 동의가 필요합니다.');
  const error = dateError_(r.date, openWeek_(), readClosed_()); if (error) throw new Error(error);
  checkBans_(r.members, r.date);
  const key = studentIdentity_(t.who);
  if (r.team.approvals.indexOf(key) < 0) r.team.approvals.push(key);
  if (r.team.approvals.length === r.members.length) {
    const active = readReservations_(false).filter(function(x) { return x.date === r.date && x.status === '예약' && x.key !== r.key; });
    r.members.forEach(function(m) {
      if (active.some(function(x) { return x.members.some(function(y) { return sameStudent_(m,y); }); })) throw new Error('팀원 중 다른 예약이 있는 학생이 있습니다.');
    });
    const err = placeError_(r.place, r.type, r.members.length, occupancy_(active), readSettings_().restCapacity);
    if (err) throw new Error('확정할 수 없습니다. ' + err);
    setStatus_(r.row, '예약', ''); r.status = '예약';
  }
  patchRow_(CONFIG.SHEET_RESERVE, r.row, RC.TEAM, [JSON.stringify(r.team)]);
  return teamView_(r, t.who);
}

// 같은 날짜에 겹치지 않는 예약번호 (일반 01~99, 배구 100~120)
function newCode_(all, date, volley) {
  const from = volley ? 100 : 1, to = volley ? 120 : 99;
  const sameDay = all.filter(function (r) { return r.date === date; });
  const pick = function (used) {
    const free = [];
    for (let n = from; n <= to; n++) { const c = n < 10 ? '0' + n : String(n); if (!used[c]) free.push(c); }
    return free.length ? free[Math.floor(Math.random() * free.length)] : '';
  };
  const usedAll = {}, usedActive = {};
  sameDay.forEach(function (r) { usedAll[r.code] = true; if (r.status === '예약' || r.status === '동의 대기') usedActive[r.code] = true; });
  const code = pick(usedAll) || pick(usedActive);
  if (!code) throw new Error('이 날은 더 이상 예약번호를 만들 수 없습니다. 관리자에게 문의하세요.');
  return code;
}

function checkImage_(dataUrl, maxChars, label) {
  const s = String(dataUrl || '');
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error(label + ' 형식이 올바르지 않습니다. 다시 촬영하세요.');
  if (s.length > maxChars) throw new Error(label + ' 용량이 너무 큽니다. 다시 촬영하세요.');
  return s;
}

function savePhoto_(dataUrl, date, rep) {
  const s = checkImage_(dataUrl, 3 * 1024 * 1024, '사진');
  const bytes = Utilities.base64Decode(s.split(',')[1]);
  if ((bytes[0] & 255) !== 255 || (bytes[1] & 255) !== 216) throw new Error('JPEG 사진을 다시 촬영하세요.');
  const fileName = date.replace(/-/g, '') + '_' + schoolOf_(rep.school) + '_' + rep.id + '_' + rep.name.replace(/[\\/:*?"<>|]/g, '') + '_' + Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'HHmmss') + '.jpg';
  // 파일은 비공개로 저장됩니다 (스프레드시트 소유자만 열람 가능)
  const file = photoFolder_().createFile(Utilities.newBlob(bytes, 'image/jpeg', fileName));
  return { id: file.getId(), url: file.getUrl() };
}

function photoFolder_() {
  return DriveApp.getFolderById('1p_ZujlcdwI_xyzIU75RxX74HXuqpfsS6');
}

/* ---------- 학생: 내 예약 (학번 + 이름 + 예약번호) ---------- */
function normCode_(c) {
  const s = String(c || '').trim();
  return /^\d$/.test(s) ? '0' + s : s;
}
function credentials_(p) {
  const id = String(p.studentId || '').trim(), name = String(p.name || '').trim(), code = normCode_(p.code);
  if (!/^\d{5}$/.test(id) || !name) throw new Error('학번 5자리와 이름을 입력하세요.');
  if (!/^\d{2,3}$/.test(code)) throw new Error('예약번호를 입력하세요.');
  return { school: schoolOf_(p.school), id: id, name: name, code: code };
}
const isMine_ = function (r, c) { return r.code === c.code && r.members.some(function (m) { return sameStudent_(m, c) && m.name === c.name; }); };

function handleLookup_(p) {
  const c = credentials_(p);
  const since = addDays_(today_(), -60);
  const list = readReservations_(false).filter(function (r) { return r.date >= since && isMine_(r, c); })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  if (!list.length) throw new Error('학번·이름·예약번호가 맞는 예약이 없습니다. 다시 확인하세요.');
  return { ok: true, today: today_(), reservations: list.map(function (r) { return publicRes_(r, false); }) };
}

function findMine_(p) {
  const c = credentials_(p);
  const r = findReservation_(p.key);
  if (!r || ['예약','동의 대기'].indexOf(r.status) < 0 || !isMine_(r, c)) throw new Error('학번·이름·예약번호가 맞는 예약이 없습니다. 다시 조회하세요.');
  if (r.date < today_()) throw new Error('지난 예약은 바꿀 수 없습니다.');
  return r;
}

function handleCancel_(p) {
  return withLock_(function () {
    const r = findMine_(p);
    setStatus_(r.row, '취소', '');
    return { ok: true };
  });
}

// 단체 인원 수정 (대표 학생은 바꿀 수 없음 — 사진이 대표 얼굴이므로)
function handleUpdateMembers_(p) {
  ensureOpen_(p);
  return withLock_(function () {
    const r = findMine_(p);
    if (r.team) throw new Error('팀원이 바뀌면 기존 예약을 취소하고 새 팀을 만들어 다시 동의받아야 합니다.');
    if (r.type !== '단체') throw new Error('개인 예약은 인원을 바꿀 수 없습니다. 취소 후 다시 예약하세요.');
    const members = validateMembers_('단체', p.members, r.place);
    if (!sameStudent_(members[0], r.members[0])) throw new Error('대표 학생은 바꿀 수 없습니다. 대표를 바꾸려면 취소 후 다시 예약하세요.');
    checkBans_(members, r.date);
    const others = readReservations_(false).filter(function (x) { return x.date === r.date && x.status === '예약' && x.key !== r.key; });
    members.forEach(function (m) {
      if (others.some(function (x) { return x.members.some(function (y) { return sameStudent_(y, m); }); })) {
        throw new Error(m.id + ' ' + m.name + ' 학생은 이미 ' + fmtKo_(r.date) + '에 다른 예약이 있습니다.');
      }
    });
    if (r.place === REST) {
      const left = readSettings_().restCapacity - people_(others.filter(function (x) { return x.place === REST; }));
      if (members.length > left) throw new Error('휴식 자리가 ' + left + '명 남아 ' + members.length + '명으로 바꿀 수 없습니다.');
    }
    const sh = sheet_(CONFIG.SHEET_RESERVE, HEADERS.reserve);
    patchRow_(sh, r.row, RC.COUNT, [
      String(members.length), members[0].id, safe_(members[0].name), safe_(othersText_(members)), '예약', stamp_()
    ]);
    return { ok: true, members: members };
  });
}

/* ---------- 관리자 ---------- */
function handleAdmin_(p) {
  checkPassword_(p.password);
  const date = String(p.date || '');
  checkDate_(date);
  const dates = (Array.isArray(p.dates) ? p.dates : []).slice(0, 14).map(String);
  const all = readReservations_(true);
  const inspections = readInspections_();
  const settings = readSettings_();
  const closed = readClosed_();
  const today = today_();

  const day = all.filter(function (r) { return r.date === date; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; })
    .map(function (r) { return publicRes_(r, true); });
  const week = dates.map(function (d) {
    const active = all.filter(function (r) { return r.date === d && r.status === '예약'; });
    return { date: d, count: active.length, people: people_(active), inspected: !!inspections[d], closed: !!closed[d] };
  });
  const bans = readBans_().map(function (b) {
    const live = b.status === '적용' && (b.kind === '무기한' || b.end >= today);
    return { school: schoolOf_(b.school), id: b.id, studentId: b.studentId, name: b.name, kind: b.kind, start: b.start, end: b.end, days: b.days, reason: b.reason, createdAt: b.createdAt, status: live ? '적용' : (b.status === '해제' ? '해제' : '만료'), liftedAt: b.liftedAt };
  });
  return {
    ok: true, restCapacity: settings.restCapacity, notices: settings.notices, regulations: settings.regulations,
    day: { date: date, reservations: day, inspection: inspections[date] || null, closed: closed[date] || null }, week: week,
    bans: bans.filter(function (b) { return b.status === '적용'; }),
    banHistory: bans.filter(function (b) { return b.status !== '적용'; }).reverse().slice(0, 20)
  };
}

function handleAdminCancel_(p) {
  checkPassword_(p.password);
  const reason = String(p.reason || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!reason) throw new Error('취소 사유를 입력하세요. 학생이 [내 예약 확인]에서 이 사유를 보게 됩니다.');
  return withLock_(function () {
    const r = findReservation_(p.key);
    if (!r || ['예약','동의 대기'].indexOf(r.status) < 0) throw new Error('이미 취소되었거나 없는 예약입니다.');
    setStatus_(r.row, '관리자 취소', reason);
    return { ok: true };
  });
}

/* ---------- 관리자: 휴관 (체육관 임시로 닫기) ---------- */
function handleSetClosed_(p) {
  checkPassword_(p.password);
  const date = String(p.date || '');
  checkDate_(date);
  if (date < today_()) throw new Error('지난 날짜는 바꿀 수 없습니다.');
  const memo = String(p.memo || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return withLock_(function () {
    const sh = sheet_(CONFIG.SHEET_CLOSED, HEADERS.closed);
    const rows = readClosedRows_();
    const cur = rows.filter(function (x) { return x.date === date && x.status === '적용'; })[0];
    if (!p.closed) {
      if (!cur) throw new Error('이 날은 이미 열려 있습니다.');
      patchRow_(sh, cur.row, 3, ['해제', stamp_()]);
      return { ok: true, closed: false };
    }
    if (cur) throw new Error('이 날은 이미 닫혀 있습니다.');
    appendText_(sh, [date, safe_(memo), stamp_(), '적용', '']);
    // 이미 들어온 예약은 모두 취소
    const reason = memo ? CLOSED_REASON + ' (' + memo + ')' : CLOSED_REASON;
    let canceled = 0;
    readReservations_(false).forEach(function (r) {
      if (r.date === date && r.status === '예약') { setStatus_(r.row, '관리자 취소', reason); canceled++; }
    });
    return { ok: true, closed: true, canceled: canceled };
  });
}

function readClosedRows_() {
  const sh = sheet_(CONFIG.SHEET_CLOSED);
  if (tableRows_(sh).length < 2) return [];
  return tableRows_(sh).slice(1).map(function (v, i) {
    return { row: i + 2, date: cellDate_(v[0]), memo: cellText_(v[1]), createdAt: cellStamp_(v[2]), status: cellText_(v[3]) || '적용' };
  }).filter(function (x) { return x.date; });
}
// { 'yyyy-MM-dd': { memo, createdAt } } — 현재 닫혀 있는 날짜만
function readClosed_() {
  const out = {};
  readClosedRows_().forEach(function (x) { if (x.status === '적용') out[x.date] = { memo: x.memo, createdAt: x.createdAt }; });
  return out;
}

function handleInspection_(p) {
  checkPassword_(p.password);
  const date = String(p.date || '');
  checkDate_(date);
  if (date > today_()) throw new Error('이용일이 지난 뒤에 점검을 기록할 수 있습니다.');
  const inspector = String(p.inspector || '').trim().slice(0, 20);
  if (!inspector) throw new Error('점검자 이름을 입력하세요.');
  const items = p.items || {};
  const vals = INSPECT_ITEMS.map(function (it) {
    const v = items[it.key];
    if (v !== it.good && v !== it.bad) throw new Error('모든 점검 항목을 선택하세요.');
    return v;
  });
  const isBad = vals.map(function (v, i) { return v === INSPECT_ITEMS[i].bad; });
  const bad = isBad.filter(Boolean).length;
  const summary = bad ? '문제 ' + bad + '건' : '문제 없음';
  const memo = String(p.memo || '').trim().slice(0, 1000);
  if (bad && !memo) throw new Error('문제가 있는 항목이 있으면 특이사항에 내용을 적어 주세요.');
  const row = [date, stamp_(), safe_(inspector)].concat(vals, [summary, safe_(memo)]);

  withLock_(function () {
    const sh = sheet_(CONFIG.SHEET_INSPECTION, HEADERS.inspection);
    let target = 0;
    if (tableRows_(sh).length > 1) {
      const dates = tableRows_(sh).slice(1);
      for (let i = 0; i < dates.length; i++) if (cellDate_(dates[i][0]) === date) { target = i + 2; break; }
    }
    if (target) writeText_(sh, target, row);
    else target = appendText_(sh, row);

  });
  return { ok: true };
}

function handleSaveSettings_(p) {
  checkPassword_(p.password);
  const cap = Math.round(Number(p.restCapacity));
  if (!(cap >= 0 && cap <= 300)) throw new Error('휴식 최대 인원은 0~300명 사이로 입력하세요.');
  const notices = normNotices_(p.notices);
  const regulations = p.regulations === undefined ? readSettings_().regulations : normRegulations_(p.regulations);
  withLock_(function () { writeSettings_(notices, cap, regulations); });
  return { ok: true, settings: { notices: notices, restCapacity: cap, regulations: regulations } };
}

/* ---------- 관리자: 이용 제한 ---------- */
function handleAddBan_(p) {
  checkPassword_(p.password);
  const sid = String(p.studentId || '').trim(), name = String(p.name || '').trim().slice(0, 20);
  if (!/^\d{5}$/.test(sid)) throw new Error('학번을 5자리 숫자로 입력하세요.');
  if (!name) throw new Error('이름을 입력하세요.');
  const kind = p.kind === '무기한' ? '무기한' : '기간';
  const days = kind === '기간' ? Math.round(Number(p.days)) : '';
  if (kind === '기간' && !(days >= 1 && days <= 60)) throw new Error('정지 일수는 1~60일 사이로 입력하세요.');
  const start = nextSchoolDay_(today_());
  const end = kind === '기간' ? addSchoolDays_(start, days - 1) : '';
  const reason = String(p.reason || '').trim().slice(0, 200);

  return withLock_(function () {
    if (activeBanFor_(readBans_(), sid, start, p.school)) throw new Error(sid + ' ' + name + ' 학생은 이미 이용 제한 중입니다. 기존 제한을 해제한 뒤 다시 등록하세요.');
    const id = 'B' + Utilities.getUuid().replace(/-/g, '').slice(0, 5).toUpperCase();
    appendText_(sheet_(CONFIG.SHEET_BAN, HEADERS.ban), [id, sid, safe_(name), kind, start, end, days, safe_(reason), stamp_(), '적용', '', schoolOf_(p.school)]);

    // 제한 기간에 걸린 기존 예약 자동 취소 (단체 예약이면 그 예약 전체)
    let canceled = 0;
    readReservations_(false).forEach(function (r) {
      if (r.status !== '예약' || r.date < start || (end && r.date > end)) return;
      if (!r.members.some(function (m) { return m.id === sid && schoolOf_(m.school) === schoolOf_(p.school); })) return;
      setStatus_(r.row, '이용 제한 취소', '체육관 이용이 제한된 학생이 포함되어 취소되었습니다.');
      canceled++;
    });
    return { ok: true, banId: id, start: start, end: end, canceled: canceled };
  });
}

function handleLiftBan_(p) {
  checkPassword_(p.password);
  return withLock_(function () {
    const b = readBans_().filter(function (x) { return x.id === String(p.banId || ''); })[0];
    if (!b || b.status !== '적용') throw new Error('이미 해제되었거나 없는 제한입니다.');
    patchRow_(CONFIG.SHEET_BAN, b.row, BC.STATUS, ['해제', stamp_()]);
    return { ok: true };
  });
}

function readBans_() {
  const sh = sheet_(CONFIG.SHEET_BAN);
  if (tableRows_(sh).length < 2) return [];
  return tableRows_(sh).slice(1).map(function (v, i) {
    return {
      row: i + 2, school: schoolOf_(cellText_(v[BC.SCHOOL])), id: cellText_(v[BC.ID]), studentId: cellText_(v[BC.SID]), name: cellText_(v[BC.NAME]),
      kind: cellText_(v[BC.KIND]) === '무기한' ? '무기한' : '기간', start: cellDate_(v[BC.START]), end: cellDate_(v[BC.END]),
      days: Number(cellText_(v[BC.DAYS])) || 0, reason: cellText_(v[BC.REASON]), createdAt: cellStamp_(v[BC.CREATED]),
      status: cellText_(v[BC.STATUS]) || '적용', liftedAt: cellStamp_(v[BC.LIFTED])
    };
  }).filter(function (b) { return b.id && b.studentId; });
}

function activeBanFor_(bans, sid, date, school) {
  return bans.filter(function (b) {
    return b.status === '적용' && b.studentId === sid && schoolOf_(b.school) === schoolOf_(school) && (b.kind === '무기한' || (b.start <= date && date <= b.end));
  })[0] || null;
}

function banMessage_(b) {
  if (b.kind === '무기한') return '점심시간에 체육관을 이용할 수 없는 학생이에요';
  return b.days + '일간 체육관을 이용할 수 없는 학생이에요 (' + fmtKo_(b.end) + '까지)';
}

/* ---------- Firestore 기록 읽기·쓰기 (기존 필드 순서 유지) ---------- */
// '함께하는 학생' 열: "30102 김철수, 30103 이영희"
function othersText_(members) {
  return JSON.stringify(members.slice(1));
}
function parseOthers_(s) {
  if (String(s).trim().charAt(0) === '[') return JSON.parse(s).map(function (m) { return { school: schoolOf_(m.school), id: String(m.id), name: String(m.name) }; });
  return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) {
    const i = x.indexOf(' ');
    return i < 0 ? { id: x, name: '' } : { id: x.slice(0, i), name: x.slice(i + 1).trim() };
  }).filter(function (m) { return /^\d{5}$/.test(m.id); });
}

function readReservations_(withPhoto) {
  const sh = sheet_(CONFIG.SHEET_RESERVE);
  if (tableRows_(sh).length < 2) return [];
  const width = HEADERS.reserve.length;
  const values = tableRows_(sh).slice(1).map(function (row) { return row.slice(0, width); });
  const out = [];
  values.forEach(function (v, i) {
    const code = normCode_(cellText_(v[RC.CODE]));
    const date = cellDate_(v[RC.DATE]);
    const repId = cellText_(v[RC.REP_ID]);
    if (!code || !date || !repId) return;
    const members = [{ school: schoolOf_(cellText_(v[RC.SCHOOL])), id: repId, name: cellText_(v[RC.REP_NAME]) }].concat(parseOthers_(cellText_(v[RC.OTHERS])));
    const r = {
      row: i + 2, key: date + '#' + code, code: code, date: date, createdAt: cellStamp_(v[RC.CREATED]), place: cellText_(v[RC.PLACE]),
      type: cellText_(v[RC.TYPE]), members: members, status: cellText_(v[RC.STATUS]) || '예약', updatedAt: cellStamp_(v[RC.UPDATED]),
      reason: cellText_(v[RC.REASON])
    };
    try { r.team = JSON.parse(cellText_(v[RC.TEAM]) || 'null'); } catch(e) { r.team = null; }
    if (r.status === '동의 대기' && (!r.team || Number(r.team.expiresAt) <= Date.now())) r.status = '동의 만료';
    if (withPhoto) { r.photoUrl = cellText_(v[RC.PHOTO]); r.thumb = cellText_(v[RC.THUMB]); }
    out.push(r);
  });
  return out;
}

function publicRes_(r, withPhoto) {
  const o = { key: r.key, code: r.code, createdAt: r.createdAt, date: r.date, place: r.place, type: r.type, members: r.members, status: r.status, updatedAt: r.updatedAt, reason: r.reason || '' };
  if (r.team) { o.teamCode = r.team.code; o.approvedCount = r.team.approvals.length; o.expiresAt = r.team.expiresAt; }
  if (withPhoto) { o.photoUrl = r.photoUrl || ''; o.thumb = r.thumb || ''; }
  return o;
}

// key = "이용일#예약번호" — 같은 번호가 여러 줄이면 '예약' 상태를 우선
function findReservation_(key) {
  const k = String(key || '').trim();
  if (!k) return null;
  const list = readReservations_(false).filter(function (r) { return r.key === k; });
  return list.filter(function (r) { return r.status === '예약'; })[0] || list[0] || null;
}

function setStatus_(row, status, reason) {
  patchRow_(CONFIG.SHEET_RESERVE, row, RC.STATUS, [status, stamp_(), safe_(reason || '')]);
}

function readInspections_() {
  const sh = sheet_(CONFIG.SHEET_INSPECTION);
  const out = {};
  if (tableRows_(sh).length < 2) return out;
  tableRows_(sh).slice(1).forEach(function (v) {
    const d = cellDate_(v[0]);
    if (!d) return;
    const items = {};
    INSPECT_ITEMS.forEach(function (it, i) { items[it.key] = cellText_(v[3 + i]); });
    out[d] = { inspector: cellText_(v[2]), items: items, memo: cellText_(v[8]), savedAt: cellStamp_(v[1]) };
  });
  return out;
}

function readSettings_() {
  const sh = sheet_(CONFIG.SHEET_SETTINGS);
  if (tableRows_(sh).length < 2) return { notices: normNotices_(DEFAULT_NOTICES), restCapacity: CONFIG.DEFAULT_REST_CAPACITY, regulations: DEFAULT_REGULATIONS };
  const rows = tableRows_(sh).slice(1);
  const notices = [], regulations = [];
  let restCapacity = CONFIG.DEFAULT_REST_CAPACITY;
  rows.forEach(function (r) {
    const type = cellText_(r[0]), text = cellText_(r[1]), size = cellText_(r[2]);
    if (type === '휴식정원') { const n = Math.round(Number(text)); if (n >= 0) restCapacity = n; return; }
    if (type === '규정') { try { regulations.push(JSON.parse(text)); } catch(e) {} return; }
    if (type === '정원') return; // 이전 버전 설정은 무시
    if (text && (type === '공지' || type === '')) notices.push({ size: (size === '긴 바' || size === 'long') ? 'long' : 'short', text: text });
  });
  return { notices: normNotices_(notices), restCapacity: restCapacity, regulations: regulations.length ? regulations : DEFAULT_REGULATIONS };
}

function writeSettings_(notices, restCapacity, regulations) {
  regulations = regulations || readSettings_().regulations;
  const name = CONFIG.SHEET_SETTINGS;
  const rows = [['휴식정원', String(restCapacity), '휴식 최대 인원']]
    .concat(notices.map(function (n) { return ['공지', safe_(n.text), SIZE_LABEL[n.size]]; }))
    .concat(regulations.map(function(r) { return ['규정', JSON.stringify(r), '']; }));
  const previous = tableRows_(name).length;
  rows.forEach(function (row, i) { writeText_(name, i + 2, row); });
  for (let row = rows.length + 2; row <= previous; row++) writeText_(name, row, ['', '', '']);
}

function normNotices_(list) {
  return (Array.isArray(list) ? list : []).map(function (n) {
    const obj = (typeof n === 'string') ? { size: 'short', text: n } : (n || {});
    const size = obj.size === 'long' ? 'long' : 'short';
    let text = String(obj.text || '').trim();
    if (size === 'short') text = text.replace(/\s*\n\s*/g, ' ');
    return { size: size, text: text.slice(0, NOTICE_MAX[size]) };
  }).filter(function (n) { return n.text; }).slice(0, 10);
}

/* ---------- 날짜 ---------- */
function today_() { return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd'); }
function stamp_() { return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm'); }
function utc_(s) { const p = s.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
function addDays_(s, n) { const d = utc_(s); d.setUTCDate(d.getUTCDate() + n); return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd'); }
function isWeekend_(s) { const w = utc_(s).getUTCDay(); return w === 0 || w === 6; }
function nextSchoolDay_(s) { let d = addDays_(s, 1); while (isWeekend_(d)) d = addDays_(d, 1); return d; }
function addSchoolDays_(start, n) { let d = start; for (let i = 0; i < n; i++) d = nextSchoolDay_(d); return d; }
function fmtKo_(s) { const d = utc_(s); return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 (' + '일월화수목금토'.charAt(d.getUTCDay()) + ')'; }

// 셀 값을 문자열로 통일 (시트가 날짜·숫자로 자동 변환해도 안전하게)
function cellText_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function cellDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  return cellText_(v).slice(0, 10);
}
function cellStamp_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm');
  return cellText_(v);
}

/* ---------- 유틸 ---------- */
function sheet_(name) { return name; }

// 모든 값을 '텍스트 서식'으로 기록 → 날짜·학번·예약번호(01)가 숫자로 바뀌지 않음
function appendText_(name, row) {
  const index = tableRows_(name).length + 1;
  writeText_(name, index, row);
  return index;
}
function writeText_(name, index, values) {
  const rows = tableRows_(name);
  rows[index - 1] = values.map(function (value) { return value == null ? '' : String(value); });
  storeRequest_.dirty[name + '/' + index] = rows[index - 1];
}

function people_(list) { return list.reduce(function (n, r) { return n + r.members.length; }, 0); }

function checkDate_(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(utc_(date).getTime()) || addDays_(date, 0) !== date) throw new Error('날짜 형식이 올바르지 않습니다.');
}

// 비밀번호는 스크립트 속성에만 저장. 기존 단일 속성은 선생님 인증 호환용.
function adminPasswords_() {
  const props = PropertiesService.getScriptProperties();
  return {teacher:String(props.getProperty('ADMIN_PASSWORD1') || props.getProperty('ADMIN_PASSWORD') || '').trim(), operator:String(props.getProperty('ADMIN_PASSWORD2') || '').trim()};
}

// route_ holds the script lock across this read/modify/write operation.
// Store one JSON property so attempts survive reloads and apply to every client.
function checkPassword_(input, requiredRole) {
  const props = PropertiesService.getScriptProperties();
  const passwords = adminPasswords_();
  if (!passwords.teacher && !passwords.operator) throw new Error('관리자 비밀번호가 설정되지 않았습니다.');
  if (passwords.teacher && passwords.teacher === passwords.operator) throw new Error('선생님과 어드민의 비밀번호는 서로 달라야 합니다.');
  const key = 'ADMIN_LOGIN_STATE';
  const state = JSON.parse(props.getProperty(key) || '{"failures":0,"lockedUntil":0}');
  const now = new Date().getTime();
  if (state.lockedUntil > now) {
    throw adminLoginError_(3, state.lockedUntil);
  }
  if (state.lockedUntil) state.failures = 0;
  const value = String(input || '');
  const role = passwords.teacher && value === passwords.teacher ? 'teacher' : passwords.operator && value === passwords.operator ? 'operator' : '';
  if (role) {
    if (state.failures || state.lockedUntil) props.setProperty(key, '{"failures":0,"lockedUntil":0}');
    if (requiredRole !== 'any' && role !== (requiredRole || 'teacher')) throw new Error('이 작업을 수행할 권한이 없습니다.');
    return role;
  }
  const failures = (Number(state.failures) || 0) + 1;
  const lockedUntil = failures >= 3 ? now + 10 * 60000 : 0;
  props.setProperty(key, JSON.stringify({ failures: failures, lockedUntil: lockedUntil }));
  throw adminLoginError_(failures, lockedUntil);
}

function adminLoginError_(failures, lockedUntil) {
  const error = new Error('[' + failures + '/3] 3회 이상 틀리면 관리자 페이지가 10분간 잠깁니다.');
  error.code = 'ADMIN_LOGIN'; error.failures = failures; error.lockedUntil = lockedUntil;
  return error;
}

function withLock_(fn) { return fn(); }

// 학생이 '=' 등으로 시작하는 값을 넣어 수식이 실행되는 것을 막음 (읽을 때는 앞의 ' 가 자동으로 빠짐)
function safe_(v) { return v; } // Firestore stores strings without evaluating spreadsheet formulas.

function errMsg_(err) { return (err && err.message) ? err.message : String(err); }
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Firestore persistence for the existing reservation field layout.
 * Each row is a separate private document. All changed rows and a revision
 * precondition are committed together so partial updates never become visible.
 * Google Apps Script executes as the project owner with the datastore scope.
 */
const FIRESTORE_PROJECT = 'naeson-gym-reservation-fa397';
const FIRESTORE_DATABASE = 'projects/' + FIRESTORE_PROJECT + '/databases/(default)';
const FIRESTORE_ROOT = 'https://firestore.googleapis.com/v1/' + FIRESTORE_DATABASE;
const TABLE_COLLECTIONS = {
  '예약': 'reservations', '점검기록': 'inspections',
  '이용제한': 'bans', '휴관일': 'closures', '설정': 'settings', '전체공지': 'announcements'
};
let storeRequest_ = null;

function firestoreRequest_(method, path, body, allowMissing) {
  const response = UrlFetchApp.fetch(FIRESTORE_ROOT + path, {
    method: method,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    contentType: 'application/json',
    payload: body === undefined ? undefined : JSON.stringify(body),
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  if (allowMissing && code === 404) return null;
  const data = JSON.parse(response.getContentText() || '{}');
  if (code < 200 || code >= 300) {
    if (code === 409 || code === 412) throw new Error('다른 요청이 먼저 저장되었습니다. 현황을 새로 불러온 뒤 다시 시도하세요.');
    // Do not return tokens or the raw Google response to students.
    throw new Error('Firestore 저장소 연결 오류 (' + code + '). 관리자에게 문의하세요.');
  }
  return data;
}

function beginStore_() {
  const revision = firestoreRequest_('get', '/documents/internal/revision', undefined, true);
  storeRequest_ = { tables: {}, dirty: {}, revision: revision ? revision.updateTime : null };
}

function tableRows_(name) {
  if (!storeRequest_) throw new Error('서버 요청이 시작되지 않았습니다.');
  const collection = TABLE_COLLECTIONS[name];
  if (!collection) throw new Error('알 수 없는 기록 종류입니다.');
  if (storeRequest_.tables[name]) return storeRequest_.tables[name];
  const rows = [[]]; // Row 1 remains reserved for the legacy column headings.
  let pageToken = '';
  do {
    const page = firestoreRequest_('get', '/documents/' + collection + '?pageSize=100' +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
    (page.documents || []).forEach(function (document) {
      const row = Number(document.name.split('/').pop());
      if (!Number.isInteger(row) || row < 2) return;
      const values = (((document.fields || {}).cells || {}).arrayValue || {}).values || [];
      rows[row - 1] = values.map(function (value) { return value.stringValue || ''; });
    });
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  for (let i = 1; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  storeRequest_.tables[name] = rows;
  return rows;
}

function patchRow_(name, index, column, values) {
  const row = (tableRows_(name)[index - 1] || []).slice();
  values.forEach(function (value, i) { row[column + i] = value; });
  writeText_(name, index, row);
}

function commitStore_() {
  const keys = Object.keys(storeRequest_.dirty);
  if (!keys.length) return;
  const writes = keys.map(function (key) {
    const split = key.lastIndexOf('/');
    const table = key.slice(0, split), row = key.slice(split + 1);
    return { update: {
      name: FIRESTORE_DATABASE + '/documents/' + TABLE_COLLECTIONS[table] + '/' + row,
      fields: { cells: { arrayValue: { values: storeRequest_.dirty[key].map(function (value) {
        return { stringValue: String(value == null ? '' : value) };
      }) } } }
    } };
  });
  if (writes.length > 499) throw new Error('한 번에 변경할 수 있는 기록 수를 초과했습니다. 관리자에게 문의하세요.');
  writes.push({
    update: { name: FIRESTORE_DATABASE + '/documents/internal/revision', fields: {
      changedAt: { timestampValue: new Date().toISOString() }
    } },
    currentDocument: storeRequest_.revision ? { updateTime: storeRequest_.revision } : { exists: false }
  });
  firestoreRequest_('post', '/documents:commit', { writes: writes });
}

/* Separate announcement records; preview uses the original reservation handlers and storage. */
function annState_(){
 const rows=tableRows_('전체공지'), control=rows[1]||[];
 const items=rows.slice(2).map(function(r,i){return {id:r[0],title:r[1],text:r[2],createdAt:r[3],popup:r[4]==='1',image:r[5]||'',revision:r[6]||'legacy',editedAt:r[7]||'',row:i+3};}).filter(function(n){return n.id;}).reverse();
 const paused=control[0]==='paused',reason=control[1]||'';
 // Legacy rows have a reason but no notice ID. Match only an identical title,
 // never substitute an unrelated newly published ordinary announcement.
 const legacy=paused&&!control[2]&&!control[3]?items.find(function(n){return n.title===reason;}):null;
 const noticeId=paused?(control[2]||(legacy?legacy.id:'')):'';
 return {paused:paused,reason:reason,items:items,noticeId:noticeId,version:paused?(control[3]||('legacy:'+noticeId+':'+reason)):''};
}
function annPublic_(){const a=annState_();return {announcementSupport:true,announcementEditSupport:true,reservationPaused:a.paused,pauseReason:a.reason,pauseNoticeId:a.noticeId,pauseVersion:a.version,announcements:a.items.map(function(n){return {id:n.id,title:n.title,text:n.text,createdAt:n.createdAt,popup:n.popup,hasImage:!!n.image,revision:n.revision,editedAt:n.editedAt};})};}
function ensureOpen_(p){
 const a=annState_();
 if(a.paused&&(p.previewAccepted!==true||p.previewVersion!==a.version)){
   const e=new Error('현재 필수 이용 안내를 확인하고 웹앱 사용해보기를 선택하세요.');e.code='PREVIEW_REQUIRED';throw e;
 }
}
function announcementImage_(p){const n=annState_().items.find(function(x){return x.id===String(p.id||'');});if(!n)throw new Error('공지를 찾을 수 없습니다.');return {ok:true,image:n.image};}
function announcementAdmin_(p){checkPassword_(p.password,'operator');return {ok:true,...annPublic_()};}
function publishAnnouncement_(p){
 checkPassword_(p.password,'operator');
 if(typeof p.popup!=='boolean'||typeof p.pause!=='boolean'||p.popup===p.pause)throw new Error('게시 옵션을 하나만 선택하세요.');
 const title=String(p.title||'').trim(), body=String(p.text||'').trim(), image=String(p.image||'');
 if(!title||title.length>100||!body||body.length>3000)throw new Error('제목 1~100자, 내용 1~3000자를 입력하세요.');
 if(image&&(image.length>240000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)))throw new Error('공지 이미지 형식 또는 크기를 확인하세요.');
 const id=Utilities.getUuid();
 writeText_('전체공지',Math.max(3,tableRows_('전체공지').length+1),[id,title,body,stamp_(),p.popup===true?'1':'0',image,Utilities.getUuid(),'']);
 if(p.pause===true)writeText_('전체공지',2,['paused',title,id,Utilities.getUuid()]);
 return {ok:true,...annPublic_()};
}
function editAnnouncement_(p){
 checkPassword_(p.password,'operator');
 const a=annState_(),n=a.items.find(function(x){return x.id===String(p.id||'');});
 if(!n)throw new Error('공지를 찾을 수 없습니다.');
 if(String(p.expectedRevision||'')!==n.revision)throw new Error('공지가 변경되었습니다. 공지 목록을 다시 열어 주세요.');
 if(typeof p.popup!=='boolean'||typeof p.pause!=='boolean'||p.popup===p.pause)throw new Error('게시 옵션을 하나만 선택하세요.');
 const title=String(p.title||'').trim(),body=String(p.text||'').trim();
 if(!title||title.length>100||!body||body.length>3000)throw new Error('제목 1~100자, 내용 1~3000자를 입력하세요.');
 if(!['keep','replace','remove'].includes(p.imageAction))throw new Error('이미지 처리 방법을 확인하세요.');
 const image=p.imageAction==='keep'?n.image:p.imageAction==='remove'?'':String(p.image||'');
 if(p.imageAction==='replace'&&(!image||image.length>240000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)))throw new Error('공지 이미지 형식 또는 크기를 확인하세요.');
 const active=a.paused&&a.noticeId===n.id;
 // Existing disabled ordinary popups stay disabled; release/switch is explicit.
 const popup=!p.pause&&(active||n.popup);
 if(p.pause&&a.paused&&!active&&String(p.expectedPauseVersion||'')!==a.version)throw new Error('필수 안내가 변경되었습니다. 공지 목록을 다시 열어 주세요.');
 if(active&&!p.pause&&String(p.expectedPauseVersion||'')!==a.version)throw new Error('필수 안내가 변경되었습니다. 공지 목록을 다시 열어 주세요.');
 if(active&&p.pause&&String(p.expectedPauseVersion||'')!==a.version)throw new Error('필수 안내가 변경되었습니다. 공지 목록을 다시 열어 주세요.');
 writeText_('전체공지',n.row,[n.id,title,body,n.createdAt,popup?'1':'0',image,Utilities.getUuid(),stamp_()]);
 if(p.pause)writeText_('전체공지',2,['paused',title,n.id,Utilities.getUuid()]);
 else if(active)writeText_('전체공지',2,['open','','','']);
 return {ok:true,...annPublic_()};
}
function setMaintenance_(p){
 checkPassword_(p.password,'operator');
 if(typeof p.paused!=='boolean')throw new Error('중단 여부를 선택하세요.');
 if(!p.paused&&p.expectedVersion!==undefined&&String(p.expectedVersion)!==annState_().version)throw new Error('필수 안내가 변경되었습니다. 공지 화면을 다시 열어 확인하세요.');
 const id=String(p.noticeId||''),notice=p.paused&&id?annState_().items.find(function(n){return n.id===id;}):null;
 if(p.paused&&id&&!notice)throw new Error('선택한 필수 공지를 찾을 수 없습니다.');
 const reason=notice?notice.title:(String(p.reason||'').trim().slice(0,100)||'체육관 사용 승인 전입니다.');
 writeText_('전체공지',2,p.paused?['paused',reason,notice?notice.id:'',Utilities.getUuid()]:['open','','','']);
 return {ok:true,...annPublic_()};
}
function setPopup_(p){checkPassword_(p.password,'operator');const n=annState_().items.find(function(x){return x.id===String(p.id||'');});if(!n)throw new Error('공지를 찾을 수 없습니다.');patchRow_('전체공지',n.row,4,[p.popup===true?'1':'0']);patchRow_('전체공지',n.row,6,[Utilities.getUuid()]);return {ok:true,...annPublic_()};}

function deleteAnnouncement_(p){
 checkPassword_(p.password,'operator');
 const n=annState_().items.find(function(x){return x.id===String(p.id||'');});
 if(!n)throw new Error('공지를 찾을 수 없습니다.');
 // Preserve all other rows and the independent reservation notice setting.
 writeText_('전체공지',n.row,['','','','','','','','']);
 return {ok:true,...annPublic_()};
}
