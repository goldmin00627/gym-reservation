from pathlib import Path
import hashlib,sys
root=Path(sys.argv[1] if len(sys.argv)>1 else '.')
expected={'public/index.html':'ecf4118f51f4cf8a546152d5adc7da15080ec68c819c6b1a51d4b3ee1d55c54d','apps-script/Code.gs':'1f74a02c08b8cea7fd0ef0e96d7913ece0f8709c003f6c7dd9dc80c9b242ef43'}
for name,digest in expected.items():
 p=root/name
 if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=digest:
  raise SystemExit('基準不一致 / 기준 소스가 달라 덮어쓰면 안 됩니다: '+name)
print('두 기준 소스의 해시가 일치합니다. 이 검사는 파일을 수정하지 않습니다.')
