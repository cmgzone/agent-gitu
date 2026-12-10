/**
 * Live computer and browser activity.
 * The view is docked beside the conversation (like the workbench) so the
 * transcript stays readable and the live stream never reloads when messages
 * arrive or the chat is re-rendered.
 */
export const COWORK_COMPUTER_CSS = String.raw`
  .cw-computer-toggle[hidden],.cw-computer-dock[hidden],.cw-computer-preview[hidden],.cw-computer-foot[hidden] { display:none!important; }
  /* Compact corner screen: just the live view inside an animated color border. */
  .cw-computer-dock { position:absolute; top:68px; right:20px; width:min(360px,32vw); aspect-ratio:16/10; display:block; flex:none; align-self:auto; margin:0; padding:2px; border:0; border-radius:18px; background:linear-gradient(90deg,#19D8F4,#159AF5,var(--cw-message-color,#315CFF),#19D8F4); background-size:300% 100%; animation:cwComputerBorder 3.2s linear infinite; box-shadow:0 22px 60px -16px rgba(4,10,26,.62),0 0 28px -8px rgba(21,154,245,.55); overflow:hidden; color:var(--text); cursor:zoom-in; z-index:24; }
  @keyframes cwComputerBorder { to { background-position:300% 0; } }
  .cw-computer-dock[data-handoff=true] { box-shadow:0 22px 60px -16px rgba(4,10,26,.62),0 0 30px -6px rgba(245,158,11,.7); }
  .cw-computer-dock[data-modal-open=true] { opacity:0; pointer-events:none; }
  .cw-computer-dock > header, .cw-computer-dock > .cw-computer-foot { display:none; }
  .cw-computer-dock header button,.cw-computer-foot button { flex:none; display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:32px; padding:6px 11px; border:1px solid var(--border2); border-radius:999px; background:var(--card); color:var(--text); font:inherit; font-size:12px; font-weight:500; cursor:pointer; transition:border-color .15s ease,background .15s ease; }
  .cw-computer-dock header button:hover,.cw-computer-foot button:hover { border-color:#159AF5; background:var(--hover); }
  .cw-computer-dock header button svg,.cw-computer-foot button svg { width:14px; height:14px; flex:none; }
  .cw-computer-dock [data-close-browser] { width:32px; height:32px; min-height:32px; padding:0; border-radius:50%; }
  .cw-computer-dock .cw-computer-preview { position:relative; width:100%; height:100%; flex:none; aspect-ratio:auto; padding:0; background:#071127; border-radius:16px; overflow:hidden; }
  .cw-computer-dock .cw-computer-preview iframe { width:100%; height:100%; display:block; border:0; border-radius:16px; background:#071127; pointer-events:none; }
  .cw-computer-standby { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:5px; width:100%; height:100%; padding:16px; text-align:center; color:#9db2d4; font-size:11.5px; line-height:1.5; background:radial-gradient(90% 70% at 50% 0%, rgba(21,154,245,.18), transparent 60%), #071127; }
  .cw-computer-standby strong { color:#e8f1ff; font-size:13px; font-weight:600; }
  .cw-computer-foot { flex:none; display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border-top:1px solid var(--border); background:var(--card2); font-size:12px; color:var(--muted); }
  .cw-computer-foot-status { display:inline-flex; align-items:center; gap:7px; min-width:0; color:var(--text); font-weight:600; font-size:12px; }
  .cw-computer-foot-status span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cw-computer-foot-status i { width:7px; height:7px; border-radius:50%; background:#46E68A; box-shadow:0 0 6px #46E68A; flex:none; }
  .cw-computer-dock[data-handoff=true] .cw-computer-foot-status i { background:#f59e0b; box-shadow:0 0 6px #f59e0b; }
  .cw-computer-foot [data-foot-open] { flex:none; width:auto; min-height:32px; padding:6px 12px; background:linear-gradient(135deg,#159AF5,#315CFF); color:#fff; border-color:transparent; box-shadow:0 6px 16px -6px rgba(21,154,245,.6); font-weight:600; }
  .cw-computer-foot [data-foot-open]:hover { filter:brightness(1.06); background:linear-gradient(135deg,#159AF5,#315CFF); border-color:transparent; color:#fff; }
  .cw-computer-dock.cw-browser-expanded { position:fixed; inset:20px; width:auto; height:auto; aspect-ratio:auto; border-radius:22px; cursor:default; z-index:10020; box-shadow:0 28px 96px rgba(0,0,0,.55),0 0 44px -10px rgba(21,154,245,.7); }
  .cw-computer-dock.cw-browser-expanded .cw-computer-preview, .cw-computer-dock.cw-browser-expanded .cw-computer-preview iframe { border-radius:20px; }
  .cw-computer-dock.cw-browser-expanded .cw-computer-preview iframe { pointer-events:auto; }
  .cw-computer-dock.cw-browser-expanded > header { position:absolute; top:10px; right:10px; z-index:4; display:flex; align-items:center; gap:6px; padding:6px; border:0; border-radius:999px; background:color-mix(in srgb,var(--card2) 80%,transparent); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); box-shadow:0 10px 30px -10px rgba(0,0,0,.55); }
  .cw-computer-dock.cw-browser-expanded > header .cw-computer-brand, .cw-computer-dock.cw-browser-expanded > header > div { display:none; }
  .cw-computer-dock.cw-browser-expanded > .cw-computer-foot { position:absolute; left:10px; bottom:10px; right:auto; z-index:4; display:flex; border:0; border-radius:999px; padding:6px 10px; background:color-mix(in srgb,var(--card2) 80%,transparent); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); box-shadow:0 10px 30px -10px rgba(0,0,0,.55); }
  .cw-computer-dock button:focus-visible,.cw-computer-toggle:focus-visible { outline:2px solid #159AF5; outline-offset:3px; }
  @media(max-width:900px) { .cw-computer-dock { top:64px; right:12px; width:min(340px,calc(100% - 24px)); } }
  @media(max-width:720px) { .cw-computer-dock { top:58px; left:10px; right:10px; width:auto; } .cw-computer-dock.cw-browser-expanded { inset:8px; } }
  @media(prefers-reduced-motion:reduce) { .cw-computer-dock { animation:none; } }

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
    if(button){button.hidden=!!(cw.profileOpen||cw.connectionsOpen||cw.galleryOpen||!shortcutAgent);button.setAttribute('data-handoff',String(!!(shortcutActivity&&shortcutActivity.handoff)));var toolsBtn=$('cwToolsBtn');if(toolsBtn)toolsBtn.setAttribute('data-handoff',String(!!(shortcutActivity&&shortcutActivity.handoff)));button.title=shortcutActivity?(shortcutActivity.handoff?'Your turn on the computer':'Open '+shortcutAgent.name+' computer'):shortcutAgent?'Open '+shortcutAgent.name+' computer':'Computer';button.setAttribute('aria-label',button.title);if(shortcutCard)button.setAttribute('aria-controls','cwInlineComputer');else button.removeAttribute('aria-controls');button.onclick=function(){if(shortcutAgent)void cwOpenBrowser(shortcutAgent.id);};}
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
    // Controls are hidden while compact, so tapping the screen expands it (or opens the desktop).
    card.onclick=function(event){
      if(event&&event.target&&event.target.closest&&event.target.closest('button'))return;
      if(card.classList&&card.classList.contains('cw-browser-expanded'))return;
      if(browser){
        card.classList.add('cw-browser-expanded');
        if(expandLabel)expandLabel.textContent='Collapse';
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
    if(modalOpen){preview.replaceChildren();preview._source=undefined;preview.hidden=true;}
    else{
      if(preview._source!==source){
        preview.replaceChildren();preview._source=source;
        if(source){var frame=document.createElement('iframe');frame.src=source;frame.title=activity.agent.name+(browser?' browser':hostScreen?' live laptop screen':' live computer preview');frame.tabIndex=browser?0:-1;preview.appendChild(frame);}
        else{var standby=document.createElement('div');standby.className='cw-computer-standby';standby.innerHTML='<strong>'+esc(activity.agent.name)+'</strong><span>'+esc(activity.handoff?'Your turn on the computer.':(activity.computer&&activity.computer.state==='sleeping'?'Desktop is sleeping.':'Desktop is not running.'))+'</span><span>Tap to open the desktop.</span>';preview.appendChild(standby);}
      }
      preview.hidden=false;
    }
  }
`;
