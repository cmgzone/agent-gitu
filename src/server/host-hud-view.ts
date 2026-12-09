/**
 * Same-origin floating Live Cursor & Pikpam Voice Bar served at /api/host-desktop/hud.
 * Connects directly to Pikpam Managed LiveKit Voice (or BYOK LiveKit) so spoken
 * replies use the exact natural neural voice agent as Voice Mode, while syncing
 * live captions, phase, and volume into the click-through cursor halo & bubble.
 */
/** Serialize a value for embedding in an inline script without allowing `</script>` breakout. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value ?? '').replace(/[<\u2028\u2029]/g, (ch) =>
    ch === '<' ? '\\u003c' : ch === '\u2028' ? '\\u2028' : '\\u2029',
  );
}

export function hostHudView(options: { agentId?: string; agentName?: string; conversationId?: string; embed?: 'dock-voice' } = {}): string {
  const agentId = scriptJson(options.agentId ?? '');
  const agentName = scriptJson(options.agentName || 'Agent');
  const conversationId = scriptJson(options.conversationId ?? '');
  const embed = options.embed === 'dock-voice' ? 'dock-voice' : '';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Agent Gitu · Live Bar</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    user-select: none;
  }
  .hud {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 100%;
    padding: 8px 12px;
    border-radius: 999px;
    background: rgba(7, 17, 39, 0.94);
    border: 1px solid rgba(25, 216, 244, 0.45);
    box-shadow: 0 14px 36px rgba(4, 10, 26, 0.62);
    color: #f4f8ff;
    backdrop-filter: blur(14px);
    -webkit-app-region: drag;
  }
  .hud[data-paused="true"] { border-color: rgba(245, 158, 11, 0.72); }
  .hud[data-yielding="true"] { border-color: rgba(56, 189, 248, 0.78); }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex: none;
    background: #46e68a;
    box-shadow: 0 0 10px #46e68a;
  }
  .hud[data-paused="true"] .dot { background: #f59e0b; box-shadow: 0 0 10px #f59e0b; }
  .hud[data-yielding="true"] .dot { background: #38bdf8; box-shadow: 0 0 10px #38bdf8; }
  .hud[data-voice="listening"] .dot { background: #19d8f4; box-shadow: 0 0 12px #19d8f4; }
  .hud[data-voice="speaking"] .dot { background: #46e68a; box-shadow: 0 0 14px #46e68a; }
  .meta {
    width: 158px;
    flex: none;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .title {
    font-size: 11.5px;
    font-weight: 600;
    color: #f8fafc;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub {
    font-size: 10px;
    color: #9db2d4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .talk-form {
    flex: 1;
    min-width: 130px;
    display: flex;
    align-items: center;
    gap: 6px;
    -webkit-app-region: no-drag;
  }
  .talk-input {
    width: 100%;
    height: 32px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid rgba(58, 120, 255, 0.36);
    background: rgba(15, 23, 42, 0.85);
    color: #f8fafc;
    font: inherit;
    font-size: 12px;
    outline: none;
  }
  .talk-input:focus {
    border-color: #19d8f4;
    box-shadow: 0 0 0 2px rgba(25, 216, 244, 0.18);
  }
  .talk-input::placeholder { color: #8ea6cb; }
  .actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: none;
    -webkit-app-region: no-drag;
  }
  button {
    border: 1px solid rgba(148, 163, 184, 0.28);
    background: rgba(15, 23, 42, 0.86);
    color: #f1f5f9;
    border-radius: 999px;
    height: 30px;
    padding: 0 10px;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  button:hover { border-color: #159af5; background: rgba(30, 41, 59, 0.96); }
  .icon-btn { padding: 0 9px; }
  .icon-btn[data-active="true"] {
    border-color: rgba(25, 216, 244, 0.72);
    background: rgba(21, 154, 245, 0.24);
    color: #bae6fd;
  }
  .mic-btn[data-muted="true"] {
    border-color: rgba(244, 63, 94, 0.72);
    background: rgba(244, 63, 94, 0.2);
    color: #fecdd3;
  }
  .primary {
    border-color: transparent;
    background: linear-gradient(135deg, #159af5, #315cff);
    color: #fff;
  }
  .primary[data-resume="true"] {
    background: linear-gradient(135deg, #22c55e, #16a34a);
  }
  .stop:hover { border-color: rgba(244, 63, 94, 0.7); color: #fecdd3; }
  body[data-embed="dock-voice"] .hud {
    border-radius: 12px;
    padding: 5px 10px;
    background: rgba(24, 26, 34, 0.96);
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: none;
    -webkit-app-region: no-drag;
  }
  body[data-embed="dock-voice"] .meta {
    flex: 1;
    width: auto;
  }
  body[data-embed="dock-voice"] #talkForm,
  body[data-embed="dock-voice"] #haloBtn,
  body[data-embed="dock-voice"] #toggleBtn,
  body[data-embed="dock-voice"] #stopBtn,
  body[data-embed="dock-voice"] #restoreBtn {
    display: none !important;
  }
</style>
</head>
<body data-embed="${embed}">
  <div class="hud" id="hud" data-paused="false" data-yielding="false" data-voice="idle">
    <span class="dot" aria-hidden="true"></span>
    <div class="meta">
      <div class="title" id="title">Agent Gitu · Live</div>
      <div class="sub" id="sub">Use your mouse anytime — agent waits & continues</div>
    </div>
    <form class="talk-form" id="talkForm">
      <input class="talk-input" id="talkInput" type="text" autocomplete="off" placeholder="Talk or type while working…">
    </form>
    <div class="actions">
      <button type="button" class="icon-btn mic-btn" id="voiceCallBtn" data-active="false" data-muted="false" title="Start / Mute Pikpam Live Voice">Voice…</button>
      <button type="button" class="icon-btn" id="muteBtn" hidden title="Mute / Unmute mic">Mute</button>
      <button type="button" class="icon-btn" id="haloBtn" data-active="true" title="Toggle cursor halo & bubble overlay">Halo On</button>
      <button type="button" class="primary" id="toggleBtn">Pause</button>
      <button type="button" class="stop" id="stopBtn">Stop</button>
      <button type="button" id="restoreBtn" title="Restore Agent Gitu window">App</button>
    </div>
  </div>
  <script>
    const INITIAL_AGENT_ID = ${agentId};
    const INITIAL_AGENT_NAME = ${agentName};
    const INITIAL_CONVERSATION_ID = ${conversationId};

    const hud = document.getElementById('hud');
    const titleEl = document.getElementById('title');
    const subEl = document.getElementById('sub');
    const talkForm = document.getElementById('talkForm');
    const talkInput = document.getElementById('talkInput');
    const voiceCallBtn = document.getElementById('voiceCallBtn');
    const muteBtn = document.getElementById('muteBtn');
    const haloBtn = document.getElementById('haloBtn');
    const toggleBtn = document.getElementById('toggleBtn');
    const stopBtn = document.getElementById('stopBtn');
    const restoreBtn = document.getElementById('restoreBtn');

    let hostStatus = null;
    let agentId = INITIAL_AGENT_ID;
    let agentName = INITIAL_AGENT_NAME;
    let conversationId = INITIAL_CONVERSATION_ID;
    let overlayEnabled = true;

    const voice = {
      configured: false,
      starting: false,
      generation: 0,
      room: null,
      callId: null,
      mic: null,
      muted: false,
      phase: 'idle',
      volume: 0,
      caption: '',
      readyTimer: null,
      workerReady: false,
      audioCtx: null,
      meterTimer: null,
      micAnalyser: null,
      agentAnalyser: null,
      hint: '',
    };

    function bridge() {
      return typeof window !== 'undefined' ? window.gituHostHud : null;
    }

    async function api(url, init) {
      const res = await fetch(url, init);
      const text = await res.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch {}
      if (!res.ok) throw new Error(data.error || ('Request failed (' + res.status + ')'));
      return data;
    }

    function sendVoiceState(extra = {}) {
      bridge()?.reportVoice?.({
        phase: voice.phase,
        volume: voice.volume,
        caption: voice.caption,
        live: Boolean(voice.callId),
        muted: voice.muted,
        ...extra,
      });
    }

    function pushBubble(role, text, flags = {}) {
      if (!text) return;
      api('/api/host-desktop/control', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'bubble', role, text, agentName, ...flags }),
      }).catch(() => {});
    }

    function updateUi() {
      const st = hostStatus || {};
      const paused = st.control === 'user';
      const yielding = Boolean(!paused && st.yielding);
      hud.setAttribute('data-paused', String(paused));
      hud.setAttribute('data-yielding', String(yielding));
      hud.setAttribute('data-voice', voice.phase);

      const activeName = st.lastAction?.agentName || agentName || 'Agent';
      if (paused) {
        titleEl.textContent = activeName + ' · Paused';
        subEl.textContent = st.pausedReason || 'Paused — click Resume';
      } else if (yielding) {
        titleEl.textContent = activeName + ' · Waiting';
        subEl.textContent = 'Waiting while you use the mouse…';
      } else {
        titleEl.textContent = voice.callId
          ? (activeName + ' · ' + ({ connecting: 'Connecting…', listening: 'Listening', thinking: 'Thinking…', speaking: 'Speaking', reconnecting: 'Reconnecting…' }[voice.phase] || 'Live Voice'))
          : (activeName + ' · Live');
        subEl.textContent = voice.hint || st.lastAction?.summary || 'Use your mouse anytime — agent waits & continues';
      }

      const live = Boolean(voice.callId || voice.starting);
      voiceCallBtn.setAttribute('data-active', String(live));
      voiceCallBtn.setAttribute('data-muted', String(voice.muted));
      voiceCallBtn.textContent = voice.starting
        ? 'Connecting…'
        : live
          ? 'End Voice'
          : voice.configured
            ? 'Live Voice'
            : 'No Voice';
      muteBtn.hidden = !voice.callId;
      muteBtn.setAttribute('data-active', String(!voice.muted));
      muteBtn.textContent = voice.muted ? 'Muted' : 'Mic On';

      haloBtn.setAttribute('data-active', String(overlayEnabled));
      haloBtn.textContent = overlayEnabled ? 'Halo On' : 'Halo Off';

      toggleBtn.textContent = paused ? 'Resume' : 'Pause';
      toggleBtn.setAttribute('data-resume', String(paused));
    }

    function loadSdk() {
      if (window.LivekitClient) return Promise.resolve(window.LivekitClient);
      return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/vendor/livekit-client.js';
        s.onload = () => resolve(window.LivekitClient);
        s.onerror = () => reject(new Error('Could not load LiveKit audio client.'));
        document.head.appendChild(s);
      });
    }

    function stopMeters() {
      clearInterval(voice.meterTimer);
      voice.meterTimer = null;
      voice.micAnalyser = null;
      voice.agentAnalyser = null;
      try { voice.audioCtx?.close?.(); } catch {}
      voice.audioCtx = null;
      voice.volume = 0;
    }

    function attachAnalyser(track, role) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const msTrack = track && (track.mediaStreamTrack || track._mediaStreamTrack);
      if (!Ctx || !msTrack) return;
      try {
        if (!voice.audioCtx) voice.audioCtx = new Ctx();
        if (voice.audioCtx.state === 'suspended') voice.audioCtx.resume().catch(() => {});
        const src = voice.audioCtx.createMediaStreamSource(new MediaStream([msTrack]));
        const analyser = voice.audioCtx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.45;
        src.connect(analyser);
        if (role === 'mic') voice.micAnalyser = analyser;
        else voice.agentAnalyser = analyser;

        if (!voice.meterTimer) {
          const buf = new Uint8Array(64);
          voice.meterTimer = setInterval(() => {
            const active = voice.phase === 'speaking' ? (voice.agentAnalyser || voice.micAnalyser) : (voice.micAnalyser || voice.agentAnalyser);
            if (!active) { voice.volume = 0; return; }
            active.getByteFrequencyData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += buf[i];
            const level = Math.min(1, (sum / (buf.length * 110)));
            voice.volume = Number(level.toFixed(3));
            sendVoiceState();
          }, 40);
        }
      } catch {}
    }

    async function endLiveVoice(silent = false) {
      ++voice.generation;
      const room = voice.room;
      const id = voice.callId;
      const mic = voice.mic;
      clearTimeout(voice.readyTimer);
      voice.readyTimer = null;
      voice.room = null;
      voice.callId = null;
      voice.mic = null;
      voice.starting = false;
      voice.workerReady = false;
      voice.muted = false;
      voice.phase = 'idle';
      voice.caption = '';
      stopMeters();
      if (mic) try { mic.stop(); } catch {}
      if (room) await room.disconnect().catch(() => {});
      if (id) {
        document.querySelectorAll('[data-gitu-hud-audio="' + id + '"]').forEach((el) => el.remove());
        await api('/api/voice/calls/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => {});
      }
      if (!silent) {
        sendVoiceState();
        updateUi();
      }
    }

    async function prepareWorker(gen) {
      await api('/api/voice/prepare', { method: 'POST' });
      const deadline = Date.now() + 90_000;
      while (gen === voice.generation) {
        const w = await api('/api/voice/worker');
        if (gen !== voice.generation) return false;
        if (w.phase === 'ready') return true;
        if (w.phase === 'failed') throw new Error(w.message || 'Voice setup failed.');
        if (Date.now() > deadline) throw new Error('Pikpam Voice timed out.');
        voice.hint = w.message || 'Preparing Pikpam live voice…';
        updateUi();
        await new Promise((r) => setTimeout(r, 450));
      }
      return false;
    }

    async function startLiveVoice() {
      if (voice.starting || voice.callId) return;
      const gen = ++voice.generation;
      voice.starting = true;
      voice.hint = '';
      voice.phase = 'connecting';
      updateUi();
      sendVoiceState();
      try {
        const cfg = await api('/api/voice/config');
        if (gen !== voice.generation) return;
        voice.configured = Boolean(cfg.configured);
        if (!cfg.configured) {
          voice.starting = false;
          voice.phase = 'idle';
          voice.hint = cfg.pikpamConnected
            ? 'Enable Voice & Realtime in Pikpam for live voice'
            : 'Sign in with Pikpam for natural live voice';
          updateUi();
          return;
        }
        const sdkPromise = loadSdk();
        if (!(await prepareWorker(gen))) return;
        const sdk = await sdkPromise;
        const mic = await sdk.createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
        if (gen !== voice.generation) { mic.stop(); return; }
        voice.mic = mic;
        attachAnalyser(mic, 'mic');

        const target = {
          kind: conversationId ? 'cowork' : 'cowork',
          ...(agentId ? { agentId } : {}),
          ...(conversationId ? { conversationId } : {}),
          threadId: 'main',
        };
        const call = await api('/api/voice/calls', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(target),
        });
        if (gen !== voice.generation) {
          mic.stop();
          await api('/api/voice/calls/' + encodeURIComponent(call.callId), { method: 'DELETE' }).catch(() => {});
          return;
        }
        voice.callId = call.callId;
        voice.hint = '';

        const room = new sdk.Room({ adaptiveStream: true, dynacast: true });
        voice.room = room;
        function onWorkerReady(participant) {
          if (voice.room !== room || !participant.isAgent) return;
          voice.workerReady = true;
          clearTimeout(voice.readyTimer);
          voice.readyTimer = null;
          voice.phase = participant.attributes['lk.agent.state'] || 'listening';
          sendVoiceState();
          updateUi();
        }

        room.registerRpcMethod('gitu.voice.reply', async (invocation) => {
          if (voice.callId !== call.callId) throw new Error('Call ended.');
          const caller = room.remoteParticipants.get(invocation.callerIdentity);
          if (!caller || !caller.isAgent) throw new Error('Unauthorized voice worker.');
          const payload = JSON.parse(invocation.payload);
          if (payload.callId !== call.callId) throw new Error('Wrong call.');
          if (payload.text) {
            voice.caption = payload.text;
            pushBubble('user', payload.text, { listening: false });
          }
          voice.phase = 'thinking';
          sendVoiceState();
          updateUi();
          const reply = await api('/api/voice/calls/' + encodeURIComponent(call.callId) + '/reply', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: payload.id, text: payload.text }),
          });
          if (reply && reply.text) {
            voice.caption = reply.text;
            sendVoiceState();
          }
          return JSON.stringify(reply);
        });

        room.registerRpcMethod('gitu.voice.status', async () => '{}');

        room.on(sdk.RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === 'audio') {
            const audio = track.attach();
            audio.dataset.gituHudAudio = call.callId;
            document.body.appendChild(audio);
            attachAnalyser(track, 'agent');
          }
        });
        room.on(sdk.RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((el) => el.remove());
        });
        room.on(sdk.RoomEvent.ParticipantConnected, onWorkerReady);
        room.on(sdk.RoomEvent.ParticipantDisconnected, (p) => {
          if (voice.room === room && p.isAgent) void endLiveVoice();
        });
        room.on(sdk.RoomEvent.ParticipantAttributesChanged, (changed, p) => {
          if (voice.room === room && p.isAgent && changed['lk.agent.state']) {
            onWorkerReady(p);
            voice.phase = changed['lk.agent.state'];
            sendVoiceState();
            updateUi();
          }
        });
        room.on(sdk.RoomEvent.Disconnected, () => {
          if (voice.room === room) void endLiveVoice();
        });
        room.registerTextStreamHandler('lk.transcription', async (reader) => {
          let cap = '';
          for await (const chunk of reader) {
            cap = (cap + chunk).slice(-400);
            if (voice.callId === call.callId) {
              voice.caption = cap;
              sendVoiceState();
            }
          }
        });

        await room.connect(call.url, call.token);
        if (gen !== voice.generation) { await room.disconnect(); return; }
        room.remoteParticipants.forEach(onWorkerReady);
        voice.readyTimer = setTimeout(() => {
          if (voice.room === room && !voice.workerReady) {
            voice.hint = 'Pikpam voice worker did not join';
            void endLiveVoice();
          }
        }, 25_000);
        await room.localParticipant.publishTrack(mic);
        await room.startAudio().catch(() => {});
        voice.starting = false;
        updateUi();
      } catch (err) {
        if (gen === voice.generation) {
          voice.hint = (err && err.message) || 'Voice unavailable';
          await endLiveVoice();
        }
      } finally {
        if (gen === voice.generation) voice.starting = false;
        updateUi();
      }
    }

    talkForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const text = talkInput.value.trim();
      if (!text) return;
      talkInput.value = '';
      try {
        const res = await api('/api/host-desktop/talk', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            text,
            ...(agentId ? { agentId } : {}),
            ...(conversationId ? { conversationId } : {}),
          }),
        });
        if (res.status) hostStatus = res.status;
        if (res.reply) voice.hint = res.reply;
        updateUi();
      } catch (err) {
        voice.hint = (err && err.message) || 'Could not send message';
        updateUi();
      }
    });

    voiceCallBtn.addEventListener('click', () => {
      if (voice.callId || voice.starting) void endLiveVoice();
      else void startLiveVoice();
    });

    muteBtn.addEventListener('click', async () => {
      if (!voice.mic) return;
      if (voice.muted) await voice.mic.unmute();
      else await voice.mic.mute();
      voice.muted = !voice.muted;
      sendVoiceState();
      updateUi();
    });

    haloBtn.addEventListener('click', () => {
      overlayEnabled = !overlayEnabled;
      void bridge()?.overlayToggle?.(overlayEnabled);
      updateUi();
    });

    toggleBtn.addEventListener('click', () => {
      if (hostStatus?.control === 'user') void bridge()?.resume?.();
      else void bridge()?.pause?.();
    });

    stopBtn.addEventListener('click', async () => {
      await endLiveVoice(true);
      void bridge()?.stop?.();
    });

    restoreBtn.addEventListener('click', async () => {
      await endLiveVoice(true);
      void bridge()?.restore?.();
    });

    bridge()?.onState?.((data) => {
      if (!data) return;
      if (data.status) hostStatus = data.status;
      if (data.agentId) agentId = data.agentId;
      if (data.agentName) agentName = data.agentName;
      if (data.conversationId) conversationId = data.conversationId;
      if (typeof data.overlayEnabled === 'boolean') overlayEnabled = data.overlayEnabled;
      updateUi();
    });

    window.addEventListener('pagehide', () => {
      if (voice.callId) {
        navigator.sendBeacon('/api/voice/calls/' + encodeURIComponent(voice.callId) + '/end', new Blob(['{}'], { type: 'application/json' }));
      }
    });

    (async () => {
      try {
        const st = await api('/api/host-desktop/status');
        if (st && st.status) hostStatus = st.status;
      } catch {}
      try {
        const cfg = await api('/api/voice/config');
        voice.configured = Boolean(cfg.configured);
      } catch {}
      updateUi();
      if (voice.configured) {
        void startLiveVoice();
      }
    })();
  </script>
</body>
</html>`;
}
