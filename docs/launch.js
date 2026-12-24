// This page includes only the mod. The browser requests the publisher's live
// entry document and public assets with no credentials. Never store a copy.
;(async()=>{
 const source='https://vitrilx.github.io/'
 try{
  if(!isSecureContext||!crypto.subtle)throw Error('Open this page over HTTPS or localhost.')
  const url=new URL(location.href)
  const code=/^#coach=([A-F0-9-]{39})$/i.exec(url.hash)?.[1]
  if(code){history.replaceState(null,'',url.pathname);window.__ccJoin=code}
  window.__ccPage=url.href.split(/[?#]/)[0]
  const prefix=new URL('.',url).pathname
  const current=await fetch(source,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})
  if(!current.ok||!current.headers.get('Content-Type')?.includes('text/html'))throw Error('Original game unavailable.')
  const html=await current.text()
  if(!/Retro Bowl Ultimate/i.test(html))throw Error('The publisher’s start page has changed.')
  const file=new URL('./connected-coach.js?v=2',location.href)
  await new Promise((ok,no)=>{
   const s=document.createElement('script');s.onload=ok;s.onerror=()=>no(Error('Could not load the multiplayer add-on.'))
   s.src=file.href;document.head.append(s)
  })
  // Root-relative paths belong to the live game. Resolve just its public
  // resource requests to the same publication the player chose to launch.
  function original(input){
   let x
   try{x=new URL(input,document.baseURI)}catch{return null}
   if(x.origin===new URL(source).origin)return x.href
   if(x.origin!==location.origin||!/^https?:$/.test(x.protocol)&&x.protocol!=='file:')return null
   if(x.pathname.startsWith(prefix))x.pathname=x.pathname.slice(prefix.length-1)
   if(!/^\/(?:online|game-packs|game|html5game|assets|beta|fonts|logos|images|data|css|js|sprites|teams|rosters|college|nfl|static|mods|sounds|portraits)\//i.test(x.pathname)&&
    !/\.(?:ini|json|js|png|jpe?g|webp|svg|gif|txt|csv|dat|ttf|woff2?|xml|fnt|atlas|bin|css|lang|tsv|webmanifest|mp4|webm)$/i.test(x.pathname))return null
   const target=new URL(source);target.pathname=x.pathname;target.search=x.search;return target.href
  }
  const nativeFetch=window.fetch.bind(window)
  window.fetch=function(input,options){
   const method=options?.method||input?.method||'GET'
   const asset=/^(GET|HEAD)$/i.test(method)&&original(input?.url||input)
   if(!asset)return nativeFetch(input,options)
   return nativeFetch(asset,{method,credentials:'omit',mode:'cors',signal:options?.signal,referrerPolicy:'no-referrer'})
  }
  const open=XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open=function(verb,path,...rest){
   const target=/^(GET|HEAD)$/i.test(verb)&&original(path)
   return open.call(this,verb,target||path,...rest)
  }
  for(const [Type,k] of [[HTMLImageElement,'src'],[HTMLScriptElement,'src'],[HTMLLinkElement,'href'],[HTMLSourceElement,'src'],[HTMLMediaElement,'src']]){
   const proto=Type.prototype,desc=Object.getOwnPropertyDescriptor(proto,k),attr=proto.setAttribute
   const map=(el,val)=>{
    const resource=original(val)
    if((resource||String(val).startsWith(source))&&Type===HTMLImageElement&&!el.hasAttribute('crossorigin'))el.crossOrigin='anonymous'
    return resource||val
   }
   if(desc?.set&&desc.configurable)Object.defineProperty(proto,k,{...desc,set(value){desc.set.call(this,map(this,value))}})
   proto.setAttribute=function(key,v){return attr.call(this,key,String(key).toLowerCase()===k?map(this,v):v)}
  }
  // The publisher replaces the startup document when loading the game.
  // Resolve parser-created tags from both documents at their original URL.
  const write=document.write.bind(document)
  document.write=function(...parts){
   const markup=parts.join('')
   if(!/^\s*(?:<!doctype\s+html|<html|<head)/i.test(markup))return write(markup)
   return write(markup.replace(/<head(?:\s[^>]*)?>/i,head=>head+'<base href="'+source+'"><meta name="referrer" content="no-referrer">'))
  }
  document.open();document.write(html);document.close()
 }catch(e){
  const msg=document.querySelector('#msg');if(msg)msg.textContent='Could not open the original game. '+e.message
  const button=document.querySelector('button');if(button)button.hidden=false
 }
})()
