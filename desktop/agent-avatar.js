  /**
   * <agent-avatar> — Zero-dependency minimalist blob/clay AI agent Web Component.
   * Features cursor tracking, natural blinking, 6 silhouettes, expressions, and per-action moves.
   *
   * Usage:
   *   <agent-avatar shape="squircle" expression="idle" accent="#60a5fa" size="180"></agent-avatar>
   *   el.playMove('bounce', true); el.stopMove();
   */
  var AGENT_AVATAR_SHAPES = {
    squircle: 'M 120 42 C 174 42 198 66 198 120 C 198 174 174 198 120 198 C 66 198 42 174 42 120 C 42 66 66 42 120 42 Z',
    blob: 'M 124 42 C 166 40 194 68 197 108 C 200 152 174 194 126 197 C 76 200 43 168 42 122 C 41 74 78 44 124 42 Z',
    cloud: 'M 94 52 C 110 38 134 38 150 52 C 174 48 196 68 194 94 C 208 112 204 144 182 158 C 180 184 156 198 132 192 C 116 204 92 200 80 184 C 54 186 38 164 46 140 C 32 120 38 90 60 80 C 60 58 78 48 94 52 Z',
    pill: 'M 86 58 L 154 58 C 186 58 206 84 206 120 C 206 156 186 182 154 182 L 86 182 C 54 182 34 156 34 120 C 34 84 54 58 86 58 Z',
    drop: 'M 120 38 C 148 68 194 106 194 142 C 194 178 162 198 120 198 C 78 198 46 178 46 142 C 46 106 92 68 120 38 Z',
    triangle: 'M 120 44 C 138 44 196 144 196 168 C 196 190 174 196 120 196 C 66 196 44 190 44 168 C 44 144 102 44 120 44 Z'
  };

  /** Map an activity phase, tool name, or status line to an expressive character state & movement. */
  function resolveAgentAvatarAction(input) {
    var obj = input && typeof input === 'object' ? input : { text: input };
    var text = String(obj.text || obj.detail || '').trim();
    var tool = String(obj.tool || '').trim().toLowerCase();
    var phase = String(obj.phase || '').trim().toLowerCase();
    var detail = String(obj.detail || '').trim();
    var combined = (text + (detail && detail !== text ? ' ' + detail : '')).trim();

    if (obj.toolOk === false || /\b(failed|error|denied|blocked|recovering|retrying)\b/i.test(combined)) {
      return { expression: 'surprised', move: 'shake', action: 'error' };
    }
    if (
      obj.waiting === true ||
      tool === 'ask_user' ||
      tool === 'request_permission' ||
      tool === 'request_credential' ||
      tool === 'request_browser_auth' ||
      tool === 'computer_handoff' ||
      /\b(waiting|approval|answers|permission|credential)\b/i.test(combined)
    ) {
      return { expression: 'surprised', move: 'nod', action: 'waiting' };
    }
    if (
      (phase === 'responding' && !tool) ||
      /^(?:responding|writing a reply|composing|speaking|typing\b)/i.test(combined)
    ) {
      return { expression: 'speaking', move: 'speak', action: 'responding' };
    }
    if (tool === 'switch_computer' || /switch(?:ing)?\s+(?:active\s+)?computer/i.test(combined)) {
      return { expression: 'happy', move: 'hop', action: 'switch' };
    }
    if (
      tool === 'desktop_screenshot' ||
      tool === 'desktop_input' ||
      tool === 'computer_status' ||
      tool === 'local_pc' ||
      tool === 'ask_local_agent' ||
      /\b(screen|desktop|laptop|local pc|window|clicking|controlling)\b/i.test(combined)
    ) {
      return { expression: 'focused', move: 'pilot', action: 'desktop' };
    }
    if (
      tool === 'write_file' ||
      tool === 'apply_edit' ||
      tool === 'gitu_task' ||
      /^(?:editing|writing|creating|patching|updating|coding|refactoring)\b/i.test(combined)
    ) {
      return { expression: 'focused', move: 'type', action: 'coding' };
    }
    if (
      tool === 'run_command' ||
      tool === 'ssh_exec' ||
      tool === 'computer_process' ||
      /^(?:running|testing|verifying|building|compiling|executing)\b|\$\s/i.test(combined)
    ) {
      return { expression: 'focused', move: 'run', action: 'shell' };
    }
    if (
      tool === 'browse' ||
      tool === 'web_fetch' ||
      /\b(brows|fetching|web page|opening url|checking in browser)\b/i.test(combined) ||
      (obj.webUrl && !/search/i.test(tool + ' ' + combined))
    ) {
      return { expression: 'focused', move: 'orbit', action: 'browsing' };
    }
    if (
      tool === 'search_files' ||
      tool === 'search_history' ||
      tool === 'web_search' ||
      tool === 'search_web' ||
      tool === 'list_files' ||
      /^(?:searching|investigating|finding|listing|scanning|indexing|selecting context)\b/i.test(combined)
    ) {
      return { expression: 'focused', move: 'search', action: 'searching' };
    }
    if (
      tool === 'read_file' ||
      tool === 'pdf_read' ||
      tool === 'connection_read' ||
      /^(?:reading|reviewing|inspecting|checking|analyzing|defining|recording)\b/i.test(combined)
    ) {
      return { expression: 'focused', move: 'read', action: 'reading' };
    }
    if (
      tool === 'message_teammate' ||
      tool === 'spawn_sub_agent' ||
      tool === 'spawn_subagent' ||
      tool === 'cowork_subagent' ||
      tool === 'delegate' ||
      tool === 'connected_apps' ||
      tool === 'mcp_call' ||
      tool === 'todo_manage' ||
      obj.appService ||
      obj.mcpServer ||
      /^(?:using|coordinating|delegating|messaging)\b/i.test(combined)
    ) {
      return { expression: 'speaking', move: 'wave', action: 'coordinating' };
    }
    if (
      phase === 'reasoning' ||
      phase === 'thinking' ||
      /^(?:thinking|reasoning|planning|building plan|updating the plan|preparing|working out)\b/i.test(combined)
    ) {
      return { expression: 'thinking', move: 'ponder', action: 'thinking' };
    }
    return { expression: 'thinking', move: 'bounce', action: 'working' };
  }

  /** Drive an <agent-avatar> element from live phase/tool activity, keeping continuous loops smooth. */
  function driveAgentAvatar(el, input, active, opts) {
    if (!el) return;
    var keepVisible = Boolean(opts && opts.keepVisible);
    if (!active) {
      if (!keepVisible) el.hidden = true;
      else el.hidden = false;
      var idleExpr = (opts && opts.idleExpression) || 'idle';
      if (typeof el.setAttribute === 'function') {
        if (keepVisible && el.getAttribute && el.getAttribute('expression') !== idleExpr) {
          el.setAttribute('expression', idleExpr);
        }
        if (typeof el.removeAttribute === 'function') el.removeAttribute('data-action');
      }
      if (el._avatarMove) {
        el._avatarMove = null;
        if (typeof el.stopMove === 'function') el.stopMove();
      }
      return;
    }
    el.hidden = false;
    var mapped = resolveAgentAvatarAction(input);
    if (typeof el.setAttribute === 'function') {
      if (!el.getAttribute || el.getAttribute('expression') !== mapped.expression) {
        el.setAttribute('expression', mapped.expression);
      }
      if (!el.getAttribute || el.getAttribute('data-action') !== mapped.action) {
        el.setAttribute('data-action', mapped.action);
      }
    }
    if (el._avatarMove !== mapped.move) {
      el._avatarMove = mapped.move;
      if (typeof el.playMove === 'function') el.playMove(mapped.move, true);
    }
  }

  if (typeof window !== 'undefined') {
    window.resolveAgentAvatarAction = resolveAgentAvatarAction;
    window.driveAgentAvatar = driveAgentAvatar;
  }

  if (typeof HTMLElement !== 'undefined' && typeof customElements !== 'undefined' && !customElements.get('agent-avatar')) {
    var REDUCED_MOTION_QUERY = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    class AgentAvatarElement extends HTMLElement {
      static get observedAttributes() {
        return ['expression', 'accent', 'shape', 'size', 'track-cursor'];
      }

      constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._expr = 'idle';
        this._accent = '#10b981';
        this._shape = 'squircle';
        this._size = 180;
        this._trackCursor = true;
        this._hasPointerInput = false;
        this._targetX = 0;
        this._targetY = 0;
        this._curX = 0;
        this._curY = 0;
        this._isBlinking = false;
        this._activeMove = null;
        this._moveStart = 0;
        this._loopMove = false;
        this._rafId = null;
        this._blinkTimer = null;
        this._onMouseMove = this._handleMouseMove.bind(this);
      }

      connectedCallback() {
        this._syncFromAttributes();
        this._render();
        window.addEventListener('mousemove', this._onMouseMove);
        if (this._blinkTimer) clearTimeout(this._blinkTimer);
        this._scheduleBlink();
        if (this._rafId) cancelAnimationFrame(this._rafId);
        this._animate();
      }

      disconnectedCallback() {
        window.removeEventListener('mousemove', this._onMouseMove);
        if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = null; }
        if (this._blinkTimer) { clearTimeout(this._blinkTimer); this._blinkTimer = null; }
      }

      attributeChangedCallback(name, oldVal, newVal) {
        if (oldVal === newVal) return;
        this._syncFromAttributes();
        if (this._svg) this._updateVisuals();
      }

      _syncFromAttributes() {
        this._expr = this.getAttribute('expression') || 'idle';
        this._accent = this.getAttribute('accent') || '#10b981';
        this._shape = this.getAttribute('shape') || 'squircle';
        this._size = parseInt(this.getAttribute('size') || '180', 10) || 180;
        this._trackCursor = this.getAttribute('track-cursor') !== 'false';
      }

      playMove(moveId, loop = false) {
        this._activeMove = moveId;
        this._moveStart = performance.now();
        this._loopMove = Boolean(loop);
      }

      stopMove() {
        this._activeMove = null;
        this._loopMove = false;
      }

      _handleMouseMove(e) {
        if (!this._trackCursor || !this._svg) return;
        const rect = this._svg.getBoundingClientRect();
        if (!rect.width) return;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = (e.clientX - cx) / Math.max(rect.width * 1.5, 220);
        const dy = (e.clientY - cy) / Math.max(rect.height * 1.5, 220);
        const clamp = (v, m) => Math.max(-m, Math.min(m, v));
        this._hasPointerInput = true;
        this._targetX = clamp(dx, 1);
        this._targetY = clamp(dy, 1);
      }

      _render() {
        this.shadowRoot.innerHTML = `
          <style>
            :host { display: inline-flex; align-items: center; justify-content: center; width: var(--agent-avatar-size, 180px); height: var(--agent-avatar-size, 180px); user-select: none; }
            :host([hidden]) { display: none; }
            svg { display: block; width: 100%; height: 100%; overflow: visible; }
            @keyframes thinkPulse {
              0%, 80%, 100% { opacity: 0.25; transform: scale(0.8); }
              40% { opacity: 1; transform: scale(1.15); }
            }
            .td-1 { animation: thinkPulse 1.3s infinite 0s; transform-origin: 171px 54px; }
            .td-2 { animation: thinkPulse 1.3s infinite 0.2s; transform-origin: 183px 54px; }
            .td-3 { animation: thinkPulse 1.3s infinite 0.4s; transform-origin: 195px 54px; }
            @keyframes speakPulse {
              0%, 100% { transform: scaleY(1); }
              50% { transform: scaleY(0.7); }
            }
            .speak-eye { animation: speakPulse 0.36s ease-in-out infinite; transform-origin: center 117px; }
            @keyframes speakWave {
              0%, 100% { opacity: 0.25; transform: scale(0.92); }
              50% { opacity: 0.95; transform: scale(1.06); }
            }
            .sw-1 { animation: speakWave 0.72s ease-in-out infinite 0s; transform-origin: 192px 118px; }
            .sw-2 { animation: speakWave 0.72s ease-in-out infinite 0.18s; transform-origin: 192px 118px; }
            @media (prefers-reduced-motion: reduce) { .td-1, .td-2, .td-3, .speak-eye, .sw-1, .sw-2 { animation: none; } }
          </style>
          <svg id="svg" viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
              <radialGradient id="claySheen" cx="34%" cy="28%" r="68%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.24" />
                <stop offset="65%" stop-color="#ffffff" stop-opacity="0.02" />
                <stop offset="100%" stop-color="#000000" stop-opacity="0.18" />
              </radialGradient>
            </defs>

            <ellipse id="groundShadow" cx="120" cy="212" rx="52" ry="9" fill="#000000" opacity="0.35" />

            <g id="bodyGroup">
              <path id="botShape" d="" fill="${this._accent}" />
              <path id="botSheen" d="" fill="url(#claySheen)" pointer-events="none" />

              <g id="eyesGroup">
                <g id="eyesNormal">
                  <rect id="eyeLeft" x="89" y="95" width="20" height="44" rx="10" fill="#ffffff" />
                  <rect id="eyeRight" x="131" y="95" width="20" height="44" rx="10" fill="#ffffff" />
                </g>
                <g id="eyesHappy" style="display:none;">
                  <path d="M 85 119 Q 99 101 113 119" fill="none" stroke="#ffffff" stroke-width="11" stroke-linecap="round" />
                  <path d="M 127 119 Q 141 101 155 119" fill="none" stroke="#ffffff" stroke-width="11" stroke-linecap="round" />
                </g>
              </g>

              <g id="thinkBubble" style="display:none;">
                <rect x="156" y="40" width="54" height="28" rx="14" fill="#18181b" stroke="#3f3f46" stroke-width="2" />
                <circle class="td-1" cx="171" cy="54" r="3.5" fill="#ffffff" />
                <circle class="td-2" cx="183" cy="54" r="3.5" fill="#ffffff" />
                <circle class="td-3" cx="195" cy="54" r="3.5" fill="#ffffff" />
              </g>

              <g id="speakWaves" style="display:none;">
                <path class="sw-1" d="M 203 102 Q 214 118 203 134" fill="none" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" opacity="0.88" />
                <path class="sw-2" d="M 215 92 Q 230 118 215 144" fill="none" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" opacity="0.62" />
              </g>

              <g id="surprisedAccent" style="display:none;">
                <path d="M 186 44 L 189 60 M 186 68 L 186 71" stroke="#fbbf24" stroke-width="5.5" stroke-linecap="round" />
              </g>
            </g>
          </svg>
        `;

        this._svg = this.shadowRoot.getElementById('svg');
        this._groundShadow = this.shadowRoot.getElementById('groundShadow');
        this._bodyGroup = this.shadowRoot.getElementById('bodyGroup');
        this._eyesGroup = this.shadowRoot.getElementById('eyesGroup');
        this._botShape = this.shadowRoot.getElementById('botShape');
        this._botSheen = this.shadowRoot.getElementById('botSheen');
        this._eyesNormal = this.shadowRoot.getElementById('eyesNormal');
        this._eyesHappy = this.shadowRoot.getElementById('eyesHappy');
        this._eyeLeft = this.shadowRoot.getElementById('eyeLeft');
        this._eyeRight = this.shadowRoot.getElementById('eyeRight');
        this._thinkBubble = this.shadowRoot.getElementById('thinkBubble');
        this._speakWaves = this.shadowRoot.getElementById('speakWaves');
        this._surprisedAccent = this.shadowRoot.getElementById('surprisedAccent');
        this._updateVisuals();
      }

      _updateVisuals() {
        this.style.setProperty('--agent-avatar-size', this._size + 'px');

        const path = AGENT_AVATAR_SHAPES[this._shape] || AGENT_AVATAR_SHAPES.squircle;
        this._botShape.setAttribute('d', path);
        this._botSheen.setAttribute('d', path);
        this._botShape.setAttribute('fill', this._accent);

        const isHappy = this._expr === 'happy';
        const isSpeaking = this._expr === 'speaking';
        this._eyesNormal.style.display = isHappy ? 'none' : 'block';
        this._eyesHappy.style.display = isHappy ? 'block' : 'none';
        this._thinkBubble.style.display = this._expr === 'thinking' ? 'block' : 'none';
        if (this._speakWaves) this._speakWaves.style.display = isSpeaking ? 'block' : 'none';
        this._surprisedAccent.style.display = this._expr === 'surprised' ? 'block' : 'none';
        this._eyeLeft.classList.toggle('speak-eye', isSpeaking);
        this._eyeRight.classList.toggle('speak-eye', isSpeaking);
        this._applyEyeGeometry();
      }

      _applyEyeGeometry() {
        if (this._isBlinking && this._expr !== 'happy' && this._expr !== 'surprised') {
          this._eyeLeft.setAttribute('y', '114');
          this._eyeLeft.setAttribute('height', '6');
          this._eyeRight.setAttribute('y', '114');
          this._eyeRight.setAttribute('height', '6');
          return;
        }
        if (this._expr === 'surprised') {
          this._eyeLeft.setAttribute('x', '86'); this._eyeLeft.setAttribute('y', '89');
          this._eyeLeft.setAttribute('width', '24'); this._eyeLeft.setAttribute('height', '52'); this._eyeLeft.setAttribute('rx', '12');
          this._eyeRight.setAttribute('x', '130'); this._eyeRight.setAttribute('y', '89');
          this._eyeRight.setAttribute('width', '24'); this._eyeRight.setAttribute('height', '52'); this._eyeRight.setAttribute('rx', '12');
        } else if (this._expr === 'focused') {
          this._eyeLeft.setAttribute('x', '88'); this._eyeLeft.setAttribute('y', '103');
          this._eyeLeft.setAttribute('width', '22'); this._eyeLeft.setAttribute('height', '28'); this._eyeLeft.setAttribute('rx', '10');
          this._eyeRight.setAttribute('x', '130'); this._eyeRight.setAttribute('y', '103');
          this._eyeRight.setAttribute('width', '22'); this._eyeRight.setAttribute('height', '28'); this._eyeRight.setAttribute('rx', '10');
        } else if (this._expr === 'thinking') {
          this._eyeLeft.setAttribute('x', '90'); this._eyeLeft.setAttribute('y', '98');
          this._eyeLeft.setAttribute('width', '19'); this._eyeLeft.setAttribute('height', '36'); this._eyeLeft.setAttribute('rx', '9.5');
          this._eyeRight.setAttribute('x', '132'); this._eyeRight.setAttribute('y', '94');
          this._eyeRight.setAttribute('width', '19'); this._eyeRight.setAttribute('height', '40'); this._eyeRight.setAttribute('rx', '9.5');
        } else {
          this._eyeLeft.setAttribute('x', '89'); this._eyeLeft.setAttribute('y', '95');
          this._eyeLeft.setAttribute('width', '20'); this._eyeLeft.setAttribute('height', '44'); this._eyeLeft.setAttribute('rx', '10');
          this._eyeRight.setAttribute('x', '131'); this._eyeRight.setAttribute('y', '95');
          this._eyeRight.setAttribute('width', '20'); this._eyeRight.setAttribute('height', '44'); this._eyeRight.setAttribute('rx', '10');
        }
      }

      _scheduleBlink() {
        const delay = 2500 + Math.random() * 2500;
        this._blinkTimer = setTimeout(() => {
          if (this._expr !== 'happy' && this._expr !== 'surprised') {
            this._isBlinking = true;
            this._applyEyeGeometry();
            setTimeout(() => {
              this._isBlinking = false;
              this._applyEyeGeometry();
            }, 120);
          }
          this._scheduleBlink();
        }, delay);
      }

      _animate() {
        const reducedMotion = Boolean(REDUCED_MOTION_QUERY && REDUCED_MOTION_QUERY.matches);
        let gx = this._targetX;
        let gy = this._targetY;
        let hasAutoGaze = false;
        let agx = 0;
        let agy = 0;

        let mx = 0, my = 0, mRot = 0, msx = 1, msy = 1;
        if (this._activeMove && !reducedMotion) {
          const durations = {
            bounce: 800, nod: 750, shake: 700, spin: 850, wobble: 900, pulse: 900, orbit: 1400,
            speak: 1100, ponder: 1600, read: 1350, search: 1500, type: 620, run: 760,
            pilot: 1150, hop: 950, wave: 1100, celebrate: 950,
          };
          const dur = durations[this._activeMove] || 800;
          let t = (performance.now() - this._moveStart) / dur;
          if (t >= 1) {
            if (this._loopMove) {
              this._moveStart = performance.now();
              t = 0;
            } else {
              this._activeMove = null;
              t = 1;
            }
          }
          if (this._activeMove) {
            const p = t * Math.PI * 2;
            const mv = this._activeMove;
            if (mv === 'bounce') {
              my = -Math.abs(Math.sin(t * Math.PI * 2)) * 24;
              const sq = Math.cos(t * Math.PI * 4) * 0.07;
              msx = 1 - sq; msy = 1 + sq;
            } else if (mv === 'nod') {
              const n = Math.max(0, Math.sin(p * 2));
              my = n * 12; msy = 1 - n * 0.05; msx = 1 + n * 0.03;
              hasAutoGaze = true; agy = n * 0.45;
            } else if (mv === 'shake') {
              const d = 1 - t * 0.4;
              mx = Math.sin(p * 3) * 14 * d;
              mRot = Math.sin(p * 3) * 7 * d;
            } else if (mv === 'spin') {
              const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
              mRot = ease * 360;
            } else if (mv === 'wobble') {
              mRot = Math.sin(p * 2) * 12 * (1 - t * 0.35);
              mx = Math.sin(p * 2) * 7 * (1 - t * 0.35);
            } else if (mv === 'pulse') {
              const sv = Math.sin(p * 2) * 0.1;
              msx = 1 + sv; msy = 1 + sv;
            } else if (mv === 'orbit') {
              mx = Math.cos(p) * 16;
              my = Math.sin(p) * 12;
              mRot = Math.cos(p) * 6;
              hasAutoGaze = true; agx = Math.cos(p) * 0.65; agy = Math.sin(p) * 0.5;
            } else if (mv === 'speak') {
              const syll = Math.abs(Math.sin(p * 2));
              my = -syll * 10;
              mRot = Math.sin(p) * 7;
              msy = 1 + Math.sin(p * 4) * 0.065;
              msx = 1 - Math.sin(p * 4) * 0.04;
              hasAutoGaze = true; agx = Math.sin(p) * 0.28; agy = -0.15 - syll * 0.15;
            } else if (mv === 'ponder') {
              my = -6 - Math.sin(p) * 7;
              mx = Math.sin(p) * 4;
              mRot = -7 + Math.sin(p) * 5;
              hasAutoGaze = true; agx = 0.52 + Math.sin(p) * 0.22; agy = -0.52 + Math.cos(p) * 0.12;
            } else if (mv === 'read') {
              mx = Math.sin(p) * 6;
              my = Math.sin(p * 2) * 2.5 + 3;
              mRot = 5 + Math.sin(p) * 3;
              const lineSweep = t < 0.8 ? -0.75 + (t / 0.8) * 1.5 : 0.75 - ((t - 0.8) / 0.2) * 1.5;
              hasAutoGaze = true; agx = lineSweep; agy = 0.28 + Math.sin(p * 2) * 0.08;
            } else if (mv === 'search') {
              mx = Math.sin(p) * 14;
              my = Math.sin(p * 2) * 7 - 4;
              mRot = Math.cos(p) * 10;
              hasAutoGaze = true; agx = Math.sin(p * 1.5) * 0.85; agy = Math.cos(p * 2) * 0.45;
            } else if (mv === 'type') {
              const tap = Math.abs(Math.sin(p * 2));
              my = -tap * 9 + 4;
              mx = Math.sin(p * 2) * 5;
              mRot = Math.sin(p * 2) * 5.5;
              msx = 1 + tap * 0.05;
              msy = 1 - tap * 0.05;
              hasAutoGaze = true; agx = Math.sin(p * 2) * 0.35; agy = 0.45;
            } else if (mv === 'run') {
              const stride = Math.abs(Math.sin(p));
              my = -stride * 18;
              mx = Math.cos(p) * 9;
              mRot = 8 + Math.sin(p * 2) * 5;
              msy = 1 + stride * 0.08 - 0.04;
              msx = 1 - stride * 0.05 + 0.025;
              hasAutoGaze = true; agx = 0.45; agy = -0.15;
            } else if (mv === 'pilot') {
              const hover = Math.sin(p);
              const dip = Math.max(0, Math.sin(p * 2));
              my = -7 + hover * 5 + dip * 5;
              mx = Math.cos(p) * 10;
              mRot = Math.sin(p) * 6.5;
              msx = 1 + dip * 0.04;
              msy = 1 - dip * 0.04;
              hasAutoGaze = true; agx = Math.cos(p) * 0.55; agy = Math.sin(p * 2) * 0.3;
            } else if (mv === 'hop') {
              const jump = Math.abs(Math.sin(p * 0.5));
              my = -jump * 28;
              mRot = Math.sin(p) * 18;
              msy = 1 + jump * 0.1 - 0.04;
              msx = 1 - jump * 0.06 + 0.02;
              hasAutoGaze = true; agx = Math.cos(p) * 0.4; agy = -jump * 0.4;
            } else if (mv === 'wave') {
              mx = Math.sin(p) * 11;
              my = -Math.abs(Math.cos(p)) * 7;
              mRot = Math.sin(p) * 15;
              hasAutoGaze = true; agx = Math.sin(p) * 0.4; agy = -0.2;
            } else if (mv === 'celebrate') {
              const j = Math.abs(Math.sin(p));
              my = -j * 26;
              mRot = t < 0.5 ? (t * 2) * 360 : Math.sin(p * 2) * 10;
              msy = 1 + j * 0.08;
              msx = 1 - j * 0.05;
            }
          }
        }

        if (hasAutoGaze && (!this._trackCursor || !this._hasPointerInput)) {
          gx = agx;
          gy = agy;
        } else if (this._expr === 'thinking' && !this._trackCursor) {
          gx = 0.45;
          gy = -0.4;
        }
        this._curX += (gx - this._curX) * 0.16;
        this._curY += (gy - this._curY) * 0.16;

        const fx = this._curX * 14;
        const fy = this._curY * 10;
        const bx = this._curX * 5 + mx;
        const by = this._curY * 4 + my;
        const rot = this._curX * 4 + mRot;

        this._eyesGroup.setAttribute('transform', `translate(${fx.toFixed(2)}, ${fy.toFixed(2)})`);
        this._bodyGroup.setAttribute(
          'transform',
          `translate(${(120 + bx).toFixed(2)}, ${(120 + by).toFixed(2)}) rotate(${rot.toFixed(2)}) scale(${msx.toFixed(3)}, ${msy.toFixed(3)}) translate(-120, -120)`
        );
        if (this._groundShadow) {
          const lift = Math.max(0, -my);
          const shScale = Math.max(0.55, 1 - lift * 0.014) * (1 + (msx - 1) * 0.5);
          const shOpacity = Math.max(0.12, 0.35 - lift * 0.008);
          this._groundShadow.setAttribute(
            'transform',
            `translate(${(120 + bx * 0.7).toFixed(2)}, 212) scale(${shScale.toFixed(3)}, 1) translate(-120, -212)`
          );
          this._groundShadow.setAttribute('opacity', shOpacity.toFixed(2));
        }

        this._rafId = requestAnimationFrame(() => this._animate());
      }
    }

    customElements.define('agent-avatar', AgentAvatarElement);
  }
