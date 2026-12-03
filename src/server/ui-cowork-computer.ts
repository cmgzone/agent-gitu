/**
 * Live computer and browser activity.
 * The view is docked beside the conversation (like the workbench) so the
 * transcript stays readable and the live stream never reloads when messages
 * arrive or the chat is re-rendered.
 */
export const COWORK_COMPUTER_CSS = String.raw`
  .cw-computer-toggle[hidden],.cw-computer-dock[hidden],.cw-computer-preview[hidden],.cw-computer-foot[hidden] { display:none!important; }
  .cw-computer-dock { position:relative; flex:none; align-self:stretch; width:min(500px,44vw); display:flex; flex-direction:column; min-height:0; border:1px solid color-mix(in srgb,#159AF5 22%,var(--border)); border-radius:24px; margin-left:10px; background:var(--card); color:var(--text); box-shadow:var(--shadow); overflow:hidden; z-index:14; }
  .cw-computer-dock::before { content:''; position:absolute; inset:0 0 auto; height:2px; background:linear-gradient(90deg,#19D8F4,#159AF5 55%,#315CFF); opacity:.78; pointer-events:none; z-index:2; }
  .cw-computer-dock[data-handoff=true] { border-color:color-mix(in srgb,#159AF5 48%,var(--border2)); }
  .cw-computer-dock[data-handoff=true]::before { height:3px; opacity:1; }
  .cw-computer-dock[data-modal-open=true] { opacity:0; pointer-events:none; }
  .cw-computer-dock header { display:flex; align-items:center; gap:10px; padding:13px 14px; border-bottom:1px solid var(--border); background:color-mix(in srgb,var(--card2) 86%,var(--card)); }
  .cw-computer-dock[data-handoff=true] header { background:linear-gradient(135deg,color-mix(in srgb,#159AF5 16%,var(--card2)),color-mix(in srgb,#315CFF 10%,var(--card2))); }
  .cw-computer-brand { position:relative; width:30px; height:30px; flex:none; display:inline-flex; align-items:center; justify-content:center; border-radius:9px; background:linear-gradient(155deg,#142B62,#071127); border:1px solid rgba(58,120,255,.35); box-shadow:0 6px 14px -8px rgba(21,154,245,.6); }
  .cw-computer-brand-mark { width:22px; height:22px; border-radius:6px; display:block; }
  .cw-computer-live-dot { position:absolute; right:-2px; bottom:-2px; width:8px; height:8px; border-radius:50%; background:var(--muted); border:2px solid var(--card2); }
  .cw-computer-dock[data-live=true] .cw-computer-live-dot { background:#46E68A; box-shadow:0 0 8px #46E68A; }
  .cw-computer-dock[data-browser=true] .cw-computer-live-dot { background:#19D8F4; box-shadow:0 0 8px #19D8F4; }
  .cw-computer-dock[data-handoff=true] .cw-computer-live-dot { background:#f59e0b; box-shadow:0 0 8px #f59e0b; }
  .cw-computer-dock header > div { flex:1; min-width:0; }
  .cw-computer-eyebrow { display:block; font-size:9.5px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:color-mix(in srgb,#159AF5 82%,var(--muted)); line-height:1.2; margin-bottom:2px; }
  .cw-computer-dock strong { display:block; font-size:13px; font-weight:600; line-height:1.3; overflow-wrap:anywhere; }
  .cw-computer-dock header p { margin:4px 0 0; font-size:11.5px; line-height:1.45; color:var(--muted); overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .cw-computer-dock header button,.cw-computer-foot button { flex:none; display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:32px; padding:6px 11px; border:1px solid var(--border2); border-radius:999px; background:var(--card); color:var(--text); font:inherit; font-size:12px; font-weight:500; cursor:pointer; transition:border-color .15s ease,background .15s ease; }
  .cw-computer-dock header button:hover,.cw-computer-foot button:hover { border-color:#159AF5; background:var(--hover); }
  .cw-computer-dock header button svg,.cw-computer-foot button svg { width:14px; height:14px; flex:none; }
  .cw-computer-dock [data-close-browser] { width:32px; height:32px; min-height:32px; padding:0; border-radius:50%; }
  .cw-computer-preview { position:relative; flex:1; min-height:0; background:var(--bg); }
  .cw-computer-preview iframe { width:100%; height:100%; display:block; border:0; pointer-events:none; }
  .cw-computer-dock[data-browser=true] .cw-computer-preview iframe { pointer-events:auto; }
  .cw-computer-dock[data-browser=false] { position:absolute; top:68px; right:20px; width:min(410px,34vw); height:auto; align-self:auto; margin:0; border-radius:20px; box-shadow:0 22px 60px -16px rgba(4,10,26,.6); z-index:24; }
  .cw-computer-dock[data-browser=false] .cw-computer-preview { flex:none; display:block; width:100%; aspect-ratio:16/10; padding:0; background:#071127; }
  .cw-computer-dock[data-browser=false] .cw-computer-preview iframe { width:100%; height:100%; aspect-ratio:auto; border:0; border-radius:0; box-shadow:none; background:#071127; }
  .cw-computer-foot { flex:none; display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border-top:1px solid var(--border); background:var(--card2); font-size:12px; color:var(--muted); }
  .cw-computer-foot-status { display:inline-flex; align-items:center; gap:7px; min-width:0; color:var(--text); font-weight:600; font-size:12px; }
  .cw-computer-foot-status span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw-computer-foot-status i { width:7px; height:7px; border-radius:50%; background:#46E68A; box-shadow:0 0 6px #46E68A; flex:none; }
  .cw-computer-dock[data-handoff=true] .cw-computer-foot-status i { background:#f59e0b; box-shadow:0 0 6px #f59e0b; }
  .cw-computer-foot [data-foot-open] { flex:none; width:auto; min-height:32px; padding:6px 12px; background:linear-gradient(135deg,#159AF5,#315CFF); color:#fff; border-color:transparent; box-shadow:0 6px 16px -6px rgba(21,154,245,.6); font-weight:600; }
  .cw-computer-foot [data-foot-open]:hover { filter:brightness(1.06); background:linear-gradient(135deg,#159AF5,#315CFF); border-color:transparent; color:#fff; }
  .cw-computer-dock[data-browser=true] header > div { min-width:0; }
  .cw-computer-dock[data-browser=true] header p { display:none; }
  .cw-computer-dock.cw-browser-expanded { position:fixed; inset:12px; width:auto; height:auto; margin:0; border-radius:22px; z-index:10020; box-shadow:0 28px 96px rgba(0,0,0,.55); }
  .cw-computer-dock button:focus-visible,.cw-computer-toggle:focus-visible { outline:2px solid #159AF5; outline-offset:3px; }
  @media(min-width:1024px) { .cw:has(> .cw-computer-dock[data-browser=false]:not([hidden]):not([data-modal-open=true])) :is(.cw-msgs,.cw-composer-wrap) { padding-right:max(24px,min(444px,37vw)); } }
  @media(min-width:901px) and (prefers-reduced-motion:no-preference) { .cw-computer-dock { animation:cwComputerDockIn .22s ease-out; } @keyframes cwComputerDockIn { from { opacity:0; transform:translateX(14px); } to { opacity:1; transform:none; } } }
  @media(max-width:900px) { .cw-computer-dock[data-browser=true] { position:absolute; inset:10px 10px 10px auto; width:min(480px,calc(100% - 20px)); margin-left:0; border-radius:20px; box-shadow:-16px 0 48px rgba(0,0,0,.38); z-index:30; } .cw-computer-dock[data-browser=false] { position:absolute; inset:64px 12px auto auto; width:min(380px,calc(100% - 24px)); height:auto; margin-left:0; border-radius:20px; box-shadow:0 20px 56px -14px rgba(4,10,26,.62); z-index:30; } }
  @media(max-width:720px) { .cw-computer-dock[data-browser=true],.cw-computer-dock.cw-browser-expanded { position:absolute; inset:0; width:100%; height:100%; margin:0; border:0; border-radius:0; z-index:30; } .cw-computer-dock[data-browser=false] { position:absolute; inset:58px 10px auto 10px; width:auto; height:auto; margin:0; border:1px solid color-mix(in srgb,#159AF5 28%,var(--border2)); border-radius:18px; z-index:30; } .cw-computer-dock header { flex-wrap:nowrap; gap:8px; padding:10px 12px; } .cw-computer-dock[data-browser=true] [data-expand-computer] { display:none; } }

  /* ---- Agent Gitu Interactive Desktop Modal ---- */
  .cw-desktop-dialog { z-index:120; backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); }
  .cw-desktop-dialog .box { position:relative; display:flex; flex-direction:column; width:min(1240px,calc((min(900px,calc(100dvh - 32px)) - 124px) * 1.6),calc(100vw - 32px)); max-width:none; height:min(900px,calc(100dvh - 32px)); max-height:calc(100dvh - 32px); background:var(--card); color:var(--text); border:1px solid color-mix(in srgb,#159AF5 28%,var(--border2)); border-radius:22px; box-shadow:0 28px 100px rgba(4,10,26,.62); overflow:hidden; }
  .cw-desktop-dialog .box::before { content:''; position:absolute; inset:0 0 auto; height:2px; background:linear-gradient(90deg,#19D8F4,#159AF5 55%,#315CFF); pointer-events:none; z-index:2; }
  .cw-desktop-dialog .bar { display:flex; align-items:center; gap:10px; padding:12px 16px; background:color-mix(in srgb,var(--card2) 88%,var(--card)); border-bottom:1px solid var(--border); color:var(--text); height:auto; overflow:visible; }
  .cw-desktop-brand { width:26px; height:26px; border-radius:7px; flex:none; box-shadow:0 4px 12px -4px rgba(21,154,245,.5); }
  .cw-desktop-title-wrap { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
  .cw-desktop-title-wrap b { font-size:13.5px; font-weight:600; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .cw-desktop-badge { flex:none; font-size:10px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; padding:2px 8px; border-radius:999px; color:#159AF5; background:color-mix(in srgb,#159AF5 13%,transparent); border:1px solid color-mix(in srgb,#159AF5 30%,transparent); }
  .cw-desktop-dialog .cw-desktop-screen { padding:0; margin:0; background:radial-gradient(90% 60% at 50% 0%,rgba(21,154,245,.14),transparent 55%),#071127; }
  .cw-desktop-standby { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; padding:36px 24px; text-align:center; max-width:480px; }
  .cw-desktop-standby[hidden] { display:none; }
  .cw-desktop-standby-mark { width:62px; height:62px; border-radius:18px; display:grid; place-items:center; background:linear-gradient(155deg,#142B62,#071127); border:1px solid rgba(58,120,255,.38); box-shadow:0 18px 40px -12px rgba(21,154,245,.48); margin-bottom:4px; }
  .cw-desktop-standby-mark img { width:44px; height:44px; border-radius:11px; display:block; }
  .cw-desktop-standby strong { font-size:15px; font-weight:600; color:#F4F8FF; letter-spacing:-.01em; }
  .cw-desktop-scope-wrap { display:inline-flex; align-items:center; gap:6px; max-width:280px; }
  .cw-desktop-scope-select { min-width:140px; max-width:220px; height:32px; padding:0 8px; border:1px solid var(--border2); border-radius:10px; background:var(--card); color:var(--text); font:inherit; font-size:12px; font-weight:500; }
  .cw-desktop-handoff .btn { margin-left:auto; flex:none; }
  .cw-desktop-dialog .cw-desktop-placeholder { padding:0; margin:0; color:#9db2d4; font-size:13px; line-height:1.6; max-width:440px; }
  .cw-desktop-dialog .cw-desktop-handoff { display:flex; align-items:center; gap:10px; padding:8px 16px; background:linear-gradient(90deg,color-mix(in srgb,#159AF5 16%,var(--card2)),color-mix(in srgb,#315CFF 10%,var(--card2))); border-bottom:1px solid color-mix(in srgb,#159AF5 28%,var(--border)); color:var(--text); font-size:12.5px; }
  .cw-desktop-dialog .cw-desktop-handoff b { color:#159AF5; font-weight:700; margin-right:0; flex:none; }
  .cw-desktop-dialog .cw-desktop-toolbar { background:color-mix(in srgb,var(--card2) 88%,var(--card)); border-top:1px solid var(--border); gap:8px; padding:10px 14px; }
  .cw-desktop-status-wrap { flex:1; min-width:150px; display:flex; align-items:center; gap:8px; }
  .cw-desktop-status-dot { width:8px; height:8px; border-radius:50%; background:var(--muted); flex:none; }
  .cw-desktop-status-dot[data-state=live] { background:#46E68A; box-shadow:0 0 8px #46E68A; }
  .cw-desktop-status-dot[data-state=starting] { background:#19D8F4; box-shadow:0 0 8px #19D8F4; }
  .cw-desktop-status-dot[data-state=handoff] { background:#f59e0b; box-shadow:0 0 8px #f59e0b; }
  .cw-desktop-dialog .cw-desktop-status { flex:1; min-width:0; color:var(--muted); font-size:12px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw-desktop-group { display:inline-flex; align-items:center; gap:5px; padding-left:8px; border-left:1px solid var(--border); }
  .cw-desktop-dialog .btn { display:inline-flex; align-items:center; gap:6px; background:var(--card); color:var(--text); border:1px solid var(--border2); border-radius:10px; padding:7px 11px; font-size:12px; font-weight:500; }
  .cw-desktop-dialog .btn svg { width:14px; height:14px; flex:none; }
  .cw-desktop-dialog .btn:hover:not(:disabled) { background:var(--hover); border-color:#159AF5; }
  .cw-desktop-dialog .btn:focus-visible { outline:2px solid #159AF5; outline-offset:2px; }
  .cw-desktop-dialog .chip { color:var(--muted); background:color-mix(in srgb,var(--card) 75%,transparent); border-color:var(--border); font-size:11px; }
  .cw-desktop-dialog [data-control] { background:linear-gradient(135deg,#159AF5,#315CFF); border-color:transparent; color:#fff; box-shadow:0 6px 18px -6px rgba(21,154,245,.65); }
  .cw-desktop-dialog [data-control]:hover:not(:disabled) { filter:brightness(1.06); background:linear-gradient(135deg,#159AF5,#315CFF); border-color:transparent; color:#fff; }
  .cw-desktop-dialog [data-control][data-active=true] { background:linear-gradient(135deg,#22c55e,#16a34a); color:#fff; box-shadow:0 6px 18px -6px rgba(34,197,94,.55); }
  .cw-desktop-dialog [data-control][data-active=true]:hover:not(:disabled) { background:linear-gradient(135deg,#22c55e,#16a34a); color:#fff; }
  .cw-desktop-dialog [data-teach][data-recording=true] { background:var(--err-dim); color:var(--err); border-color:var(--err-border); }
  .cw-desktop-dialog [data-stop]:hover:not(:disabled) { color:var(--err); border-color:var(--err-border); background:var(--err-dim); }
  @media(max-width:720px),(pointer:coarse) { .cw-desktop-badge { display:none; } .cw-desktop-group { padding-left:0; border-left:0; } .cw-desktop-dialog [data-control] { order:-1; position:sticky; left:0; z-index:1; } }
`;

export const COWORK_COMPUTER_JS = String.raw`
  if(typeof window.addEventListener==='function')window.addEventListener('message',function(event){
    if(event.origin!==location.origin||event.data?.type!=='gitu-chrome-profile-connect')return;
    var trusted=Array.from(document.querySelectorAll('#cwInlineComputer iframe,#sideBody iframe')).some(function(frame){return frame.contentWindow===event.source;});
    if(!trusted)return;
    cwCloudServerModal(function(server){event.source.postMessage({type:'gitu-chrome-profile-connected',locationId:server.id},event.origin);});
  });
  if(typeof document!=='undefined'&&typeof document.addEventListener==='function')document.addEventListener('keydown',function(event){
    if(event.key!=='Escape')return;
    var card=$('cwInlineComputer');
    if(!card||!card.classList||!card.classList.contains('cw-browser-expanded'))return;
    card.classList.remove('cw-browser-expanded');
    var label=card.querySelector('[data-expand-computer] span');
    if(label)label.textContent='Expand';
  });
  function cwComputerDockHost() {
    return $('cw')||$('cwChat');
  }
  function cwComputerDismissKey(convId,generation,agentId,request) {
    return convId+':'+String(generation||0)+':'+agentId+':'+(request?request.id:'live');
  }
  async function cwOpenBrowser(agentId) {
    var cw=cwEnsure(),agent=cwAgentById(agentId);if(!agent)return;
    var conv=cwActiveConv();
    if(!cw.profileOpen&&!cw.connectionsOpen&&!cw.galleryOpen&&conv&&conv.memberIds.indexOf(agentId)>=0&&cw.inlineBrowser&&cw.inlineBrowser.agentId===agentId&&cw.inlineBrowser.conversationId===cw.active&&$('cwInlineComputer')){
      cw.inlineBrowser=null;
      cw.browserDismissed=cw.active+':'+String(cw.generation||0)+':'+agentId;
      cwRenderComputerActivity();
      return;
    }
    if(cw.profileOpen||!conv||conv.memberIds.indexOf(agentId)<0)await cwOpenDm(agentId);
    if(cw.workbench&&cw.workbench.open){cw.workbench.open=false;if(typeof cwRenderWorkbench==='function')cwRenderWorkbench();}
    cw.inlineBrowser={agentId:agentId,conversationId:cw.active};
    cw.browserDismissed=null;
    cw.computerDockDismissed=null;
    cw.profileOpen=false;cw.connectionsOpen=false;cw.galleryOpen=false;
    cwRenderChat();cwRenderComputerActivity();
  }
  function cwComputerActivities() {
    var cw=cwEnsure(),conv=cwActiveConv();if(!conv)return [];
    var key=conv.id+':'+String(cw.generation||0),seen=cw.computerActivitySeen;
    if(!seen||seen.key!==key||!cw.busy)seen=cw.computerActivitySeen={key:key,agents:Object.create(null)};
    var progress=cw.busy?(cw.progresses&&cw.progresses.length?cw.progresses:cw.progress?[cw.progress]:[]):[];
    return cwConvMembers(conv).map(function(agent){
      var computer=(cw.computers||[]).find(function(item){return item&&item.agentId===agent.id;});
      var request=(cw.requests||[]).find(function(item){return item&&item.agentId===agent.id&&item.conversationId===conv.id&&item.desktopHandoff&&item.status==='open';});
      var handoff=!!request;
      var action=progress.find(function(item){return item.agentId===agent.id&&/^(desktop_input|desktop_screenshot)$/.test(item.tool||'');});
      if(action)seen.agents[agent.id]=true;
      var pinned=Boolean(cw.inlineBrowser&&cw.inlineBrowser.agentId===agent.id&&cw.inlineBrowser.conversationId===conv.id);
      if(agent.useHostComputer&&!pinned&&!handoff&&cw.browserDismissed===conv.id+':'+String(cw.generation||0)+':'+agent.id)return null;
      var dismissKey=cwComputerDismissKey(conv.id,cw.generation,agent.id,request);
      if(!pinned&&cw.computerDockDismissed===dismissKey)return null;
      if(!handoff&&!pinned&&!(cw.busy&&seen.agents[agent.id]))return null;
      var browserMode=Boolean(agent.useHostComputer&&pinned);
      var hostScreen=Boolean(agent.useHostComputer&&!browserMode);
      return {agent:agent,computer:computer,handoff:handoff,browserMode:browserMode,hostScreen:hostScreen,dismissKey:dismissKey,reason:request&&request.detail||computer&&computer.handoff&&computer.handoff.reason||'',live:browserMode||(hostScreen&&(!computer||computer.state!=='unavailable'))||(!agent.useHostComputer&&computer&&computer.state==='running')};
    }).filter(Boolean);
  }
  function cwRenderComputerActivity() {
    var cw=cwEnsure(),host=cwComputerDockHost(),button=$('cwComputerBtn'),card=$('cwInlineComputer');
    if(!host&&!button)return;
    var activities=(!cw.profileOpen&&!cw.connectionsOpen&&!cw.galleryOpen)?cwComputerActivities():[];
    var activity=activities.find(function(item){return item.agent.id===cw.inlineComputerAgentId;})||activities.find(function(item){return item.handoff;})||activities[0];
    var conv=cwActiveConv(),members=conv?cwConvMembers(conv):[],shortcutAgent=members.find(function(agent){return agent.id===(cw.selectedAgentId||conv.chiefId);})||members[0];
    var shortcutActivity=shortcutAgent&&activities.find(function(item){return item.agent.id===shortcutAgent.id;}),shortcutCard=!!(activity&&shortcutAgent&&activity.agent.id===shortcutAgent.id);
    if(button){button.hidden=!!(cw.profileOpen||cw.connectionsOpen||cw.galleryOpen||!shortcutAgent);button.setAttribute('data-handoff',String(!!(shortcutActivity&&shortcutActivity.handoff)));var toolsBtn=$('cwToolsBtn');if(toolsBtn)toolsBtn.setAttribute('data-handoff',String(!!(shortcutActivity&&shortcutActivity.handoff)));button.title=shortcutActivity?(shortcutActivity.handoff?'Your turn on the computer':'Open '+shortcutAgent.name+' computer'):shortcutAgent?'Open '+shortcutAgent.name+' computer':'Computer';button.setAttribute('aria-label',button.title);if(shortcutCard)button.setAttribute('aria-controls','cwInlineComputer');else button.removeAttribute('aria-controls');button.onclick=function(){if(shortcutAgent)cwOpenDesktop(shortcutAgent.id);};}
    if(!host||!activity){if(card)card.remove();return;}
    if(!card){
      card=document.createElement('section');card.id='cwInlineComputer';card.className='cw-computer-dock';card.setAttribute('aria-label','Computer activity');card.setAttribute('data-cwentrance','computer-'+(cw.computerCardRevision=(cw.computerCardRevision||0)+1));
      card.innerHTML='<header><span class="cw-computer-brand"><img class="cw-computer-brand-mark" src="/brand/agent-gitu-mark.svg" alt="" width="24" height="24"><i class="cw-computer-live-dot" aria-hidden="true"></i></span><div><span class="cw-computer-eyebrow" data-computer-eyebrow>Agent Gitu · Computer</span><strong data-computer-title></strong><p data-computer-description></p></div><button type="button" data-expand-computer>'+cwIcon('panel')+'<span>Expand</span></button><button type="button" data-close-browser>Close</button></header><div class="cw-computer-preview" data-computer-preview hidden></div><footer class="cw-computer-foot" data-computer-foot hidden><span class="cw-computer-foot-status"><i aria-hidden="true"></i><span data-foot-label>Live stream · Read-only preview</span></span><span class="cw-desktop-group"><button type="button" data-foot-hud hidden><span>Live Bar</span></button><button type="button" data-foot-open>'+cwIcon('monitor')+'<span>Open desktop</span></button></span></footer>';
      host.appendChild(card);
    }
    var eyebrow=card.querySelector('[data-computer-eyebrow]'),title=card.querySelector('[data-computer-title]'),description=card.querySelector('[data-computer-description]'),expand=card.querySelector('[data-expand-computer]'),preview=card.querySelector('[data-computer-preview]'),foot=card.querySelector('[data-computer-foot]'),footLabel=card.querySelector('[data-foot-label]'),footOpen=card.querySelector('[data-foot-open]'),footHud=card.querySelector('[data-foot-hud]');
    if(typeof cwThemeElement==='function')cwThemeElement(card,activity.agent);
    var browser=Boolean(activity.browserMode),hostScreen=Boolean(activity.hostScreen),modalOpen=Boolean(cw.desktopSession&&cw.desktopSession.agentId===activity.agent.id);
    card.setAttribute('data-handoff',String(!!activity.handoff));
    card.setAttribute('data-browser',String(browser));
    card.setAttribute('data-live',String(!!(browser||activity.live)));
    card.setAttribute('data-modal-open',String(modalOpen));
    if(!browser&&card.classList)card.classList.remove('cw-browser-expanded');
    eyebrow.textContent=browser?'Agent Gitu · Browser':hostScreen?'Agent Gitu · My Laptop':'Agent Gitu · Computer';
    title.textContent=activity.handoff?'Your turn · '+activity.agent.name:hostScreen?activity.agent.name+' · Laptop Screen':activity.agent.name+' is using the computer';
    description.textContent=activity.handoff?(activity.reason||'The agent is waiting for you. Open the computer to continue.'):(browser?'Working with the browser and workspace on this computer.':hostScreen?'Live screen · Use your mouse anytime — agent waits & continues.':'Live desktop preview · Open desktop to take control.');
    description.title=description.textContent;
    var close=card.querySelector('[data-close-browser]');
    close.hidden=false;
    close.setAttribute('aria-label',browser?'Close browser':'Hide computer panel');
    close.title=browser?'Close browser':'Hide panel';
    close.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    close.onclick=function(){
      if(card.classList)card.classList.remove('cw-browser-expanded');
      if(browser){cw.inlineBrowser=null;cw.browserDismissed=cw.active+':'+String(cw.generation||0)+':'+activity.agent.id;}
      else{cw.computerDockDismissed=activity.dismissKey;}
      card.remove();
      cwRenderComputerActivity();
    };
    if(browser){title.textContent=activity.agent.name+' · Browser';description.textContent='Browse and sign in here. Take control to pause the agent’s browser tools.';}
    var expandLabel=expand.querySelector('span');
    if(expandLabel)expandLabel.textContent=(browser&&card.classList&&card.classList.contains('cw-browser-expanded'))?'Collapse':'Expand';
    expand.hidden=false;
    expand.onclick=function(){
      if(browser){
        if(card.classList)card.classList.toggle('cw-browser-expanded');
        if(expandLabel)expandLabel.textContent=(card.classList&&card.classList.contains('cw-browser-expanded'))?'Collapse':'Expand';
      }else{
        cwOpenDesktop(activity.agent.id);
      }
    };
    if(foot){
      foot.hidden=browser;
      if(footLabel)footLabel.textContent=activity.handoff?'Paused · Your turn':hostScreen?'Live laptop screen · Auto-yield active':(activity.live?'Live stream · Read-only preview':'Desktop activity');
      if(footOpen){
        var footOpenSpan=footOpen.querySelector('span');
        if(footOpenSpan)footOpenSpan.textContent=hostScreen?'Open screen':'Open desktop';
        footOpen.onclick=function(){cwOpenDesktop(activity.agent.id);};
      }
      if(footHud){
        var hudBridge=typeof window!=='undefined'&&window.gituDesktop&&window.gituDesktop.hostHud;
        footHud.hidden=!hostScreen||!hudBridge;
        footHud.onclick=function(){if(hudBridge)void hudBridge.open({minimizeMain:true,agentId:activity.agent.id,agentName:activity.agent.name,conversationId:conv.id});};
      }
    }
    var source=browser?'/api/server-browser/'+encodeURIComponent(activity.agent.id)+'/view':hostScreen&&!(cw.desktopSession&&cw.desktopSession.agentId===activity.agent.id)?'/api/host-desktop/view?preview=1&agentId='+encodeURIComponent(activity.agent.id):activity.live&&!(cw.desktopSession&&cw.desktopSession.agentId===activity.agent.id)?'/api/cowork/agents/'+encodeURIComponent(activity.agent.id)+'/computer/view?preview=1':null;
    if(preview._source!==source){preview.replaceChildren();preview._source=source;if(source){var frame=document.createElement('iframe');frame.src=source;frame.title=activity.agent.name+(browser?' browser':hostScreen?' live laptop screen':' live computer preview');frame.tabIndex=browser?0:-1;preview.appendChild(frame);}}
    preview.hidden=!source;
  }
`;
