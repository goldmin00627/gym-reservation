"""Build an offline preview from the actual app; never contact production APIs."""
from pathlib import Path
import argparse,base64,json,re,subprocess,tempfile
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--output',default='/mnt/data/Gym_UI_Refined_Preview.html');args=parser.parse_args()
s=(root/'public/index.html').read_text()
config=re.search(r'tailwind.config\s*=\s*({[\s\S]*?});',s).group(1)
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp);(tmp/'config.cjs').write_text('module.exports='+config)
    (tmp/'input.css').write_text('@tailwind base;\n@tailwind components;\n@tailwind utilities;')
    subprocess.run([str(root/'node_modules/.bin/tailwindcss'),'-i',str(tmp/'input.css'),'-c',str(tmp/'config.cjs'),'--content',str(root/'public/index.html'),'--minify','-o',str(tmp/'output.css')],cwd=root,check=True,capture_output=True)
    css=(tmp/'output.css').read_text()
s=re.sub(r'<script src="[^"]*"[^>]*></script>','',s)
s=re.sub(r'<link rel="stylesheet"[^>]*>','',s)
bootstrap="""window.tailwind={};window.GYM_CONFIG={GAS_URL:'https://script.google.com/macros/s/PREVIEW_ONLY/exec',SCHOOL_NAME:'내손중고등학교'};
window.__GYM_UI_PREVIEW__=true;
window.fetch=async(_url,options)=>{
  const p=JSON.parse(options.body);let result={ok:true};
  if(p.action==='public')result={ok:true,today:'2026-12-18',days:['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25'].map(date=>({date,occupancy:{},closed:date==='2026-12-25'})),notices:['예약한 날짜와 시간을 지켜 주세요.','이용한 교구를 정리하고 쓰레기를 가져가 주세요.'],teamConsent:true,randomRules:true,schoolLevels:true,courtLayouts:true,announcements:[{id:'virtual-a',title:'가상 공지 · 체육관 이용 안내',text:'화면 확인을 위한 가상 공지입니다. 실제 운영 공지나 학생 자료가 아닙니다.',createdAt:'2026.12.18',hasImage:false},{id:'virtual-b',title:'가상 공지 · 예약 방법',text:'날짜와 장소를 선택한 뒤 학생 정보와 동의 항목을 확인해 주세요.',createdAt:'2026.12.17',hasImage:false}]};
  else if(p.action==='studentAuthConfig')result={ok:true,enabled:false,registrationEnabled:false};
  else if(p.action==='ruleChallenge')result={ok:true,token:'virtual-rule',text:'가상 규정: 체육관 이용 수칙을 지키겠습니다.',expiresAt:Date.now()+3600000};
  else if(p.action==='checkBan')result={ok:true,banned:false};
  else result={ok:false,error:'가상 미리보기에서는 이 요청을 저장하지 않습니다.'};
  return {ok:true,json:async()=>result};
};
"""
s=s.replace('<script>','<script>'+bootstrap+'</script><style>'+css+'</style><script>',1)
board=(root/'public/board-media.js').read_text()
s=s.replace('<script>\n/* ============================================================','<script>'+board+'</script><script>\n/* ============================================================',1)
s=s.replace('  <!-- 헤더 -->','<p id="previewLabel" style="padding-top:12px;font-size:12px;color:rgb(var(--sub))">가상 화면 미리보기 · 실제 데이터 전송 없음</p>\n  <!-- 헤더 -->',1)
for name in ['favicon.ico','favicon-16.png','favicon-32.png','favicon-48.png','favicon-192.png','favicon-512.png','apple-touch-icon.png']:
    mime='image/x-icon' if name.endswith('.ico') else 'image/png'
    s=s.replace('/'+name+'?v=20261216','data:'+mime+';base64,'+base64.b64encode((root/'public'/name).read_bytes()).decode())
s=s.replace('</body>',"<script>document.querySelectorAll('input[type=file]').forEach(input=>input.disabled=true);</script></body>")
output=Path(args.output);output.parent.mkdir(parents=True,exist_ok=True);output.write_text(s)
print(output)
