export const COWORK_COLORS_CSS = String.raw`
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble { background:linear-gradient(180deg, color-mix(in srgb, var(--cw-message-color) 88%, #ffffff) 0%, var(--cw-message-color) 52%, color-mix(in srgb, var(--cw-message-color) 90%, #000000) 100%)!important; color:var(--cw-user-ink,#111)!important; border-color:color-mix(in srgb, var(--cw-message-color) 76%, rgba(0,0,0,.18))!important; box-shadow:0 2px 6px color-mix(in srgb, var(--cw-message-color) 20%, rgba(0,0,0,.18)), 0 10px 22px -8px color-mix(in srgb, var(--cw-message-color) 38%, transparent), inset 0 1px 0 rgba(255,255,255,.32)!important; }
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble:hover { box-shadow:0 4px 10px color-mix(in srgb, var(--cw-message-color) 24%, rgba(0,0,0,.22)), 0 14px 28px -8px color-mix(in srgb, var(--cw-message-color) 46%, transparent), inset 0 1px 0 rgba(255,255,255,.38)!important; }
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble :is(p,li,span,strong,a) { color:inherit; }
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble .cw-meta.has-via { color:inherit; opacity:.85; }
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble .cw-meta:not(.has-via) { color:var(--faint)!important; }
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble code { background:color-mix(in srgb, var(--cw-user-ink, #111) 13%, transparent); border-color:color-mix(in srgb, var(--cw-user-ink, #111) 18%, transparent); color:inherit; }
  body.cowork[data-character-color] #cw .cw-row.me .cw-bubble .cw-message-refs { background:color-mix(in srgb, var(--cw-user-ink, #111) 10%, transparent); border-left-color:color-mix(in srgb, var(--cw-user-ink, #111) 42%, transparent); color:inherit; opacity:.88; }

  .cw-chat[data-character-color] { background:color-mix(in srgb,var(--character-color) 4%,var(--bg)); }
  .cw-info[data-character-color] { background:color-mix(in srgb,var(--character-color) 2%,var(--bg)); }
  .cw-chat[data-character-color] .cw-bubble a { color:var(--accent); }
  body.cowork[data-character-color] :is(.cw-widget-toggle,.cw-computer-toggle,.cw-gallery-toggle,.cw-info-toggle,.cw-jump-latest,.cw-profile-close,.workspace-search-trigger,.cw-attach,.voice-phone:not([aria-pressed=true]),.cw-panel-card-icon,.cw-widget-link-icon,.cw-widget-close,.cw-widget-dismiss,.cw-widget-new) svg,
  body.cowork[data-character-color] :is(.cw-computer-dock header>svg,.cw-gallery-empty>svg,.cw-clean-status svg,.cw-media-lightbox header button svg,.cw-media-lightbox header a svg,.cw-media-lightbox footer button svg,.cw-widget-options) { color:var(--cw-control-color)!important; }
  .cw-character-color { display:flex; align-items:center; flex-wrap:wrap; gap:10px; margin-top:14px; }
  .cw-character-color label { margin:0; letter-spacing:0; text-transform:none; color:var(--muted); font-size:12px; }
  .cw-character-color input[type=color] { width:32px; height:32px; padding:2px; border-radius:50%; cursor:pointer; }
  .cw-character-color .cw-colors { margin:0; gap:8px; }
  .cw-character-color .cw-colors button { width:24px; height:24px; padding:0; border:2px solid var(--card); box-shadow:0 0 0 1px var(--border); }
  .cw-character-color .cw-colors button[aria-pressed=true] { box-shadow:0 0 0 2px var(--accent); }
`;

export const COWORK_COLORS_JS = String.raw`
  var CW_CHARACTER_PALETTE=[['Coral','#ff6b57'],['Blue','#4c7df0'],['Amber','#eab308'],['Mint','#3fd68f'],['Violet','#9c6df2'],['Teal','#29b7ad'],['Orange','#f39b52'],['Indigo','#4f6396'],['Lime','#7ccf35'],['Rose','#e66ca9']];
  function cwCharacterColor(avatar) {
    var shape=cwAvatarShape(avatar&&avatar.shape,avatar&&avatar.color),color=avatar&&avatar.color;
    return /^#[0-9a-f]{6}$/i.test(color||'')?color.toLowerCase():CW_DOT_COLORS[shape];
  }
  function cwColorRgb(color){return [1,3,5].map(function(index){return parseInt(color.slice(index,index+2),16);});}
  function cwColorHue(color){var rgb=cwColorRgb(color).map(function(channel){return channel/255;}),max=Math.max.apply(Math,rgb),min=Math.min.apply(Math,rgb),delta=max-min;if(!delta)return 0;var hue=max===rgb[0]?(rgb[1]-rgb[2])/delta:max===rgb[1]?(rgb[2]-rgb[0])/delta+2:(rgb[0]-rgb[1])/delta+4;return (hue*60+360)%360;}
  function cwCharacterFilter(avatar,shape){var color=cwCharacterColor(avatar),base=CW_DOT_COLORS[shape];if(!base||color===base)return '';var rgb=cwColorRgb(color),source=cwColorRgb(base),high=Math.max.apply(Math,rgb),low=Math.min.apply(Math,rgb),sourceHigh=Math.max.apply(Math,source),sourceLow=Math.min.apply(Math,source),saturation=high?(high-low)/high:0,sourceSaturation=sourceHigh?(sourceHigh-sourceLow)/sourceHigh:1;return 'hue-rotate('+Math.round(cwColorHue(color)-cwColorHue(base))+'deg) saturate('+Math.min(2,(sourceSaturation?saturation/sourceSaturation:1)).toFixed(2)+') brightness('+Math.max(.25,Math.min(1.8,(sourceHigh?high/sourceHigh:1))).toFixed(2)+')';}
  function cwColorLuminance(rgb){return rgb.map(function(channel){var n=channel/255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4);}).reduce(function(sum,n,index){return sum+n*[.2126,.7152,.0722][index];},0);}
  function cwReadableAccent(color,light){var rgb=cwColorRgb(color),background=cwColorLuminance(light?[250,250,249]:[17,17,17]),target=light?0:255;for(var i=0;i<25;i++){var luminance=cwColorLuminance(rgb),contrast=(Math.max(luminance,background)+.05)/(Math.min(luminance,background)+.05);if(contrast>=4.5)break;rgb=rgb.map(function(channel){return Math.round(channel*.88+target*.12);});}return '#'+rgb.map(function(channel){return channel.toString(16).padStart(2,'0');}).join('');}
  function cwThemeElement(node,agent) {
    if(!node||!node.style||!node.setAttribute)return;
    if(!agent){node.removeAttribute('data-character-color');node.style.removeProperty('--cw-control-color');node.style.removeProperty('--cw-message-color');node.style.removeProperty('--cw-user-ink');return;}
    var avatar=typeof cwEffectiveAvatar==='function'?cwEffectiveAvatar(agent):agent.avatar,color=cwCharacterColor(avatar),light=document.documentElement&&document.documentElement.getAttribute('data-theme')==='light',accent=cwReadableAccent(color,light);
    node.setAttribute('data-character-color',color);
    node.style.setProperty('--cw-control-color',accent);node.style.setProperty('--cw-message-color',color);node.style.setProperty('--cw-user-ink',cwColorLuminance(cwColorRgb(color))>.179?'#000000':'#ffffff');
  }
  function cwApplyCharacterTheme() {
    var chat=$('cwChat'),panel=$('cwInfoPanel');if(!chat&&!panel)return;
    var cw=cwEnsure(),conv=cwActiveConv(),members=conv?cwConvMembers(conv):[],agent;
    if(cw.profileOpen||cw.connectionsOpen)agent=cwAgentById(cw.profileOpen?cw.profileAgentId:cw.connectionsAgentId);
    else agent=members.find(function(member){return member.id===cw.selectedAgentId;})||members.find(function(member){return member.id===(conv&&conv.chiefId);})||members[0];
    // Body-level custom tokens reach popovers/dialogs appended outside the chat.
    // They do not override the global theme when Cowork is closed.
    [document.body,$('cw'),chat,panel].forEach(function(node){cwThemeElement(node,agent);});
    // Retain the existing direct-chat theme separately from icon colouring.
    var chatAgent=conv&&conv.kind==='dm'?members[0]:null,light=document.documentElement&&document.documentElement.getAttribute('data-theme')==='light';
    [chat,panel].forEach(function(node){if(!node)return;if(!chatAgent){node.removeAttribute('data-character-color');['--character-color','--accent','--selected'].forEach(function(key){node.style.removeProperty(key);});return;}var color=cwCharacterColor(typeof cwEffectiveAvatar==='function'?cwEffectiveAvatar(chatAgent):chatAgent.avatar);node.setAttribute('data-character-color',color);node.style.setProperty('--character-color',color);node.style.setProperty('--cw-user-ink',cwColorLuminance(cwColorRgb(color))>.179?'#000000':'#ffffff');node.style.setProperty('--accent',cwReadableAccent(color,light));node.style.setProperty('--selected','color-mix(in srgb,'+color+' 12%,var(--card))');});
  }
`;
