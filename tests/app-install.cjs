const fs=require('fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('public/index.html','utf8');
for(const marker of ['id="installBanner"','id="installMenuButton"','beforeinstallprompt','serviceWorker.register','rel="manifest"'])assert(!html.includes(marker),marker+' must be removed');
for(const file of ['public/app-install.js','public/manifest.webmanifest','public/sw.js'])assert(!fs.existsSync(file));
assert(html.includes('favicon-32.png'),'existing site favicon preserved');
console.log('PASS install banner/menu/prompt/manifest/worker removed; favicon retained');
