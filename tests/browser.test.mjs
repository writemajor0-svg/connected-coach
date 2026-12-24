import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import vm from 'node:vm'

const source=name=>readFileSync(new URL('../docs/'+name,import.meta.url),'utf8')
const folder='https://example.github.io/connected-coach/'
function page(){
 const calls=[],markup=[],scripts=[],timers=new Map()
 const elements=new Map()
 function fake(selector){
  if(elements.has(selector))return elements.get(selector)
  const el={classList:{toggle(){}},style:{},hidden:false,options:[],
   addEventListener(){},querySelectorAll(){return []},attachShadow(){return fake('root')},
   querySelector:name=>name==='#filter'?null:fake(name)}
  elements.set(selector,el);return el
 }
 const document={body:{append(){}},head:{append(el){scripts.push(el.src);el.onload()}},
   createElement:tag=>fake(tag),querySelectorAll:()=>[],baseURI:folder,
   open(){},close(){},write:s=>markup.push(s),querySelector:name=>fake(name)}
 const location=new URL(folder)
 const ctx=vm.createContext({
   document,location,isSecureContext:true,URL,crypto,TextEncoder,TextDecoder,
   history:{replaceState(a,b,path){location.href=new URL(path,location).href}},
   XMLHttpRequest:class{open(...args){calls.push(args)}},
   fetch(url,opts){calls.push([url,opts]);return new Response('<!doctype html><html><head><title>Retro Bowl Ultimate</title></head></html>',{headers:{'Content-Type':'text/html'}})},
   localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null},
   setInterval:(fn,ms)=>timers.set(ms,fn)&&ms,clearInterval:id=>timers.delete(id)
 })
 for(const type of ['Image','Script','Link','Source','Media']){
  ctx['HTML'+type+'Element']=class{set src(v){this.path=v}setAttribute(){}hasAttribute(){return false}}
 }
 ctx.top=ctx.window=ctx
 return {ctx,document,location,calls,scripts,markup,timers,fake}
}
test('Pages subdirectory keeps the invite local and resolves original assets after both writes',async()=>{
 const {ctx,location,calls,scripts,markup,document}=page()
 const invite=Array(8).fill('CAFE').join('-')
 location.hash='coach='+invite
 await vm.runInContext(source('launch.js'),ctx)
 assert.equal(location.href,folder)
 assert.equal(ctx.__ccPage,folder)
 assert.equal(ctx.__ccJoin,invite)
 assert.deepEqual(scripts,[folder+'connected-coach.js?v=2'])
 document.write('<!DOCTYPE html><html><head lang="en"></head></html>')
 assert.equal(markup.length,2)
 for(const text of markup)assert.match(text,/<base href="https:\/\/vitrilx.github.io\/">/)
 await ctx.fetch('/game-packs/example')
 await ctx.fetch('images/ball.png?v=2')
 await ctx.fetch(folder+'html5game/sprite.png')
 assert.equal(calls.length,4)
 for(const [index,suffix] of ['','game-packs/example','images/ball.png?v=2','html5game/sprite.png'].entries()){
  assert.equal(calls[index][0],'https://vitrilx.github.io/'+suffix)
  assert.equal(calls[index][1].credentials,'omit')
 }
 const img=new ctx.HTMLImageElement()
 img.src='images/logo.png'
 assert.equal(img.path,'https://vitrilx.github.io/images/logo.png')
 assert.equal(img.crossOrigin,'anonymous')
 new ctx.XMLHttpRequest().open('GET','/data/table.csv')
 assert.equal(calls.at(-1)[1],'https://vitrilx.github.io/data/table.csv')
 await ctx.fetch('https://example.net/game.js')
 assert.equal(calls.at(-1)[0],'https://example.net/game.js')
})
test('The actual shipped script waits for startup and opens the join menu without a league',()=>{
 const {ctx,fake,timers,document}=page()
 ctx.__ccPage=folder
 vm.runInContext(source('connected-coach.js'),ctx)
 const mount=timers.get(350)
 assert.ok(mount)
 Object.assign(ctx,{RBC27:{},RBC27Saves:{active:()=>0},RBSaveStorage:{},RBC27Home:{state:{ready:false}}})
 mount()
 assert.ok(!ctx.__coachPanel)
 ctx.RBC27Home.state.ready=true
 document.querySelectorAll=()=>[{textContent:'Tap to start',getClientRects:()=>[{}]}]
 mount()
 assert.ok(!ctx.__coachPanel)
 document.querySelectorAll=()=>[]
 mount()
 assert.ok(ctx.__coachPanel)
 assert.equal(timers.has(350),false)
 ctx.__coachPanel.show()
 assert.match(fake('section').innerHTML,/Host new league/)
 assert.match(fake('section').innerHTML,/Join league/)
 assert.ok(!fake('aside').hidden)
})
