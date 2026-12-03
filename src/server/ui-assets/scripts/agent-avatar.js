  /**
   * <agent-avatar> — Zero-dependency minimalist blob/clay AI agent Web Component.
   * Features cursor tracking, natural blinking, 6 silhouettes, 6 states, and 7 moves.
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

  /** Show the character while the agent works, looping the move that matches the live phase. */
  function driveAgentAvatar(el, text, active) {
    if (!el) return;
    if (!active) {
      el.hidden = true;
      if (el._avatarMove) {
        el._avatarMove = null;
        el.stopMove();
      }
      return;
    }
    el.hidden = false;
    var line = String(text || '');
    var expression = 'thinking';
    var move = 'bounce';
    if (/^Responding|Writing a reply|Composing|Speaking|Typing/i.test(line)) {
      expression = 'speaking';
      move = 'pulse';
    } else if (/Waiting|approval|answers/i.test(line)) {
      expression = 'surprised';
      move = 'nod';
    } else if (/brows|web|fetching/i.test(line)) {
      move = 'orbit';
    } else if (/^Thinking|Reasoning|Planning/i.test(line)) {
      move = 'wobble';
    }
    el.setAttribute('expression', expression);
    if (el._avatarMove !== move) {
      el._avatarMove = move;
      el.playMove(move, true);
    }
  }

  if (typeof HTMLElement !== 'undefined' && typeof customElements !== 'undefined' && !customElements.get('agent-avatar')) {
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
              50% { transform: scaleY(0.68); }
            }
            .speak-eye { animation: speakPulse 0.36s ease-in-out infinite; transform-origin: center 117px; }
            @media (prefers-reduced-motion: reduce) { .td-1, .td-2, .td-3, .speak-eye { animation: none; } }
          </style>
          <svg id="svg" viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
              <radialGradient id="claySheen" cx="34%" cy="28%" r="68%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.24" />
                <stop offset="65%" stop-color="#ffffff" stop-opacity="0.02" />
                <stop offset="100%" stop-color="#000000" stop-opacity="0.18" />
              </radialGradient>
            </defs>

            <ellipse cx="120" cy="212" rx="52" ry="9" fill="#000000" opacity="0.35" />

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

              <g id="surprisedAccent" style="display:none;">
                <path d="M 186 44 L 189 60 M 186 68 L 186 71" stroke="#fbbf24" stroke-width="5.5" stroke-linecap="round" />
              </g>
            </g>
          </svg>
        `;

        this._svg = this.shadowRoot.getElementById('svg');
        this._bodyGroup = this.shadowRoot.getElementById('bodyGroup');
        this._eyesGroup = this.shadowRoot.getElementById('eyesGroup');
        this._botShape = this.shadowRoot.getElementById('botShape');
        this._botSheen = this.shadowRoot.getElementById('botSheen');
        this._eyesNormal = this.shadowRoot.getElementById('eyesNormal');
        this._eyesHappy = this.shadowRoot.getElementById('eyesHappy');
        this._eyeLeft = this.shadowRoot.getElementById('eyeLeft');
        this._eyeRight = this.shadowRoot.getElementById('eyeRight');
        this._thinkBubble = this.shadowRoot.getElementById('thinkBubble');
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
        let gx = this._targetX;
        let gy = this._targetY;
        if (this._expr === 'thinking' && !this._trackCursor) {
          gx = 0.45;
          gy = -0.4;
        }
        this._curX += (gx - this._curX) * 0.14;
        this._curY += (gy - this._curY) * 0.14;

        let mx = 0, my = 0, mRot = 0, msx = 1, msy = 1;
        if (this._activeMove) {
          const durations = { bounce: 800, nod: 750, shake: 700, spin: 850, wobble: 900, pulse: 900, orbit: 1400 };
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
            if (this._activeMove === 'bounce') {
              my = -Math.abs(Math.sin(t * Math.PI * 2)) * 24;
              const sq = Math.cos(t * Math.PI * 4) * 0.07;
              msx = 1 - sq; msy = 1 + sq;
            } else if (this._activeMove === 'nod') {
              const n = Math.max(0, Math.sin(p * 2));
              my = n * 12; msy = 1 - n * 0.05; msx = 1 + n * 0.03;
            } else if (this._activeMove === 'shake') {
              const d = 1 - t * 0.4;
              mx = Math.sin(p * 3) * 14 * d;
              mRot = Math.sin(p * 3) * 7 * d;
            } else if (this._activeMove === 'spin') {
              const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
              mRot = ease * 360;
            } else if (this._activeMove === 'wobble') {
              mRot = Math.sin(p * 2) * 12 * (1 - t * 0.35);
              mx = Math.sin(p * 2) * 7 * (1 - t * 0.35);
            } else if (this._activeMove === 'pulse') {
              const sv = Math.sin(p * 2) * 0.1;
              msx = 1 + sv; msy = 1 + sv;
            } else if (this._activeMove === 'orbit') {
              mx = Math.cos(p) * 16;
              my = Math.sin(p) * 12;
              mRot = Math.cos(p) * 6;
            }
          }
        }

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

        this._rafId = requestAnimationFrame(() => this._animate());
      }
    }

    customElements.define('agent-avatar', AgentAvatarElement);
  }
