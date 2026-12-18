from pathlib import Path
p=Path('public/index.html');s=p.read_text()
for file,start,end in [('public/student-account.js','// STUDENT_ACCOUNT_START','// STUDENT_ACCOUNT_END'),('public/student-account.css','/* ACCOUNT_STYLE_START */','/* ACCOUNT_STYLE_END */')]:
 a=s.index(start);b=s.index(end,a)+len(end);s=s[:a]+start+'\n'+Path(file).read_text()+'\n'+end+s[b:]
a=s.index('<dialog id="studentAccountPanel"');b=s.index('</dialog>',a)+len('</dialog>');s=s[:a]+Path('public/student-account-panel.html').read_text().strip()+s[b:]
p.write_text(s)
