

  function syncCodingPermissions() {
    return api('/api/coding-permissions').then(function (saved) {
      // Import an existing full-access choice once; a fresh client's default
      // must never overwrite another device's saved permission choice.
      if (!saved.configured && S.settings.autoApprove === true) return api('/api/coding-permissions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ access: 'full' }) });
      return saved;
    }).then(function (saved) { S.settings.autoApprove = saved.access === 'full'; persist(); if (typeof updateCodingAccessControl === 'function') updateCodingAccessControl(); return saved; }).catch(function () {});
  }
  function openSettings(section) {
    S.setSection = typeof resolveSettingsSection === 'function' ? resolveSettingsSection(section) : (section || 'overview');
    closeToolPanel();
    if (typeof window !== 'undefined' && window.__gituAstryx && typeof window.__gituAstryx.openSettings === 'function') {
      window.__gituAstryx.openSettings(S.setSection);
      return;
    }
    var shell=document.querySelector('.shell');if($('settings').hidden){S.settingsFocus=document.activeElement;S.settingsShellInert=shell.inert;}
    shell.inert=true;
    $('settings').hidden = false;
    renderSettings();
    if (S.setSection === 'permissions') syncCodingPermissions().then(function () { var button = $('pAuto'); if (button) button.classList.toggle('on', !!S.settings.autoApprove); });
    var focus=$('settingsDirectoryQuery')||$('setnav').querySelector('[aria-current="page"]');if(focus)focus.focus({preventScroll:true});
    $('settings').onkeydown=function(event){if(event.key!=='Tab')return;var controls=Array.from(this.querySelectorAll('button:not(:disabled),input:not([type=hidden]):not(:disabled),textarea:not(:disabled),select:not(:disabled)')).filter(function(node){return node.getClientRects().length;});var first=controls[0],last=controls[controls.length-1];if(!first)return;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}};
  }
  function closeSettings() {
    S._legacySetBodyTarget = null;
    if (typeof cwCloseConnectionManager === 'function') cwCloseConnectionManager();
    if (typeof window !== 'undefined' && window.__gituAstryx && typeof window.__gituAstryx.closeSettings === 'function') {
      window.__gituAstryx.closeSettings();
    }
    if($('settings').hidden)return;
    $('settings').hidden = true;
    document.querySelector('.shell').inert=!!S.settingsShellInert;
    var focus=S.settingsFocus&&S.settingsFocus.isConnected?S.settingsFocus:$('homeSettings')||$('mainChatHistory')||$('cwBack')||$('homeSidebarSearch');if(focus)focus.focus({preventScroll:true});
  }

  function refreshModels() {
    loadModelCatalog(true)
      .then(function () { renderSettings(); })
      .catch(function () { renderSettings(); });
  }

  function settingsCatalog() {
    if (typeof wsSettingsSections === 'function') return wsSettingsSections(true);
    return (typeof WORKSPACE_SETTINGS !== 'undefined' ? WORKSPACE_SETTINGS : []).map(function (it) {
      return { id: it[0], icon: it[1], title: it[2], detail: it[3], group: it[4] || 'More', keywords: it[5] || '', aliases: String(it[6] || '').split(',').map(function (v) { return v.trim(); }).filter(Boolean), hidden: it[7] === 'hidden' };
    });
  }
  function resolveSettingsSection(id) {
    if (typeof wsResolveSettingId === 'function') return wsResolveSettingId(id);
    var raw = String(id || '').trim().toLowerCase();
    if (!raw) return 'overview';
    var match = settingsCatalog().find(function (it) { return it.id === raw || (it.aliases || []).indexOf(raw) >= 0; });
    return match ? match.id : raw;
  }
  function consoleSectionTitle(sec) {
    var resolved = resolveSettingsSection(sec);
    var match = settingsCatalog().find(function (it) { return it.id === resolved; });
    return match ? match.title : (resolved === 'overview' ? 'Overview' : resolved);
  }
  function syncConsoleAccountFooter() {
    var apply = function (acc, credits) {
      var emailEl = $('setnavAccountEmail'), credEl = $('setnavAccountCredits'), topCred = $('setTopCredits');
      var email = (acc && (acc.email || acc.name)) || 'Local workspace';
      var bal = credits && (credits.available !== undefined ? credits.available : credits.balance);
      if (emailEl) emailEl.textContent = email;
      if (credEl) credEl.textContent = bal !== undefined ? ('Available: ' + bal + ' credits') : (acc ? 'Pikpam connected' : 'Offline / local mode');
      if (topCred) {
        if (bal !== undefined) { topCred.textContent = bal + ' cr'; topCred.hidden = false; }
        else topCred.hidden = true;
      }
    };
    apply(window.__consoleAccount || null, window.__pikRouterCredits || null);
    if (!window.__consoleAccountLoading && typeof api === 'function') {
      window.__consoleAccountLoading = true;
      api('/api/auth/status').then(function (status) {
        if (status && status.account) window.__consoleAccount = status.account;
        if (status && status.pikrouterCredits) window.__pikRouterCredits = status.pikrouterCredits;
        apply(window.__consoleAccount || null, window.__pikRouterCredits || null);
      }).catch(function () {}).finally(function () { window.__consoleAccountLoading = false; });
    }
  }
  function renderSettings() {
    var catalog = settingsCatalog();
    if(S.setSection!=='connections'&&typeof cwCloseConnectionManager==='function')cwCloseConnectionManager();
    if (S._legacySetBodyTarget && document.body.contains(S._legacySetBodyTarget)) {
      renderSettingsBody(S._legacySetBodyTarget);
      return;
    }
    var settings=$('settings');settings.classList.toggle('settings-directory',S.setSection==='overview');
    var close=$('settingsClose');if(!close){settings.insertAdjacentHTML('afterbegin','<button class="settings-close" id="settingsClose" aria-label="Close settings">'+icon('x')+'</button><button class="settings-top-back" id="settingsDirectoryBack">'+icon('back')+'<span>All settings</span></button>');close=$('settingsClose');}
    close.onclick=closeSettings;$('settingsDirectoryBack').hidden=S.setSection==='overview';$('settingsDirectoryBack').onclick=function(){openSettings('overview');};
    if ($('settings')) $('settings').setAttribute('data-sec', S.setSection || 'overview');
    var groups = ['Console', 'AI & Integrations', 'Workspace & Safety'];
    var navHtml =
      '<div class="setnav-brand">' +
        '<img src="/brand/agent-gitu-mark.svg" alt="">' +
        '<div class="setnav-brand-copy"><strong>Agent Gitu</strong><span>Cloud Console</span></div>' +
      '</div>' +
      '<button class="back" id="setBack">' + icon('search') + ' Search console…</button>' +
      groups.map(function (group) {
        var groupItems = catalog.filter(function (it) { return !it.hidden && it.group === group; });
        if (!groupItems.length) return '';
        return '<div class="sect">' + esc(group) + '</div>' + groupItems.map(function (it) {
          return '<button class="item ' + (S.setSection === it.id ? 'active' : '') + '" data-sec="' + it.id + '" aria-current="'+(S.setSection===it.id?'page':'false')+'"><span class="ico">' + icon(it.icon) + '</span><span>' + esc(it.title) + '</span></button>';
        }).join('');
      }).join('') +
      '<div class="setnav-foot" id="setnavFoot">' +
        '<div class="setnav-account">' +
          '<strong id="setnavAccountEmail">Local workspace</strong>' +
          '<span id="setnavAccountCredits">Checking credits…</span>' +
        '</div>' +
      '</div>';
    $('setnav').innerHTML = navHtml;
    $('setBack').onclick = function(){openSettings('overview');};
    $('setnav').querySelectorAll('[data-sec]').forEach(function (el) {
      el.onclick = function () { S.setSection = resolveSettingsSection(el.getAttribute('data-sec')); renderSettings(); };
    });
    var topbar = $('setTopbar');
    if (!topbar) {
      topbar = document.createElement('header');
      topbar.id = 'setTopbar';
      topbar.className = 'console-topbar';
      settings.insertBefore(topbar, $('setbody'));
    }
    topbar.innerHTML =
      '<div class="console-topbar-left">' +
        '<span class="console-crumb-root">Console</span>' +
        '<span class="console-crumb-sep" aria-hidden="true">/</span>' +
        '<span class="console-crumb-cur">' + esc(consoleSectionTitle(S.setSection)) + '</span>' +
      '</div>' +
      '<div class="console-topbar-right">' +
        '<button type="button" class="console-credit-pill" id="setTopCredits" hidden title="PikRouter credit balance"></button>' +
        (typeof themeToggleHtml === 'function' ? themeToggleHtml() : '') +
        '<button type="button" class="console-top-btn" id="setTopClose">Back to Cowork</button>' +
      '</div>';
    if ($('setTopCredits')) $('setTopCredits').onclick = function () { if (typeof openPikRouterTopup === 'function') openPikRouterTopup(); };
    if ($('setTopClose')) $('setTopClose').onclick = closeSettings;
    if (typeof syncThemeControls === 'function') syncThemeControls();
    syncConsoleAccountFooter();
    renderSettingsBody($('setbody'));
  }

  function renderSettingsBody(b) {
    if (!b) return;
    if(S.setSection==='overview'){wsSettingsDirectory();return;}
    if(S.setSection==='files'){renderFileSettings(b);return;}
    // Async sections seed an instant loading row instead of a blank flash.
    if (S.setSection !== 'general' && S.setSection !== 'workspace') {
      b.innerHTML = '<h1>' + esc(S.setSection === 'mcp' ? 'MCP servers' : S.setSection === 'skills' ? 'Skills' : S.setSection === 'agents' ? 'Specialist agents' : S.setSection === 'cron' ? 'Scheduled / heartbeat' : S.setSection === 'connections' ? 'Connections' : S.setSection) + '</h1><p class="meta" style="color:var(--muted);font-size:12.5px">loading…</p>';
    }
    if (S.setSection === 'general') {
      b.innerHTML = '<h1>General</h1>' + themeOptionsHtml() +
        '<h2>Defaults</h2><div class="setcard">' +
        '<div class="setrow"><div class="grow"><div class="t">Agent workflow</div><div class="d">Unified conversation with focused checks. Toggle Plan in the composer when you want review first.</div></div><span class="chip">Always on</span></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Intelligence level</div><div class="d">Reasoning effort sent to the active model.</div></div><select id="gEffort"></select></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Keep going until done</div><div class="d">Automatically recover from transient protocol or empty-reply errors instead of stopping early.</div></div><input type="checkbox" id="gPersist" style="width:18px;height:18px;flex:none"></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Spend ceiling</div><div class="d">Optional USD cap per run (leave blank for no automatic limit).</div></div><input type="text" id="gSpend" inputmode="decimal" placeholder="none" style="width:96px;background:var(--card2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:6px 9px;font:inherit;font-size:13px"></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Primary workspace</div><div class="d">Choose which workspace opens by default on launch.</div></div><select id="gStartMode"><option value="cowork">Cowork (Recommended)</option><option value="coding">Coding</option></select></div>' +
        '</div>';
      b.insertAdjacentHTML('beforeend','<h2>Account</h2><div class="setcard" id="pikAccountSettings"><div class="setrow"><div class="grow"><div class="t">Pikpam account <span class="chip ok">main auth</span></div><div class="d" id="pikAccountDesc">Signed in with Pikpam. Routes AI requests and unlocks your workspace.</div></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark" id="pikAccountTopup">Top up credits</button><button class="btn ghost" id="pikAccountSwitch">Switch Pikpam account</button><button class="btn ghost" id="pikAccountLogout">Sign out of workspace</button></div></div></div><div class="setcard" id="googleAccountSettings" style="margin-top:10px"><div class="setrow"><div class="grow"><div class="t">Google sign-in</div><div class="d">Checking configuration…</div></div></div></div>');
      if ($('pikAccountTopup')) $('pikAccountTopup').onclick = function () { openPikRouterTopup(); };
      if ($('pikAccountSwitch')) $('pikAccountSwitch').onclick = function () { startPikRouterOAuth('/callback'); };
      if ($('pikAccountLogout')) $('pikAccountLogout').onclick = async function () {
        var btn = this; btn.disabled = true;
        try {
          try { localStorage.removeItem('auth_token'); } catch (e) {}
          await api('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
          window.location.replace('/auth');
        } catch (error) { toast((error && error.message) || 'Could not sign out.', true); btn.disabled = false; }
      };
      if (window.ReactNativeWebView) {
        b.insertAdjacentHTML('beforeend', '<h2>Sign out</h2><div class="setcard"><div class="setrow"><div class="grow"><div class="t">Sign out on this phone</div><div class="d">Return to the server chooser. Saved conversation copies are removed from this device.</div></div><button class="btn ghost" id="gituAndroidLogout">Sign out</button></div></div>');
        $('gituAndroidLogout').onclick = async function () {
          var button = this; button.disabled = true;
          try {
            await api('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
            for (var index = localStorage.length - 1; index >= 0; index--) {
              var key = localStorage.key(index);
              if (key && (key.indexOf('hermes.cowork.offline.') === 0 || key.indexOf('gitu.offline.main-run.') === 0 || key === 'gitu.offline.main-run.active.v1')) localStorage.removeItem(key);
            }
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'gitu-logout' }));
          } catch (error) { toast(error.message || 'Could not sign out. Check the connection and retry.', true); button.disabled = false; }
        };
      }
      api('/api/auth/status').then(function(status){
        var pikDesc=$('pikAccountDesc');
        if(pikDesc&&status&&status.account){
          var baseText='Signed in as '+(status.account.name?status.account.name+' ('+(status.account.email||'PikRouter')+')':(status.account.email||'PikRouter account'))+(status.pikrouterConnected?' · PikRouter AI active':'');
          if (status.pikrouterCredits) {
            baseText += ' · Balance: ' + (status.pikrouterCredits.available !== undefined ? status.pikrouterCredits.available : status.pikrouterCredits.balance) + ' credits';
          }
          pikDesc.textContent = baseText;
        }
        api('/api/pikrouter/credits?refresh=true').then(function(creditsRes){
          if (creditsRes && creditsRes.ok && creditsRes.credits) {
            window.__pikRouterCredits = creditsRes.credits;
            var pd = $('pikAccountDesc');
            if (pd && pd.textContent && !pd.textContent.includes('Balance:')) {
              var bal = creditsRes.credits.available !== undefined ? creditsRes.credits.available : creditsRes.credits.balance;
              pd.textContent += ' · Balance: ' + bal + ' credits';
            }
            var provBal = $('pikProviderBalance');
            if (provBal) {
              var b = creditsRes.credits.available !== undefined ? creditsRes.credits.available : creditsRes.credits.balance;
              provBal.textContent = 'Credits balance: ' + b + ' credits (' + (creditsRes.credits.creditRate || '100 Credits = $1.00 USD') + ')';
            }
          }
        }).catch(function(){});
        var card=$('googleAccountSettings');if(!card)return;card.querySelector('.d').textContent=status.googleEnabled?(status.googleLinked?'Your Google account is linked. You can use Google on the sign-in screen.':'Link the Google account matching your workspace owner email.'): 'The server owner can enable Google sign-in with a Google OAuth client and an HTTPS public address.';if(status.googleEnabled&&!status.googleLinked){var link=document.createElement('a');link.className='btn';link.href='/auth?link=google';link.textContent='Link Google account';card.querySelector('.setrow').appendChild(link);}}).catch(function(){});
      var googleCard=$('googleAccountSettings'),details=document.createElement('details');
      details.style.padding='12px';details.innerHTML='<summary>Configure Google sign-in</summary><p class="meta">Create a Web application OAuth client in Google Cloud. Register the callback shown below. Your client secret stays on this Gitu server.</p><form id="googleOAuthForm"><label>Public address<input name="origin" type="url" placeholder="https://gitu.example.com" required></label><label>Google client ID<input name="clientId" autocomplete="off" required></label><label>Client secret<input name="clientSecret" type="password" autocomplete="new-password" placeholder="Leave blank to keep saved secret"></label><p data-callback class="meta"></p><button type="submit" class="btn">Save Google configuration</button><p data-result role="status" class="meta"></p></form>';
      googleCard.appendChild(details);
      var googleForm=details.querySelector('form'),googleResult=details.querySelector('[data-result]'),callbackLabel=details.querySelector('[data-callback]');
      googleForm.querySelectorAll('label').forEach(function(label){label.style.display='grid';label.style.gap='6px';label.style.margin='12px 0';});
      googleForm.elements.origin.oninput=function(){try{callbackLabel.textContent='Callback: '+new URL(this.value).origin+'/auth/google/callback';}catch(error){callbackLabel.textContent='Enter your HTTPS Gitu address (or localhost).';}};
      details.ontoggle=function(){if(!details.open||details._loaded)return;details._loaded=true;api('/api/auth/google/settings').then(function(value){googleForm.elements.origin.value=value.origin;googleForm.elements.clientId.value=value.clientId;callbackLabel.textContent=value.callback?'Callback: '+value.callback:'Callback: your Gitu public origin + /auth/google/callback';}).catch(function(error){googleResult.textContent=error.message;});};
      googleForm.onsubmit=async function(event){event.preventDefault();var save=googleForm.querySelector('button');save.disabled=true;try{var result=await api('/api/auth/google/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({origin:googleForm.elements.origin.value,clientId:googleForm.elements.clientId.value,clientSecret:googleForm.elements.clientSecret.value})});googleForm.elements.clientSecret.value='';callbackLabel.textContent='Callback: '+result.callback;googleResult.textContent='Saved. Google sign-in is available. Register this exact callback in Google Cloud.';renderSettings();}catch(error){googleForm.elements.clientSecret.value='';googleResult.textContent=error.message;}finally{save.disabled=false;}};
      fillEffort('gEffort', provOf(S.sel.model));
      $('gEffort').value = S.sel.effort;
      $('gEffort').onchange = function () { S.sel.effort = $('gEffort').value; persist(); };
      var gPersist = $('gPersist'), gSpend = $('gSpend');
      if (gPersist) gPersist.checked = S.sel.persistent !== false;
      if (gSpend) gSpend.value = String(S.sel.spendCeilingUsd || '');
      var saveAutonomy = function () {
        var raw = String(gSpend.value || '').trim();
        var persistent = gPersist.checked;
        // An empty field sends null, which clears the ceiling — "no spend
        // limit" must stay expressible, and it is the default.
        api('/api/autonomy', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ persistent: persistent, maxCostUsd: raw === '' ? null : raw })
        }).then(function (saved) {
          S.sel.persistent = saved.persistent !== false;
          S.sel.spendCeilingUsd = saved.maxCostUsd === undefined ? '' : String(saved.maxCostUsd);
          persist();
          toast('Autonomy: ' + (S.sel.persistent ? 'keeps going until done' : 'fail fast') + (S.sel.spendCeilingUsd ? ' · $' + S.sel.spendCeilingUsd + ' ceiling' : ''));
        }).catch(function (e) { toast(e.message, true); });
      };
      if (gPersist) gPersist.onchange = saveAutonomy;
      if (gSpend) gSpend.onchange = saveAutonomy;
      var gStartMode = $('gStartMode');
      if (gStartMode) {
        gStartMode.value = S.settings.startMode === 'coding' ? 'coding' : 'cowork';
        gStartMode.onchange = function () {
          var mode = gStartMode.value === 'coding' ? 'coding' : 'cowork';
          S.settings.startMode = mode;
          persist();
          try { localStorage.setItem('hermes.cowork', mode === 'cowork' ? 'open' : 'closed'); } catch (e) {}
          api('/api/onboarding', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ theme: S.settings.theme, mode: mode, model: S.sel.model || '' })
          }).then(function () {
            toast('Primary workspace set to ' + (mode === 'cowork' ? 'Cowork' : 'Coding'));
          }).catch(function (e) { toast(e.message, true); });
        };
      }
      api('/api/onboarding').then(function (prefs) {
        if (!$('gStartMode') || S.setSection !== 'general') return;
        $('gStartMode').value = prefs.mode === 'coding' ? 'coding' : 'cowork';
      }).catch(function () {});
      api('/api/home').then(function (h) {
        if (!$('gPersist') || S.setSection !== 'general') return;
        var a = (h && h.autonomy) || {};
        $('gPersist').checked = a.persistent !== false;
        if ($('gSpend')) $('gSpend').value = a.maxCostUsd === undefined ? '' : String(a.maxCostUsd);
      }).catch(function () {});
      b.insertAdjacentHTML('beforeend', '<div class="ws-settings-grid" id="generalExtraGrid"><div class="setcard ws-grid-card"><div class="ws-grid-card-head"><div class="t">Getting started</div><div class="d">Choose your theme, connect a provider, and pick a primary workspace.</div></div><div class="ws-grid-card-foot"><button class="btn ghost" id="setupAgain">Open setup wizard</button></div></div><div class="setcard ws-grid-card"><div class="setrow" style="border:0;padding:0"><div class="grow"><div class="t">Developer diagnostics</div><div class="d">Show raw agent protocol repairs, checkpoints, and telemetry in timelines.</div></div><label style="display:flex;align-items:center;gap:8px;flex:none"><input type="checkbox" id="gDevModeInline" ' + (S.settings.devMode ? 'checked' : '') + ' style="width:18px;height:18px"><span style="font-size:12.5px">' + (S.settings.devMode ? 'on' : 'off') + '</span></label></div></div></div>');
      $('setupAgain').onclick = function () { closeSettings(); openSetupWizard(); };
      if ($('gDevModeInline')) {
        $('gDevModeInline').onchange = function () {
          S.settings.devMode = $('gDevModeInline').checked;
          persist();
          renderSettings();
        };
      }
      var extraGrid = $('generalExtraGrid') || b;
      if (window.gituAndroidPush) {
        extraGrid.insertAdjacentHTML('beforeend', '<div class="setcard ws-grid-card" id="androidPushCard"><div class="setrow" style="border:0;padding:0;align-items:flex-start;flex-direction:column;gap:12px"><div class="grow"><div class="t">Android notifications</div><div class="d" id="androidPushStatus">Checking notification settings…</div></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" id="androidPushToggle" disabled>Enable</button><button class="btn ghost" id="androidPushTest" disabled>Send test</button></div></div></div>');
        var pushState;
        var renderPush = function (status) {
          if (S.setSection !== 'general' || !$('androidPushStatus')) return;
          pushState = status;
          $('androidPushStatus').textContent = !status.supported ? 'This APK needs Firebase configuration. Ask the server owner for the updated Android build.' : !status.available ? 'The server owner must configure Firebase notifications.' : status.enabled && status.permission === 'granted' ? 'On: completed tasks, questions, approvals, and teammate replies. Message contents stay out of notifications.' : status.enabled ? 'Android notification permission is off. Enable it in Android Settings.' : 'Receive task updates while the app is in the background.';
          $('androidPushToggle').textContent = status.enabled ? 'Disable' : 'Enable';
          $('androidPushToggle').disabled = !status.enabled && (!status.supported || !status.available);
          $('androidPushTest').disabled = !status.enabled || !status.available || status.permission !== 'granted';
        };
        var refreshPush = function () { return window.gituAndroidPush.status().then(renderPush); };
        $('androidPushToggle').onclick = function () {
          var button = this; button.disabled = true;
          (pushState && pushState.enabled ? window.gituAndroidPush.disable() : window.gituAndroidPush.enable()).then(refreshPush).catch(function (error) { toast(error.message, true); return refreshPush(); });
        };
        $('androidPushTest').onclick = function () { var button=this; button.disabled=true; window.gituAndroidPush.test().then(function () { toast('Test notification sent to Firebase'); }).catch(function (error) { toast(error.message, true); }).finally(refreshPush); };
        refreshPush().catch(function () { if ($('androidPushStatus')) $('androidPushStatus').textContent = 'Could not read notification settings. Reopen Settings to retry.'; });
      }
      if (window.gituDesktop && typeof window.gituDesktop.phoneAccess === 'function') {
        extraGrid.insertAdjacentHTML('beforeend', '<div class="setcard ws-grid-card" id="phoneAccessCard"><div class="setrow" style="border:0;padding:0"><div class="grow"><div class="t">Connect your phone</div><div class="d">Checking your Wi-Fi address…</div></div></div></div>');
        var renderPhoneAccess = function (status) {
          var card = $('phoneAccessCard'); if (!card || S.setSection !== 'general') return;
          var addresses = status && status.addresses || [];
          var phoneAddress = typeof window.gituPhoneAccessibleAddress === 'function' ? window.gituPhoneAccessibleAddress(addresses) : addresses[0];
          card.innerHTML = '<div class="setrow"><div class="grow"><div class="t">'+(status && status.enabled ? 'Phone access starts automatically' : 'Phone access is disabled')+'</div><div class="d">Connect both devices to the same Wi-Fi. Choose Local network in Android and sign in with your Gitu email and password.</div></div></div>' +
            addresses.map(function (address) { return '<div class="setrow"><div class="grow"><code style="overflow-wrap:anywhere">'+esc(address)+'</code></div></div>'; }).join('') +
            (phoneAddress ? '<div class="setrow"><div class="grow"><div class="t">Connect your phone</div><div class="d">Scan this code with your phone camera to open Agent Gitu there.</div></div><img alt="QR code to open Agent Gitu on your phone" src="'+(typeof window.gituPhoneQrSrc==='function'?window.gituPhoneQrSrc(phoneAddress):'/api/qr?text='+encodeURIComponent('agentgitu://connect?server='+encodeURIComponent(phoneAddress)))+'" style="width:132px;height:132px;padding:8px;border-radius:12px;background:#fff;flex:none"></div>' : '') +
            '<div class="setrow"><div class="grow"><div class="d">'+esc(status && status.pending ? 'Waiting for the Windows permission request…' : status && status.allowed ? 'Windows network permission is configured.' : status && status.message || 'No Wi-Fi address is available. Check your network connection.')+'</div><div class="d">Local HTTP sends passwords and workspace data unencrypted. Use trusted Wi-Fi.</div></div></div>' +
            (status && status.enabled ? '<div class="setrow"><button class="btn ghost" id="allowPhoneAccess">Allow Wi-Fi access</button><button class="btn ghost" id="refreshPhoneAccess">Refresh address</button></div>' : '');
          if ($('refreshPhoneAccess')) $('refreshPhoneAccess').onclick = function () { window.gituDesktop.phoneAccess().then(renderPhoneAccess).catch(function (error) { toast(error.message, true); }); };
          if ($('allowPhoneAccess')) $('allowPhoneAccess').onclick = function () { var button=this;button.disabled=true;window.gituDesktop.allowPhoneAccess().then(renderPhoneAccess).catch(function (error) { toast(error.message, true); }).finally(function(){if(button.isConnected)button.disabled=false;}); };
        };
        window.gituDesktop.phoneAccess().then(renderPhoneAccess).catch(function () { renderPhoneAccess({ enabled: true, addresses: [], message: 'Could not read phone access. Reopen Gitu and try again.' }); });
      }
    } else if (S.setSection === 'cowork') {
      b.innerHTML = '<h1>Cowork &amp; Team</h1>' +
        '<p class="appearance-description">Shared context for your agent team and team-wide learning controls.</p>' +
        '<div class="ws-settings-grid">' +
        '<div class="setcard"><div class="t" style="margin:16px 18px 10px">About you</div>' +
        '<div style="display:grid;gap:10px;padding:0 18px 18px">' +
        '<input id="cwSetName" placeholder="Your name" style="background:var(--card2);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:8px 12px;font:inherit;font-size:13px">' +
        '<textarea id="cwSetAbout" rows="4" placeholder="About you — role, company, current focus…" style="background:var(--card2);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:8px 12px;font:inherit;font-size:13px;resize:vertical"></textarea>' +
        '<textarea id="cwSetPrefs" rows="3" placeholder="Working preferences — tone, hours, tools to prefer or avoid…" style="background:var(--card2);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:8px 12px;font:inherit;font-size:13px;resize:vertical"></textarea>' +
        '<div style="display:flex;justify-content:flex-end"><button class="btn dark" id="cwSetProfileSave">Save context</button></div></div></div>' +
        '<div class="setcard"><div class="setrow"><div class="grow"><div class="t">Learning mode</div><div class="d">Choose how your team learns from its conversations.</div></div><select id="cwLearningMode" aria-label="Cowork learning mode"><option value="off">Off</option><option value="reactive">When asked</option><option value="proactive">Proactive</option></select></div><div class="setrow"><div class="grow"><div class="t">Require approval for skill changes</div><div class="d">Teammates stage skill updates here for your review first.</div></div><input type="checkbox" id="cwSkillApproval" style="width:18px;height:18px;flex:none"></div>' +
        '<div id="cwPendingBody"></div></div></div>';
      api('/api/cowork/profile').then(function (d) {
        if (S.setSection !== 'cowork' || !$('cwSetName')) return;
        $('cwSetName').value = (d.profile && d.profile.name) || '';
        $('cwSetAbout').value = (d.profile && d.profile.about) || '';
        $('cwSetPrefs').value = (d.profile && d.profile.preferences) || '';
      }).catch(function () {});
      // Skill-write approval: a review panel that lists staged teammate skill
      // changes, plus the toggle that turns staging on.
      api('/api/cowork/learning').then(function (d) {
        if (S.setSection !== 'cowork' || !$('cwSkillApproval')) return;
        $('cwSkillApproval').checked = d.skillApproval === true;
        if($('cwLearningMode'))$('cwLearningMode').value=d.mode||'reactive';
      }).catch(function () {});
      $('cwLearningMode').onchange=function(){var control=this,mode=control.value;control.disabled=true;api('/api/cowork/learning',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode:mode})}).then(function(saved){cwEnsure().learn=saved;toast('Learning mode updated');}).catch(function(error){if(control.isConnected)control.value=cwLearnMode();toast(error.message,true);}).finally(function(){if(control.isConnected)control.disabled=false;});};
      $('cwSkillApproval').onchange = function () {
        api('/api/cowork/learning', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skillApproval: $('cwSkillApproval').checked }) })
          .then(function () { toast($('cwSkillApproval').checked ? 'Skill changes now need your approval' : 'Skill changes apply directly'); renderSettings(); })
          .catch(function (e) { toast(e.message, true); });
      };
      var pendingBody = $('cwPendingBody');
      api('/api/cowork/skills/pending').then(function (d) {
        if (S.setSection !== 'cowork' || !$('cwPendingBody')) return;
        var items = d.pending || [];
        if (!items.length) { $('cwPendingBody').innerHTML = '<div style="font-size:12px;color:var(--muted);padding:0 18px 14px">Nothing waiting. Teammates stage changes here when approval is on.</div>'; return; }
        $('cwPendingBody').innerHTML = items.map(function (p) {
          return '<div style="border-top:1px solid var(--border);padding:10px 18px">' +
            '<div style="font-weight:600;font-size:13px">' + esc(p.name) + ' <span class="chip">' + (p.kind === 'create' ? 'new skill' : 'improve') + '</span></div>' +
            '<div style="font-size:11.5px;color:var(--muted);margin-top:2px">' + esc(p.description || '') + '</div>' +
            '<pre style="white-space:pre-wrap;font-family:var(--mono);font-size:11px;background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:8px;margin-top:6px;max-height:140px;overflow:auto">' + esc(p.instructions || '(no instruction changes)') + '</pre>' +
            '<div style="display:flex;gap:8px;margin-top:8px"><button class="btn dark" data-cwapprove="' + esc(p.id) + '">Approve</button><button class="btn ghost" data-cwreject="' + esc(p.id) + '">Reject</button></div>' +
            '</div>';
        }).join('');
        $('cwPendingBody').querySelectorAll('[data-cwapprove]').forEach(function (btn) {
          btn.onclick = function () {
            var id = this.getAttribute('data-cwapprove');
            api('/api/cowork/skills/pending/' + encodeURIComponent(id) + '/approve', { method: 'POST' })
              .then(function (r) { toast(r.skill ? 'Skill "' + r.skill.name + '" saved' : 'Skill approved'); renderSettings(); })
              .catch(function (e) { toast(e.message, true); });
          };
        });
        $('cwPendingBody').querySelectorAll('[data-cwreject]').forEach(function (b) {
          b.onclick = function () {
            api('/api/cowork/skills/pending/' + encodeURIComponent(this.getAttribute('data-cwreject')) + '/reject', { method: 'POST' })
              .then(function () { toast('Change rejected'); renderSettings(); })
              .catch(function (e) { toast(e.message, true); });
          };
        });
      }).catch(function () {});
      $('cwSetProfileSave').onclick = function () {
        var btn = this;
        btn.disabled = true; btn.textContent = 'Saving…';
        api('/api/cowork/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: $('cwSetName').value, about: $('cwSetAbout').value, preferences: $('cwSetPrefs').value }) })
          .then(function () { toast('Team context saved'); })
          .catch(function (e) { toast(e.message, true); })
          .finally(function () { btn.disabled = false; btn.textContent = 'Save'; });
      };
    } else if (S.setSection === 'developer') {
      b.innerHTML = '<h1>Developer</h1>' +
        '<div class="setcard">' +
        '<div class="setrow"><div class="grow"><div class="t">Show agent diagnostics</div>' +
        '<div class="d">Renders the raw agent protocol in the timeline: model protocol repairs, recovery ladders, malformed-reply streaks, internal activity (checkpoints, diff snapshots), full token telemetry, and internal events that are hidden by default. Normal users should leave this off.</div></div>' +
        '<label style="display:flex;align-items:center;gap:8px;flex:none"><input type="checkbox" id="gDevMode" ' + (S.settings.devMode ? 'checked' : '') + ' style="width:18px;height:18px"><span style="font-size:12.5px">' + (S.settings.devMode ? 'on' : 'off') + '</span></label></div>' +
        '</div>';
      $('gDevMode').onchange = function () {
        S.settings.devMode = $('gDevMode').checked;
        persist();
        renderSettings();
      };
    } else if (S.setSection === 'connections') {
      b.innerHTML = '<header class="connection-page-head"><h1>Connections</h1><p class="connection-intro">Connect apps, accounts, and custom APIs for your workspace. App access uses scoped sign-in; custom APIs use a saved key or token. Task-specific credential requests still appear in the conversation.</p></header>' +
        '<nav class="connection-manager-tabs" role="tablist" aria-label="Connection categories">' +
          '<button class="btn ghost" role="tab" data-connection-category="apps" aria-pressed="true">Apps &amp; accounts</button>' +
          '<button class="btn ghost" role="tab" data-connection-category="apis" aria-pressed="false">Custom APIs</button>' +
        '</nav>' +
        '<section id="workspaceAppsPanel"></section>' +
        '<section id="workspaceApiPanel" hidden>' +
          '<div class="connection-api-heading">' +
            '<div><h2>Saved custom APIs</h2><p class="connection-intro">Connect a service with its own API key or access token.</p></div>' +
            '<button class="btn dark" id="workspaceAddApi">Add connection</button>' +
          '</div>' +
          '<div class="setcard astryx-api-list" id="connectionsBody"><p class="astryx-loading-note" role="status">Loading saved APIs…</p></div>' +
          '<div id="workspaceConnectionForm"></div>' +
        '</section>';
      cwMountConnections($('workspaceAppsPanel'));
      b.querySelectorAll('[data-connection-category]').forEach(function (button) {
        button.onclick = function () {
          var apps = button.dataset.connectionCategory === 'apps';
          $('workspaceAppsPanel').hidden = !apps;
          $('workspaceApiPanel').hidden = apps;
          b.querySelectorAll('[data-connection-category]').forEach(function (tab) { tab.setAttribute('aria-pressed', String(tab === button)); });
        };
      });
      $('workspaceAddApi').onclick = function () { mountCustomConnection($('workspaceConnectionForm'), { onSaved: function () { renderConnections(); }, onCancel: function () { $('workspaceConnectionForm').innerHTML = ''; } }); };
      function renderConnections() {
        api('/api/connections').then(function (data) {
          var body = $('connectionsBody');
          if (!body || S.setSection !== 'connections') return;
          var rows = data.connections || [];
          body.innerHTML = rows.map(function (c) {
            var capabilities = (c.capabilities || []).join(', ') || 'No declared capabilities';
            var dotKind = c.lastValidationStatus === 'ok' ? 'success' : c.lastValidationStatus === 'failed' ? 'error' : 'neutral';
            var dotText = c.lastValidationStatus === 'ok' ? 'Validated' : c.lastValidationStatus === 'failed' ? 'Validation failed' : 'Not tested';
            var statusHtml = '<span class="astryx-status-inline ' + dotKind + '"><span class="astryx-status-dot" aria-hidden="true"></span><span>' + dotText + '</span></span>';
            return '<div class="setrow astryx-api-row">' +
              '<span class="astryx-item-icon" aria-hidden="true">' + icon('link') + '</span>' +
              '<div class="grow">' +
                '<div class="astryx-row-title"><span class="t">' + esc(c.label) + '</span>' + statusHtml + '</div>' +
                '<div class="d">' + esc(c.provider) + ' · ' + esc(capabilities) + '</div>' +
                '<div class="hint">' + esc(c.baseUrl) + (c.documentationUrl ? ' · Docs configured' : '') + ' · Credential ' + (c.hasCredential ? 'saved locally' : 'missing') + '</div>' +
              '</div>' +
              '<div class="astryx-row-actions">' +
                '<button class="btn ghost" data-editconn="' + esc(c.id) + '">Edit</button>' +
                '<button class="btn ghost" data-testconn="' + esc(c.id) + '">Test</button>' +
                '<button class="btn ghost astryx-danger-btn" data-delconn="' + esc(c.id) + '">Remove</button>' +
              '</div>' +
            '</div>';
          }).join('') || '<div class="astryx-empty-list"><div class="astryx-empty-icon" aria-hidden="true">' + icon('link') + '</div><strong>No custom APIs saved</strong><p>Add an API key or bearer token to connect private endpoints and internal tools.</p></div>';
          body.querySelectorAll('[data-editconn]').forEach(function(btn){btn.onclick=function(){mountCustomConnection($('workspaceConnectionForm'),{profile:rows.find(function(c){return c.id===btn.dataset.editconn;}),onSaved:function(){renderConnections();}});};});
          body.querySelectorAll('[data-testconn]').forEach(function (btn) {
            btn.onclick = function () {
              var id = btn.getAttribute('data-testconn'); btn.disabled = true; btn.textContent = 'Testing…';
              api('/api/connections/' + encodeURIComponent(id) + '/test', { method: 'POST' }).then(function () { toast('Connection validated'); renderConnections(); }).catch(function (e) { toast((e && e.message) || 'Connection failed', true); }).finally(function () { btn.disabled = false; btn.textContent = 'Test'; });
            };
          });
          body.querySelectorAll('[data-delconn]').forEach(function (btn) {
            btn.onclick = function () {
              var id = btn.getAttribute('data-delconn');
              if (!window.confirm('Remove this connection, its local credential, and its generated global skill?')) return;
              api('/api/connections/' + encodeURIComponent(id), { method: 'DELETE' }).then(function () { toast('Connection removed'); renderConnections(); }).catch(function (e) { toast((e && e.message) || 'Could not remove connection', true); });
            };
          });
        }).catch(function (e) { if ($('connectionsBody')) $('connectionsBody').innerHTML = '<div class="meta">Could not load connections: ' + esc((e && e.message) || 'unknown error') + '</div>'; });
      }
      renderConnections();
    } else if (S.setSection === 'providers') {
      var subMetaByAuth = {
        'chatgpt-subscription': {
          name: 'ChatGPT',
          eyebrow: 'CONNECT CHATGPT',
          apiBase: '/api/chatgpt',
          signInId: 'chatgptSignin',
          signOutId: 'chatgptSignout',
          signInLabel: 'Sign in with ChatGPT',
          signOutLabel: 'Sign out of ChatGPT',
          connectedHint: 'Connected to your ChatGPT plan',
          disconnectedHint: 'Opens the secure ChatGPT sign-in flow. It uses the models included with your ChatGPT plan instead of an API key.',
        },
        'claude-subscription': {
          name: 'Claude Code',
          eyebrow: 'CONNECT CLAUDE CODE',
          apiBase: '/api/claude-code',
          signInLabel: 'Sign in with Claude Code',
          signOutLabel: 'Sign out of Claude Code',
          connectedHint: 'Connected to your Claude Pro/Max subscription',
          disconnectedHint: 'Opens the Claude Pro/Max OAuth sign-in flow. No Anthropic API key needed.',
        },
        'github-copilot-subscription': {
          name: 'GitHub Copilot',
          eyebrow: 'CONNECT GITHUB COPILOT',
          apiBase: '/api/github-copilot',
          signInLabel: 'Sign in with GitHub Copilot',
          signOutLabel: 'Sign out of GitHub Copilot',
          connectedHint: 'Connected to your GitHub Copilot subscription',
          disconnectedHint: 'Opens the GitHub Copilot device sign-in flow. No API key needed.',
        },
        'antigravity-subscription': {
          name: 'Antigravity',
          eyebrow: 'CONNECT ANTIGRAVITY',
          apiBase: '/api/antigravity',
          signInLabel: 'Sign in with Antigravity',
          signOutLabel: 'Sign out of Antigravity',
          connectedHint: 'Connected via your Google Antigravity (agy CLI) session',
          disconnectedHint: 'Sign in with your Google Antigravity subscription using the official agy CLI.',
        },
      };
      b.innerHTML = '<h1>AI Providers &amp; Subscriptions</h1>' +
        '<p style="color:var(--muted);font-size:12.5px">Use PikRouter, your own subscriptions (ChatGPT, Claude Code, GitHub Copilot, Google Antigravity), local CLI harnesses, or API keys. Ready providers appear in the model picker.</p>' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">' +
          '<input id="providerFilter" type="search" placeholder="Search providers…" aria-label="Search providers" autocomplete="off" style="flex:1;min-width:180px;max-width:340px">' +
          '<span class="meta" id="providerSummary"></span>' +
        '</div>' +
        '<div class="setcard" id="provBody"><div class="meta">loading providers…</div></div>';
      Promise.all([loadModelCatalog(), api('/api/keys').catch(function () { return { stored: [] }; })]).then(function (res) {
        var stored = (res[1] && res[1].stored) || [];
        var body = $('provBody');
        if (!body || S.setSection !== 'providers') return;
        var cur = S.sel.model || '';
        var isSub = function (p) { return Boolean(p && subMetaByAuth[p.auth]); };
        var isCli = function (p) { return Boolean(p && p.auth === 'cli-harness'); };
        var pikList = S.models.filter(function (p) { return p && p.id === 'pikrouter'; });
        var subOrder = { chatgpt: 0, 'claude-code': 1, 'github-copilot': 2, antigravity: 3 };
        var subList = S.models.filter(isSub).sort(function (a, b) {
          return (subOrder[a.id] ?? 9) - (subOrder[b.id] ?? 9);
        });
        var cliList = S.models.filter(isCli).sort(function (a, b) {
          return Number(providerIsUsable(b)) - Number(providerIsUsable(a));
        });
        var keyList = S.models.filter(function (p) { return p && p.id !== 'pikrouter' && !isSub(p) && !isCli(p); }).sort(function (a, b) {
          return Number(providerIsUsable(b)) - Number(providerIsUsable(a));
        });
        var prov = pikList.concat(subList, cliList, keyList);
        var readyCount = prov.filter(providerIsUsable).length;
        if ($('providerSummary')) $('providerSummary').textContent = readyCount + ' ready · ' + (prov.length - readyCount) + ' need setup';
        var lastGroup = '';
        body.innerHTML = prov.map(function (p, i) {
          var groupLabel = p.id === 'pikrouter' ? 'Default Router' : isSub(p) ? 'Subscriptions' : isCli(p) ? 'CLI Harnesses' : 'API Key Providers';
          var groupHeader = groupLabel !== lastGroup
            ? '<div class="sect" style="padding:10px 14px 4px;margin:0;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)">' + esc(groupLabel) + '</div>'
            : '';
          lastGroup = groupLabel;
          var sub = subMetaByAuth[p.auth];
          var cli = isCli(p);
          var storedVar = (p.keyEnvVars || []).filter(function (v) { return stored.indexOf(v) >= 0; })[0];
          var usable = providerIsUsable(p);
          var defaultChip = p.id === 'pikrouter' ? '<span class="chip ok">default</span> ' : '';
          var keyChip = p.hasKey ? '<span class="chip ok">' + (p.id === 'pikrouter' ? 'signed in' : 'key ready') + '</span>' : '<span class="chip bad">' + (p.id === 'pikrouter' ? 'not signed in' : 'needs key') + '</span>';
          var storedChip = storedVar ? '<span class="chip">stored</span>' : '';
          var models = p.models || [];
          var liveChip = p.live && models.length > 0 ? '<span class="chip">live</span>' : '';
          var selInProv = cur.indexOf(p.id + '::') === 0 ? cur.split('::')[1] : '';
          var activeChip = selInProv ? '<span class="chip ok">active</span>' : '';
          var btnModel = titleCase(selInProv || p.defaultModel);
          if (sub) {
            keyChip = usable
              ? '<span class="chip ok">signed in' + (p.planType ? ' · ' + esc(p.planType) : '') + '</span>'
              : '<span class="chip bad">' + (p.available === false ? 'CLI not installed' : 'not signed in') + '</span>';
          } else if (cli) {
            keyChip = usable
              ? '<span class="chip ok">attached</span>'
              : '<span class="chip bad">' + (p.available === false ? 'not installed' : 'sign in required') + '</span>';
          }
          var setupLabel = (sub || cli || p.id === 'pikrouter') ? 'Sign in first' : 'Add key first';
          var modelTitle = usable ? 'Search ' + esc(p.label) + ' models' : setupLabel;
          var manageTitle = sub ? 'manage ' + sub.name + ' sign-in' : cli ? 'manage ' + p.label : p.id === 'pikrouter' ? 'sign in or create a PikRouter account' : (storedVar || p.hasKey ? 'manage' : 'add') + ' the API key';
          var subControls = '';
          if (sub) {
            if (usable) {
              subControls = '<button type="button" class="btn ghost"' + (sub.signOutId ? ' id="' + sub.signOutId + '"' : '') + ' data-sub-signout="' + esc(p.id) + '">' + esc(sub.signOutLabel) + '</button>' +
                '<div class="hint">' + esc(sub.connectedHint) + (p.planType ? ' (' + esc(p.planType) + ')' : '') + '. Your sign-in is stored on this device only; signing out removes it.</div>';
            } else if (p.cliInstallable && p.available === false) {
              subControls = '<button type="button" class="btn dark" data-cli-install="' + esc(p.id) + '">' + esc(p.cliInstallLabel || 'Download & Attach CLI') + '</button>' +
                '<div class="hint">' + esc(p.error || sub.disconnectedHint) + '</div>';
            } else {
              var unavailableNote = p.available === false && p.error ? p.error : sub.disconnectedHint;
              subControls = '<button type="button" class="btn dark"' + (sub.signInId ? ' id="' + sub.signInId + '"' : '') + ' data-sub-signin="' + esc(p.id) + '"' + (p.available === false ? ' disabled' : '') + '>' + esc(sub.signInLabel) + '</button>' +
                '<div class="hint">' + esc(unavailableNote) + '</div>';
            }
          }
          var cliControls = '';
          if (cli) {
            if (p.available === false) {
              cliControls = '<button type="button" class="btn dark" data-cli-install="' + esc(p.id) + '">' + esc(p.cliInstallLabel || 'Install CLI') + '</button>' +
                '<div class="hint">' + esc(p.error || 'Install the local CLI binary to attach this harness.') + '</div>';
            } else {
              cliControls = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
                '<button type="button" class="btn dark" data-cli-signin="' + esc(p.id) + '">Sign in / Auth CLI</button>' +
                '<button type="button" class="btn ghost" data-cli-refresh="' + esc(p.id) + '">Refresh models</button>' +
                '</div>' +
                (p.error ? '<div class="hint">' + esc(p.error) + '</div>' : '<div class="hint">Discovered dynamically from your local ' + esc(p.cliCommand || 'CLI') + ' binary.</div>');
            }
          }
          return groupHeader + '<div class="setrow" data-provider-row="' + esc((p.label + ' ' + p.id + ' ' + groupLabel).toLowerCase()) + '" style="align-items:flex-start"><div class="grow">' +
            '<div class="prov-head" data-provhead="' + i + '" role="button" tabindex="0" aria-expanded="false" title="Tap to ' + manageTitle + '">' +
              '<span class="prov-chev">&#9654;</span>' +
              '<div><div class="t">' + esc(p.label) + ' <span class="meta">(' + esc(p.id) + ')</span> ' + defaultChip + keyChip + storedChip + ' ' + liveChip + activeChip + '</div>' +
              '<div class="d">' + models.length + ' models' + (cli && p.error ? ' · ' + esc(p.error) : '') + (p.keyEnvVars && p.keyEnvVars.length && !p.hasKey ? ' · env: ' + esc(p.keyEnvVars.join(' | ')) : '') + '</div></div>' +
            '</div>' +
            '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px">' +
              '<div class="pm-wrap" data-pmwrap="' + i + '">' +
                '<button type="button" class="pm-btn" data-pmbtn="' + i + '" title="' + modelTitle + '"' + (usable ? '' : ' disabled') + '>' +
                  '<span class="pm-name">' + esc(usable ? btnModel : setupLabel) + '</span>' +
                  '<span class="caret">&#9660;</span>' +
                '</button>' +
                '<div class="model-menu pm-menu" hidden><input type="text" placeholder="Search models…"><div class="model-list"></div><div class="model-count"></div></div>' +
              '</div>' +
            '</div>' +
            '<div class="keysec">' +
              (p.id === 'pikrouter'
                ? '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%;margin-bottom:8px">' +
                    '<span class="chip ' + (usable ? 'ok' : 'bad') + '">' + (usable ? 'Pikpam connected' : 'Pikpam not connected') + '</span>' +
                    '<button type="button" class="btn ghost" id="pikManageAccount">Manage account in General</button>' +
                    (usable ? '<button type="button" class="btn ghost" id="pikDisconnectBtn">Disconnect PikRouter AI</button>' : '') +
                  '</div>' +
                  '<div class="hint">Connect, switch accounts, top up, and sign out in Settings → General → Account. This page selects the default PikRouter model.</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%;margin-top:8px">' +
                    '<input type="password" id="keyin-' + i + '" placeholder="or paste pikrouter API key" style="margin:0;max-width:260px">' +
                    '<button class="btn ghost" data-savekey="' + i + '">Save key</button>' +
                    '<button class="btn ghost" data-eye="' + i + '" title="show or hide the key">Show</button>' +
                    (storedVar ? '<button class="btn ghost" data-delkey="' + esc(storedVar) + '">Remove stored key</button>' : '') +
                  '</div>'
                : sub
                ? subControls
                : cli
                ? cliControls
                : '<input type="password" id="keyin-' + i + '" placeholder="paste ' + esc(p.id) + ' API key"' + (p.keyEnvVars && p.keyEnvVars.length ? ' title="stored locally as env var ' + esc(p.keyEnvVars.join(' or ')) + '"' : '') + ' style="margin:0;max-width:280px">' +
                  '<button class="btn dark" data-savekey="' + i + '">Save key</button>' +
                  '<button class="btn ghost" data-eye="' + i + '" title="show or hide the key">Show</button>' +
                  (storedVar ? '<button class="btn ghost" data-delkey="' + esc(storedVar) + '">Remove stored key</button>' : '') +
                  (p.custom ? '<button class="btn ghost" data-testprofile="' + esc(p.id) + '" data-profilemodel="' + esc(p.defaultModel) + '">Test connection</button><button class="btn ghost" data-deleteprofile="' + esc(p.id) + '">Remove provider</button>' : '') +
                  (p.keyEnvVars && p.keyEnvVars.length ? '<div class="hint">stored locally as env var ' + esc(p.keyEnvVars.join(' or ')) + '</div>' : '')) +
            '</div>' +
            '</div></div>';
        }).join('') || '<div class="meta">no providers available</div>';
        var pikManageAccount = $('pikManageAccount');
        if (pikManageAccount) pikManageAccount.onclick = function () { openSettings('general'); };
        var pikDisconnect = $('pikDisconnectBtn');
        if (pikDisconnect) pikDisconnect.onclick = function () {
          if (!window.confirm('Disconnect PikRouter AI? Tasks that use it will stop until you reconnect in Settings › General.')) return;
          pikDisconnect.disabled = true;
          api('/api/pikrouter/auth', { method: 'DELETE' }).then(function () {
            toast('PikRouter AI disconnected');
            return loadModelCatalog(true);
          }).then(function () {
            renderSettings();
          }).catch(function (e) {
            pikDisconnect.disabled = false;
            toast(((e && e.message) || 'Could not disconnect PikRouter AI'), true);
          });
        };
        body.querySelectorAll('[data-sub-signin]').forEach(function (btn) {
          btn.onclick = function () {
            var pid = btn.getAttribute('data-sub-signin');
            var p = prov.filter(function (entry) { return entry.id === pid; })[0];
            var sub = p && subMetaByAuth[p.auth];
            if (!sub) return;
            btn.disabled = true;
            btn.textContent = 'Opening sign-in…';
            api(sub.apiBase + '/login', { method: 'POST' }).then(function (r) {
              if (r && r.alreadySignedIn) {
                loadModelCatalog(true).then(function () { renderSettings(); });
                return;
              }
              btn.textContent = 'Waiting for sign-in…';
              showSubscriptionSignIn(btn.parentElement, r, {
                providerLabel: sub.name,
                eyebrow: sub.eyebrow,
                statusEndpoint: sub.apiBase + '/auth',
                codeEndpoint: sub.apiBase + '/code',
                onConnected: function () {
                  toast(sub.name + ' connected');
                  loadModelCatalog(true).then(function () { renderSettings(); });
                },
                onEnded: function () { btn.disabled = false; btn.textContent = sub.signInLabel; },
                onRetry: function () { btn.click(); },
              });
            }).catch(function (e) {
              btn.disabled = false;
              btn.textContent = sub.signInLabel;
              toast(sub.name + ' sign-in failed: ' + ((e && e.message) || e), true);
            });
          };
        });
        body.querySelectorAll('[data-sub-signout]').forEach(function (btn) {
          btn.onclick = function () {
            var pid = btn.getAttribute('data-sub-signout');
            var p = prov.filter(function (entry) { return entry.id === pid; })[0];
            var sub = p && subMetaByAuth[p.auth];
            if (!sub) return;
            if (!window.confirm('Sign out of ' + sub.name + '? Tasks that use your subscription will stop until you sign in again.')) return;
            btn.disabled = true;
            btn.textContent = 'Signing out…';
            api(sub.apiBase + '/auth', { method: 'DELETE' }).then(function () {
              toast('Signed out of ' + sub.name);
              return loadModelCatalog(true);
            }).then(function () {
              renderSettings();
            }).catch(function (e) {
              btn.disabled = false;
              btn.textContent = sub.signOutLabel;
              toast(sub.name + ' sign-out failed: ' + ((e && e.message) || e), true);
            });
          };
        });
        body.querySelectorAll('[data-cli-install]').forEach(function (btn) {
          btn.onclick = function () {
            var pid = btn.getAttribute('data-cli-install');
            var origLabel = btn.textContent;
            btn.disabled = true;
            btn.textContent = 'Installing…';
            api('/api/providers/' + encodeURIComponent(pid) + '/install-cli', { method: 'POST' })
              .then(function (r) {
                toast((r && r.output) || 'CLI installed');
                return loadModelCatalog(true);
              })
              .then(function () { renderSettings(); })
              .catch(function (e) {
                btn.disabled = false;
                btn.textContent = origLabel;
                toast((e && e.message) || 'Install failed', true);
              });
          };
        });
        body.querySelectorAll('[data-cli-refresh]').forEach(function (btn) {
          btn.onclick = function () {
            var pid = btn.getAttribute('data-cli-refresh');
            btn.disabled = true;
            btn.textContent = 'Refreshing…';
            api('/api/providers/' + encodeURIComponent(pid) + '/refresh-models', { method: 'POST' })
              .then(function (r) {
                if (r && r.live) toast('Discovered ' + ((r.models && r.models.length) || 0) + ' live models');
                else toast((r && r.error) || 'Sign in required', true);
                return loadModelCatalog(false);
              })
              .then(function () { renderSettings(); })
              .catch(function (e) {
                btn.disabled = false;
                btn.textContent = 'Refresh models';
                toast((e && e.message) || 'Refresh failed', true);
              });
          };
        });
        body.querySelectorAll('[data-cli-signin]').forEach(function (btn) {
          btn.onclick = function () {
            var pid = btn.getAttribute('data-cli-signin');
            var p = prov.filter(function (entry) { return entry.id === pid; })[0];
            btn.disabled = true;
            btn.textContent = 'Opening sign-in…';
            api('/api/providers/' + encodeURIComponent(pid) + '/oauth/start', { method: 'POST' }).then(function (r) {
              if (r && r.alreadySignedIn) {
                loadModelCatalog(true).then(function () { renderSettings(); });
                return;
              }
              btn.textContent = 'Waiting for sign-in…';
              showSubscriptionSignIn(btn.parentElement, r, {
                providerLabel: (p && p.label) || pid,
                eyebrow: 'CLI AUTH',
                statusEndpoint: '/api/providers/' + encodeURIComponent(pid) + '/cli-status',
                codeEndpoint: '/api/providers/' + encodeURIComponent(pid) + '/oauth/code',
                onConnected: function () {
                  toast(((p && p.label) || pid) + ' connected');
                  loadModelCatalog(true).then(function () { renderSettings(); });
                },
                onEnded: function () { btn.disabled = false; btn.textContent = 'Sign in / Auth CLI'; },
                onRetry: function () { btn.click(); },
              });
            }).catch(function (e) {
              btn.disabled = false;
              btn.textContent = 'Sign in / Auth CLI';
              toast('CLI sign-in failed: ' + ((e && e.message) || e), true);
            });
          };
        });
        body.querySelectorAll('[data-testprofile]').forEach(function (btn) {
          btn.onclick = function () {
            var id = btn.getAttribute('data-testprofile');
            var model = btn.getAttribute('data-profilemodel');
            btn.disabled = true;
            btn.textContent = 'Testing…';
            api('/api/provider-profiles/' + encodeURIComponent(id) + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: model }) })
              .then(function () { toast('Connection successful'); })
              .catch(function (e) { toast((e && e.message) || 'Connection failed', true); })
              .finally(function () { btn.disabled = false; btn.textContent = 'Test connection'; });
          };
        });
        body.querySelectorAll('[data-deleteprofile]').forEach(function (btn) {
          btn.onclick = function () {
            var id = btn.getAttribute('data-deleteprofile');
            if (!window.confirm('Remove this provider profile? Its locally stored key is not deleted.')) return;
            api('/api/provider-profiles/' + encodeURIComponent(id), { method: 'DELETE' })
              .then(function () { toast('Provider removed'); refreshModels(); })
              .catch(function (e) { toast((e && e.message) || 'Could not remove provider', true); });
          };
        });
        var providerFilter = $('providerFilter');
        if (providerFilter) providerFilter.oninput = function () {
          var q = providerFilter.value.toLowerCase().trim();
          body.querySelectorAll('[data-provider-row]').forEach(function (row) {
            row.hidden = Boolean(q && row.getAttribute('data-provider-row').indexOf(q) < 0);
          });
        };
        function closeAllPm(except) {
          body.querySelectorAll('.pm-wrap.open').forEach(function (w) {
            if (w === except) return;
            w.classList.remove('open');
            var m = w.querySelector('.model-menu');
            if (m) m.hidden = true;
          });
        }
        function pmRender(wrap) {
          var p = prov[Number(wrap.getAttribute('data-pmwrap'))];
          if (!p) return;
          var q = (wrap.querySelector('.model-menu input').value || '').toLowerCase().trim();
          var list = wrap.querySelector('.model-list');
          var curVal = S.sel.model || '';
          var group = catalogModelGroups(p.id, q)[0];
          var matched = group ? group.models : [];
          var count = wrap.querySelector('.model-count');
          if (count) count.textContent = matched.length + (matched.length === 1 ? ' model' : ' models') + (q ? (matched.length === 1 ? ' matches' : ' match') : '');
          list.innerHTML = matched.map(function (m) {
            var val = p.id + '::' + m.id;
            return '<button type="button" class="model-item' + (val === curVal ? ' cur' : '') + '" data-val="' + esc(val) + '" role="option" aria-selected="' + (val === curVal ? 'true' : 'false') + '">' +
              '<div class="mi-top"><span class="mi-prov">' + (m.free ? 'free · no credits needed' : '') + '</span>' +
              '<span class="mi-meta">' + esc(modelMetaText(m)) + '</span>' +
              (val === curVal ? '<span class="mi-cur" title="current default">&#10003;</span>' : '') + '</div>' +
              '<div class="mi-name">' + modelBrandHtml(val,m) + markMatch(modelDisplayName(m), q) + (m.vision ? ' <i class="vmark" title="supports images">&#9672;</i>' : '') + '</div>' +
              '</button>';
          }).join('') || '<div class="model-empty">No models match &ldquo;' + esc(q) + '&rdquo;<br><span style="font-size:11px">Try a model name</span></div>';
          var hl = list.querySelector('.model-item');
          if (hl) hl.classList.add('hl');
        }
        function pickProvModel(val) {
          S.sel.model = val;
          persist();
          if (typeof rememberModelSelection === 'function') rememberModelSelection(val);
          toast('Default model: ' + modelLabelText(val));
          closeAllPm();
          renderSettings();
        }
        body.querySelectorAll('[data-pmbtn]').forEach(function (btn) {
          btn.onclick = function (e) {
            e.stopPropagation();
            var wrap = btn.closest('.pm-wrap');
            var menu = wrap.querySelector('.model-menu');
            var opening = menu.hidden;
            closeAllPm(wrap);
            if (!opening) return;
            wrap.classList.add('open');
            menu.hidden = false;
            var inp = menu.querySelector('input');
            inp.value = '';
            pmRender(wrap);
            setTimeout(function () { inp.focus(); }, 0);
          };
        });
        body.querySelectorAll('[data-pmwrap]').forEach(function (wrap) {
          var inp = wrap.querySelector('.model-menu input');
          inp.oninput = function () { pmRender(wrap); };
          inp.onkeydown = function (e) {
            var items = wrap.querySelectorAll('.model-item');
            if (e.key === 'Enter') {
              var hl = wrap.querySelector('.model-item.hl') || items[0];
              if (hl) pickProvModel(hl.getAttribute('data-val'));
              e.preventDefault();
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              // A filtered-empty list has no rows to highlight — navigating
              // must not crash on items[-1].
              if (!items.length) { e.preventDefault(); return; }
              var dir = e.key === 'ArrowDown' ? 1 : -1;
              var at = -1;
              for (var k = 0; k < items.length; k++) if (items[k].classList.contains('hl')) { at = k; break; }
              var next = at < 0 ? (dir > 0 ? 0 : items.length - 1) : (at + dir + items.length) % items.length;
              if (at >= 0) items[at].classList.remove('hl');
              items[next].classList.add('hl');
              if (items[next].scrollIntoView) items[next].scrollIntoView({ block: 'nearest' });
              e.preventDefault();
            } else if (e.key === 'Escape') {
              closeAllPm();
            }
            e.stopPropagation();
          };
          wrap.querySelector('.model-list').onmousedown = function (e) {
            var item = e.target.closest ? e.target.closest('.model-item') : null;
            if (item) { e.preventDefault(); pickProvModel(item.getAttribute('data-val')); }
          };
        });
        body.querySelectorAll('[data-provhead]').forEach(function (head) {
          head.onclick = function () {
            var idx = Number(head.getAttribute('data-provhead'));
            var row = head.closest('.setrow');
            var wasOpen = row.classList.contains('prov-open');
            body.querySelectorAll('.setrow').forEach(function (r) {
              r.classList.remove('prov-open');
              var ph = r.querySelector('[data-provhead]');
              if (ph) ph.setAttribute('aria-expanded', 'false');
              var ks = r.querySelector('.keysec');
              if (ks) ks.classList.remove('show');
            });
            if (!wasOpen) {
              row.classList.add('prov-open');
              head.setAttribute('aria-expanded', 'true');
              S.provOpen = idx;
              var ks = row.querySelector('.keysec');
              if (ks) ks.classList.add('show');
              var pin = ks ? ks.querySelector('input[type=password]') : null;
              if (pin) setTimeout(function () { pin.focus(); }, 0);
            } else S.provOpen = null;
          };
          head.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); head.click(); } };
        });
        if (typeof S.provOpen === 'number') {
          var orow = body.querySelectorAll('.setrow')[S.provOpen];
          if (orow && orow.querySelector('[data-provhead]')) {
            orow.classList.add('prov-open');
            orow.querySelector('[data-provhead]').setAttribute('aria-expanded', 'true');
            var oks = orow.querySelector('.keysec');
            if (oks) oks.classList.add('show');
          } else S.provOpen = null;
        }
        if (!S.provDocBound) {
          S.provDocBound = true;
          document.addEventListener('click', function (e) {
            var b2 = document.getElementById('provBody');
            if (!b2 || !b2.isConnected) return;
            if (e.target.closest && e.target.closest('.pm-wrap')) return;
            b2.querySelectorAll('.pm-wrap.open').forEach(function (w) {
              w.classList.remove('open');
              var m = w.querySelector('.model-menu');
              if (m) m.hidden = true;
            });
          });
        }
        body.querySelectorAll('[data-savekey]').forEach(function (btn) {
          btn.onclick = function () {
            var i = Number(btn.getAttribute('data-savekey'));
            var p = prov[i];
            var input = $('keyin-' + i);
            var key = input ? input.value.trim() : '';
            if (!p || !key) { toast('Paste an API key first', true); return; }
            var envVar = (p.keyEnvVars || [])[0];
            S.provOpen = i;
            api('/api/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ envVar: envVar, key: key }) })
              .then(function () { toast('Key saved for ' + p.id); refreshModels(); })
              .catch(function (e) { toast(e.message, true); });
          };
        });
        body.querySelectorAll('[data-eye]').forEach(function (btn) {
          btn.onclick = function () {
            var i = Number(btn.getAttribute('data-eye'));
            var inp = $('keyin-' + i);
            if (!inp) return;
            var show = inp.type === 'password';
            inp.type = show ? 'text' : 'password';
            btn.textContent = show ? 'Hide' : 'Show';
          };
        });
        body.querySelectorAll('[data-delkey]').forEach(function (btn) {
          btn.onclick = function () {
            var v = btn.getAttribute('data-delkey');
            var head = btn.closest('.setrow') ? btn.closest('.setrow').querySelector('[data-provhead]') : null;
            if (head) S.provOpen = Number(head.getAttribute('data-provhead'));
            api('/api/keys/' + v, { method: 'DELETE' })
              .then(function () { toast('Removed ' + v); refreshModels(); })
              .catch(function (e) { toast(e.message, true); });
          };
        });
      }).catch(function () {
        var body = $('provBody');
        if (body) body.innerHTML = '<div class="meta">failed to load providers</div>';
      });
    } else if (S.setSection === 'permissions') {
      b.innerHTML = '<h1>Permissions</h1>' +
        '<p class="connection-intro">Control how coding runs and teammates act on your machine.</p>' +
        '<div class="setcard">' +
        '<div class="setrow"><div class="grow"><div class="t">Auto-learn reusable skills</div><div class="d">Save repeatable multi-step patterns as skills after successful tasks.</div></div><button class="toggle ' + (S.settings.autoLearn ? 'on' : '') + '" id="pLearn"></button></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Cowork learning mode</div><div class="d">Reflect on each task, on a timer, or keep learning paused.</div></div><select id="pCwLearn"><option value="reactive">On each task</option><option value="proactive">Scheduled review</option><option value="off">Off</option></select></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Plan review</div><div class="d">Wait for your approval in Plan mode before building changes.</div></div><button class="toggle ' + (S.settings.review ? 'on' : '') + '" id="pReview"></button></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Full coding access</div><div class="d">Run edits without per-file prompts (Gitu credentials and task state stay protected).</div></div><button class="toggle ' + (S.settings.autoApprove ? 'on' : '') + '" id="pAuto" aria-label="Full coding access"></button></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Built-in safeguards</div><div class="d">Loop prevention and evidence checks stay active automatically.</div></div><span class="chip ok">Always on</span></div>' +
        '<div class="setrow"><div class="grow"><div class="t">Chief of Staff authority <span class="chip" id="pChiefSummary" style="margin-left:6px">Balanced</span></div><div class="d">Choose preset (Conservative / Balanced / Autonomous), saved rules, and decision log.</div></div><button type="button" class="btn ghost" id="pChiefConfig">Configure…</button></div>' +
        '</div>' +
        '<div class="set-links-foot"><button type="button" class="btn ghost" id="permOpenFiles">Files &amp; upload limits</button><button type="button" class="btn ghost" id="permOpenDev">Agent diagnostics</button></div>';
      $('permOpenFiles').onclick = function () { openSettings('files'); };
      $('permOpenDev').onclick = function () { openSettings('developer'); };
      $('pChiefConfig').onclick = function () {
        if (typeof window.cwChiefModal === 'function') {
          closeSettings();
          window.cwChiefModal();
        } else {
          toast('Chief of Staff settings modal is unavailable.', true);
        }
      };
      api('/api/chief/settings').then(function (data) {
        var chip = $('pChiefSummary');
        if (!chip || !data || !data.settings) return;
        var st = data.settings;
        var label = st.preset === 'conservative' ? 'Conservative' : st.preset === 'autonomous' ? 'Autonomous' : 'Balanced';
        var ruleCount = (st.standingAnswers ? st.standingAnswers.length : 0) + (st.standingCommands ? st.standingCommands.length : 0);
        chip.textContent = label + (ruleCount > 0 ? ' · ' + ruleCount + ' rule' + (ruleCount === 1 ? '' : 's') : '');
      }).catch(function () {});
      $('pLearn').onclick = function () { S.settings.autoLearn = !S.settings.autoLearn; persist(); renderSettings(); };
      $('pReview').onclick = function () { S.settings.review = !S.settings.review; persist(); renderSettings(); };
      $('pAuto').onclick = function () { var button = this, next = !S.settings.autoApprove; button.disabled = true; api('/api/coding-permissions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ access: next ? 'full' : 'ask' }) }).then(function (saved) { S.settings.autoApprove = saved.access === 'full'; persist(); if (typeof updateCodingAccessControl === 'function') updateCodingAccessControl(); renderSettings(); }).catch(function (error) { toast(error.message, true); button.disabled = false; }); };
      var cwLearn = $('pCwLearn');
      if (cwLearn) {
        if (['reactive', 'proactive', 'off'].indexOf(S.settings.cwLearn) < 0) S.settings.cwLearn = 'reactive';
        cwLearn.value = S.settings.cwLearn;
        // The server is authoritative (the loop also runs when this UI is closed).
        api('/api/cowork/learning').then(function (r) {
          if (!r || ['reactive', 'proactive', 'off'].indexOf(r.mode) < 0) return;
          S.settings.cwLearn = r.mode; persist();
          if ($('pCwLearn')) $('pCwLearn').value = r.mode;
        }).catch(function () {});
        cwLearn.onchange = function () {
          var mode = this.value;
          var label = mode === 'proactive' ? 'Scheduled review' : mode === 'off' ? 'Off' : 'On each task';
          S.settings.cwLearn = mode;
          persist();
          api('/api/cowork/learning', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: mode }) })
            .then(function (r) {
              S.settings.cwLearn = (r && r.mode) || mode;
              persist();
              toast('Cowork learning: ' + label);
              renderSettings();
            })
            .catch(function (e) { toast(e.message, true); });
        };
      }
    } else if (S.setSection === 'usage') {
      b.innerHTML = '<h1>Usage</h1>' +
        '<p class="connection-intro">Credit balance and token usage for this workspace.</p>' +
        '<div class="setcard" id="usageCard"><div class="setrow"><div class="grow"><div class="d">Loading usage…</div></div></div></div>';
      var fmtCount = function (value) { return Number(value || 0).toLocaleString(); };
      var fmtCredits = function (value) {
        if (typeof value !== 'number' || !isFinite(value)) return '—';
        if (value === 0) return '0';
        if (value < 0.01) return value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
        if (value % 1 === 0) return value.toFixed(0);
        return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
      };
      api('/api/usage').then(function (data) {
        var card = $('usageCard'); if (!card) return;
        var credits = data && data.credits;
        var tokens = (data && data.tokens) || {};
        var balance = credits ? (credits.available !== undefined ? credits.available : credits.balance) : undefined;
        card.innerHTML =
          '<div class="setrow"><div class="grow"><div class="t">Pikpam credits</div><div class="d">' +
            (credits
              ? esc(fmtCredits(balance) + ' credits available' + (credits.creditRate ? ' · ' + credits.creditRate : '') + (credits.lifetimeSpentCredits !== undefined ? ' · ' + fmtCredits(credits.lifetimeSpentCredits) + ' spent lifetime' : ''))
              : 'Sign in to Pikpam to load your credit balance.') +
          '</div></div><button type="button" class="btn ghost" id="usageTopup">Top up</button></div>' +
          '<div class="setrow"><div class="grow"><div class="t">Input tokens</div><div class="d">' + esc(fmtCount(tokens.inputTokens)) + ' prompt tokens</div></div></div>' +
          '<div class="setrow"><div class="grow"><div class="t">Output tokens</div><div class="d">' + esc(fmtCount(tokens.outputTokens)) + ' reply tokens</div></div></div>' +
          '<div class="setrow"><div class="grow"><div class="t">Cached tokens</div><div class="d">' + esc(fmtCount(tokens.cachedTokens)) + ' input tokens served from cache</div></div></div>' +
          '<div class="setrow"><div class="grow"><div class="t">Coverage</div><div class="d">' + esc(fmtCount(tokens.sessions)) + ' runs · ' + esc(fmtCount(tokens.coworkTurns)) + ' Cowork turns on this device</div></div></div>';
        var topup = $('usageTopup');
        if (topup) topup.onclick = function () { if (typeof openPikRouterTopup === 'function') openPikRouterTopup(); };
      }).catch(function (e) {
        var card = $('usageCard');
        if (card) card.innerHTML = '<div class="setrow"><div class="grow"><div class="d">' + esc(e.message || 'Could not load usage.') + '</div></div></div>';
      });
    } else if (S.setSection === 'workspace') {
      Promise.all([api('/api/files'), api('/api/home')]).then(function (res) {
        var files = res[0].files || [];
        var home = res[1];
        var sel = S.settings.scope || [];
        b.innerHTML = '<h1>Workspace &amp; project</h1>' +
          '<p class="connection-intro">Choose your active project folder, default directories, and file scope rules.</p>' +
          '<div class="setcard">' +
            '<div class="setrow"><div class="grow"><div class="t">Active project</div><div class="d">Each project keeps its own chats, skills, MCP servers, and schedules.</div></div></div>' +
            '<div class="setlist"><input type="text" id="wsActiveProj" value="' + esc(effectiveProjectPath()) + '" placeholder="C:\\path\\to\\project">' +
            '<div class="row"><button class="btn dark" id="wsActiveProjSave">Save project</button><button class="btn ghost" id="wsActiveProjBrowse">Browse…</button></div></div>' +
            '<div class="setrow"><div class="grow"><div class="t">Projects folder</div><div class="d">Default parent for new folders · <span style="font-family:var(--mono)">' + esc(home.root) + '</span></div></div></div>' +
            '<div class="setlist"><input type="text" id="wsProjects" value="' + esc(home.projectsPath) + '" placeholder="' + esc(home.projects) + '">' +
            '<div class="row"><button class="btn dark" id="wsProjectsSave">Save folder</button><button class="btn ghost" id="wsProjectsReset">Reset default</button></div></div>' +
          '</div>' +
          '<h2>Scope &amp; constraints</h2>' +
          '<div class="setcard"><div class="setlist">' +
          '<details class="set-disclosure"' + (sel.length ? ' open' : '') + '><summary>Limit agent to specific files (' + (sel.length ? sel.length + ' selected' : 'whole project allowed') + ')</summary>' +
          '<div class="set-file-scroll">' +
          (files.map(function (f) {
            return '<div class="row"><label style="display:flex;gap:8px;align-items:center;font-family:var(--mono);font-size:11.5px"><input type="checkbox" data-f="' + esc(f) + '"' + (sel.indexOf(f) >= 0 ? ' checked' : '') + ' style="width:auto;margin:0">' + esc(f) + '</label></div>';
          }).join('') || '<div class="meta">No project files listed.</div>') +
          '</div></details>' +
          '<label class="set-field-label" for="wsCons">Workspace rules</label>' +
          '<textarea id="wsCons" rows="3" placeholder="Optional rules, one per line (e.g. Do not modify billing)">' + esc(S.settings.constraints || '') + '</textarea>' +
          '<div class="row"><button class="btn dark" id="wsSave">Save rules</button><button class="btn ghost" id="wsClear">Allow all files</button><span style="flex:1"></span><button class="btn ghost" id="wsOpenFiles">Files &amp; storage…</button></div></div></div>';
        $('wsActiveProjBrowse').onclick = openFolderBrowser;
        $('wsActiveProjSave').onclick = function () {
          S.settings.projectPath = $('wsActiveProj').value.trim();
          persist();
          updateProjChip();
          renderSidebar();
          toast('Active project updated');
        };
        $('wsOpenFiles').onclick = function () { openSettings('files'); };
        $('wsSave').onclick = function () {
          var chosen = [];
          b.querySelectorAll('input[data-f]').forEach(function (cb) { if (cb.checked) chosen.push(cb.getAttribute('data-f')); });
          S.settings.scope = chosen;
          S.settings.constraints = $('wsCons').value;
          persist();
          toast('Workspace saved — ' + (chosen.length ? chosen.length + ' file(s) in scope' : 'all files allowed'));
        };
        $('wsClear').onclick = function () { S.settings.scope = []; persist(); renderSettings(); };
        $('wsProjectsSave').onclick = function () {
          api('/api/home/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectsPath: $('wsProjects').value.trim() }) })
            .then(function (d) { toast('Projects folder: ' + d.projectsPath); renderSettings(); })
            .catch(function (e) { toast(e.message, true); });
        };
        $('wsProjectsReset').onclick = function () {
          api('/api/home/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectsPath: '' }) })
            .then(function () { toast('Projects folder reset to default'); renderSettings(); })
            .catch(function (e) { toast(e.message, true); });
        };
      });
    } else if (S.setSection === 'project') {
      b.innerHTML = '<h1>Project</h1>' +
        '<div class="setcard"><div class="setrow"><div class="grow"><div class="t">Active project path</div><div class="d">Each project has its own chats, skills, MCP servers and cron jobs.</div></div></div>' +
        '<div class="setlist"><input type="text" id="prPath" value="' + esc(effectiveProjectPath()) + '" placeholder="C:\\path\\to\\project">' +
        '<div class="row"><button class="btn dark" id="prSave">Save project</button><button class="btn ghost" id="prBrowse">Browse folders…</button></div></div></div>';
      $('prBrowse').onclick = openFolderBrowser;
      $('prSave').onclick = function () {
        S.settings.projectPath = $('prPath').value.trim();
        persist();
        updateProjChip();
        renderSidebar();
      };
    } else if (S.setSection === 'agents') {
      Promise.all([api('/api/agents'), loadModelCatalog()]).then(function (res) {
        var agents = res[0].agents || [];
        if (S.setSection !== 'agents') return;
        function modelOptions(sel) {
          return '<option value="">(default model)</option>' + catalogSelectOptions(undefined, sel);
        }
        b.innerHTML = '<h1>Specialist agents</h1>' +
          '<p style="color:var(--muted);font-size:12.5px">Named worker agents that the main agent can run in parallel with the delegate tool on big projects. The main agent uses the <b>Agent ID / Name</b> to delegate tasks. Each agent can use a different provider, model, and reasoning effort.</p>' +
          '<div style="margin:12px 0"><button class="btn dark" id="agNew">+ New agent</button></div>' +
          '<div class="setcard" id="agForm" hidden><div class="setlist">' +
          '<div><label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px">Agent Name / Identifier (used by delegate):</label>' +
          '<input id="agName" placeholder="e.g. explore, frontend, tester, researcher"></div>' +
          '<div class="row"><div style="flex:1"><label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px">Model & Provider:</label>' +
          '<select id="agModel" style="width:100%">' + modelOptions('') + '</select></div>' +
          '<div><label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px">Effort:</label>' +
          '<select id="agEffort"><option value="">effort: default</option><option value="low">low</option><option value="medium">medium</option><option value="high">high</option><option value="max">max</option></select></div></div>' +
          '<div><label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px">Role & Specialty Instructions:</label>' +
          '<textarea id="agRole" rows="3" placeholder="e.g. You are a repository exploration specialist: trace code paths, identify symbols, discover references…"></textarea></div>' +
          '<div class="row"><button class="btn dark" id="agSave">Save agent</button><button class="btn ghost" id="agCancel">Cancel</button><span class="meta" id="agMeta"></span></div></div></div>' +
          '<div class="setcard">' +
          (agents.length ? agents.map(function (a) {
            return '<div class="skcard"><div class="skhead"><b style="font-size:14px">' + esc(a.name) + '</b>' +
              '<span class="chip" style="background:var(--selected);color:var(--text);font-weight:600;font-size:11px">SPECIALIST</span>' +
              '<span style="flex:1"></span>' +
              '<button class="ubtn" data-agedit="' + esc(a.id) + '" title="edit">' + icon('pencil') + '</button>' +
              '<button class="ubtn" data-agdel="' + esc(a.id) + '" title="delete">' + icon('x') + '</button></div>' +
              '<div style="display:flex;gap:12px;align-items:center;margin:6px 0 4px;font-size:12px;flex-wrap:wrap">' +
              '<span><b>Agent ID:</b> <code style="font-family:var(--mono);background:var(--card2);border:1px solid var(--border);padding:2px 6px;border-radius:4px;color:var(--text);font-weight:600">' + esc(a.name) + '</code></span>' +
              '<span><b>Model:</b> <code style="font-family:var(--mono);background:var(--card2);border:1px solid var(--border);padding:2px 6px;border-radius:4px;color:var(--muted)">' + esc(a.provider ? a.provider + '/' : '') + esc(a.model || 'default') + '</code></span>' +
              (a.effort ? '<span class="chip">' + esc(a.effort) + '</span>' : '') +
              '</div>' +
              '<div class="skdesc" style="margin-top:4px">' + esc(a.role) + '</div></div>';
          }).join('') : '<div class="setlist"><div class="meta">no agents yet — create one and the main agent will start delegating independent sub-tasks to it.</div></div>') +
          '</div>';
        var form = $('agForm');
        $('agNew').onclick = function () {
          form.hidden = false;
          $('agName').value = ''; $('agRole').value = ''; $('agModel').value = ''; $('agEffort').value = ''; $('agMeta').textContent = '';
        };
        $('agCancel').onclick = function () { form.hidden = true; };
        $('agSave').onclick = function () {
          var mv = ($('agModel').value || '').split('::');
          var payload = {
            id: S.agEditing || undefined,
            name: $('agName').value,
            role: $('agRole').value,
            provider: mv[0] || undefined,
            model: mv[1] || undefined,
            effort: $('agEffort').value || undefined
          };
          api('/api/agents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
            .then(function () { S.agEditing = null; toast('Agent saved'); renderSettings(); })
            .catch(function (e) { toast(e.message, true); });
        };
        b.querySelectorAll('[data-agedit]').forEach(function (el) {
          el.onclick = function () {
            var a = agents.filter(function (x) { return x.id === el.getAttribute('data-agedit'); })[0];
            if (!a) return;
            form.hidden = false;
            S.agEditing = a.id;
            $('agName').value = a.name;
            $('agRole').value = a.role;
            $('agEffort').value = a.effort || '';
            $('agModel').value = a.provider && a.model ? a.provider + '::' + a.model : (a.model || '');
            $('agMeta').textContent = 'editing ' + a.name;
          };
        });
        b.querySelectorAll('[data-agdel]').forEach(function (el) {
          el.onclick = function () {
            var id = el.getAttribute('data-agdel');
            var a = agents.filter(function (x) { return x.id === id; })[0];
            if (!confirm('Delete agent "' + (a ? a.name : id) + '"?')) return;
            api('/api/agents/' + id, { method: 'DELETE' }).then(function () { toast('Agent deleted'); renderSettings(); }).catch(function (e) { toast(e.message, true); });
          };
        });
      });
    } else if (S.setSection === 'skills') {
      api('/api/skills').then(function (d) {
        var all = d.skills || [];
        var q = (S.skillQuery || '').toLowerCase();
        var skills = all.filter(function (sk) { return !q || sk.name.indexOf(q) >= 0 || (sk.description || '').toLowerCase().indexOf(q) >= 0; });
        b.innerHTML = '<h1>Skills</h1>' +
          '<p style="color:var(--muted);font-size:12.5px">Reusable step-by-step knowledge. The agent applies them with use_skill and learns new ones with create_skill.</p>' +
          '<div style="display:flex;gap:8px;margin:12px 0"><input type="text" id="skSearch" placeholder="Search skills…" value="' + esc(S.skillQuery || '') + '" style="flex:1">' +
          '<button class="btn dark" id="skNew">+ New skill</button></div>' +
          '<div class="setcard" id="skFormCard" hidden style="margin-bottom:12px"><div class="setlist">' +
          '<input id="skName" placeholder="skill name (e.g. deploy-checklist)">' +
          '<input id="skDesc" placeholder="short description (shown to the agent)">' +
          '<textarea id="skInstr" rows="6" placeholder="step-by-step instructions"></textarea>' +
          '<label style="display:flex;gap:7px;align-items:center;font-size:12px;color:var(--muted);cursor:pointer"><input type="checkbox" id="skGlobal"> Available in every project (global)</label>' +
          '<div class="row"><button class="btn dark" id="skSave">Save skill</button><button class="btn ghost" id="skCancel">Cancel</button><span class="meta" id="skEditMeta"></span></div></div></div>' +
          '<div class="setcard">' +
          (skills.length ? skills.map(function (sk) {
            return '<div class="skcard">' +
              '<div class="skhead"><b>' + esc(sk.name) + '</b>' +
              (sk.scope === 'global' ? '<span class="chip ok" title="available in every project">global</span>' : '<span class="chip" title="only in this project">project</span>') +
              '<span class="chip ' + (sk.createdBy === 'agent' ? 'info' : '') + '">' + esc(sk.createdBy || 'agent') + '</span>' +
              '<span class="meta">' + esc((sk.createdAt || '').slice(0, 10)) + '</span>' +
              '<span style="flex:1"></span>' +
              '<button class="ubtn" data-skview="' + esc(sk.name) + '" title="view instructions">' + icon('layers') + '</button>' +
              '<button class="ubtn" data-skedit="' + esc(sk.name) + '" title="edit">' + icon('pencil') + '</button>' +
              '<button class="ubtn" data-skcopy="' + esc(sk.name) + '" title="copy instructions">' + icon('copy') + '</button>' +
              '<button class="ubtn" data-skdel="' + esc(sk.name) + '" title="delete">' + icon('x') + '</button></div>' +
              '<div class="skdesc">' + esc(sk.description || '(no description)') + '</div>' +
              '<pre class="skinstr" data-pre="' + esc(sk.name) + '" hidden>' + esc(sk.instructions || '') + '</pre>' +
              '</div>';
          }).join('') : '<div class="setlist"><div class="meta">no skills' + (q ? ' match "' + esc(q) + '"' : ' yet — the agent creates skills when it learns repeatable patterns') + '</div></div>') +
          '</div>';
        $('skSearch').oninput = function () {
          S.skillQuery = $('skSearch').value;
          renderSettings();
          setTimeout(function () { var el = $('skSearch'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 0);
        };
        var form = $('skFormCard');
        function openForm(skill) {
          form.hidden = false;
          $('skName').value = skill ? skill.name : '';
          $('skName').disabled = Boolean(skill);
          $('skDesc').value = skill ? skill.description : '';
          $('skInstr').value = skill ? skill.instructions : '';
          $('skEditMeta').textContent = skill ? 'editing ' + skill.name : '';
          S.skEditing = skill ? skill.name : null;
        }
        $('skNew').onclick = function () { openForm(null); };
        $('skCancel').onclick = function () { form.hidden = true; S.skEditing = null; };
        $('skSave').onclick = function () {
          var payload = { name: $('skName').value, description: $('skDesc').value, instructions: $('skInstr').value };
          var g = $('skGlobal');
          if (!S.skEditing && g && g.checked) payload['global'] = true;
          var url = S.skEditing ? '/api/skills/' + encodeURIComponent(S.skEditing) : '/api/skills';
          api(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
            .then(function () { S.skEditing = null; toast('Skill saved'); renderSettings(); })
            .catch(function (e) { toast(e.message, true); });
        };
        b.querySelectorAll('[data-skview]').forEach(function (el) {
          el.onclick = function () { var pre = b.querySelector('[data-pre="' + el.getAttribute('data-skview') + '"]'); if (pre) pre.hidden = !pre.hidden; };
        });
        b.querySelectorAll('[data-skedit]').forEach(function (el) {
          el.onclick = function () { openForm(all.filter(function (x) { return x.name === el.getAttribute('data-skedit'); })[0]); };
        });
        b.querySelectorAll('[data-skcopy]').forEach(function (el) {
          el.onclick = function () {
            var sk = all.filter(function (x) { return x.name === el.getAttribute('data-skcopy'); })[0];
            if (sk) navigator.clipboard.writeText(sk.instructions).then(function () { toast('Instructions copied'); }, function () { toast('Copy failed', true); });
          };
        });
        b.querySelectorAll('[data-skdel]').forEach(function (el) {
          el.onclick = function () {
            var name = el.getAttribute('data-skdel');
            if (!confirm('Delete skill "' + name + '"?')) return;
            api('/api/skills/' + encodeURIComponent(name), { method: 'DELETE' }).then(function () { toast('Skill deleted'); renderSettings(); }).catch(function (e) { toast(e.message, true); });
          };
        });
      });
    } else if (S.setSection === 'mcp') {
      api('/api/mcp').then(function (d) {
        b.innerHTML = '<h1>MCP servers</h1><p style="color:var(--muted);font-size:12.5px">External tool servers (filesystem, browser, databases…). Their tools require approval before running.</p>' +
          '<div class="setcard"><div class="setlist">' +
          (d.servers.length ? d.servers.map(function (sv) {
            var scope = d.scopes && d.scopes[sv.name];
            return '<div class="row"><span class="grow"><b>' + esc(sv.name) + '</b>' +
              (scope === 'global' ? ' <span class="chip ok" title="available in every project">global</span>' : ' <span class="chip" title="only in this project">project</span>') +
              ' <span class="meta">' + esc(sv.command) + ' ' + esc((sv.args || []).join(' ')) + '</span></span><button class="x" data-x="' + esc(sv.name) + '" title="remove server">' + icon('x') + '</button></div>';
          }).join('') : '<div class="meta">no servers yet</div>') +
          (d.tools.length ? '<div class="meta" style="margin-top:6px">tools: ' + esc(d.tools.map(function (t) { return 'mcp:' + t.server + ':' + t.name; }).join(', ')) + '</div>' : '') +
          '<div style="height:8px"></div><div class="row"><input id="mcName" placeholder="name (e.g. fs)" style="margin:0"><input id="mcCmd" placeholder="command (e.g. npx)" style="margin:0"></div><input id="mcArgs" placeholder="args separated by spaces">' +
          '<label style="display:flex;gap:7px;align-items:center;font-size:12px;color:var(--muted);cursor:pointer"><input type="checkbox" id="mcGlobal" checked> Available in every project (global)</label>' +
          '<div class="row"><button class="btn dark" id="mcAdd">Add MCP server</button><button class="btn ghost" id="mcFs">+ filesystem MCP (official)</button></div></div></div>';
        b.querySelectorAll('[data-x]').forEach(function (el) {
          el.onclick = function () { api('/api/mcp/' + el.getAttribute('data-x'), { method: 'DELETE' }).then(function () { renderSettings(); }).catch(function (e) { toast(e.message, true); }); };
        });
        $('mcAdd').onclick = function () {
          api('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: $('mcName').value, command: $('mcCmd').value, args: $('mcArgs').value.split(/\s+/).filter(Boolean), global: $('mcGlobal').checked }) })
            .then(function () { renderSettings(); }).catch(function (e) { toast(e.message, true); });
        };
        $('mcFs').onclick = function () {
          var root = effectiveProjectPath() || '.';
          api('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'fs', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', root] }) })
            .then(function () { toast('Filesystem MCP added for ' + root); renderSettings(); })
            .catch(function (e) { toast(e.message, true); });
        };
      });
    } else if (S.setSection === 'cron') {
      Promise.allSettled([api('/api/cron'), api('/api/cowork/conversations'), api('/api/cowork/agents')]).then(function (results) {
        var d = results[0].status === 'fulfilled' && results[0].value ? results[0].value : { jobs: [] };
        var convData = results[1].status === 'fulfilled' && results[1].value ? results[1].value : { conversations: [], followUps: [] };
        var agentData = results[2].status === 'fulfilled' && results[2].value ? results[2].value : { agents: [] };
        var jobs = Array.isArray(d.jobs) ? d.jobs : [];
        var conversations = Array.isArray(convData.conversations) ? convData.conversations : [];
        var followUps = Array.isArray(convData.followUps) ? convData.followUps.slice().sort(function (a, b) { return Date.parse(a.dueAt) - Date.parse(b.dueAt); }) : [];
        var agents = Array.isArray(agentData.agents) ? agentData.agents : [];
        var parseGoal = typeof wsParseGoalText === 'function' ? wsParseGoalText : function (g, fb) {
          var t = String(g || '').trim();
          var colon = /^([A-Z][A-Za-z0-9 _-]{1,35}):\s*([\s\S]+)$/.exec(t);
          if (colon) return { title: colon[1].trim(), summary: colon[2].trim().slice(0, 100) };
          var lines = t.split(/\r?\n/).filter(Boolean);
          if (lines.length > 1) return { title: fb || lines[0].slice(0, 50), summary: lines.slice(1).join(' ').slice(0, 100) };
          return { title: t.length > 44 ? t.slice(0, 44) + '…' : (t || fb || 'Cron job'), summary: t };
        };
        var formatFreq = typeof wsFormatFrequency === 'function' ? wsFormatFrequency : function (e) { return 'Every ' + e; };
        var computeNext = typeof wsComputeNextRun === 'function' ? wsComputeNextRun : function () { return ''; };
        var coworkSchedules = [];
        conversations.forEach(function (conv) {
          if (conv && conv.schedule && conv.schedule.every) {
            coworkSchedules.push({ kind: 'conversation-schedule', conv: conv, schedule: conv.schedule });
          }
        });
        followUps.forEach(function (fu) {
          var conv = conversations.find(function (c) { return c.id === fu.conversationId; });
          if (!conv) return;
          var agent = agents.find(function (a) { return a.id === fu.agentId; });
          coworkSchedules.push({ kind: 'followup', conv: conv, followUp: fu, agent: agent });
        });
        var instCounter = 0;
        var renderInstFooter = function (promptText) {
          var id = ++instCounter;
          return '<div class="ws-sc-footer">' +
            '<button type="button" class="ws-sc-toggle" data-set-sc-toggle="' + id + '" aria-expanded="false" aria-controls="set-sc-inst-' + id + '">' +
              '<span class="ws-sc-chevron" aria-hidden="true">▸</span>' +
              '<span class="ws-sc-toggle-label">View instructions</span>' +
            '</button>' +
          '</div>' +
          '<div class="ws-sc-instructions" id="set-sc-inst-' + id + '" hidden>' +
            '<div class="ws-sc-instructions-label">Automation instructions</div>' +
            '<pre class="ws-sc-prompt">' + esc(promptText || 'No instructions provided.') + '</pre>' +
          '</div>';
        };
        b.innerHTML = '<h1>Scheduled / heartbeat</h1><p style="color:var(--muted);font-size:12.5px">Cron jobs start agent runs on a schedule. Cowork chat schedules and one-time teammate reminders also appear here.</p>' +
          '<h2>Workspace cron jobs</h2>' +
          '<div class="setcard"><div class="setlist">' +
          (jobs.length ? jobs.map(function (jb) {
            var parsed = parseGoal(jb.goal, 'Cron job');
            var freq = formatFreq(jb.every);
            var next = computeNext(jb.lastRunAt, jb.every);
            var status = jb.enabled !== false ? 'Active' : 'Paused';
            return '<div class="ws-schedule-card set-schedule-card">' +
              '<div class="ws-sc-header">' +
                '<span class="ws-sc-icon-wrap" aria-hidden="true">' + icon('clock') + '</span>' +
                '<div class="ws-sc-main">' +
                  '<div class="ws-sc-top-row">' +
                    '<strong class="ws-sc-title" title="' + esc(parsed.title) + '">' + esc(parsed.title) + '</strong>' +
                    '<button class="x" data-x="' + esc(jb.id) + '" title="Remove job" aria-label="Remove job ' + esc(parsed.title) + '">' + icon('x') + '</button>' +
                  '</div>' +
                  '<p class="ws-sc-summary">' + esc(parsed.summary) + '</p>' +
                  '<div class="ws-sc-meta">' +
                    '<span class="ws-sc-badge ' + (jb.enabled !== false ? 'active' : 'paused') + '">' + status + '</span>' +
                    '<span class="ws-sc-badge frequency">' + esc(freq) + '</span>' +
                    (next ? '<span class="ws-sc-badge next">' + esc(next) + '</span>' : '') +
                    (jb.lastRunAt ? '<span class="ws-sc-badge context">Last: ' + esc(new Date(jb.lastRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) + '</span>' : '') +
                  '</div>' +
                '</div>' +
              '</div>' +
              renderInstFooter(jb.goal) +
            '</div>';
          }).join('') : '<div class="meta">no cron jobs yet</div>') +
          '<div style="height:8px"></div><div class="row"><div style="flex:1"><div class="meta">Schedule (e.g. 30, 30s, 5m, 1h — bare numbers are minutes)</div><input id="crEvery" placeholder="30m" style="margin:0"></div><div style="flex:2"><div class="meta">Goal for the agent</div><input id="crGoal" placeholder="e.g. run tests and fix failures" style="margin:0"></div></div>' +
          '<div class="row"><button class="btn dark" id="crAdd">Add cron job</button><button class="btn ghost" id="crHeart">+ heartbeat (30m)</button></div></div></div>' +
          '<h2>Cowork schedules &amp; teammate reminders</h2>' +
          '<div class="setcard"><div class="setlist">' +
          (coworkSchedules.length ? coworkSchedules.map(function (entry) {
            if (entry.kind === 'conversation-schedule') {
              var sc = entry.schedule, conv = entry.conv;
              var parsedSc = parseGoal(sc.goal, conv.title || 'Scheduled chat');
              var titleSc = conv.title || parsedSc.title;
              var freqSc = formatFreq(sc.every);
              var nextSc = computeNext(sc.lastRunAt, sc.every);
              var enabledSc = sc.enabled !== false;
              return '<div class="ws-schedule-card set-schedule-card">' +
                '<div class="ws-sc-header">' +
                  '<span class="ws-sc-icon-wrap" aria-hidden="true">' + icon('clock') + '</span>' +
                  '<div class="ws-sc-main">' +
                    '<div class="ws-sc-top-row">' +
                      '<button type="button" class="ws-sc-title-btn" data-cw-schedule-conv="' + esc(conv.id) + '" title="' + esc(titleSc) + '">' + esc(titleSc) + '</button>' +
                    '</div>' +
                    '<p class="ws-sc-summary">' + esc(parsedSc.summary || sc.goal || '') + '</p>' +
                    '<div class="ws-sc-meta">' +
                      '<span class="ws-sc-badge ' + (enabledSc ? 'active' : 'paused') + '">' + (enabledSc ? 'Active' : 'Paused') + '</span>' +
                      '<span class="ws-sc-badge frequency">' + esc(freqSc) + '</span>' +
                      (nextSc ? '<span class="ws-sc-badge next">' + esc(nextSc) + '</span>' : '') +
                    '</div>' +
                  '</div>' +
                '</div>' +
                renderInstFooter(sc.goal) +
              '</div>';
            }
            var fu = entry.followUp, fConv = entry.conv, fAgent = entry.agent;
            var fTitle = (fAgent && fAgent.name ? fAgent.name + ' reminder' : 'Reminder') + (fConv && fConv.title ? ' · ' + fConv.title : '');
            var dueText = '';
            if (fu.dueAt) {
              try {
                var dueDate = new Date(fu.dueAt);
                var isToday = dueDate.toDateString() === new Date().toDateString();
                dueText = isToday ? 'Due ' + dueDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Due ' + dueDate.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
              } catch (e) {}
            }
            return '<div class="ws-schedule-card set-schedule-card">' +
              '<div class="ws-sc-header">' +
                '<span class="ws-sc-icon-wrap" aria-hidden="true">' + icon('clock') + '</span>' +
                '<div class="ws-sc-main">' +
                  '<div class="ws-sc-top-row">' +
                    '<button type="button" class="ws-sc-title-btn" data-cw-followup-conv="' + esc(fConv.id) + '" title="' + esc(fTitle) + '">' + esc(fTitle) + '</button>' +
                  '</div>' +
                  '<p class="ws-sc-summary">' + esc(fu.note || '') + '</p>' +
                  '<div class="ws-sc-meta">' +
                    '<span class="ws-sc-badge active">Active</span>' +
                    '<span class="ws-sc-badge frequency">One-time</span>' +
                    (dueText ? '<span class="ws-sc-badge next">' + esc(dueText) + '</span>' : '') +
                    (fConv && fConv.title ? '<span class="ws-sc-badge context">' + esc(fConv.title) + '</span>' : '') +
                  '</div>' +
                '</div>' +
              '</div>' +
              renderInstFooter(fu.note) +
            '</div>';
          }).join('') : '<div class="meta">No Cowork chat schedules or reminders yet. Ask a teammate to schedule a reminder, or use Schedule in a chat’s + menu.</div>') +
          '</div></div>';
        b.querySelectorAll('[data-x]').forEach(function (el) {
          el.onclick = function () { api('/api/cron/' + el.getAttribute('data-x'), { method: 'DELETE' }).then(function () { renderSettings(); }).catch(function (e) { toast(e.message, true); }); };
        });
        b.querySelectorAll('[data-cw-schedule-conv]').forEach(function (btn) {
          btn.onclick = function () {
            var convId = btn.getAttribute('data-cw-schedule-conv');
            closeSettings();
            if (S.active !== 'cowork' && typeof cwEnterWorkspace === 'function') cwEnterWorkspace('conv', null, convId);
            else if (typeof cwOpenConv === 'function') { cwOpenConv(convId); if (typeof cwScheduleModal === 'function' && typeof cwActiveConv === 'function') cwScheduleModal(cwActiveConv()); }
          };
        });
        b.querySelectorAll('[data-cw-followup-conv]').forEach(function (btn) {
          btn.onclick = function () {
            var convId = btn.getAttribute('data-cw-followup-conv');
            closeSettings();
            if (S.active !== 'cowork' && typeof cwEnterWorkspace === 'function') cwEnterWorkspace('conv', null, convId);
            else if (typeof cwOpenConv === 'function') cwOpenConv(convId, null);
          };
        });
        b.querySelectorAll('[data-set-sc-toggle]').forEach(function (button) {
          button.onclick = function (event) {
            event.stopPropagation();
            event.preventDefault();
            var card = button.closest('.ws-schedule-card'); if (!card) return;
            var inst = card.querySelector('.ws-sc-instructions'); if (!inst) return;
            var expanded = button.getAttribute('aria-expanded') === 'true';
            var next = !expanded;
            button.setAttribute('aria-expanded', String(next));
            button.classList.toggle('expanded', next);
            var label = button.querySelector('.ws-sc-toggle-label');
            if (label) label.textContent = next ? 'Hide instructions' : 'View instructions';
            var chevron = button.querySelector('.ws-sc-chevron');
            if (chevron) chevron.textContent = next ? '▾' : '▸';
            if (next) {
              inst.hidden = false; inst.style.maxHeight = '0px'; inst.style.opacity = '0';
              void inst.offsetHeight;
              inst.style.maxHeight = Math.min(inst.scrollHeight + 30, 320) + 'px';
              inst.style.opacity = '1';
            } else {
              inst.style.maxHeight = '0px'; inst.style.opacity = '0';
              setTimeout(function () {
                if (button.getAttribute('aria-expanded') === 'false') inst.hidden = true;
              }, 240);
            }
          };
        });
        $('crAdd').onclick = function () {
          api('/api/cron', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ every: $('crEvery').value, goal: $('crGoal').value }) })
            .then(function () { renderSettings(); }).catch(function (e) { toast(e.message, true); });
        };
        $('crHeart').onclick = function () {
          api('/api/cron', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ every: '30m', goal: 'Heartbeat: inspect the project, run tests/typecheck, fix or report anything broken.' }) })
            .then(function () { renderSettings(); }).catch(function (e) { toast(e.message, true); });
        };
      });
    }
  }

  (function registerSettingsHostBridge() {
    if (typeof window === 'undefined') return;
    var host = window.__gituHost = window.__gituHost || {};
    host.getState = function () { return S; };
    host.api = api;
    host.toast = toast;
    host.persist = persist;
    host.setSettingSection = function (section) {
      var resolved = resolveSettingsSection(section);
      if (resolved !== 'connections' && typeof cwCloseConnectionManager === 'function') cwCloseConnectionManager();
      S.setSection = resolved;
    };
    host.renderLegacySettingsSection = function (section, target) {
      var resolved = resolveSettingsSection(section);
      if (resolved !== 'connections' && typeof cwCloseConnectionManager === 'function') cwCloseConnectionManager();
      S.setSection = resolved === 'overview' ? 'general' : resolved;
      S._legacySetBodyTarget = target || null;
      renderSettingsBody(target);
    };
    host.closeSettingsHost = function () {
      S._legacySetBodyTarget = null;
      if (typeof cwCloseConnectionManager === 'function') cwCloseConnectionManager();
      var el = $('settings');
      if (el && !el.hidden) el.hidden = true;
    };
    host.openSearchOverlay = function () { openSettings('overview'); };
    host.openFolderBrowser = function () { if (typeof openFolderBrowser === 'function') openFolderBrowser(); };
    host.openSetupWizard = function () { if (typeof openSetupWizard === 'function') openSetupWizard(); };
    host.effectiveProjectPath = effectiveProjectPath;
    host.basename = basename;
    host.updateProjChip = function () { if (typeof updateProjChip === 'function') updateProjChip(); };
    host.renderSidebar = function () { if (typeof renderSidebar === 'function') renderSidebar(); };
    host.loadModelCatalog = loadModelCatalog;
    host.catalogModelGroups = catalogModelGroups;
    host.openConnections = function (agentId) {
      if (typeof cwOpenConnections === 'function') cwOpenConnections(agentId);
      else openSettings('connections');
    };
    host.openTopup = function () { if (typeof openPikRouterTopup === 'function') openPikRouterTopup(); };
    host.startOAuth = function () { if (typeof startPikRouterOAuth === 'function') startPikRouterOAuth('/callback'); };
    host.getThemeMode = function () {
      return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    };
    host.toggleThemeMode = function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      if (typeof setTheme === 'function') setTheme(next);
      else document.documentElement.setAttribute('data-theme', next);
    };
    host.openCowork = function () { if (typeof openCowork === 'function') openCowork(); };
    host.openHome = function () { if (typeof openHome === 'function') openHome(); };
    host.openRun = function (runId, opts) { if (typeof openRun === 'function') openRun(runId, opts); };
    host.openWorkspaceSearch = function (scope, tab) { if (typeof wsOpen === 'function') wsOpen(scope, tab); };
    host.newProject = function () { if (typeof newProject === 'function') newProject(); };
    host.selectProject = function (projectPath) {
      if (typeof homeSelectProject === 'function') homeSelectProject({ path: projectPath, name: basename(projectPath) });
      else { S.settings.projectPath = projectPath; persist(); updateProjChip(); renderSidebar(); }
    };
    host.setTheme = function (choice) { if (typeof setTheme === 'function') setTheme(choice); };
    host.getWorkspaceSettingItems = function () {
      return settingsCatalog().map(function (it) {
        return { id: it.id, icon: it.icon, title: it.title, detail: it.detail, group: it.group, keywords: it.keywords || '', aliases: it.aliases || [], hidden: !!it.hidden };
      });
    };
    host.syncCodingPermissions = syncCodingPermissions;
    host.sendChatAction = function (rawText, sourceEl) {
      var text = String(rawText == null ? '' : rawText).trim();
      if (!text || text.length > 4000) return false;
      var overlay = sourceEl && sourceEl.closest ? sourceEl.closest('.out-ov') : null;
      var origin = overlay && overlay._outCard ? overlay._outCard : sourceEl;
      if (origin && origin.closest && origin.closest('#cw')) {
        if (typeof host.sendCoworkText !== 'function') {
          if (typeof toast === 'function') toast('Open a chat first', true);
          return false;
        }
        var sentCw = host.sendCoworkText(text);
        if (sentCw && overlay && typeof outClosePanel === 'function') outClosePanel();
        return Boolean(sentCw);
      }
      if (typeof sendFollow !== 'function' || typeof S === 'undefined' || !S.active) {
        if (typeof toast === 'function') toast('Open an active chat to send this action.', true);
        return false;
      }
      var follow = typeof $ === 'function' ? $('follow') : document.getElementById('follow');
      var prevDraft = follow ? String(follow.value || '') : '';
      var runId = S.active;
      sendFollow(text);
      if (follow && prevDraft) {
        follow.value = prevDraft;
        if (typeof homeSaveFollowDraft === 'function') homeSaveFollowDraft(runId, prevDraft);
        if (typeof updateSendState === 'function') updateSendState();
      }
      if (overlay && typeof outClosePanel === 'function') outClosePanel();
      return true;
    };
  })();
