import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const read=n=>readFileSync('src/'+n,'utf8')
const content=['boot','world-live','recruit-live','lineups','settle','duel','runtime','codec','merge','claim','league','pair','wire','session','menu'].map(n=>{
 const exp=[]
 const src=read(n+'.js').replace(/^import (\{.*?\}) from ['"]\.\/(.*?).js['"];?$/gm,(_,names,module)=>'const '+names+'=modules["'+module+'"];').replace(/^export ((?:async )?function (\w+))/gm,(_,declaration,name)=>{exp.push(name);return declaration})
 return 'modules["'+n+'"]=(()=>{\n'+src+'\nreturn {'+exp.join(',')+'}})();'
}).join('\n')
const code=`// Connected Coach • This add-on contains no original game files.
;(()=>{
'use strict';
if (window!==window.top || !(location.origin==='https://vitrilx.github.io'||window.__ccPage===location.href.split(/[?#]/)[0]||['localhost','127.0.0.1'].includes(location.hostname)))return;
if(window.__coachPanel?.element?.isConnected){window.__coachPanel.show();return}
if(window.__coachLoading)return;
window.__coachLoading=true;
const modules=Object.create(null);
${content}
function mountIfReady(){
 if(!document.body||!window.RBC27||!window.RBC27Saves||!window.RBSaveStorage||!window.RBC27Home)return;
 if(window.RBC27Home.state?.ready===false)return;
 if([...document.querySelectorAll('button')].some(b=>b.textContent.trim().toUpperCase()==='TAP TO START'&&b.getClientRects().length))return;
 clearInterval(check);
 window.__coachLoading=false;
 window.__coachPanel=modules.menu.mount(${JSON.stringify(read('coach.css'))})
}
const check=setInterval(mountIfReady,350);mountIfReady();
})();\n`
new Script(code)
mkdirSync('docs',{recursive:true})
writeFileSync('docs/connected-coach.js',code)
new Script(read('launch.js'))
for(const n of ['index.html','launch.js'])writeFileSync('docs/'+n,read(n))
writeFileSync('docs/.nojekyll','')
console.log('Built the browser launcher and multiplayer add-on in docs/.')
