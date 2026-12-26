

  // The composer send button doubles as STOP while the agent is running —
  // one button, context-aware, always where your hand already is.
  function updateSendState() {
    updatePlanControl();
    var b = $('send2');
    if (!b) return;
    var sess = S.sessions[S.active];
    var s = sess && sess.session;
    var running = Boolean(s && (s.status === 'running' || s.status === 'waiting_for_model'));
    var waiting = waitingFor(s);
    // Typing yields the button back to Send so you can steer or queue a follow-up.
    var f = $('follow');
    var typing = Boolean((f && f.value.trim()) || pendingFor().length);
    var stopMode = running && !typing;
    b.classList.toggle('stop', stopMode);
    b.title = stopMode ? 'Stop the agent' : 'send (Enter)';
    b.setAttribute('aria-label', stopMode ? 'Stop the agent' : 'Send message');
    b.innerHTML = stopMode
      ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
    b.disabled=!stopMode&&pendingFor().some(function(file){return file.loading||file.error;});
    // A new task can be queued behind a live run and starts as a fresh phase
    // in this session once the current task completes.
    var newTask = $('newTaskToggle');
    if (newTask) newTask.disabled = Boolean(S.starting);
    // Surface interrupts right above the composer where action happens.
    var bar = b.parentElement;
    if (bar) {
      var chip = bar.querySelector('#wfChip');
      if (waiting) {
        if (!chip) {
          chip = document.createElement('span');
          chip.id = 'wfChip';
          chip.className = 'chip warn';
          bar.insertBefore(chip, bar.firstChild);
        }
        chip.textContent = '⏸ waiting for you — ' + waiting;
        chip.title = 'the agent is blocked and needs your input in the stream';
      } else if (chip) chip.remove();
      // Explicit delivery choice for messages sent mid-run: STEER injects the
      // text into the live run at the next step; QUEUE holds it until the run
      // completes, then it starts a fresh follow-up. The label always states
      // what actually happens — it used to say "queue" while steering.
      var toggle = bar.querySelector('#deliveryToggle');
      if (running && typing) {
        if (!toggle) {
          toggle = document.createElement('span');
          toggle.id = 'deliveryToggle';
          toggle.style.cssText = 'display:inline-flex;gap:0;margin-left:6px;flex:none';
          toggle.innerHTML =
            '<button type="button" data-del="steer" class="btn ghost" style="border-radius:8px 0 0 8px;padding:4px 9px;font-size:11px"></button>' +
            '<button type="button" data-del="queue" class="btn ghost" style="border-radius:0 8px 8px 0;padding:4px 9px;font-size:11px"></button>';
          toggle.querySelectorAll('[data-del]').forEach(function (btn) {
            btn.onclick = function () { S.delivery = btn.getAttribute('data-del'); updateSendState(); };
          });
          bar.insertBefore(toggle, b);
        }
        var steerBtn = toggle.querySelector('[data-del="steer"]');
        var queueBtn = toggle.querySelector('[data-del="queue"]');
        steerBtn.textContent = '⚡ Steer';
        queueBtn.textContent = '⏳ Queue';
        steerBtn.title = 'Send into the running task now — the agent takes it into account at the next step';
        queueBtn.title = 'Hold the message until the current run finishes, then it starts a fresh follow-up';
        steerBtn.style.opacity = S.delivery === 'steer' ? '1' : '0.45';
        queueBtn.style.opacity = S.delivery === 'queue' ? '1' : '0.45';
        steerBtn.style.fontWeight = S.delivery === 'steer' ? '700' : '400';
        queueBtn.style.fontWeight = S.delivery === 'queue' ? '700' : '400';
      } else if (toggle) toggle.remove();
    }
  }

  function stopStreams() {
    flushLiveText(); if (S.es) { S.es.close(); S.es = null; } if (S.poll) { clearInterval(S.poll); S.poll = null; } cwStopPoll();
    Object.keys(S.sessions || {}).forEach(function (id) {
      var presence = S.sessions[id].nodes && S.sessions[id].nodes.subagentPresence;
      if (presence) presence.view.dispose();
    });
  }

  // First run used to dead-end in Settings → Providers. The one thing that
  // blocks a first task belongs on the screen where the task is written:
  // connect Pikpam (or paste a key), then the composer unlocks in place.
  function homeSetupProviders() {
    return (S.models || []).filter(function (p) { return p && (p.keyEnvVars || []).length; });
  }
  function homeSetupProvider() {
    var list = homeSetupProviders();
    var select = $('homeSetupProvider');
    var id = select ? select.value : '';
    return list.filter(function (p) { return p.id === id; })[0] ||
      list.filter(function (p) { return p.id === 'pikrouter'; })[0] || list[0] || null;
  }
  function homeSetupStatus(text, error) {
    var el = $('homeSetupStatus');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'home-setup-status' + (error ? ' error' : '');
    el.setAttribute('role', error ? 'alert' : 'status');
  }
  function homeProviderSetupHtml() {
    var providers = homeSetupProviders();
    var main = providers.filter(function (p) { return p.id === 'pikrouter'; })[0] || providers[0] || null;
    var options = providers.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (main && p.id === main.id ? ' selected' : '') + '>' + esc(p.label || p.id) + (providerIsUsable(p) ? ' · connected' : '') + '</option>';
    }).join('');
    return '<section class="setup-card home-setup-card" id="homeSetupCard" aria-labelledby="homeSetupTitle">' +
      '<div class="home-setup-head"><div><h3 id="homeSetupTitle">Connect a model provider</h3>' +
      '<p class="home-setup-copy">One step before your first task. Most people finish in under a minute.</p></div>' +
      '<span class="home-setup-badge">~1 min</span></div>' +
      (main && main.id === 'pikrouter'
        ? '<div class="home-setup-primary"><button type="button" class="btn dark" id="homeSetupConnect">Continue with Pikpam</button>' +
          '<button type="button" class="btn ghost" id="homeSetupRefresh">Refresh</button></div>' +
          '<p class="home-setup-note">Opens a secure sign-in. You return here automatically.</p>'
        : '') +
      (providers.length
        ? '<details class="home-setup-key"' + (main && main.id === 'pikrouter' ? '' : ' open') + '><summary>Use an API key instead</summary>' +
          (providers.length > 1 ? '<label class="home-setup-label" for="homeSetupProvider">Provider</label><select id="homeSetupProvider">' + options + '</select>' : '<input type="hidden" id="homeSetupProvider" value="' + esc(main ? main.id : '') + '">') +
          '<label class="home-setup-label" for="homeSetupKey">API key</label>' +
          '<div class="home-setup-keyrow"><input id="homeSetupKey" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key"><button type="button" class="btn ghost" id="homeSetupShowKey" aria-label="Show API key">Show</button></div>' +
          '<div class="home-setup-keyactions"><button type="button" class="btn dark" id="homeSetupSaveKey">Save key &amp; continue</button>' +
          '<button type="button" class="btn ghost" id="homeSetupRefreshKey">Refresh</button></div>' +
          '<p class="home-setup-note">Stored locally in Agent Gitu’s key store.</p></details>'
        : '<button type="button" class="btn ghost" id="homeSetupRefresh">Refresh providers</button>') +
      '<div class="home-setup-status" id="homeSetupStatus" role="status" aria-live="polite"></div>' +
    '</section>';
  }
  function bindHomeProviderSetup() {
    var card = $('homeSetupCard');
    if (!card) return;
    var connect = $('homeSetupConnect');
    if (connect) connect.onclick = function () {
      homeSetupStatus('Opening secure Pikpam sign-in…');
      if (typeof startPikRouterOAuth === 'function') startPikRouterOAuth('/callback');
      else homeSetupStatus('Could not open sign-in. Use an API key instead.', true);
      // In-app and desktop sign-in both land back here; polling closes the
      // loop even when the browser owns the callback.
      if (S.homeSetupPoll) clearInterval(S.homeSetupPoll);
      var checks = 0;
      S.homeSetupPoll = setInterval(function () {
        // Leaving the home screen abandons the wait: never yank the person
        // back from wherever they went while signing in.
        if (!card.isConnected) { clearInterval(S.homeSetupPoll); S.homeSetupPoll = null; return; }
        checks++;
        api('/api/auth/status').then(function (status) {
          if (!status || !status.pikrouterConnected) return;
          clearInterval(S.homeSetupPoll); S.homeSetupPoll = null;
          if (!card.isConnected) return;
          homeSetupStatus('Connected — loading models…');
          loadModelCatalog(true).then(function () {
            if (!card.isConnected) return;
            if (hasAnyProviderKey()) { toast('Pikpam connected — you are ready to run'); openHome(); }
            else homeSetupStatus('Signed in, but no model is available yet. Try Refresh.', true);
          });
        }).catch(function () {});
        if (checks >= 90 && S.homeSetupPoll) {
          clearInterval(S.homeSetupPoll); S.homeSetupPoll = null;
          if (card.isConnected) homeSetupStatus('Still waiting for sign-in. Try again or use an API key instead.', true);
        }
      }, 2000);
    };
    var provider = $('homeSetupProvider');
    if (provider && provider.tagName === 'SELECT') provider.onchange = function () { homeSetupStatus(''); };
    var showKey = $('homeSetupShowKey');
    if (showKey) showKey.onclick = function () {
      var input = $('homeSetupKey');
      if (!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      showKey.textContent = show ? 'Hide' : 'Show';
    };
    var saveKey = $('homeSetupSaveKey');
    if (saveKey) saveKey.onclick = function () {
      var p = homeSetupProvider();
      var input = $('homeSetupKey');
      var key = input ? input.value.trim() : '';
      var envVar = p && (p.keyEnvVars || [])[0];
      if (!p || !envVar || !key) { homeSetupStatus('Paste an API key first.', true); if (input) input.focus(); return; }
      saveKey.disabled = true;
      homeSetupStatus('Saving key…');
      api('/api/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ envVar: envVar, key: key }) })
        .then(function () {
          if (input) input.value = '';
          homeSetupStatus('Key saved — loading models…');
          return loadModelCatalog(true);
        })
        .then(function () {
          if (hasAnyProviderKey()) { toast('Provider connected — you are ready to run'); openHome(); }
          else homeSetupStatus('Key saved, but no model is available yet. Try Refresh.', true);
        })
        .catch(function (error) { homeSetupStatus(error.message || 'Could not save the key.', true); })
        .then(function () { if (saveKey.isConnected) saveKey.disabled = false; });
    };
    var refresh = $('homeSetupRefresh') || $('homeSetupRefreshKey');
    if (refresh) refresh.onclick = function () {
      refresh.disabled = true;
      homeSetupStatus('Refreshing providers…');
      loadModelCatalog(true).then(function () {
        if (hasAnyProviderKey()) { toast('Provider connected — you are ready to run'); openHome(); }
        else homeSetupStatus('Still not connected. Finish sign-in or save a key.', true);
      }).catch(function (error) { homeSetupStatus(error.message || 'Could not refresh providers.', true); })
        .then(function () { if (refresh.isConnected) refresh.disabled = false; });
    };
  }

  // Empty-screen examples turn "what can this do?" into a one-click start.
  // They fill the composer (editable) rather than launching blind.
  function homeSampleTasks() {
    return [
      { label: 'Fix a failing test', goal: 'Find the failing test in this project, fix the cause, and run the suite to confirm it passes.' },
      { label: 'Explain this codebase', goal: 'Give me a concise tour of this project: the main entry points, how the pieces connect, and where I should start reading.' },
      { label: 'Add a small feature', goal: 'Add a small, useful feature to this project. Explain what you chose, implement it, and verify it works.' },
      { label: 'Review recent changes', goal: 'Review the uncommitted changes in this project for bugs, missing tests, and risky behavior. Then fix what you find.' }
    ];
  }
  function homeSamplesHtml() {
    return '<div class="home-samples" id="homeSamples" aria-label="Example tasks"><span class="home-samples-label">Try</span>' +
      homeSampleTasks().map(function (sample, index) {
        return '<button type="button" class="home-sample" data-home-sample="' + index + '">' + esc(sample.label) + '</button>';
      }).join('') + '</div>';
  }
  function bindHomeSamples() {
    var wrap = $('homeSamples');
    if (!wrap) return;
    wrap.querySelectorAll('[data-home-sample]').forEach(function (button) {
      button.onclick = function () {
        var sample = homeSampleTasks()[Number(button.getAttribute('data-home-sample'))];
        var ta = $('goal');
        if (!sample || !ta) return;
        ta.value = sample.goal;
        homeSaveDraft(ta.value);
        ta.style.height = 'auto';
        ta.style.height = Math.min(180, ta.scrollHeight) + 'px';
        ta.focus();
        if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(ta.value.length, ta.value.length);
      };
    });
  }

  function openHome() {
    homeCaptureDrafts();
    var transition=captureChatTransition();if(S.active==='home')transition=null;
    document.body.classList.remove('cowork');
    S.active = 'home';
    try { window.dispatchEvent(new CustomEvent('gitu:view-change', { detail: { active: 'home' } })); } catch (e) {}
    S.supersedeNext = null;
    toggleMobileNav(false);
    closeToolPanel();
    stopStreams();
    stopBrowserPoll();
    renderSidebar();
    renderTopbar();
    var effProj = effectiveProjectPath();
    homeActivateDraft(effProj);
    var name = effectiveProjectName();
    var keyless = S.modelsLoaded && !hasAnyProviderKey();
    $('view').innerHTML =
      '<div class="home home-sky">' + homeNavigationHtml(cwProfileAgent()) + '<main class="home-main">' +
      '<div class="home-hero-stage">' +
      '<header class="home-brand">' +
      '<div class="home-brand-lockup">' + /* GITU_VALUE_HOME_CHARACTER_JSON */ null + '<div><h1>What shall we build?</h1><p class="home-brand-copy">Describe your task below, or pick a project to focus on.</p></div></div></header>' +
      (keyless ? homeProviderSetupHtml() : '') +
      '<div class="home-composer-wrap"><div class="composer-topline"><span class="home-project-label">Project</span><button type="button" class="composer-workspace" id="homeProj" aria-label="Project '+esc(name)+'" title="Choose project">'+icon('folder')+'<span>'+esc(name)+'</span></button><span class="home-proj-path-hint" id="homeProjPath" title="'+esc(effProj||'')+'">'+esc(effProj||'')+'</span>' + codingAccessPillHtml() + '</div>' +
      '<div class="composer"><textarea id="goal" aria-label="Describe your task" rows="2" placeholder="What would you like to build or fix?"></textarea>' +
      '<div class="thumbs" id="thumbs" hidden></div>' +
      '<div class="composer-bar">' + controlsHtml() + '<button class="send" id="send" title="Start task" aria-label="Start task"' + (S.modelsLoaded && hasAnyProviderKey() ? '' : ' disabled') + '>&#8593;</button></div></div>' + homeSamplesHtml() + '</div>' +
      '</div>' +
      homeProjectsSectionHtml() +
      '</main></div>';
    $('cwHomeBtn').onclick=function(){$('goal').focus();};$('cwCurrentChat').onclick=function(){cwEnterWorkspace('chat',cwEnsure().selectedAgentId);};var homeInfoBtn=$('cwInfoBtn');if(homeInfoBtn)homeInfoBtn.onclick=function(){homeCloseNavigation();var agent=cwProfileAgent()||cwEnsure().agents[0];cwEnterWorkspace(agent?'profile':'new',agent&&agent.id);};$('homeSettings').onclick=function(){homeCloseNavigation();openSettings('overview');};homeBindNavigation();homeLoadProjects();homeLoadProfile();
    var ta = $('goal');
    ta.value = S.draft;
    ta.addEventListener('input', function () { homeSaveDraft(ta.value); ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); startRun(); } });
    bindControls();
    bindPaste('goal');
    $('send').onclick = startRun;
    $('homeProj').onclick = openFolderBrowser;
    bindHomeProviderSetup();
    bindHomeSamples();
    playChatTransition(transition);
  }

  function isFreeModelId(id) {
    id = String(id || '');
    return /-free$/i.test(id) || /:free$/i.test(id) || /\/free$/i.test(id) || id === 'big-pickle';
  }

  function modelInfo(value) {
    var parts = String(value || '').split('::');
    var pid = (parts[0] || '').toLowerCase(), mid = (parts[1] || '').toLowerCase();
    for (var i = 0; i < S.models.length; i++) {
      var p = S.models[i];
      if ((p.id || '').toLowerCase() !== pid) continue;
      for (var j = 0; j < p.models.length; j++) if ((p.models[j].id || '').toLowerCase() === mid) return p.models[j];
    }
    return null;
  }
  function formatTokens(n) {
    if (typeof n !== 'number') return '';
    if (n >= 1000000) return (Math.round(n / 100000) / 10) + 'M';
    return Math.round(n / 1000) + 'K';
  }
  function formatPrice(n) {
    if (typeof n !== 'number') return '';
    if (n === 0) return 'free';
    if (n < 0.01) return '$' + n.toFixed(4);
    if (n < 1) return '$' + n.toFixed(2);
    return '$' + (Math.round(n * 100) / 100).toFixed(2);
  }
  function modelMetaText(model) {
    if (!model) return 'limits and pricing unavailable';
    var meta = model.metadata || {};
    var parts = [];
    if (meta.contextTokens) parts.push(formatTokens(meta.contextTokens) + ' context');
    if (typeof meta.inputPricePerMillion === 'number' && typeof meta.outputPricePerMillion === 'number') {
      parts.push(formatPrice(meta.inputPricePerMillion) + ' in / ' + formatPrice(meta.outputPricePerMillion) + ' out per 1M');
    } else if (model.free) {
      parts.push('free');
    }
    return parts.length ? parts.join(' · ') : 'limits and pricing unavailable';
  }
  function updateModelMeta() {
    var el = $('modelMeta');
    if (!el) return;
    var m = modelInfo(S.sel.model);
    el.textContent = m ? 'ⓘ' : '';
    el.title = modelMetaText(m);
    el.setAttribute('aria-label', m ? 'Model details: ' + modelMetaText(m) : 'Model details unavailable');
  }

  function modelDisplayName(m) { return m && m.label ? String(m.label) : prettyModelName(String(m && m.id || '')); }
  function modelOptionsHtml() {
    var out = '';
    catalogModelGroups(undefined, '', true).forEach(function (g) {
      var p = g.p;
      g.models.forEach(function (m) {
        out += '<option value="' + esc(p.id + '::' + m.id) + '">' + esc(p.id + ' / ' + modelDisplayName(m)) + (m.free ? ' (free)' : '') + ' — ' + esc(modelMetaText(m)) + '</option>';
      });
    });
    return out;
  }
  function modelLabelText(value) {
    var info = modelInfo(value);
    if (info && info.label) return String(info.label);
    var parts = String(value || '').split('::');
    var mid = parts.slice(1).join('::') || parts[0];
    return prettyModelName(String(mid || '').split('/').pop());
  }
  function modelBrandHtml(value,info) {
    var parts=String(value||'').split('::'),model=info||modelInfo(value),brand=model&&model.brand;
    var id=brand&&brand.id||model&&model.ownedBy||parts.slice(1).join('::').split('/')[0]||parts[0],initial=String(id||'AI').slice(0,2).toUpperCase();
    var url=brand&&brand.iconUrl,valid=typeof url==='string'&&/^\/api\/model-icons\/(lab|provider)\/[a-z0-9][a-z0-9-]{0,63}\.svg$/.test(url);
    return '<span class="model-brand" aria-hidden="true"><span class="model-brand-fallback">'+esc(initial)+'</span>'+(valid?'<img class="model-brand-logo" src="'+esc(url)+'" width="18" height="18" loading="lazy" alt="" onload="this.parentElement.classList.add(\'loaded\')" onerror="this.parentElement.classList.remove(\'loaded\');this.remove()">':'')+'</span>';
  }
  function syncModelLabel() {
    var lab = $('modelLabel');
    var model = $('model');
    var text = model ? modelLabelText(model.value) : '';
    if (lab) lab.innerHTML = (text?modelBrandHtml(model.value):'')+'<span class="model-short-name">'+esc(text || (S.modelsLoaded ? 'Choose model' : 'Loading models…'))+'</span>';
    var pick = $('modelPick');
    if (pick) {
      pick.title = text ? 'Model: ' + text : 'Choose model';
      pick.setAttribute('aria-label', pick.title);
    }
  }
  // What the model search box matches against: provider, ids, human name,
  // context size and capability flags — deliberately NOT prices, so the filter
  // input never references or depends on cost.
  function modelSearchText(p, m) {
    var meta = m.metadata || {};
    var id = String(m && m.id || '');
    var baseId = id.split('/').pop() || id;
    var parts = [
      p.id,
      p.label || '',
      id,
      baseId,
      m.label || '',
      modelDisplayName(m),
      prettyModelName(id),
      prettyModelName(baseId),
      titleCase(id),
      titleCase(baseId)
    ];
    if (/deepseek/i.test(id) || /deepseek/i.test(p.id)) {
      // Search aliases only — derived from the id the provider published, so a
      // renamed or retired model never leaves a stale keyword behind.
      parts.push('deepseek', 'deepseek ai');
      var versionMatch = /v(\d+(?:[.-]\d+)?)/i.exec(baseId);
      if (versionMatch) parts.push('v' + versionMatch[1], 'v' + versionMatch[1].replace(/[.-]/g, '.'));
      if (/flash/i.test(baseId)) parts.push('flash');
      if (/pro/i.test(baseId)) parts.push('pro');
    }
    if (p.id === 'pikrouter' || /pikrouter|pikpam/i.test(p.id)) {
      parts.push('pikrouter', 'piki', 'pikpam', 'router');
    }
    if (meta.contextTokens) parts.push(formatTokens(meta.contextTokens) + ' context');
    if (m.free) parts.push('free');
    if (m.vision) parts.push('vision images');
    return parts.join(' ').toLowerCase();
  }
  // Highlight the first occurrence of the (already lower-cased) query inside
  // text, keeping the original casing of the rendered string.
  function markMatch(text, q) {
    if (!q) return esc(text);
    var idx = String(text).toLowerCase().indexOf(q);
    if (idx < 0) return esc(text);
    return esc(text.slice(0, idx)) + '<mark>' + esc(text.slice(idx, idx + q.length)) + '</mark>' + esc(text.slice(idx + q.length));
  }
  function modelMenuGroups(query) {
    return catalogModelGroups(undefined, query, true);
  }
  function renderModelMenu(query) {
    var list = $('modelList');
    if (!list) return;
    var q = String(query || '').toLowerCase().trim();
    var groups = modelMenuGroups(query);
    var cur = $('model') ? $('model').value : '';
    var total = groups.reduce(function (n, g) { return n + g.models.length; }, 0);
    var count = $('modelCount');
    if (count) count.textContent = total + (total === 1 ? ' model' : ' models') + (q ? (total === 1 ? ' matches' : ' match') : '');
    if (!groups.length) {
      list.innerHTML = '<div class="model-empty">No models match &ldquo;' + esc(query || '') + '&rdquo;<br><span style="font-size:11px">Try a provider or model name</span></div>';
      return;
    }
    var html = '';
    groups.forEach(function (g) {
      html += '<div class="model-sec" title="' + esc(g.p.label || g.p.id) + '">' + esc(g.p.label || g.p.id) + '</div>';
      g.models.forEach(function (m) {
        var val = g.p.id + '::' + m.id;
        html += '<button type="button" class="model-item' + (val === cur ? ' cur' : '') + '" data-val="' + esc(val) + '" role="option" aria-selected="' + (val === cur ? 'true' : 'false') + '">' +
          '<div class="mi-top"><span class="mi-prov">' + markMatch(g.p.id, q) + '</span>' +
          '<span class="mi-meta">' + esc(modelMetaText(m)) + '</span></div>' +
          '<div class="mi-name">' + modelBrandHtml(val,m) + markMatch(modelDisplayName(m), q) + (m.vision ? ' <i class="vmark" title="supports images">&#9672;</i>' : '') + '</div>' +
          '</button>';
      });
    });
    list.innerHTML = html;
    var first = list.querySelector('.model-item');
    if (first) first.classList.add('hl');
  }
  function modelMenuMove(dir) {
    var items = $('modelList') ? $('modelList').querySelectorAll('.model-item') : [];
    if (!items.length) return;
    var cur = -1;
    for (var i = 0; i < items.length; i++) if (items[i].classList.contains('hl')) { cur = i; break; }
    var next = cur < 0 ? (dir > 0 ? 0 : items.length - 1) : (cur + dir + items.length) % items.length;
    if (cur >= 0) items[cur].classList.remove('hl');
    items[next].classList.add('hl');
    if (items[next].scrollIntoView) items[next].scrollIntoView({ block: 'nearest' });
  }
  function pickModel(val) {
    var model = $('model');
    if (!model || !val) return;
    model.value = val;
    model.dispatchEvent(new Event('change'));
    syncModelLabel();
    closeModelMenu();
  }
  function openModelMenu() {
    var menu = $('modelMenu'), pick = $('modelPick'), filter = $('modelFilter');
    if (!menu || !pick) return;
    menu.hidden = false;
    pick.classList.add('open');
    pick.setAttribute('aria-expanded', 'true');
    if (filter) {
      filter.value = '';
      renderModelMenu('');
      setTimeout(function () { filter.focus(); }, 0);
    } else renderModelMenu('');
    loadModelCatalog(false).then(function () {
      if (!menu.hidden) renderModelMenu(filter ? filter.value : '');
    }).catch(function () {});
  }
  function closeModelMenu() {
    var menu = $('modelMenu'), pick = $('modelPick');
    if (menu) menu.hidden = true;
    if (pick) pick.classList.remove('open');
    if (pick) pick.setAttribute('aria-expanded', 'false');
    // Closing without picking cancels an armed "switch model & retry" rather
    // than hijacking whichever model is chosen later for an unrelated reason.
    if (S.retryModelFor) S.retryModelFor = null;
  }
  function bindModelMenu() {
    var pick = $('modelPick'), filter = $('modelFilter'), menu = $('modelMenu');
    if (!pick || !menu) return;
    pick.onclick = function () {
      if (menu.hidden) openModelMenu(); else closeModelMenu();
    };
    if (filter) {
      filter.oninput = function () { renderModelMenu(filter.value); };
      filter.onkeydown = function (e) {
        if (e.key === 'Enter') {
          var hl = $('modelList').querySelector('.model-item.hl') || $('modelList').querySelector('.model-item');
          if (hl) pickModel(hl.getAttribute('data-val'));
          e.preventDefault();
        } else if (e.key === 'ArrowDown') { modelMenuMove(1); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { modelMenuMove(-1); e.preventDefault(); }
        else if (e.key === 'Escape') { closeModelMenu(); }
        e.stopPropagation();
      };
    }
    if ($('modelList')) $('modelList').onmousedown = function (e) {
      var item = e.target.closest ? e.target.closest('.model-item') : null;
      if (item) { e.preventDefault(); pickModel(item.getAttribute('data-val')); }
    };
    if (!S.modelMenuDocBound) {
      S.modelMenuDocBound = true;
      document.addEventListener('click', function (e) {
        var p = $('modelPick');
        if (p && !e.target.closest('.model-control')) closeModelMenu();
      });
    }
  }
  function provOf(v) { return v.split('::')[0]; }
  function effortLevelsFor(pid) {
    for (var i = 0; i < S.models.length; i++) if (S.models[i].id === pid) return S.models[i].effortLevels || ['low', 'medium', 'high', 'max'];
    return ['low', 'medium', 'high', 'max'];
  }
  function effortMaxHint(pid) {
    for (var i = 0; i < S.models.length; i++) if (S.models[i].id === pid) return S.models[i].maxEffort || 'collapses-to-high';
    return 'collapses-to-high';
  }
  function effortLabel(pid, level) {
    for (var i = 0; i < S.models.length; i++) {
      if (S.models[i].id !== pid) continue;
      return (S.models[i].effortLabels && S.models[i].effortLabels[level]) || level;
    }
    return level;
  }
  function fillEffort(id, pid) {
    var el = $(id);
    if (!el) return;
    var collapses = effortMaxHint(pid) === 'collapses-to-high';
    el.innerHTML = effortLevelsFor(pid).map(function (l) {
      var label = l === 'max' && collapses ? 'max (= high)' : effortLabel(pid, l);
      return '<option value="' + l + '">' + esc(label) + '</option>';
    }).join('');
  }
  function planRequested(runId) {
    return Boolean(runId === 'home' ? S.homePlanRequested : S.sessions[runId] && S.sessions[runId].planRequested);
  }
  function setPlanRequested(runId, enabled) {
    if (runId === 'home') S.homePlanRequested = enabled;
    else if (S.sessions[runId]) S.sessions[runId].planRequested = enabled;
    if (S.active === runId) updatePlanControl();
  }
  function updatePlanControl() {
    var agent = $('menuAgent'), plan = $('menuPlan'), plus = $('homePlusBtn');
    if (!agent || !plan) return;
    var sess = S.sessions[S.active];
    var busy = Boolean(sess && sess.session && sess.session.status === 'running');
    var enabled = planRequested(S.active);
    agent.disabled = plan.disabled = busy || Boolean(S.starting);
    agent.setAttribute('aria-checked', String(!enabled));
    plan.setAttribute('aria-checked', String(enabled));
    agent.classList.toggle('active', !enabled);
    plan.classList.toggle('active', enabled);
    plan.title = busy ? 'Available when this task finishes' : 'Pause for plan review before making changes';
    if (plus) plus.title = enabled ? 'More actions · Plan mode selected' : 'More actions · Agent mode selected';
  }
  function codingAccessPillHtml() {
    var on = Boolean(S.settings && S.settings.autoApprove);
    var tip = on
      ? 'Full access is ON — Gitu can edit across repositories and run commands without approval prompts. Click to turn off.'
      : 'Grant Full access across repositories and commands without leaving Code mode.';
    return '<button type="button" class="coding-access-pill' + (on ? ' on' : '') + '" id="codeAccessToggle" role="switch" aria-checked="' + String(on) + '" aria-label="Full coding access" title="' + esc(tip) + '">' +
      icon('shield') +
      '<span>Full access</span>' +
      '<span class="cap-track" aria-hidden="true"></span>' +
    '</button>';
  }
  function updateCodingAccessControl() {
    var on = Boolean(S.settings && S.settings.autoApprove);
    var pill = $('codeAccessToggle');
    if (pill) {
      pill.classList.toggle('on', on);
      pill.setAttribute('aria-checked', String(on));
      pill.title = on
        ? 'Full access is ON — Gitu can edit across repositories and run commands without approval prompts. Click to turn off.'
        : 'Grant Full access across repositories and commands without leaving Code mode.';
    }
    var item = $('menuFullAccess');
    if (item) {
      item.classList.toggle('active', on);
      item.setAttribute('aria-checked', String(on));
    }
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('[data-grant-full="1"]').forEach(function (btn) { btn.hidden = on; });
    }
  }
  function toggleCodingFullAccess(trigger) {
    if (S._savingCodingAccess) return Promise.resolve();
    S._savingCodingAccess = true;
    var next = !(S.settings && S.settings.autoApprove);
    var pill = $('codeAccessToggle'), item = $('menuFullAccess');
    if (trigger) trigger.disabled = true;
    if (pill) pill.disabled = true;
    if (item) item.disabled = true;
    return api('/api/coding-permissions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ access: next ? 'full' : 'ask' }),
    }).then(function (saved) {
      S.settings.autoApprove = saved.access === 'full';
      persist();
      updateCodingAccessControl();
      var setBtn = $('pAuto');
      if (setBtn) setBtn.classList.toggle('on', !!S.settings.autoApprove);
      toast(
        S.settings.autoApprove
          ? 'Full access enabled — Gitu can now work across repositories without approval prompts'
          : 'Full access off — Gitu will stay scoped to this project and ask before commands',
      );
      return saved;
    }).catch(function (error) {
      toast(error.message || 'Could not update coding access.', true);
    }).finally(function () {
      S._savingCodingAccess = false;
      if (trigger) trigger.disabled = false;
      if (pill) pill.disabled = false;
      if (item) item.disabled = false;
    });
  }
  function controlsHtml() {
    var fullOn = Boolean(S.settings && S.settings.autoApprove);
    return voicePhoneButton('mainVoiceCall') + '<button type="button" class="pill control-pill" id="homePlusBtn" title="More actions" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">' + icon('plus') + '</button>' +
      '<div class="home-plus-menu" id="homePlusMenu" hidden role="menu" aria-label="More actions">' +
        '<button type="button" id="menuAgent" data-hp="agent" role="menuitemradio" aria-checked="true"><span class="ico">' + icon('bolt') + '</span><span class="hp-text"><span>Agent mode</span><small>Works until the task is done</small></span><span class="check">✓</span></button>' +
        '<button type="button" id="menuPlan" data-hp="plan" role="menuitemradio" aria-checked="false"><span class="ico">' + icon('layers') + '</span><span class="hp-text"><span>Plan mode</span><small>Check the plan before edits</small></span><span class="check">✓</span></button>' +
        '<button type="button" id="menuFullAccess" class="' + (fullOn ? 'active' : '') + '" data-hp="full-access" role="menuitemcheckbox" aria-checked="' + String(fullOn) + '"><span class="ico">' + icon('shield') + '</span><span class="hp-text"><span>Full access</span><small>No prompts for commands and edits</small></span><span class="check">✓</span></button>' +
        '<button type="button" data-hp="attach" role="menuitem"><span class="ico">' + icon('file') + '</span>Choose files</button>' +
        '<p class="home-attachment-policy" data-file-policy-label role="status">Maximum file size: Loading…</p>' +
        '<button type="button" data-hp="folder" role="menuitem"><span class="ico">' + icon('folder') + '</span>' + (S.active === 'home' ? 'Choose project folder' : 'Tag reference folder') + '</button>' +
        '<button type="button" data-hp="schedule" role="menuitem"><span class="ico">' + icon('clock') + '</span>Schedule a run</button>' +
      '</div>' +
      '<span class="model-control"><select id="model" hidden>' + modelOptionsHtml() + '</select><button type="button" class="pill control-pill model-pick" id="modelPick" title="Choose model" aria-haspopup="listbox" aria-expanded="false"' + (S.modelsLoaded && hasAnyProviderKey() ? '' : ' disabled') + '><span class="mp-label" id="modelLabel">' + (S.modelsLoaded ? 'Choose model' : 'Loading models…') + '</span></button>' +
      '<div class="model-menu" id="modelMenu" hidden><input id="modelFilter" placeholder="Search models…" aria-label="Search models" autocomplete="off" spellcheck="false"><div class="model-list" id="modelList" role="listbox"></div><div class="model-count" id="modelCount"></div><div class="model-menu-settings"><label for="effort">Reasoning effort</label><select id="effort" aria-label="Reasoning effort"></select><span class="model-meta" id="modelMeta"></span></div></div></span>' +
      '<button type="button" class="pill control-pill code-refine-btn" id="codeRefine" title="Refine prompt with AI" aria-label="Refine prompt">' + (typeof cwIcon === 'function' ? cwIcon('refine') : '✦') + '</button>' +
      '<input type="file" id="attachInput" multiple hidden>';
  }
  function currentVision() {
    var parts = String(S.sel.model || '').split('::');
    var pid = parts[0], mid = parts[1];
    for (var i = 0; i < S.models.length; i++) {
      var p = S.models[i];
      if (p.id !== pid) continue;
      for (var j = 0; j < p.models.length; j++) if (p.models[j].id === mid) return Boolean(p.models[j].vision);
      for (var k = 0; k < p.models.length; k++) if (p.models[k].id === p.defaultModel) return Boolean(p.models[k].vision);
      return true;
    }
    return true;
  }
