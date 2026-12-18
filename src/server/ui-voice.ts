/** Shader adapted from LiveKit Agents UI's AgentAudioVisualizerAura (MIT). */
export const VOICE_AURA_FS = String.raw`precision highp float;

uniform vec2 iResolution;
uniform float iTime;
uniform float uSpeed;
uniform float uBlur;
uniform float uScale;
uniform float uShape;
uniform float uFrequency;
uniform float uAmplitude;
uniform float uBloom;
uniform float uMix;
uniform float uSpacing;
uniform float uColorShift;
uniform float uVariance;
uniform float uSmoothing;
uniform float uMode;
uniform vec3 uColor;

const float TAU = 6.283185;

// Noise for dithering
vec2 randFibo(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.xx + p.yx) * p.xy);
}

// Tonemap
vec3 Tonemap(vec3 x) {
  x *= 4.0;
  return x / (1.0 + x);
}

// Luma for alpha
float luma(vec3 color) {
  return dot(color, vec3(0.299, 0.587, 0.114));
}

// RGB to HSV
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

// HSV to RGB
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// SDF shapes
float sdCircle(vec2 st, float r) {
  return length(st) - r;
}

float sdLine(vec2 p, float r) {
  float halfLen = r * 2.0;
  vec2 a = vec2(-halfLen, 0.0);
  vec2 b = vec2(halfLen, 0.0);
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

float getSdf(vec2 st) {
  if(uShape == 1.0) return sdCircle(st, uScale);
  else if(uShape == 2.0) return sdLine(st, uScale);
  return sdCircle(st, uScale); // Default
}

vec2 turb(vec2 pos, float t, float it) {
  // Initial rotation matrix for swirl direction
  mat2 rotation = mat2(0.6, -0.25, 0.25, 0.9);
  // Secondary rotation applied each iteration (approx 53 degree rotation)
  mat2 layerRotation = mat2(0.6, -0.8, 0.8, 0.6);

  float frequency = mix(2.0, 15.0, uFrequency);
  float amplitude = uAmplitude;
  float frequencyGrowth = 1.4;
  float animTime = t * 0.1 * uSpeed;

  const int LAYERS = 4;
  for(int i = 0; i < LAYERS; i++) {
    // Calculate wave displacement for this layer
    vec2 rotatedPos = pos * rotation;
    vec2 wave = sin(frequency * rotatedPos + float(i) * animTime + it);

    // Apply displacement along rotation direction
    pos += (amplitude / frequency) * rotation[0] * wave;

    // Evolve parameters for next layer
    rotation *= layerRotation;
    amplitude *= mix(1.0, max(wave.x, wave.y), uVariance);
    frequency *= frequencyGrowth;
  }

  return pos;
}

const float ITERATIONS = 36.0;

// Light mode: opacity multiplier for the resting look, and how much of the aura remains at the
// dimmest point of a pulse (0-1)
const float LIGHT_MODE_OPACITY = 1.5;
const float LIGHT_MODE_MIN_FADE = 0.5;

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;

  vec3 pp = vec3(0.0);
  vec3 bloom = vec3(0.0);
  float t = iTime * 0.5;
  vec2 pos = uv - 0.5;

  vec2 prevPos = turb(pos, t, 0.0 - 1.0 / ITERATIONS);
  float spacing = mix(1.0, TAU, uSpacing);

  for(float i = 1.0; i < ITERATIONS + 1.0; i++) {
    float iter = i / ITERATIONS;
    vec2 st = turb(pos, t, iter * spacing);
    float d = abs(getSdf(st));
    float pd = distance(st, prevPos);
    prevPos = st;
    float dynamicBlur = exp2(pd * 2.0 * 1.4426950408889634) - 1.0;
    float ds = smoothstep(0.0, uBlur * 0.05 + max(dynamicBlur * uSmoothing, 0.001), d);

    // Shift color based on iteration using uColorScale
    vec3 color = uColor;
    if(uColorShift > 0.01) {
      vec3 hsv = rgb2hsv(color);
      // Shift hue by iteration
      hsv.x = fract(hsv.x + (1.0 - iter) * uColorShift * 0.3);
      color = hsv2rgb(hsv);
    }

    float invd = 1.0 / max(d + dynamicBlur, 0.001);
    pp += (ds - 1.0) * color;
    bloom += clamp(invd, 0.0, 250.0) * color;
  }

  pp *= 1.0 / ITERATIONS;

  vec3 color;

  // Dark mode (default)
  if(uMode < 0.5) {
    // use bloom effect
    bloom = bloom / (bloom + 2e4);
    color = (-pp + bloom * 3.0 * uBloom) * 1.2;
    color += (randFibo(fragCoord).x - 0.5) / 255.0;
    color = Tonemap(color);
    float alpha = luma(color) * uMix;
    fragColor = vec4(color * uMix, alpha);
  }

  // Light mode
  else {
    // no bloom effect
    color = -pp;
    color += (randFibo(fragCoord).x - 0.5) / 255.0;

    // Preserve hue by tone mapping brightness only
    float brightness = length(color);
    vec3 direction = brightness > 0.0 ? color / brightness : color;

    // Reinhard on brightness
    float factor = 2.0;
    float mappedBrightness = (brightness * factor) / (1.0 + brightness * factor);
    color = direction * mappedBrightness;

    // Boost saturation to compensate for white background bleed-through
    // When alpha < 1.0, white bleeds through making colors look desaturated
    // So we increase saturation to maintain vibrant appearance
    float gray = dot(color, vec3(0.2, 0.5, 0.1));
    float saturationBoost = 3.0;
    color = mix(vec3(gray), color, saturationBoost);

    // Clamp between 0-1
    color = clamp(color, 0.0, 1.0);

    // Fixed opacity: higher brightness would darken the aura past its resting look, and lower
    // brightness alone would let the light background through and wash the color out
    float alpha = mappedBrightness * LIGHT_MODE_OPACITY;

    // Dimmer moments in a pulse (uMix < 1.0) fade toward the background instead. Scaling color and
    // alpha together blends the resting look with the background (the canvas composites as
    // premultiplied alpha), so it gets lighter without shifting hue. Resting states keep fade = 1.0.
    float fade = mix(LIGHT_MODE_MIN_FADE, 1.0, smoothstep(0.5, 1.0, uMix));
    fragColor = vec4(color * fade, alpha * fade);
  }
}

void main(void) {
  vec4 color = vec4(0.0);
  mainImage(color, gl_FragCoord.xy);
  gl_FragColor = color;
}`;

export const VOICE_CSS = String.raw`
  .voice-phone { display:inline-flex; align-items:center; justify-content:center; width:32px; height:32px; padding:6px; border:0; border-radius:9px; background:transparent; color:var(--muted); cursor:pointer; transition:color .15s,background .15s,transform .12s; flex-shrink:0; }
  .voice-phone svg,.voice-bar button svg,.voice-setup svg,.voice-stage button svg { width:18px; height:18px; }
  .voice-phone:hover { color:var(--accent); background:var(--hover); }
  .voice-phone:active,.voice-bar button:active,.voice-stage button:active { transform:scale(.94); }
  .voice-phone[aria-pressed="true"] { color:var(--accent); }
  .voice-phone:focus-visible,.voice-bar button:focus-visible,.voice-stage button:focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
  .voice-bar { position:fixed; z-index:150; bottom:90px; left:50%; transform:translateX(-50%); width:min(440px,calc(100vw - 32px)); display:flex; align-items:center; gap:10px; padding:10px 14px; border:1px solid var(--border2); border-radius:18px; background:var(--card); backdrop-filter:blur(18px); box-shadow:0 6px 24px #0000000b; color:var(--text); }
  .voice-bar.voice-bar-inline {
    position:relative; z-index:2; bottom:auto; left:auto; transform:none; width:100%; margin:0 0 8px 0;
    border-radius:16px; border:1px solid color-mix(in srgb,var(--accent) 42%,var(--border2));
    background:linear-gradient(120deg, color-mix(in srgb,var(--accent) 12%,var(--card)), var(--card) 58%, color-mix(in srgb,var(--accent) 8%,var(--card)));
    box-shadow:0 8px 26px -14px color-mix(in srgb,var(--accent) 55%,transparent);
    animation:voice-bar-enter .26s cubic-bezier(.22,1,.36,1);
  }
  .voice-bar[hidden],.voice-stage[hidden] { display:none!important; }
  .voice-bar-info { min-width:0; flex:1; }
  .voice-bar-name { font-size:12px; font-weight:600; }
  .voice-bar-state,.voice-caption { font-size:11px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .voice-bar button { width:32px; height:32px; display:grid; place-items:center; border:0; background:transparent; color:var(--muted); border-radius:50%; cursor:pointer; }
  .voice-bar button:hover { background:var(--hover); }
  .voice-bar .voice-end,.voice-stage .voice-stage-end { color:var(--bad,#c84646); }
  .cw-composer.voice-composer-active,
  .composer.voice-composer-active {
    position:relative;
    transition:border-color .28s ease, box-shadow .28s ease, background .28s ease, min-height .28s cubic-bezier(.22,1,.36,1);
  }
  .cw-composer.voice-composer-active:not(.voice-composer-minimized),
  .composer.voice-composer-active:not(.voice-composer-minimized) {
    border-color:color-mix(in srgb,var(--accent) 55%,var(--border2));
    box-shadow:
      0 0 0 1px color-mix(in srgb,var(--accent) 32%,transparent),
      0 12px 34px -16px color-mix(in srgb,var(--accent) 65%,transparent);
    padding:0;
    overflow:hidden;
  }
  .cw-composer.voice-composer-active[data-voice-phase="speaking"]:not(.voice-composer-minimized),
  .composer.voice-composer-active[data-voice-phase="speaking"]:not(.voice-composer-minimized) {
    box-shadow:
      0 0 0 2px color-mix(in srgb,var(--accent) calc(28% + var(--voice-amp, 0) * 48%),transparent),
      0 14px 40px -14px color-mix(in srgb,var(--accent) 75%,transparent);
  }
  .cw-composer.voice-composer-active:not(.voice-composer-minimized) > :not(#gituVoiceStage),
  .composer.voice-composer-active:not(.voice-composer-minimized) > :not(#gituVoiceStage) {
    display:none!important;
  }
  .voice-stage {
    position:fixed; left:50%; bottom:22px; transform:translateX(-50%); z-index:160;
    width:min(540px,calc(100vw - 32px)); display:flex; align-items:center; justify-content:center;
    color:var(--text); pointer-events:none;
  }
  .voice-stage-card {
    pointer-events:auto; position:relative; width:100%; border:1px solid color-mix(in srgb,var(--accent) 42%,var(--border2)); border-radius:22px;
    background:color-mix(in srgb,var(--card) 94%,transparent); backdrop-filter:blur(20px);
    box-shadow:0 18px 46px -20px color-mix(in srgb,var(--accent) 55%,rgba(0,0,0,.45));
    padding:12px 16px; display:flex; align-items:center; gap:14px; overflow:hidden;
    --voice-amp:0;
  }
  .voice-stage.voice-stage-inline {
    position:relative; left:auto; bottom:auto; transform:none; z-index:1;
    width:100%; pointer-events:auto; animation:voice-composer-morph .32s cubic-bezier(.22,1,.36,1);
  }
  .voice-stage.voice-stage-inline .voice-stage-card {
    border:0; border-radius:inherit; box-shadow:none; background:transparent;
    padding:10px 14px; min-height:74px;
  }
  .voice-stage-card::before {
    content:''; position:absolute; inset:0; pointer-events:none; opacity:.55;
    background:linear-gradient(110deg,
      transparent 0%,
      color-mix(in srgb,var(--accent) 16%,transparent) 35%,
      color-mix(in srgb,var(--accent) 7%,transparent) 65%,
      transparent 100%);
    background-size:220% 100%;
    animation:voice-shimmer 4.2s ease-in-out infinite;
  }
  .voice-stage[data-phase="speaking"] .voice-stage-card::before { opacity:.9; animation-duration:2.2s; }
  .voice-stage[data-phase="thinking"] .voice-stage-card::before { opacity:.75; animation-duration:2.8s; }
  .voice-stage-orb-wrap {
    position:relative; width:56px; height:56px; flex:none; display:grid; place-items:center;
    --voice-amp:0;
  }
  .voice-stage-orb-wrap::before {
    content:''; position:absolute; inset:4%; border-radius:50%; pointer-events:none;
    background:radial-gradient(circle, color-mix(in srgb,var(--accent) 42%,transparent), transparent 70%);
    filter:blur(5px); opacity:calc(.35 + var(--voice-amp) * .55);
    transform:scale(calc(0.96 + var(--voice-amp) * 0.24));
    transition:opacity .1s ease, transform .1s ease;
  }
  .voice-stage-aura {
    position:absolute; inset:-14px; width:calc(100% + 28px); height:calc(100% + 28px);
    pointer-events:none; opacity:.94;
  }
  .voice-stage[data-phase="thinking"] .voice-stage-aura { opacity:.82; }
  .voice-stage[data-phase="speaking"] .voice-stage-avatar { animation:voice-talk-bob .5s ease-in-out infinite alternate; }
  .voice-stage-avatar {
    position:relative; z-index:1; width:40px; height:40px; border-radius:14px; display:grid; place-items:center;
    background:var(--card2); border:1px solid color-mix(in srgb,var(--accent) 40%,var(--border2)); overflow:hidden;
    box-shadow:0 6px 16px -8px color-mix(in srgb,var(--accent) 60%,rgba(0,0,0,.35));
    transform:scale(calc(1 + var(--voice-amp) * 0.1)); transition:transform .08s ease-out;
  }
  .voice-stage-character { width:34px; height:34px; }
  .voice-stage-main { position:relative; z-index:1; flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; text-align:left; }
  .voice-stage-heading { display:flex; align-items:center; gap:8px; min-width:0; }
  .voice-stage-name { font-size:13px; font-weight:600; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .voice-stage-state { font-size:11.5px; font-weight:600; color:var(--accent); white-space:nowrap; }
  .voice-stage-glow {
    height:3px; width:100%; max-width:220px; border-radius:99px; overflow:hidden;
    background:color-mix(in srgb,var(--border2) 65%,transparent); position:relative;
  }
  .voice-stage-glow > i {
    display:block; height:100%; width:calc(28% + var(--voice-amp, 0) * 72%);
    border-radius:99px; background:linear-gradient(90deg, color-mix(in srgb,var(--accent) 60%,var(--text)), var(--accent));
    transition:width .09s ease-out;
  }
  .voice-stage[data-phase="connecting"] .voice-stage-glow > i,
  .voice-stage[data-phase="thinking"] .voice-stage-glow > i {
    width:46%;
    animation:voice-scan 1.3s ease-in-out infinite alternate;
  }
  .voice-stage-caption {
    width:100%; max-height:44px; overflow-y:auto; font-size:12.5px; line-height:1.4; color:var(--muted);
  }
  .voice-stage-actions { position:relative; z-index:1; display:flex; align-items:center; gap:6px; flex:none; }
  .voice-stage-btn {
    width:36px; height:36px; border-radius:50%; border:1px solid var(--border2); background:var(--card2);
    color:var(--text); display:grid; place-items:center; cursor:pointer; transition:background .15s,transform .12s,border-color .15s;
  }
  .voice-stage-btn:hover { background:var(--hover); border-color:var(--border-strong); }
  .voice-stage-btn[aria-pressed="true"] { background:var(--accent-soft); color:var(--accent); border-color:var(--border-strong); }
  .voice-stage-end { background:rgba(200,70,70,.14); border-color:rgba(200,70,70,.38); }
  @keyframes voice-talk-bob { 0% { transform:translateY(0) scale(1); } 100% { transform:translateY(-2.5px) scale(1.04); } }
  @keyframes voice-shimmer { 0% { background-position:120% 0; } 50% { background-position:-20% 0; } 100% { background-position:120% 0; } }
  @keyframes voice-scan { 0% { transform:translateX(-20%); } 100% { transform:translateX(135%); } }
  @keyframes voice-composer-morph { 0% { opacity:0; transform:translateY(6px) scale(.98); } 100% { opacity:1; transform:translateY(0) scale(1); } }
  @keyframes voice-bar-enter { 0% { opacity:0; transform:translateY(4px); } 100% { opacity:1; transform:translateY(0); } }
  .voice-setup { width:min(440px,calc(100vw - 32px)); max-height:85dvh; overflow:auto; border:1px solid var(--border); border-radius:20px; padding:24px; color:var(--text); background:var(--card); }
  .voice-setup::backdrop { background:#0004; backdrop-filter:blur(4px); }
  .voice-setup h2 { font-size:20px; margin:8px 0; } .voice-setup p { color:var(--muted); font-size:13px; line-height:1.6; }
  .voice-setup label { display:block; margin-top:16px; font-size:12px; }
  .voice-setup input { display:block; width:100%; box-sizing:border-box; margin-top:6px; border:1px solid var(--border); border-radius:9px; padding:10px; color:var(--text); background:var(--bg); font:inherit; font-size:13px; }
  .voice-setup-close { float:right; border:0; background:transparent; color:var(--muted); cursor:pointer; }
  .voice-setup-save { margin-top:20px; border:0; padding:10px 0; background:transparent; color:var(--accent); font:inherit; cursor:pointer; }
  .voice-setup-error { color:var(--bad,#c84646)!important; }
  .live-chat-exchange { margin:12px 0; padding:0 2px; font-size:13px; line-height:1.6; }
  .live-chat-exchange small { display:block; color:var(--muted); font-size:11px; margin-bottom:3px; }
  @media (max-width:720px) {
    .voice-bar { bottom:86px; gap:8px; padding:9px 12px; }
    .voice-stage-card { padding:10px 12px; border-radius:18px; gap:10px; }
    .voice-stage.voice-stage-inline .voice-stage-card { padding:8px 10px; }
    .voice-stage-orb-wrap { width:46px; height:46px; }
    .voice-stage-avatar { width:34px; height:34px; }
    .voice-stage-aura { inset:-10px; width:calc(100% + 20px); height:calc(100% + 20px); }
  }
  @media (prefers-reduced-motion:reduce) { .voice-stage *, .voice-bar, .cw-composer.voice-composer-active, .composer.voice-composer-active { animation:none!important; transition:none!important; } .voice-phone,.voice-bar button { transition:none; } }
`;

export const VOICE_JS = String.raw`
  var VOICE_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var VOICE_PHONE=VOICE_SVG+'<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3 5.2 2 2 0 0 1 5 3h3a2 2 0 0 1 2 1.7l.5 2.8a2 2 0 0 1-.6 1.8l-1.3 1.3a16 16 0 0 0 5.8 5.8l1.3-1.3a2 2 0 0 1 1.8-.6l2.8.5a2 2 0 0 1 1.7 1.9z"/></svg>';
  var VOICE_MIC=VOICE_SVG+'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg>';
  var VOICE_END=VOICE_SVG+'<path d="M3 15v-4c5-5 13-5 18 0v4l-5-1v-3a14 14 0 0 0-8 0v3z"/></svg>';
  var VOICE_EXPAND=VOICE_SVG+'<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
  var VOICE_MINIMIZE=VOICE_SVG+'<path d="M6 9l6 6 6-6"/></svg>';
  var VOICE_KEYBOARD=VOICE_SVG+'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 13h6"/></svg>';
  var VOICE_AURA_VS='attribute vec3 aVertexPosition;void main(void){gl_Position=vec4(aVertexPosition,1.0);}';
  var VOICE_AURA_FS_SHADER=${JSON.stringify(VOICE_AURA_FS)};
  var voiceState={ generation:0, room:null, callId:null, target:null, starting:false, mic:null, muted:false, sdk:null, readyTimer:null, updatesTimer:null, workerReady:false, replyError:null, phase:'idle', stageMinimized:false, caption:'', transcript:[], audioCtx:null, meterRaf:0, micAnalyser:null, agentAnalyser:null, aura:null, dockedComposer:null };
  function voicePhoneButton(id) { return '<button type="button" class="voice-phone" id="'+id+'" aria-label="Call this agent" title="Talk live" aria-pressed="false">'+VOICE_PHONE+'</button>'; }
  function voiceUpdateButtons() { document.querySelectorAll('.voice-phone').forEach(function(button){var target=voiceState.target,cw=S.cw,selected=Boolean(voiceState.callId&&target&&(button.id==='mainVoiceCall'?target.kind==='main'&&(target.runId||'home')===S.active:target.kind==='cowork'&&cw&&target.conversationId===cw.active&&(target.threadId||null)===(cw.threadId||null)));button.setAttribute('aria-pressed',String(selected));}); }
  function voiceAvatarMarkup(target) {
    if(target&&target.kind==='cowork'&&target.agentId&&typeof cwAgentById==='function'&&typeof cwAvaImg==='function'){
      var a=cwAgentById(target.agentId);
      if(a)return cwAvaImg(a.avatar,a.id);
    }
    if(typeof characterHtml==='function')return characterHtml('orb','#60a5fa','voice-stage-character');
    return VOICE_PHONE;
  }
  function voiceFindComposer() {
    if(!document||typeof document.querySelector!=='function')return null;
    if(S&&S.active==='cowork')return document.querySelector('.cw-composer')||document.querySelector('.composer');
    return document.querySelector('.composer')||document.querySelector('.cw-composer');
  }
  function voiceClearComposerDock(composer) {
    if(!composer)return;
    if(composer.classList){composer.classList.remove('voice-composer-active');composer.classList.remove('voice-composer-minimized');}
    if(composer.dataset)delete composer.dataset.voicePhase;
    if(composer.style&&typeof composer.style.removeProperty==='function')composer.style.removeProperty('--voice-amp');
  }
  function voiceSyncComposerDock() {
    var stage=$('gituVoiceStage'),bar=$('gituVoiceBar');
    var composer=voiceFindComposer();
    if(voiceState.dockedComposer&&voiceState.dockedComposer!==composer){
      voiceClearComposerDock(voiceState.dockedComposer);
      voiceState.dockedComposer=null;
    }
    var hasCall=Boolean(stage||bar);
    var failed=Boolean(bar&&bar.dataset&&bar.dataset.phase==='failed');
    if(!hasCall||!composer){
      if(voiceState.dockedComposer){voiceClearComposerDock(voiceState.dockedComposer);voiceState.dockedComposer=null;}
      if(stage){
        if(stage.classList)stage.classList.remove('voice-stage-inline');
        if(document&&document.body&&stage.parentNode&&stage.parentNode!==document.body&&typeof document.body.appendChild==='function')document.body.appendChild(stage);
      }
      if(bar){
        if(bar.classList)bar.classList.remove('voice-bar-inline');
        if(document&&document.body&&bar.parentNode&&bar.parentNode!==document.body&&typeof document.body.appendChild==='function')document.body.appendChild(bar);
      }
      return;
    }
    voiceState.dockedComposer=composer;
    if(stage){
      if(stage.classList)stage.classList.add('voice-stage-inline');
      if(stage.parentNode!==composer&&typeof composer.appendChild==='function')composer.appendChild(stage);
    }
    if(bar){
      var wrap=(typeof composer.closest==='function'&&(composer.closest('.cw-composer-wrap')||composer.closest('.home-composer-wrap')))||composer.parentNode;
      if(wrap&&typeof wrap.insertBefore==='function'){
        if(bar.classList)bar.classList.add('voice-bar-inline');
        if(bar.parentNode!==wrap||bar.nextSibling!==composer)wrap.insertBefore(bar,composer);
      }
    }
    if(composer.classList){
      composer.classList.add('voice-composer-active');
      if(voiceState.stageMinimized||failed)composer.classList.add('voice-composer-minimized');
      else composer.classList.remove('voice-composer-minimized');
    }
    if(composer.dataset)composer.dataset.voicePhase=String(voiceState.phase||'connecting');
  }
  function voiceSyncStageVisibility() {
    var stage=$('gituVoiceStage'),bar=$('gituVoiceBar');
    var failed=bar&&bar.dataset&&bar.dataset.phase==='failed';
    if(stage)stage.hidden=Boolean(voiceState.stageMinimized||failed);
    if(bar&&stage)bar.hidden=Boolean(!voiceState.stageMinimized&&!failed);
    else if(bar)bar.hidden=false;
    voiceSyncComposerDock();
  }
  function voiceStopMeters() {
    if(voiceState.meterRaf&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(voiceState.meterRaf);
    voiceState.meterRaf=0;voiceState.micAnalyser=null;voiceState.agentAnalyser=null;
    if(voiceState.audioCtx){try{voiceState.audioCtx.close();}catch(_){}voiceState.audioCtx=null;}
    voiceAuraStop();
  }
  function voiceAttachAnalyser(track,kind) {
    if(!track||!track.mediaStreamTrack||typeof MediaStream!=='function')return;
    var AudioCtor=typeof window!=='undefined'&&(window.AudioContext||window.webkitAudioContext);
    if(typeof AudioCtor!=='function')return;
    try{
      if(!voiceState.audioCtx)voiceState.audioCtx=new AudioCtor();
      if(voiceState.audioCtx.state==='suspended'&&typeof voiceState.audioCtx.resume==='function')voiceState.audioCtx.resume().catch(function(){});
      var src=voiceState.audioCtx.createMediaStreamSource(new MediaStream([track.mediaStreamTrack]));
      var an=voiceState.audioCtx.createAnalyser();an.fftSize=64;an.smoothingTimeConstant=0.72;src.connect(an);
      if(kind==='agent')voiceState.agentAnalyser=an;else voiceState.micAnalyser=an;
      voiceStartMeterLoop();
    }catch(_){}
  }
  function voiceStartMeterLoop() {
    if(voiceState.meterRaf||typeof requestAnimationFrame!=='function')return;
    var data=typeof Uint8Array==='function'?new Uint8Array(32):null;
    function tick() {
      if(!voiceState.callId&&!voiceState.starting){voiceState.meterRaf=0;return;}
      var wrap=$('voiceStageOrbWrap');
      var an=voiceState.phase==='speaking'?(voiceState.agentAnalyser||voiceState.micAnalyser):(voiceState.micAnalyser||voiceState.agentAnalyser);
      var level=0;
      if(an&&data){
        an.getByteFrequencyData(data);
        var sum=0;for(var i=0;i<16;i++)sum+=data[i]||0;
        level=Math.min(1,(sum/(16*140)));
      }else if(voiceState.phase==='speaking'){
        level=0.35+0.35*Math.abs(Math.sin(Date.now()/180));
      }
      if(wrap&&wrap.style&&typeof wrap.style.setProperty==='function')wrap.style.setProperty('--voice-amp',level.toFixed(3));
      if(voiceState.dockedComposer&&voiceState.dockedComposer.style&&typeof voiceState.dockedComposer.style.setProperty==='function')voiceState.dockedComposer.style.setProperty('--voice-amp',level.toFixed(3));
      var card=$('voiceStageCard');if(card&&card.style&&typeof card.style.setProperty==='function')card.style.setProperty('--voice-amp',level.toFixed(3));
      voiceAuraVolume(level);
      voiceState.meterRaf=requestAnimationFrame(tick);
    }
    voiceState.meterRaf=requestAnimationFrame(tick);
  }
  function voiceAuraNow() {
    return typeof performance!=='undefined'&&performance&&typeof performance.now==='function'?performance.now():Date.now();
  }
  function voiceAuraColor() {
    var value='';
    try{value=String(getComputedStyle(document.documentElement).getPropertyValue('--accent')||'').trim();}catch(_){}
    var hex=/^#([0-9a-f]{6})$/i.exec(value)||/^#([0-9a-f]{3})$/i.exec(value);
    if(hex){
      var digits=hex[1];if(digits.length===3)digits=digits[0]+digits[0]+digits[1]+digits[1]+digits[2]+digits[2];
      var n=parseInt(digits,16);
      return [((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255];
    }
    var rgb=/^rgba?\(([^)]+)\)$/i.exec(value);
    if(rgb){
      var parts=rgb[1].split(/[^0-9.]+/);
      if(parts.length>=3){
        var channels=[parseFloat(parts[0]),parseFloat(parts[1]),parseFloat(parts[2])];
        if(channels.every(function(channel){return isFinite(channel);}))return [channels[0]/255,channels[1]/255,channels[2]/255];
      }
    }
    return [31/255,213/255,249/255];
  }
  // Mirrors useAgentAudioVisualizerAura from LiveKit Agents UI.
  function voiceAuraConfig(phase) {
    var p=String(phase||'');
    if(p==='speaking')return {speed:70,scale:0.3,amplitude:0.75,frequency:1.25,brightness:1.5};
    if(p==='listening'||p==='pre-connect-buffering')return {speed:20,scale:0.3,amplitude:1,frequency:0.7,brightness:[1.5,2]};
    if(p==='idle'||p==='failed'||p==='disconnected')return {speed:10,scale:0.2,amplitude:1.2,frequency:0.4,brightness:1};
    return {speed:30,scale:0.3,amplitude:0.5,frequency:1,brightness:[0.5,2.5]};
  }
  function voiceAuraVolume(level) {
    var aura=voiceState.aura;if(!aura)return;
    aura.volume=Math.max(0,Math.min(1,level||0));aura.dirty=true;
  }
  function voiceAuraPhase(phase) {
    var aura=voiceState.aura;if(!aura)return;
    var next=String(phase||'');
    if(next===aura.phase)return;
    aura.phase=next;aura.phaseAt=voiceAuraNow();aura.dirty=true;
  }
  function voiceAuraStop() {
    var aura=voiceState.aura;if(!aura)return;
    voiceState.aura=null;
    if(aura.raf&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(aura.raf);
    if(aura.observer&&typeof aura.observer.disconnect==='function')aura.observer.disconnect();
    if(aura.themeObserver&&typeof aura.themeObserver.disconnect==='function')aura.themeObserver.disconnect();
    if(aura.motionMedia&&aura.onMotionChange&&typeof aura.motionMedia.removeEventListener==='function')aura.motionMedia.removeEventListener('change',aura.onMotionChange);
    if(aura.onResize)window.removeEventListener('resize',aura.onResize);
    try{
      if(aura.gl){
        if(aura.program)aura.gl.deleteProgram(aura.program);
        if(aura.buffer)aura.gl.deleteBuffer(aura.buffer);
        var lose=aura.gl.getExtension('WEBGL_lose_context');
        if(lose)lose.loseContext();
      }
    }catch(_){}
  }
  function voiceAuraStart() {
    if(voiceState.aura)return;
    var canvas=$('voiceStageAura');
    if(!canvas||typeof canvas.getContext!=='function')return;
    var gl=null;
    try{
      gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,premultipliedAlpha:true,powerPreference:'low-power'})||canvas.getContext('experimental-webgl',{alpha:true,antialias:false,depth:false,premultipliedAlpha:true});
    }catch(_){}
    if(!gl)return;
    function compile(type,source) {
      var shader=gl.createShader(type);if(!shader)return null;
      gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
        try{console.warn('Gitu aura shader:',gl.getShaderInfoLog(shader));}catch(_){}
        gl.deleteShader(shader);return null;
      }
      return shader;
    }
    var vs=compile(gl.VERTEX_SHADER,VOICE_AURA_VS),fs=compile(gl.FRAGMENT_SHADER,VOICE_AURA_FS_SHADER);
    var program=gl.createProgram();
    if(!vs||!fs||!program){if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);if(program)gl.deleteProgram(program);return;}
    gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
    gl.deleteShader(vs);gl.deleteShader(fs);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      try{console.warn('Gitu aura program:',gl.getProgramInfoLog(program));}catch(_){}
      gl.deleteProgram(program);return;
    }
    var buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([1,1,0,-1,1,0,1,-1,0,-1,-1,0]),gl.STATIC_DRAW);
    var names=['iTime','iResolution','uSpeed','uBlur','uScale','uShape','uFrequency','uAmplitude','uBloom','uMix','uSpacing','uColorShift','uVariance','uSmoothing','uMode','uColor'];
    var uniform={};for(var i=0;i<names.length;i++)uniform[names[i]]=gl.getUniformLocation(program,names[i]);
    var reduced=false;
    try{reduced=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(_){}
    var aura={
      gl:gl,program:program,buffer:buffer,position:gl.getAttribLocation(program,'aVertexPosition'),uniform:uniform,
      raf:0,last:0,time:0,phase:String(voiceState.phase||'connecting'),phaseAt:voiceAuraNow(),volume:0,dirty:true,
      color:voiceAuraColor(),light:document.documentElement.getAttribute('data-theme')==='light',reduced:reduced,
      params:{speed:10,scale:0.2,amplitude:2,frequency:0.5,brightness:1.5}
    };
    voiceState.aura=aura;
    aura.onResize=function(){aura.dirty=true;};
    window.addEventListener('resize',aura.onResize);
    if(typeof ResizeObserver==='function'){
      aura.observer=new ResizeObserver(function(){aura.dirty=true;});
      aura.observer.observe(canvas);
    }
    if(typeof MutationObserver==='function'){
      aura.themeObserver=new MutationObserver(function(){
        aura.color=voiceAuraColor();
        aura.light=document.documentElement.getAttribute('data-theme')==='light';
        aura.dirty=true;
      });
      aura.themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    }
    try{
      aura.motionMedia=typeof window.matchMedia==='function'?window.matchMedia('(prefers-reduced-motion: reduce)'):null;
      if(aura.motionMedia){
        aura.onMotionChange=function(){aura.reduced=Boolean(aura.motionMedia.matches);aura.dirty=true;};
        if(typeof aura.motionMedia.addEventListener==='function')aura.motionMedia.addEventListener('change',aura.onMotionChange);
      }
    }catch(_){}
    if(typeof requestAnimationFrame!=='function')return;
    function frame(now) {
      if(voiceState.aura!==aura)return;
      aura.raf=requestAnimationFrame(frame);
      if(!canvas.clientWidth||!canvas.clientHeight){aura.last=now;return;}
      var dt=aura.last?Math.min(0.05,(now-aura.last)/1000):0;aura.last=now;
      if(!aura.reduced)aura.time+=dt;
      var config=voiceAuraConfig(aura.phase),params=aura.params;
      var ease=aura.reduced?1:1-Math.exp(-dt*8);
      params.speed+=(config.speed-params.speed)*ease;
      params.amplitude+=(config.amplitude-params.amplitude)*ease;
      params.frequency+=(config.frequency-params.frequency)*ease;
      var scaleTarget=config.scale;
      if(aura.phase==='speaking'&&aura.volume>0)scaleTarget=0.2+0.2*Math.min(1,aura.volume);
      params.scale+=(scaleTarget-params.scale)*(aura.reduced?1:1-Math.exp(-dt*(aura.phase==='listening'?4:9)));
      var brightnessTarget=config.brightness;
      if(typeof brightnessTarget!=='number'){
        var pulse=0.5;
        if(!aura.reduced)pulse=0.5-0.5*Math.cos(Math.max(0,now-aura.phaseAt)/1000*2*Math.PI/0.7);
        brightnessTarget=brightnessTarget[0]+(brightnessTarget[1]-brightnessTarget[0])*pulse;
      }
      params.brightness+=(brightnessTarget-params.brightness)*(aura.reduced?1:1-Math.exp(-dt*10));
      var dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1));
      var width=Math.max(1,Math.round(canvas.clientWidth*dpr)),height=Math.max(1,Math.round(canvas.clientHeight*dpr));
      if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;aura.dirty=true;}
      if(aura.reduced&&!aura.dirty)return;
      aura.dirty=false;
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(aura.program);
      gl.bindBuffer(gl.ARRAY_BUFFER,aura.buffer);
      gl.enableVertexAttribArray(aura.position);
      gl.vertexAttribPointer(aura.position,3,gl.FLOAT,false,0,0);
      if(aura.uniform.iTime)gl.uniform1f(aura.uniform.iTime,aura.time);
      if(aura.uniform.iResolution)gl.uniform2f(aura.uniform.iResolution,canvas.width,canvas.height);
      if(aura.uniform.uSpeed)gl.uniform1f(aura.uniform.uSpeed,params.speed);
      if(aura.uniform.uBlur)gl.uniform1f(aura.uniform.uBlur,0.2);
      if(aura.uniform.uScale)gl.uniform1f(aura.uniform.uScale,params.scale);
      if(aura.uniform.uShape)gl.uniform1f(aura.uniform.uShape,1);
      if(aura.uniform.uFrequency)gl.uniform1f(aura.uniform.uFrequency,params.frequency);
      if(aura.uniform.uAmplitude)gl.uniform1f(aura.uniform.uAmplitude,params.amplitude);
      if(aura.uniform.uBloom)gl.uniform1f(aura.uniform.uBloom,0);
      if(aura.uniform.uMix)gl.uniform1f(aura.uniform.uMix,Math.max(0,params.brightness));
      if(aura.uniform.uSpacing)gl.uniform1f(aura.uniform.uSpacing,0.5);
      if(aura.uniform.uColorShift)gl.uniform1f(aura.uniform.uColorShift,0.05);
      if(aura.uniform.uVariance)gl.uniform1f(aura.uniform.uVariance,0.1);
      if(aura.uniform.uSmoothing)gl.uniform1f(aura.uniform.uSmoothing,1);
      if(aura.uniform.uMode)gl.uniform1f(aura.uniform.uMode,aura.light?1:0);
      if(aura.uniform.uColor)gl.uniform3f(aura.uniform.uColor,aura.color[0],aura.color[1],aura.color[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    aura.raf=requestAnimationFrame(frame);
  }
  function voiceSetCaption(text) {
    voiceState.caption=String(text||'');
    if($('voiceCaption'))$('voiceCaption').textContent=voiceState.caption;
    var stageText=voiceState.caption||(voiceState.phase==='thinking'?'Thinking…':voiceState.phase==='speaking'?'Speaking…':'');
    var stageCaption=$('voiceStageCaption');
    if(stageCaption){stageCaption.textContent=stageText;stageCaption.hidden=!stageText;}
  }
  // LiveKit publishes final transcription segments with the transcribed track SID:
  // the local microphone is the user, everything else is the agent.
  function voiceTranscriptRole(info) {
    try {
      var trackId=(info&&info.attributes||{})['lk.transcribed_track_id'];
      var local=voiceState.room&&voiceState.room.localParticipant;
      var publications=local&&local.trackPublications;
      var publication=trackId&&publications?(typeof publications.get==='function'?publications.get(trackId):publications[trackId]):null;
      return publication?'user':'agent';
    } catch(_) { return 'agent'; }
  }
  function voiceAppendTranscript(role,text) {
    var clean=String(text||'').replace(/\s+/g,' ').trim();
    if(!clean)return;
    var list=voiceState.transcript||(voiceState.transcript=[]);
    var last=list[list.length-1];
    if(last&&last.role===role)last.text=(last.text+' '+clean).slice(-4000);
    else list.push({role:role,text:clean.slice(-4000)});
    if(list.length>200)list.splice(0,list.length-200);
  }
  function voiceSyncMuteUi() {
    var label=voiceState.muted?'Unmute microphone':'Mute microphone';
    [$('voiceMute'),$('voiceStageMute')].forEach(function(btn){
      if(!btn)return;
      if(typeof btn.setAttribute==='function'){btn.setAttribute('aria-pressed',String(voiceState.muted));btn.setAttribute('aria-label',label);}
      btn.title=label;
    });
  }
  function voiceShowBar(name,phase) {
    var bar=$('gituVoiceBar');
    if(!bar){
      bar=document.createElement('div');bar.className='voice-bar';bar.id='gituVoiceBar';bar.setAttribute('aria-label','Live agent call');
      bar.innerHTML='<div class="voice-bar-info"><div class="voice-bar-name" id="voiceName"></div><div class="voice-bar-state" id="voicePhase" role="status" aria-live="polite"></div><div class="voice-caption" id="voiceCaption"></div></div><button type="button" id="voiceOpenStage" title="Open voice visualizer" aria-label="Open voice visualizer">'+VOICE_EXPAND+'</button><button type="button" id="voiceEnableAudio" title="Enable audio" aria-label="Enable audio" hidden>'+VOICE_PHONE+'</button><button type="button" id="voiceMute" title="Mute microphone" aria-label="Mute microphone" aria-pressed="false">'+VOICE_MIC+'</button><button type="button" class="voice-end" id="voiceEnd" title="End call — work continues" aria-label="End call">'+VOICE_END+'</button>';
      document.body.appendChild(bar);
      var endCall=function(){voiceEnd();};
      var enableAudio=function(){if(voiceState.room)voiceState.room.startAudio().then(function(){if($('voiceEnableAudio'))$('voiceEnableAudio').hidden=true;if($('voiceStageAudio'))$('voiceStageAudio').hidden=true;}).catch(function(){toast('Audio is blocked. Allow sound for this page and try again.',true);});};
      var toggleMute=async function(){if(!voiceState.mic)return;try{if(voiceState.muted)await voiceState.mic.unmute();else await voiceState.mic.mute();voiceState.muted=!voiceState.muted;voiceSyncMuteUi();}catch(e){toast(e.message,true);}};
      if($('voiceEnd'))$('voiceEnd').onclick=endCall;
      if($('voiceEnableAudio'))$('voiceEnableAudio').onclick=enableAudio;
      if($('voiceMute'))$('voiceMute').onclick=toggleMute;
      if($('voiceOpenStage'))$('voiceOpenStage').onclick=function(){voiceState.stageMinimized=false;voiceSyncStageVisibility();};
    }
    var stage=$('gituVoiceStage');
    if(!stage){
      stage=document.createElement('section');stage.className='voice-stage';stage.id='gituVoiceStage';stage.setAttribute('role','region');stage.setAttribute('aria-label','Live voice composer');
      stage.innerHTML='<div class="voice-stage-card" id="voiceStageCard"><div class="voice-stage-orb-wrap" id="voiceStageOrbWrap"><canvas class="voice-stage-aura" id="voiceStageAura" aria-hidden="true"></canvas><div class="voice-stage-avatar" id="voiceStageAvatar"></div></div><div class="voice-stage-main"><div class="voice-stage-heading"><span class="voice-stage-name" id="voiceStageName"></span><span class="voice-stage-state" id="voiceStageState" role="status" aria-live="polite"></span></div><div class="voice-stage-glow" aria-hidden="true"><i></i></div><div class="voice-stage-caption" id="voiceStageCaption" aria-live="polite"></div></div><div class="voice-stage-actions"><button type="button" id="voiceStageMin" class="voice-stage-btn" title="Type while talking" aria-label="Switch to typing">'+VOICE_KEYBOARD+'</button><button type="button" id="voiceStageAudio" class="voice-stage-btn" title="Enable audio" aria-label="Enable audio" hidden>'+VOICE_PHONE+'</button><button type="button" id="voiceStageMute" class="voice-stage-btn" title="Mute microphone" aria-label="Mute microphone" aria-pressed="false">'+VOICE_MIC+'</button><button type="button" id="voiceStageEnd" class="voice-stage-btn voice-stage-end" title="End call — work continues" aria-label="End call">'+VOICE_END+'</button></div></div>';
      document.body.appendChild(stage);
      voiceSyncComposerDock();
      voiceAuraStart();
      if($('voiceStageMin'))$('voiceStageMin').onclick=function(){voiceState.stageMinimized=true;voiceSyncStageVisibility();};
      if($('voiceStageEnd'))$('voiceStageEnd').onclick=function(){voiceEnd();};
      if($('voiceStageAudio')&&$('voiceEnableAudio'))$('voiceStageAudio').onclick=$('voiceEnableAudio').onclick;
      if($('voiceStageMute')&&$('voiceMute'))$('voiceStageMute').onclick=$('voiceMute').onclick;
    }
    $('voiceName').textContent=name;$('voiceMute').hidden=false;
    if($('voiceStageName'))$('voiceStageName').textContent=name;
    if($('voiceStageAvatar'))$('voiceStageAvatar').innerHTML=voiceAvatarMarkup(voiceState.target);
    voiceSetPhase(phase);
    voiceSetCaption(voiceState.caption);
    voiceSyncStageVisibility();
  }
  function voiceSetPhase(phase) {
    voiceState.phase=phase;
    voiceAuraPhase(phase);
    var label=({connecting:'Connecting…',listening:'Listening',thinking:'Thinking…',speaking:'Speaking',reconnecting:'Reconnecting…'})[phase]||phase;
    var bar=$('gituVoiceBar');
    if(bar){if(bar.dataset)bar.dataset.phase=phase;$('voicePhase').textContent=label;$('voicePhase').title=label;}
    var stage=$('gituVoiceStage');
    if(stage&&stage.dataset)stage.dataset.phase=phase;
    if($('voiceStageState'))$('voiceStageState').textContent=label;
    if(voiceState.dockedComposer&&voiceState.dockedComposer.dataset)voiceState.dockedComposer.dataset.voicePhase=String(phase||'');
    if(!voiceState.caption&&$('voiceStageCaption'))voiceSetCaption('');
    voiceSyncStageVisibility();
  }
  async function voiceEnd() {
    var target=voiceState.target,transcript=(voiceState.transcript||[]).slice();
    ++voiceState.generation;var room=voiceState.room,id=voiceState.callId,mic=voiceState.mic;
    clearTimeout(voiceState.readyTimer);voiceState.readyTimer=null;
    if(typeof clearInterval==='function'&&voiceState.updatesTimer)clearInterval(voiceState.updatesTimer);voiceState.updatesTimer=null;
    voiceState.workerReady=false;
    voiceStopMeters();
    if(voiceState.dockedComposer){voiceClearComposerDock(voiceState.dockedComposer);voiceState.dockedComposer=null;}
    voiceState.room=null;voiceState.callId=null;voiceState.mic=null;voiceState.target=null;voiceState.starting=false;voiceState.muted=false;voiceState.replyError=null;voiceState.phase='idle';voiceState.caption='';voiceState.transcript=[];voiceState.stageMinimized=false;
    var bar=$('gituVoiceBar');if(bar)bar.remove();
    var stage=$('gituVoiceStage');if(stage&&typeof stage.remove==='function')stage.remove();
    voiceSyncComposerDock();
    voiceUpdateButtons();
    if(mic)mic.stop();if(room)await room.disconnect().catch(function(){});
    if(id)document.querySelectorAll('[data-gitu-voice-audio="'+id+'"]').forEach(function(audio){audio.remove();});
    // Record the call in the chat as an expandable transcript before ending it.
    if(id&&transcript.length&&target&&target.kind==='cowork'&&target.conversationId){
      await api('/api/voice/calls/'+encodeURIComponent(id)+'/transcript',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({transcript:transcript})}).catch(function(){});
    }
    if(id)await api('/api/voice/calls/'+encodeURIComponent(id),{method:'DELETE'}).catch(function(){});
  }
  function voiceLoadSdk() {
    if(window.LivekitClient)return Promise.resolve(window.LivekitClient);
    if(!voiceState.sdk)voiceState.sdk=new Promise(function(resolve,reject){var script=document.createElement('script');script.src='/vendor/livekit-client.js';script.onload=function(){resolve(window.LivekitClient);};script.onerror=function(){voiceState.sdk=null;reject(new Error('Could not load live audio.'));};document.head.appendChild(script);});return voiceState.sdk;
  }
  function voiceSetup(config,afterSave) {
    var old=$('voiceSetup');if(old){old.showModal();return;}
    var dialog=document.createElement('dialog');dialog.id='voiceSetup';dialog.className='voice-setup';dialog.setAttribute('aria-labelledby','voiceSetupTitle');
    dialog.innerHTML='<button type="button" class="voice-setup-close" aria-label="Close setup">'+VOICE_SVG+'<path d="m6 6 12 12M18 6 6 18"/></svg></button><h2 id="voiceSetupTitle">Connect LiveKit Voice</h2><p>Voice calling works automatically when signed in with Pikpam Managed Voice. You can also connect your own LiveKit Cloud project (BYOK) below.</p><form><label>Project URL<input name="url" type="url" placeholder="wss://your-project.livekit.cloud" value="'+esc(config.url||'')+'" required></label><label>API key<input name="apiKey" type="password" autocomplete="new-password" required></label><label>API secret<input name="apiSecret" type="password" autocomplete="new-password" minlength="20" required></label><p>Credentials use Gitu’s secure key store and are never added to chat.</p><p class="voice-setup-error" role="alert" hidden></p><button class="voice-setup-save" type="submit">Connect project →</button></form>';
    document.body.appendChild(dialog);dialog.querySelector('.voice-setup-close').onclick=function(){dialog.close();};dialog.addEventListener('close',function(){dialog.remove();});
    dialog.querySelector('form').onsubmit=async function(event){event.preventDefault();var form=this,button=form.querySelector('button[type="submit"]'),error=form.querySelector('[role="alert"]');button.disabled=true;error.hidden=true;try{var data={agentName:config.agentName||'gitu-voice'};new FormData(form).forEach(function(value,key){data[key]=String(value);});await api('/api/voice/config',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(data)});form.reset();dialog.close();if(afterSave)afterSave();}catch(e){error.textContent=e.message;error.hidden=false;}finally{button.disabled=false;}};
    dialog.showModal();
  }
  async function voicePrepareWorker(generation) {
    await api('/api/voice/prepare',{method:'POST'});
    var deadline=Date.now()+16*60*1000,attempt=0;
    while(generation===voiceState.generation){
      var worker=await api('/api/voice/worker');
      if(generation!==voiceState.generation)return false;
      if(worker.phase==='ready')return true;
      if(worker.phase==='failed')throw new Error(worker.message||'Voice setup failed. Try again.');
      if(Date.now()>deadline)throw new Error('LiveKit is still preparing voice. Try the call again shortly.');
      voiceSetPhase(worker.message||'Preparing live voice…');
      var wait=Math.min(1000,350+attempt*150);attempt++;
      await new Promise(function(resolve){setTimeout(resolve,wait);});
    }
    return false;
  }
  async function startGituVoice(target) {
    if(voiceState.starting)return;
    if(voiceState.callId){var same=JSON.stringify(voiceState.target)===JSON.stringify(target);await voiceEnd();if(same)return;}
    var generation=++voiceState.generation;voiceState.starting=true;voiceState.target=target;voiceState.stageMinimized=false;voiceState.caption='';voiceState.transcript=[];
    try{
      if(window.isSecureContext===false)throw new Error('Voice calls need a secure connection. Open your Gitu server using its HTTPS address, then try again.');
      var config=await api('/api/voice/config');if(generation!==voiceState.generation)return;
      if(!config.configured){
        if(config.pikpamConnected&&config.pikpamAvailable===false){
          throw new Error('Pikpam Managed Voice is currently disabled on your platform. Enable Voice & Realtime in Pikpam Admin, then try again.');
        }
        voiceState.starting=false;voiceSetup(config,function(){startGituVoice(target);});return;
      }
      voiceShowBar('Calling your agent','connecting');
      var sdkPromise=voiceLoadSdk();
      if(!await voicePrepareWorker(generation))return;
      var sdk=await sdkPromise;
      var mic=await sdk.createLocalAudioTrack({echoCancellation:true,noiseSuppression:true,autoGainControl:true});
      if(generation!==voiceState.generation){mic.stop();return;}voiceState.mic=mic;
      voiceAttachAnalyser(mic,'mic');
      var call=await api('/api/voice/calls',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(target)});
      if(generation!==voiceState.generation){mic.stop();await api('/api/voice/calls/'+call.callId,{method:'DELETE'});return;}
      voiceState.callId=call.callId;voiceShowBar(call.name,'connecting');voiceUpdateButtons();
      var room=new sdk.Room({adaptiveStream:true,dynacast:true});voiceState.room=room;
      function workerReady(participant){if(voiceState.room!==room||!participant.isAgent)return;voiceState.workerReady=true;clearTimeout(voiceState.readyTimer);voiceState.readyTimer=null;voiceSetPhase(participant.attributes['lk.agent.state']||'listening');}
      room.registerRpcMethod('gitu.voice.reply',async function(invocation){
        if(voiceState.callId!==call.callId)throw new Error('This call ended.');
        var participant=room.remoteParticipants.get(invocation.callerIdentity);if(!participant||!participant.isAgent)throw new Error('Only the dispatched voice agent can use this bridge.');
        var payload=JSON.parse(invocation.payload);if(payload.callId!==call.callId)throw new Error('Wrong call.');
        voiceState.replyError=null;
        if(payload.text)voiceSetCaption('You: '+payload.text);
        voiceSetPhase('thinking');
        var reply;
        try{reply=await api('/api/voice/calls/'+call.callId+'/reply',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:payload.id,text:payload.text})});voiceState.replyError=null;}
        catch(e){var message=e.message;try{message=JSON.parse(message).error||message;}catch(_){}voiceState.replyError=message;voiceSetPhase(message);return JSON.stringify({text:'I’m having trouble getting my reply. Please check the message shown in the call controls and try again.'});}
        if(reply&&reply.text)voiceSetCaption(reply.text);
        // Rendering is best effort. A UI refresh must never reject a successful
        // speech RPC after the backend has already accepted the user's request.
        try{
          if(reply.runId){
            if(target.kind==='main'&&!target.runId){target.runId=reply.runId;if(voiceState.target)voiceState.target.runId=reply.runId;voiceUpdateButtons();}
            if(S.active==='home'){Promise.resolve(openRun(reply.runId)).catch(function(){});renderSidebar();}
          }
          if(target.kind==='cowork'&&S.cw&&S.cw.active===target.conversationId)Promise.resolve(cwPoll()).catch(function(){});
        }catch(_){}
        return JSON.stringify(reply);
      });
      room.registerRpcMethod('gitu.voice.status',async function(invocation){
        var participant=room.remoteParticipants.get(invocation.callerIdentity);
        if(voiceState.callId!==call.callId||!participant||!participant.isAgent)throw new Error('This voice worker is not authorized.');
        var status=JSON.parse(invocation.payload);if(status.callId!==call.callId)throw new Error('Wrong call.');
        var stages={tts:'Speech generation',llm:'Agent reply',stt:'Speech recognition'};
        if(status.error&&stages[status.stage]){var code=/^[A-Za-z0-9_]{1,48}$/.test(status.code||'')?status.code:'unavailable';voiceState.replyError=stages[status.stage]+' failed ('+code+'). Check LiveKit or retry the call.';voiceSetPhase(voiceState.replyError);}
        if(status.stage==='audio'){voiceState.replyError=null;var bar=$('gituVoiceBar');if(bar)bar.dataset.audioGenerated='true';}
        return '{}';
      });
      room.on(sdk.RoomEvent.TrackSubscribed,function(track){if(track.kind==='audio'){var audio=track.attach();audio.dataset.gituVoiceAudio=call.callId;document.body.appendChild(audio);voiceAttachAnalyser(track,'agent');}});
      room.on(sdk.RoomEvent.TrackUnsubscribed,function(track){track.detach().forEach(function(element){element.remove();});});
      room.on(sdk.RoomEvent.ParticipantConnected,workerReady);
      room.on(sdk.RoomEvent.ParticipantDisconnected,function(participant){if(voiceState.room===room&&participant.isAgent){voiceEnd();toast('The voice worker disconnected. Your task continues.',true);}});
      room.on(sdk.RoomEvent.ParticipantAttributesChanged,function(changed,participant){if(voiceState.room===room&&participant.isAgent&&changed['lk.agent.state']){workerReady(participant);voiceSetPhase(voiceState.replyError||changed['lk.agent.state']);}});
      room.on(sdk.RoomEvent.AudioPlaybackStatusChanged,function(){var dis=room.canPlaybackAudio;if($('voiceEnableAudio'))$('voiceEnableAudio').hidden=dis;if($('voiceStageAudio'))$('voiceStageAudio').hidden=dis;});
      room.on(sdk.RoomEvent.Reconnecting,function(){voiceSetPhase('reconnecting');});
      room.on(sdk.RoomEvent.Reconnected,function(){voiceSetPhase('listening');});
      room.on(sdk.RoomEvent.Disconnected,function(){if(voiceState.room===room){voiceEnd();toast('Call ended. Your task continues.');}document.querySelectorAll('[data-gitu-voice-audio="'+call.callId+'"]').forEach(function(audio){audio.remove();});});
      room.registerTextStreamHandler('lk.transcription',async function(reader){var caption='';for await(var chunk of reader){caption=(caption+chunk).slice(-4000);if(voiceState.callId===call.callId)voiceSetCaption(caption);}var attrs=reader&&reader.info&&reader.info.attributes||{};if(String(attrs['lk.transcription_final'])==='true'&&voiceState.callId===call.callId)voiceAppendTranscript(voiceTranscriptRole(reader.info),caption);});
      await room.connect(call.url,call.token);
      if(generation!==voiceState.generation){await room.disconnect();return;}
      room.remoteParticipants.forEach(workerReady);
      if(!voiceState.workerReady)voiceState.readyTimer=setTimeout(function(){if(voiceState.room===room&&!voiceState.workerReady){voiceEnd();toast(call.mode==='pikpam'?'Pikpam voice worker did not join. Check Voice & Realtime in Pikpam Admin, then try again.':'The voice worker did not join. Deploy gitu-voice in your connected LiveKit project, then try again.',true);}},25000);
      if(typeof setInterval==='function')voiceState.updatesTimer=setInterval(function(){
        if(generation!==voiceState.generation||voiceState.room!==room||!voiceState.workerReady)return;
        api('/api/voice/calls/'+encodeURIComponent(call.callId)+'/updates').then(function(res){
          if(generation!==voiceState.generation||voiceState.room!==room||!res||!Array.isArray(res.announcements)||!res.announcements.length)return;
          var agentId=null;room.remoteParticipants.forEach(function(p){if(!agentId&&p.isAgent)agentId=p.identity;});
          try{if(target.kind==='cowork'&&S.cw&&S.cw.active===target.conversationId)Promise.resolve(cwPoll()).catch(function(){});else if(target.kind==='main'&&target.runId&&S.active===target.runId)Promise.resolve(openRun(target.runId)).catch(function(){});}catch(_){}
          res.announcements.forEach(function(item){
            if(!item||typeof item.text!=='string'||!item.text.trim())return;
            voiceSetCaption(item.text);
            voiceAppendTranscript('agent',item.text);
            if(agentId&&room.localParticipant&&typeof room.localParticipant.performRpc==='function'){
              room.localParticipant.performRpc({destinationIdentity:agentId,method:'gitu.voice.say',payload:JSON.stringify({callId:call.callId,id:item.id||'',text:item.text}),responseTimeout:10000}).catch(function(){});
            }
          });
        }).catch(function(){});
      },2500);
      await room.localParticipant.publishTrack(mic);
      await room.startAudio().catch(function(){if($('voiceEnableAudio'))$('voiceEnableAudio').hidden=false;if($('voiceStageAudio'))$('voiceStageAudio').hidden=false;});
    }catch(e){if(generation===voiceState.generation){await voiceEnd();var message=e.name==='NotAllowedError'?'Allow microphone access to start a call.':e.message;voiceShowBar('Live voice',message);$('gituVoiceBar').dataset.phase='failed';if($('gituVoiceBar'))$('gituVoiceBar').hidden=false;if($('gituVoiceStage'))$('gituVoiceStage').hidden=true;$('voiceMute').hidden=true;var retry=document.createElement('button');retry.type='button';retry.id='voiceRetry';retry.title='Retry call';retry.setAttribute('aria-label','Retry call');retry.innerHTML=VOICE_SVG+'<path d="M3 11a9 9 0 1 1 3 7M3 4v7h7"/></svg>';retry.onclick=function(){voiceEnd().then(function(){startGituVoice(target);});};$('gituVoiceBar').appendChild(retry);toast(message,true);}}
    finally{if(generation===voiceState.generation)voiceState.starting=false;}
  }
  function bindGituVoice() {var button=$('mainVoiceCall');if(button)button.onclick=function(){var model=(S.sel.model||'').split('::');startGituVoice({kind:'main',runId:S.active==='home'?undefined:S.active,provider:model[0],model:model[1],projectPath:effectiveProjectPath()||undefined});};voiceUpdateButtons();voiceSyncComposerDock();}
  window.addEventListener('pagehide',function(){if(voiceState.callId)navigator.sendBeacon('/api/voice/calls/'+encodeURIComponent(voiceState.callId)+'/end',new Blob(['{}'],{type:'application/json'}));});
`;
