import { DESKTOP_TOUCH_CSS, DESKTOP_TOUCH_HTML, DESKTOP_TOUCH_JS } from '../server/desktop-touch.js';

/** Served exclusively by the authenticated, same-origin owner route. */
export function serverBrowserView(endpoint: string, options: { live?: boolean } = {}): string {
  if (!/^\/api\/server-browser(?:\/[\w-]+)?$/.test(endpoint)) throw new Error('Invalid browser endpoint.');
  if (options.live) return liveChromeView(endpoint);
  return fallbackChromeView(endpoint);
}

function liveChromeView(endpoint: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Chrome</title><style>
*{box-sizing:border-box}[hidden]{display:none!important}
html,body{height:100dvh;margin:0;overflow:hidden;background:#202124;color:#e8eaed;font:12px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
body{display:flex;flex-direction:column}
#stage{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;background:#202124}
#screen{flex:1;min-height:0;width:100%;height:100%;overflow:hidden;background:#202124}
#screen > div{background:#202124!important}
#overlay{position:absolute;inset:0;display:grid;place-items:center;padding:20px;background:#202124;z-index:5;text-align:center}
.ov-card{display:flex;flex-direction:column;align-items:center;gap:10px;max-width:380px}
.ov-spinner{width:28px;height:28px;border-radius:50%;border:2.5px solid #3c4043;border-top-color:#8ab4f8;animation:spin .85s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.ov-title{font-size:14px;font-weight:500;color:#e8eaed}
.ov-msg{font-size:12px;color:#9aa0a6;line-height:1.5;overflow-wrap:anywhere}
.ov-msg[data-error=true]{color:#f28b82}
.ov-actions{display:flex;gap:8px;margin-top:4px}
.bar{flex:none;height:32px;display:flex;align-items:center;gap:8px;padding:0 10px;background:#292a2d;border-top:1px solid #3c4043;font-size:11px;color:#bdc1c6;z-index:4}
.status{display:inline-flex;align-items:center;gap:6px;min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dot{width:7px;height:7px;border-radius:50%;background:#8ab4f8;flex:none}
.dot[data-control=user]{background:#81c995}
.dot[data-error=true]{background:#f28b82}
button{font:inherit;cursor:pointer;border:1px solid #5f6368;border-radius:999px;background:#35363a;color:#e8eaed;padding:3px 10px;font-size:11px;line-height:1.3;white-space:nowrap}
button:hover:not(:disabled){background:#3c4043;border-color:#8ab4f8}
button:disabled{opacity:.45;cursor:default}
button:focus-visible{outline:2px solid #8ab4f8;outline-offset:1px}
#controlBtn[data-control=agent]{background:#8ab4f8;color:#202124;border-color:transparent;font-weight:600}
#controlBtn[data-control=agent]:hover:not(:disabled){filter:brightness(1.06)}
@media(max-width:420px){.bar{display:none}}
${DESKTOP_TOUCH_CSS}
</style></head><body><main id="stage"><div id="screen" tabindex="0"></div><div id="overlay"><div class="ov-card"><div id="ovSpinner" class="ov-spinner"></div><strong id="ovTitle" class="ov-title">Starting Google Chrome…</strong><span id="ovMsg" class="ov-msg">Preparing your live browser session</span><div class="ov-actions"><button id="retryBtn" type="button" hidden>Retry</button><button id="ovProfileBtn" type="button" hidden>Chrome profile</button></div></div></div></main>${DESKTOP_TOUCH_HTML}<footer class="bar"><span class="status"><i id="dot" class="dot"></i><span id="mode">Chrome · Click to interact</span></span><button id="scaleBtn" type="button" title="Toggle Fit / 1:1">Fit</button><button id="restartBtn" type="button" title="Restart Chrome">Restart</button><button id="profileBtn" type="button" title="Your Google Chrome profile">Chrome profile</button><button id="controlBtn" type="button" data-control="agent">Take control</button></footer><script type="module">
import RFB from '/api/desktop-assets/core/rfb.js';
const endpoint=${JSON.stringify(endpoint)};
const humanInputEndpoint=endpoint;
const preview=window.innerWidth<=420;
const screen=document.getElementById('screen'),overlay=document.getElementById('overlay'),ovSpinner=document.getElementById('ovSpinner'),ovTitle=document.getElementById('ovTitle'),ovMsg=document.getElementById('ovMsg'),retryBtn=document.getElementById('retryBtn'),ovProfileBtn=document.getElementById('ovProfileBtn'),dot=document.getElementById('dot'),mode=document.getElementById('mode'),controlBtn=document.getElementById('controlBtn'),scaleBtn=document.getElementById('scaleBtn'),restartBtn=document.getElementById('restartBtn'),profileBtn=document.getElementById('profileBtn');
let rfb,control='agent',closed=false,scaled=true,reconnectTimer,pollTimer,claiming=false;
${DESKTOP_TOUCH_JS}
function setOverlay(visible,title='',msg='',error=false){
  overlay.hidden=!visible;
  ovSpinner.hidden=error;
  ovTitle.textContent=title;
  ovMsg.textContent=msg;
  ovMsg.dataset.error=String(error);
  retryBtn.hidden=!error;
  ovProfileBtn.hidden=!error;
  dot.dataset.error=String(error);
}
function syncControl(next){
  control=next==='user'?'user':'agent';
  dot.dataset.control=control;
  controlBtn.dataset.control=control;
  controlBtn.textContent=control==='user'?'Return to agent':'Take control';
  mode.textContent=control==='user'?'Chrome · Your control':'Chrome · Click to interact';
  if(rfb)rfb.viewOnly=preview||(control!=='user');
}
async function fetchMeta(start=false){
  const r=await fetch(endpoint+'?meta=1'+(start?'&start=1':''),{cache:'no-store'});
  const v=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(v.error||'Chrome is unavailable');
  syncControl(v.control);
  return v;
}
async function postAction(action,args={}){
  const r=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...args})});
  const v=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(v.error||'Chrome action failed');
  return v;
}
async function claimControl(){
  if(control==='user'||claiming||preview)return;
  claiming=true;
  try{
    await postAction('take-control');
    syncControl('user');
    rfb?.focus({preventScroll:true});
  }catch(e){
    setOverlay(true,'Chrome unavailable',e.message,true);
  }finally{
    claiming=false;
  }
}
function connectStream(){
  if(closed)return;
  if(rfb){try{rfb.disconnect();}catch{}rfb=undefined;}
  const proto=location.protocol==='https:'?'wss://':'ws://';
  const socket=new WebSocket(proto+location.host+endpoint+'/vnc');
  rfb=new RFB(screen,socket,{shared:true});
  rfb.background='#202124';
  rfb.scaleViewport=scaled;
  rfb.clipViewport=!scaled;
  rfb.resizeSession=false;
  rfb.viewOnly=preview||(control!=='user');
  rfb.qualityLevel=8;
  rfb.compressionLevel=2;
  rfb.addEventListener('connect',()=>{
    setOverlay(false);
    touchControls?.connected();
    if(!preview&&control==='user'&&!touchControls?.typing)rfb.focus({preventScroll:true});
  });
  rfb.addEventListener('disconnect',()=>{
    touchControls?.disconnected();
    if(closed)return;
    setOverlay(true,'Reconnecting to Chrome…','Restoring live browser view');
    clearTimeout(reconnectTimer);
    reconnectTimer=setTimeout(boot,1500);
  });
  rfb.addEventListener('securityfailure',()=>{
    setOverlay(true,'Chrome stream rejected','Sign in again to resume browsing.',true);
  });
}
async function boot(){
  if(closed)return;
  setOverlay(true,'Starting Google Chrome…','Preparing your live browser session');
  try{
    await fetchMeta(true);
    if(!closed)connectStream();
  }catch(e){
    setOverlay(true,'Google Chrome failed to start',e.message,true);
  }
}
screen.addEventListener('pointerdown',()=>{if(control!=='user'&&!preview)void claimControl();},true);
controlBtn.onclick=async()=>{
  controlBtn.disabled=true;
  try{
    if(control==='user'){
      await postAction('return-control');
      syncControl('agent');
    }else{
      await claimControl();
    }
  }finally{
    controlBtn.disabled=false;
  }
};
scaleBtn.onclick=()=>{
  scaled=!scaled;
  scaleBtn.textContent=scaled?'Fit':'1:1';
  if(rfb){rfb.scaleViewport=scaled;rfb.clipViewport=!scaled;}
};
async function restart(){
  restartBtn.disabled=true;
  retryBtn.disabled=true;
  setOverlay(true,'Restarting Google Chrome…','Launching a fresh browser session');
  try{
    await postAction('restart');
    await fetchMeta(false);
    connectStream();
  }catch(e){
    setOverlay(true,'Google Chrome failed to start',e.message,true);
  }finally{
    restartBtn.disabled=false;
    retryBtn.disabled=false;
  }
}
restartBtn.onclick=restart;
retryBtn.onclick=restart;
function openProfile(){location.assign('/api/chrome-profile/view?returnTo='+encodeURIComponent(endpoint+'/view'));}
profileBtn.onclick=openProfile;
ovProfileBtn.onclick=openProfile;
pollTimer=setInterval(()=>{if(!closed&&!document.hidden)void fetchMeta(false).catch(()=>{});},2500);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!closed)void fetchMeta(false).catch(()=>{});});
addEventListener('pagehide',()=>{closed=true;clearTimeout(reconnectTimer);clearInterval(pollTimer);touchControls?.close();try{rfb?.disconnect();}catch{}});
boot();
</script></body></html>`;
}

function fallbackChromeView(endpoint: string): string {
  const paths: Record<string, string> = {
    back: '<path d="m14 6-6 6 6 6"/>',
    forward: '<path d="m10 6 6 6-6 6"/>',
    reload: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 18 17"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a19 19 0 0 1 0 18 19 19 0 0 1 0-18"/>',
    lock: '<rect x="6" y="10" width="12" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    hand: '<path d="M8 12V5a2 2 0 0 1 4 0v6-7a2 2 0 0 1 4 0v7-4a2 2 0 0 1 4 0v7c0 5-3 7-7 7-3 0-5-2-7-4l-3-4a2 2 0 0 1 3-2l2 2"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    more: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
    fit: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M10 17h4"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    keyboard: '<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7"/><circle cx="12" cy="12" r="3"/>',
    erase: '<path d="m9 5-7 7 7 7h11V5zM11 9l6 6m0-6-6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  };
  const icon = (name: string) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    paths[name] +
    '</svg>';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chrome</title><style>
*{box-sizing:border-box;scrollbar-width:none}::-webkit-scrollbar{display:none}[hidden]{display:none!important}
:root{--tabstrip:#dee1e6;--toolbar:#ffffff;--omnibox:#f1f3f4;--canvas:#ffffff;--surface:#ffffff;--text:#202124;--muted:#5f6368;--line:#dadce0;--hover:#e8eaed;--accent:#1a73e8;--live:#1e8e3e;color-scheme:light}
:root[data-theme=dark]{--tabstrip:#202124;--toolbar:#35363a;--omnibox:#202124;--canvas:#202124;--surface:#292a2d;--text:#e8eaed;--muted:#9aa0a6;--line:#3c4043;--hover:#3c4043;--accent:#8ab4f8;--live:#81c995;color-scheme:dark}
body{height:100dvh;margin:0;display:flex;flex-direction:column;background:var(--canvas);color:var(--text);font:13px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
button,input{font:inherit}button{cursor:pointer;color:var(--text)}button:disabled{opacity:.35;cursor:default}button,input{outline:none}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
svg{width:16px;height:16px;flex:none;color:var(--muted)}
.chrome{flex:none;background:var(--tabstrip);position:relative;z-index:2}
.tabstrip{display:flex;align-items:flex-end;gap:4px;padding:6px 8px 0;min-height:36px}
.tab{display:flex;align-items:center;gap:8px;min-width:0;max-width:220px;flex:1;height:30px;padding:0 10px;border-radius:8px 8px 0 0;background:var(--toolbar);color:var(--text);font-size:12px;font-weight:500}
.tab-title{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tab-close{display:grid;place-items:center;width:18px;height:18px;border:0;border-radius:50%;background:transparent;padding:0}
.tab-close:hover{background:var(--hover)}.tab-close svg{width:12px;height:12px}
.new-tab{display:grid;place-items:center;width:26px;height:26px;margin-bottom:2px;border:0;border-radius:50%;background:transparent}
.new-tab:hover:not(:disabled){background:var(--hover)}
.tabstrip-spacer{flex:1}
.pill{display:inline-flex;align-items:center;gap:5px;height:26px;margin-bottom:2px;padding:0 10px;border:1px solid var(--line);border-radius:999px;background:var(--toolbar);font-size:11px;font-weight:600;white-space:nowrap}
.pill:hover{background:var(--hover)}.pill svg{width:13px;height:13px}
#take{background:var(--accent);color:#fff;border-color:transparent}#take svg{color:#fff}
:root[data-theme=dark] #take{color:#202124}:root[data-theme=dark] #take svg{color:#202124}
#give::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--live)}
.navigation{display:flex;align-items:center;gap:4px;padding:6px 8px;background:var(--toolbar);border-bottom:1px solid var(--line)}
.icon-button{display:grid;place-items:center;width:28px;height:28px;border:0;border-radius:50%;background:transparent;flex:none}
.icon-button:not(:disabled):hover{background:var(--hover)}
.address{display:flex;align-items:center;gap:8px;min-width:0;flex:1;height:32px;margin:0 2px;padding:0 10px;border:1px solid transparent;border-radius:999px;background:var(--omnibox)}
.address:focus-within{background:var(--toolbar);border-color:var(--accent)}
#site-icon{display:flex}#site-icon svg{width:14px;height:14px}
#url{min-width:0;width:0;flex:1;height:30px;padding:0;border:0;background:transparent;color:var(--text);font-size:12.5px}
.menu{position:absolute;right:8px;top:72px;width:210px;padding:5px;border:1px solid var(--line);border-radius:10px;background:var(--surface);box-shadow:0 8px 28px #0004;z-index:3}
.menu button{display:flex;align-items:center;gap:10px;width:100%;border:0;border-radius:7px;padding:8px 10px;background:transparent;text-align:left;font-size:12px}
.menu button:hover{background:var(--hover)}
.notice{flex:none;margin:0;padding:6px 12px;background:var(--surface);color:var(--muted);border-bottom:1px solid var(--line);font-size:11px}
.notice[data-error=true]{color:#d93025}
:root[data-theme=dark] .notice[data-error=true]{color:#f28b82}
.canvas{min-height:0;flex:1;position:relative;overflow:auto;background:var(--canvas)}
#screen{width:100%;height:auto;display:block;touch-action:none}
.ntp{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 20px;text-align:center;background:var(--canvas)}
.ntp-logo{font-size:32px;font-weight:600;letter-spacing:-.03em;margin:0 0 22px;color:var(--text)}
.ntp-search{display:flex;align-items:center;gap:10px;width:min(480px,100%);height:44px;padding:0 16px;border:1px solid var(--line);border-radius:999px;background:var(--surface);box-shadow:0 1px 6px #00000014}
.ntp-search:focus-within{border-color:var(--accent)}
.ntp-search input{flex:1;min-width:0;border:0;background:transparent;color:var(--text);font-size:14px}
.ntp-links{display:flex;align-items:center;gap:10px;margin-top:18px;flex-wrap:wrap;justify-content:center}
.ntp-links button{border:1px solid var(--line);border-radius:999px;background:var(--surface);padding:6px 14px;font-size:12px;color:var(--muted)}
.ntp-links button:hover{background:var(--hover);color:var(--text)}
.typing{flex:none;padding:8px 10px 10px;border-top:1px solid var(--line);background:var(--surface)}
.typing-field{display:flex;align-items:center;gap:4px;padding:3px 6px;border:1px solid var(--line);border-radius:10px;background:var(--canvas)}
#text{min-width:0;flex:1;width:0;height:30px;border:0;background:transparent;color:var(--text);padding:0 6px;font-size:12px}
#text.masked{-webkit-text-security:disc}
.keybar{display:flex;align-items:center;gap:6px;margin-top:6px}
.key{min-height:24px;padding:2px 9px;border:1px solid var(--line);border-radius:6px;background:var(--canvas);font-size:10.5px;color:var(--muted)}
.key svg{width:12px;height:12px;display:block}.keybar small{color:var(--muted);font-size:10px;margin-left:auto}
</style></head><body><header class="chrome"><div class="tabstrip"><div class="tab"><span id="tab-icon">${icon('globe')}</span><span id="tab-title" class="tab-title">New Tab</span><button id="close-tab" class="tab-close" aria-label="Close tab" title="Close tab">${icon('close')}</button></div><button id="new-tab" class="new-tab" aria-label="New tab" title="New tab">${icon('plus')}</button><span class="tabstrip-spacer"></span><button id="take" class="pill">${icon('hand')}<span>Take control</span></button><button id="give" class="pill" hidden><span>Return to agent</span></button></div><nav class="navigation" aria-label="Chrome navigation"><button id="back" class="icon-button" aria-label="Back" title="Back">${icon('back')}</button><button id="forward" class="icon-button" aria-label="Forward" title="Forward">${icon('forward')}</button><button id="reload" class="icon-button" aria-label="Reload" title="Reload">${icon('reload')}</button><div class="address"><span id="site-icon">${icon('globe')}</span><input id="url" name="chrome-address" type="search" aria-label="Search or enter web address" placeholder="Search or type a URL" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" data-lpignore="true" data-1p-ignore="true"></div><button id="more" class="icon-button" aria-label="More options" aria-expanded="false" aria-controls="options">${icon('more')}</button></nav><div id="options" class="menu" hidden><button id="chrome-profile">${icon('globe')}Your Chrome profile</button><button id="viewport" aria-label="Mobile view">${icon('fit')}Fit page to view</button></div></header><p id="status" class="notice" role="status">Connecting to Chrome…</p><main id="canvas" class="canvas"><section id="empty" class="ntp"><h1 class="ntp-logo">Chrome</h1><div class="ntp-search">${icon('search')}<input id="ntpSearch" name="chrome-ntp-search" type="search" aria-label="Search or type a URL" placeholder="Search or type a URL" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" data-lpignore="true" data-1p-ignore="true"></div><div class="ntp-links"><button id="chrome-welcome" type="button">Your Google Chrome profile</button></div></section><img id="screen" alt="Chrome page" tabindex="0" hidden></main><section id="keyboard" class="typing" aria-label="Keyboard input" hidden><div class="typing-field"><input id="text" class="masked" name="chrome-field-input" type="text" aria-label="Page text input" placeholder="Tap a field on the page, then type here" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="16384" data-lpignore="true"><button id="reveal" class="icon-button" aria-label="Show typed text" aria-pressed="false">${icon('eye')}</button><button id="type" class="icon-button" aria-label="Send text" title="Send text">${icon('arrow')}</button></div><div class="keybar"><button id="tab" class="key" aria-label="Tab">Tab ↹</button><button id="enter" class="key" aria-label="Enter">Enter ↵</button><button id="erase" class="key" aria-label="Backspace">${icon('erase')}</button><small>Click page to interact · Esc to close menu</small></div></section><script>
const endpoint=${JSON.stringify(endpoint)},screen=document.getElementById('screen'),status=document.getElementById('status'),address=document.getElementById('url'),ntpSearch=document.getElementById('ntpSearch'),text=document.getElementById('text'),canvas=document.getElementById('canvas'),options=document.getElementById('options');
let control='agent',busy=false,queue=Promise.resolve(),pointer=null,live=true,fitting=false,resizeTimer,revealed=false;
function theme(){try{document.documentElement.dataset.theme=parent.document.documentElement.dataset.theme==='dark'?'dark':'light';}catch(e){}}
function message(value,error=false){status.textContent=value;status.hidden=!value;status.dataset.error=String(error);}
async function refresh(){if(busy||!live||document.hidden)return;busy=true;try{const r=await fetch(endpoint,{cache:'no-store'}),v=await r.json();if(!r.ok)throw new Error(v.error||'Chrome unavailable');control=v.control;const s=v.screenshot.state,blank=!s.url||s.url==='about:blank'||s.url.startsWith('chrome://newtab');screen.hidden=blank;document.getElementById('empty').hidden=!blank;if(!blank)screen.src='data:'+(v.screenshot.mime||'image/png')+';base64,'+v.screenshot.pngBase64;document.getElementById('take').hidden=control==='user';document.getElementById('give').hidden=control!=='user';document.getElementById('keyboard').hidden=control!=='user';['reload','close-tab','new-tab','viewport'].forEach(id=>document.getElementById(id).disabled=control!=='user');address.disabled=control!=='user';document.getElementById('back').disabled=control!=='user'||!s.canBack;document.getElementById('forward').disabled=control!=='user'||!s.canForward;document.getElementById('tab-title').textContent=blank?'New Tab':(s.title||s.url);if(document.activeElement!==address)address.value=blank?'':s.url;document.getElementById('site-icon').innerHTML=s.url.startsWith('https:')?${JSON.stringify(icon('lock'))}:${JSON.stringify(icon('globe'))};message('');theme();}catch(e){message(e.message,true);}finally{busy=false;}}
function post(action,args={}){queue=queue.then(async()=>{try{const r=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...args})}),v=await r.json();if(!r.ok)throw new Error(v.error||'Chrome action failed');await refresh();}catch(e){message(e.message,true);}});return queue;}
function menu(open){options.hidden=!open;document.getElementById('more').setAttribute('aria-expanded',String(open));}document.getElementById('more').onclick=()=>menu(options.hidden);function openChromeProfile(){location.assign('/api/chrome-profile/view?returnTo='+encodeURIComponent(endpoint+'/view'));}document.getElementById('chrome-profile').onclick=openChromeProfile;document.getElementById('chrome-welcome').onclick=openChromeProfile;document.addEventListener('click',e=>{if(!options.contains(e.target)&&!document.getElementById('more').contains(e.target))menu(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false);});
document.getElementById('take').onclick=()=>post('take-control');document.getElementById('give').onclick=()=>{text.value='';revealed=false;text.classList.add('masked');fitting=false;post('return-control');};
['back','forward','reload','close-tab','new-tab'].forEach(action=>document.getElementById(action).onclick=()=>{menu(false);post(action);});
function toUrl(raw){let url=raw.trim();if(!url)return '';if(!/^[a-z][a-z0-9+.-]*:/i.test(url)&&(!url.includes('.')&&!url.startsWith('localhost')||/\\s/.test(url)))return 'https://www.google.com/search?q='+encodeURIComponent(url);return url;}
function navigateInput(input){const url=toUrl(input.value);if(!url)return;post('navigate',{url});}
address.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();navigateInput(address);}};
ntpSearch.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const url=toUrl(ntpSearch.value);if(!url)return;if(control!=='user')post('take-control').then(()=>post('navigate',{url}));else post('navigate',{url});}};
function sendText(){const value=text.value;text.value='';revealed=false;text.classList.add('masked');document.getElementById('reveal').setAttribute('aria-pressed','false');if(value)post('type',{text:value});}document.getElementById('type').onclick=sendText;text.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();sendText();}};document.getElementById('reveal').onclick=()=>{revealed=!revealed;text.classList.toggle('masked',!revealed);document.getElementById('reveal').setAttribute('aria-pressed',String(revealed));};
document.getElementById('tab').onclick=()=>post('press',{key:'Tab'});document.getElementById('enter').onclick=()=>post('press',{key:'Enter'});document.getElementById('erase').onclick=()=>post('press',{key:'Backspace'});
function fit(){if(control!=='user')return;post('viewport',{width:Math.round(Math.max(320,Math.min(1920,canvas.clientWidth))),height:Math.round(Math.max(240,Math.min(1440,canvas.clientHeight)))});}document.getElementById('viewport').onclick=()=>{menu(false);fitting=true;fit();};window.addEventListener('resize',()=>{clearTimeout(resizeTimer);if(fitting)resizeTimer=setTimeout(fit,250);});
screen.onpointerdown=e=>{if(control!=='user')return;pointer={id:e.pointerId,x:e.clientX,y:e.clientY};screen.setPointerCapture(e.pointerId);};screen.onpointerup=e=>{if(!pointer||pointer.id!==e.pointerId||control!=='user')return;const p=pointer;pointer=null;const rect=screen.getBoundingClientRect(),dy=p.y-e.clientY;if(Math.abs(dy)>12){post('scroll',{deltaY:dy*screen.naturalHeight/rect.height});return;}post('click',{x:(e.clientX-rect.left)*screen.naturalWidth/rect.width,y:(e.clientY-rect.top)*screen.naturalHeight/rect.height});};screen.onpointercancel=()=>{pointer=null;};
screen.onkeydown=e=>{if(control!=='user'||e.isComposing)return;e.preventDefault();if(e.key.length===1&&!e.ctrlKey&&!e.metaKey)post('type',{text:e.key});else post('press',{key:(e.ctrlKey?'Control+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+e.key});};screen.addEventListener('wheel',e=>{if(control!=='user')return;e.preventDefault();post('scroll',{deltaY:Math.max(-4000,Math.min(4000,e.deltaY))});},{passive:false});window.addEventListener('pagehide',()=>{live=false;text.value='';});document.addEventListener('visibilitychange',refresh);theme();refresh();setInterval(refresh,1500);
</script></body></html>`;
}
