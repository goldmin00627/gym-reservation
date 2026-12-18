from pathlib import Path
p=Path('public/index.html');s=p.read_text()
for file,start,end in [('public/ui-refinement.css','/* UI_REFINEMENT_START */','/* UI_REFINEMENT_END */'),('public/ui-refinement.js','// UI_REFINEMENT_START','// UI_REFINEMENT_END')]:
 a=s.index(start);b=s.index(end,a)+len(end);s=s[:a]+start+'\n'+Path(file).read_text()+'\n'+end+s[b:]
p.write_text(s)
