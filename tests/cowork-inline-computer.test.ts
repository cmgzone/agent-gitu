import { createContext, Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { COWORK_COMPUTER_CSS, COWORK_COMPUTER_JS } from '../src/server/ui-cowork-computer.js';
import { COWORK_JS } from '../src/server/ui-cowork.js';

function fixture() {
  const agent={id:'gitu',name:'Gitu',useHostComputer:false};
  const cw:any={agents:[agent],convs:[{id:'chat',memberIds:['gitu']}],active:'chat',busy:false,computers:[{agentId:'gitu',state:'running',control:'shared'}],requests:[],progresses:[]};
  const nodes:Record<string,any>={};
  function element() {
    const children:any[]=[],attrs:Record<string,string>={},parts:Record<string,any>={},classes=new Set<string>();
    return {children,attrs,hidden:false,innerHTML:'',textContent:'',scrollTop:0,scrollHeight:500,clientHeight:500,scrollIntoView:vi.fn(),
      classList:{add:(c:string)=>classes.add(c),remove:(c:string)=>classes.delete(c),toggle:(c:string)=>classes.has(c)?(classes.delete(c),false):(classes.add(c),true),contains:(c:string)=>classes.has(c)},
      setAttribute:(name:string,value:string)=>{attrs[name]=value;},removeAttribute:(name:string)=>{delete attrs[name];},querySelector:(selector:string)=>parts[selector]??=element(),
      appendChild:(child:any)=>{children.push(child);if(child.id)nodes[child.id]=child;},replaceChildren:vi.fn(()=>{children.length=0;}),
      remove:vi.fn(function(this:any){if(this.id)delete nodes[this.id];})};
  }
  nodes.cw=element();nodes.cwMsgs=element();nodes.cwComputerBtn=element();
  const frames:any[]=[];
  const context=createContext({S:{active:'cowork'},cwEnsure:()=>cw,cwActiveConv:()=>cw.convs.find((conv:any)=>conv.id===cw.active),cwConvMembers:(conv:any)=>cw.agents.filter((member:any)=>conv.memberIds.includes(member.id)),
    cwAgentById:(id:string)=>cw.agents.find((member:any)=>member.id===id),$:(id:string)=>nodes[id],cwIcon:(name:string)=>'<svg>'+name+'</svg>',cwOpenDesktop:vi.fn(),cwOpenDm:vi.fn(async()=>{}),cwRenderChat:vi.fn(),cwRenderWorkbench:vi.fn(),cwAnimateChatBubbles:vi.fn(),esc:(value:any)=>String(value??''),
    window:{matchMedia:()=>({matches:true})},document:{createElement:(tag:string)=>{const node=element();if(tag==='iframe')frames.push(node);return node;}},api:vi.fn()});
  new Script(COWORK_COMPUTER_JS).runInContext(context);
  return {context,cw,agent,nodes,frames};
}

describe('side-docked computer',()=>{
  it('never keeps a computer node inside the transcript when new messages arrive',()=>{
    const old={id:'old',getAttribute:()=>null,remove:vi.fn()},computer={id:'cwInlineComputer',getAttribute:()=>null,remove:vi.fn()},fresh={id:'new',getAttribute:()=>null};
    const wrap:any={children:[old,computer],insertBefore:vi.fn((node:any,before:any)=>{wrap.children.splice(before?wrap.children.indexOf(before):wrap.children.length,0,node);})};
    old.remove.mockImplementation(()=>{wrap.children=wrap.children.filter((node:any)=>node!==old);});
    computer.remove.mockImplementation(()=>{wrap.children=wrap.children.filter((node:any)=>node!==computer);});
    const context=createContext({S:{cw:{}},window:{addEventListener:vi.fn()},document:{addEventListener:vi.fn(),createElement:()=>({children:[fresh]})}});
    new Script(COWORK_JS).runInContext(context);context.cwReplaceTranscript(wrap,'new message');
    expect(computer.remove).toHaveBeenCalledOnce();expect(wrap.children).toEqual([fresh]);expect(wrap.insertBefore).toHaveBeenCalledOnce();
  });
  it('keeps the current agent shortcut available while idle without showing an activity card',()=>{
    const f=fixture();f.context.cwRenderComputerActivity();
    expect(f.nodes.cwComputerBtn.hidden).toBe(false);expect(f.nodes.cwInlineComputer).toBeUndefined();
    expect(f.nodes.cwComputerBtn.attrs['aria-label']).toBe('Open Gitu computer');expect(f.nodes.cwComputerBtn.attrs['aria-controls']).toBeUndefined();
    expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();f.nodes.cwComputerBtn.onclick();expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();expect(f.nodes.cwInlineComputer).toBeDefined();
    f.nodes.cwComputerBtn.onclick();expect(f.nodes.cwInlineComputer).toBeUndefined();f.frames.length=0;
    f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',phase:'reasoning'}];f.context.cwRenderComputerActivity();
    expect(f.nodes.cwComputerBtn.hidden).toBe(false);expect(f.nodes.cwInlineComputer).toBeUndefined();expect(f.frames).toHaveLength(0);expect(f.context.api).not.toHaveBeenCalled();
  });
  it('opens the compact dock even when the computer is not running',()=>{
    const f=fixture();f.cw.computers=[];f.context.cwRenderComputerActivity();
    f.nodes.cwComputerBtn.onclick();
    expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();
    const card=f.nodes.cwInlineComputer;expect(card).toBeDefined();expect(f.frames).toHaveLength(0);
    expect(card.querySelector('[data-computer-preview]').hidden).toBe(false);
  });
  it('reveals a live read-only preview only for GUI desktop tools, preserves it through progress changes, and removes it after work',()=>{
    const f=fixture();
    f.cw.busy=true;
    for(const nonGuiTool of ['run_command','computer_status','computer_process','browse']){
      f.cw.progresses=[{agentId:'gitu',tool:nonGuiTool}];
      f.context.cwRenderComputerActivity();
      expect(f.nodes.cwInlineComputer).toBeUndefined();
      expect(f.frames).toHaveLength(0);
    }
    f.cw.progresses=[{agentId:'gitu',tool:'desktop_screenshot'}];f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(f.nodes.cwComputerBtn.hidden).toBe(false);expect(f.frames[0].src).toBe('/api/cowork/agents/gitu/computer/view?preview=1');expect(f.frames[0].tabIndex).toBe(-1);
    f.cw.progresses=[{agentId:'gitu',phase:'responding'}];f.context.cwRenderComputerActivity();
    expect(f.nodes.cwInlineComputer).toBe(card);expect(f.frames).toHaveLength(1);
    f.nodes.cwComputerBtn.onclick();expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();
    f.nodes.cwComputerBtn.onclick();
    card.querySelector('[data-expand-computer]').onclick();expect(f.context.cwOpenDesktop).toHaveBeenCalledWith('gitu');
    f.cw.busy=false;f.context.cwRenderComputerActivity();
    expect(card.remove).toHaveBeenCalledOnce();expect(f.nodes.cwComputerBtn.hidden).toBe(false);expect(f.nodes.cwComputerBtn.attrs['aria-controls']).toBeUndefined();
    f.nodes.cwComputerBtn.onclick();expect(f.context.cwOpenDesktop).toHaveBeenCalledOnce();
  });
  it('shows a handoff until resolved and never automatically expands or starts a desktop',()=>{
    const f=fixture();f.cw.requests=[{id:'handoff',agentId:'gitu',conversationId:'chat',desktopHandoff:true,status:'open',detail:'Please sign in.'}];
    f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(card.querySelector('[data-computer-title]').textContent).toBe('Your turn · Gitu');
    expect(card.querySelector('[data-computer-description]').textContent).toBe('Please sign in.');
    expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();expect(f.context.api).not.toHaveBeenCalled();
    f.cw.requests[0].status='answered';f.context.cwRenderComputerActivity();expect(card.remove).toHaveBeenCalledOnce();
  });
  it('does not show stale user-control state, another conversation’s handoff, or auto-open the host browser during background tools',()=>{
    const f=fixture();f.cw.computers[0]={agentId:'gitu',state:'running',control:'user'};
    f.context.cwRenderComputerActivity();
    expect(f.nodes.cwInlineComputer).toBeUndefined();
    f.cw.computers[0]={agentId:'gitu',state:'running',control:'user',handoff:{requestId:'elsewhere'}};
    f.cw.requests=[{id:'elsewhere',agentId:'gitu',conversationId:'other',desktopHandoff:true,status:'open'}];f.context.cwRenderComputerActivity();
    expect(f.nodes.cwComputerBtn.hidden).toBe(false);expect(f.nodes.cwComputerBtn.attrs['data-handoff']).toBe('false');expect(f.nodes.cwInlineComputer).toBeUndefined();
    f.agent.useHostComputer=true;f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',tool:'run_command'}];f.context.cwRenderComputerActivity();expect(f.nodes.cwInlineComputer).toBeUndefined();
    f.cw.progresses=[{agentId:'gitu',tool:'browse'}];f.context.cwRenderComputerActivity();
    expect(f.nodes.cwInlineComputer).toBeUndefined();expect(f.frames).toHaveLength(0);
    f.cw.inlineBrowser={agentId:'gitu',conversationId:'chat'};f.context.cwRenderComputerActivity();
    expect(f.nodes.cwInlineComputer.querySelector('[data-expand-computer]').hidden).toBe(false);expect(f.frames[0].src).toBe('/api/server-browser/gitu/view');expect(f.frames[0].tabIndex).toBe(0);expect(f.context.api).not.toHaveBeenCalled();
  });
  it('disconnects the inline stream on profile navigation and while the desktop is expanded',()=>{
    const f=fixture();f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',tool:'desktop_input'}];f.context.cwRenderComputerActivity();
    const preview=f.nodes.cwInlineComputer.querySelector('[data-computer-preview]');
    f.cw.desktopSession={agentId:'gitu'};f.context.cwRenderComputerActivity();expect(preview.hidden).toBe(true);expect(preview.children).toHaveLength(0);
    f.cw.desktopSession=null;f.context.cwRenderComputerActivity();expect(preview.hidden).toBe(false);
    const card=f.nodes.cwInlineComputer;f.cw.profileOpen=true;f.context.cwRenderComputerActivity();expect(card.remove).toHaveBeenCalledOnce();expect(f.nodes.cwComputerBtn.hidden).toBe(true);
  });
  it('keeps the group shortcut on the selected agent when another teammate has a handoff',()=>{
    const f=fixture();f.cw.agents.push({id:'atlas',name:'Atlas',useHostComputer:false});f.cw.convs[0]={id:'chat',kind:'group',chiefId:'atlas',memberIds:['gitu','atlas']};f.cw.selectedAgentId='atlas';
    f.cw.requests=[{id:'handoff',agentId:'gitu',conversationId:'chat',desktopHandoff:true,status:'open'}];f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(card.querySelector('[data-computer-title]').textContent).toBe('Your turn · Gitu');expect(f.nodes.cwComputerBtn.attrs['aria-label']).toBe('Open Atlas computer');expect(f.nodes.cwComputerBtn.attrs['data-handoff']).toBe('false');
    f.nodes.cwComputerBtn.onclick();expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();
    f.cw.selectedAgentId='gitu';f.context.cwRenderComputerActivity();expect(f.nodes.cwComputerBtn.attrs['data-handoff']).toBe('true');expect(f.nodes.cwComputerBtn.attrs['aria-controls']).toBe('cwInlineComputer');
    f.nodes.cwComputerBtn.onclick();expect(f.context.cwOpenDesktop).not.toHaveBeenCalled();expect(f.nodes.cwInlineComputer).toBeDefined();
  });
  it('hides the shortcut when the active conversation has no agent',()=>{
    const f=fixture();f.cw.convs[0].memberIds=[];f.context.cwRenderComputerActivity();
    expect(f.nodes.cwComputerBtn.hidden).toBe(true);expect(f.nodes.cwInlineComputer).toBeUndefined();
  });
  it('docks the live view beside the conversation instead of inside the transcript',()=>{
    const f=fixture();f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',tool:'desktop_screenshot'}];f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(card.className).toBe('cw-computer-dock');
    expect(f.nodes.cw.children).toContain(card);
    expect(f.nodes.cwMsgs.children).not.toContain(card);
    f.context.cwRenderComputerActivity();
    expect(f.nodes.cw.children.filter((node:any)=>node===card)).toHaveLength(1);
    expect(f.frames).toHaveLength(1);
  });
  it('allows dismissing a private-computer dock and keeps Agent Gitu branding + mobile-safe expand CSS',()=>{
    const f=fixture();f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',tool:'desktop_screenshot'}];f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(card.innerHTML).toContain('/brand/agent-gitu-mark.svg');
    const close=card.querySelector('[data-close-browser]');
    expect(close.hidden).toBe(false);
    close.onclick();
    expect(f.nodes.cwInlineComputer).toBeUndefined();
    expect(f.cw.computerDockDismissed).toBeTruthy();
    f.context.cwRenderComputerActivity();
    expect(f.nodes.cwInlineComputer).toBeUndefined();
    // Compact corner screen for both modes: one screen, animated color border, no frame chrome.
    expect(COWORK_COMPUTER_CSS).toContain('.cw-computer-dock { position:absolute; top:68px; right:20px; width:min(360px,32vw);');
    expect(COWORK_COMPUTER_CSS).toContain('animation:cwComputerBorder 3.2s linear infinite');
    expect(COWORK_COMPUTER_CSS).toContain('.cw-computer-dock > header, .cw-computer-dock > .cw-computer-foot { display:none; }');
    expect(COWORK_COMPUTER_CSS).toContain('.cw-computer-dock[data-modal-open=true]');
    // Controls appear only once expanded.
    expect(COWORK_COMPUTER_CSS).toContain('.cw-computer-dock.cw-browser-expanded { position:fixed; inset:20px;');
    expect(COWORK_COMPUTER_CSS).toContain('.cw-computer-dock.cw-browser-expanded > header { position:absolute;');
    expect(COWORK_COMPUTER_CSS).toContain('.cw-computer-dock .cw-computer-preview iframe { width:100%; height:100%;');
  });
  it('marks the dock as modal-open when cw.desktopSession is active',()=>{
    const f=fixture();f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',tool:'desktop_input'}];f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(card.attrs['data-modal-open']).toBe('false');
    f.cw.desktopSession={agentId:'gitu'};f.context.cwRenderComputerActivity();
    expect(card.attrs['data-modal-open']).toBe('true');
    f.cw.desktopSession=null;f.context.cwRenderComputerActivity();
    expect(card.attrs['data-modal-open']).toBe('false');
  });
  it('resets expanded browser state when switching to a private-computer dock and toggles cwOpenBrowser cleanly',async()=>{
    const f=fixture();
    f.agent.useHostComputer=true;
    f.cw.workbench={open:true};
    await f.context.cwOpenBrowser('gitu');
    expect(f.cw.workbench.open).toBe(false);
    expect(f.context.cwRenderWorkbench).toHaveBeenCalledOnce();
    const card=f.nodes.cwInlineComputer;
    const expandBtn=card.querySelector('[data-expand-computer]');
    expandBtn.onclick();
    expect(card.classList.contains('cw-browser-expanded')).toBe(true);
    expect(expandBtn.querySelector('span').textContent).toBe('Collapse');
    f.agent.useHostComputer=false;f.cw.inlineBrowser=null;f.cw.busy=true;f.cw.progresses=[{agentId:'gitu',tool:'desktop_screenshot'}];
    f.context.cwRenderComputerActivity();
    expect(card.classList.contains('cw-browser-expanded')).toBe(false);
    expect(expandBtn.querySelector('span').textContent).toBe('Expand');
    f.agent.useHostComputer=true;
    await f.context.cwOpenBrowser('gitu');
    expect(f.nodes.cwInlineComputer).toBeDefined();
    await f.context.cwOpenBrowser('gitu');
    expect(f.nodes.cwInlineComputer).toBeUndefined();
  });
  it('shows live host laptop screen preview when GUI desktop tools run in My computer mode',()=>{
    const f=fixture();
    f.agent.useHostComputer=true;
    f.cw.busy=true;
    f.cw.progresses=[{agentId:'gitu',tool:'desktop_screenshot'}];
    f.context.cwRenderComputerActivity();
    const card=f.nodes.cwInlineComputer;
    expect(card).toBeDefined();
    expect(card.attrs['data-browser']).toBe('false');
    expect(f.frames[0].src).toBe('/api/host-desktop/view?preview=1&agentId=gitu');
    expect(card.querySelector('[data-computer-eyebrow]').textContent).toBe('Agent Gitu · My Laptop');
  });
});
