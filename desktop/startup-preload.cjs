const { ipcRenderer } = require('electron');

window.addEventListener('DOMContentLoaded', () => {
  const views = {
    splash: document.getElementById('viewSplash'),
    signin: document.getElementById('viewSignIn'),
    choice: document.getElementById('viewModeChoice'),
    cloud: document.getElementById('viewCloudSetup'),
    download: document.getElementById('viewLocalDownload'),
  };

  let currentView = 'splash';
  let selectedPlanId = '';
  let pendingReference = '';
  let latestState = {};

  function showView(name) {
    currentView = views[name] ? name : 'splash';
    document.body.classList.toggle('mode-splash', currentView === 'splash');
    for (const [key, el] of Object.entries(views)) {
      if (el) el.hidden = key !== currentView;
    }
  }

  function setHidden(id, hidden) {
    const el = document.getElementById(id);
    if (el) el.hidden = Boolean(hidden);
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text || '';
  }

  function setAlert(id, text) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  // Legacy splash status + retry support (preserves tests/desktop-shell.test.ts and smoke tests)
  document.getElementById('startupRetry').addEventListener('click', () => ipcRenderer.send('gitu:startup-retry'));
  ipcRenderer.on('gitu:startup-status', (_event, state) => {
    showView('splash');
    setText('startupStatus', state.text);
    setHidden('startupRetry', !state.failed);
    setHidden('startupDots', Boolean(state.failed));
    document.body.classList.toggle('failed', Boolean(state.failed));
  });

  // Sign-in actions
  document.getElementById('btnPikpamSignIn').addEventListener('click', () => {
    setAlert('signInError', '');
    setHidden('signInWaiting', false);
    setHidden('btnCancelSignIn', false);
    document.getElementById('btnPikpamSignIn').disabled = true;
    void ipcRenderer.invoke('gitu:launcher:sign-in-pikpam').then((res) => {
      document.getElementById('btnPikpamSignIn').disabled = false;
      setHidden('signInWaiting', true);
      setHidden('btnCancelSignIn', true);
      if (res && !res.ok && !res.cancelled && res.error) {
        setAlert('signInError', res.error);
      }
    }).catch((err) => {
      document.getElementById('btnPikpamSignIn').disabled = false;
      setHidden('signInWaiting', true);
      setHidden('btnCancelSignIn', true);
      setAlert('signInError', err && err.message ? err.message : 'Sign-in failed.');
    });
  });

  document.getElementById('btnCancelSignIn').addEventListener('click', () => {
    void ipcRenderer.invoke('gitu:launcher:cancel-sign-in');
  });

  // Mode choice actions
  const rememberEl = document.getElementById('chkRememberChoice');
  document.getElementById('btnChooseCloud').addEventListener('click', () => {
    setAlert('modeChoiceError', '');
    void ipcRenderer.invoke('gitu:launcher:choose-mode', {
      mode: 'cloud',
      rememberChoice: Boolean(rememberEl && rememberEl.checked),
    });
  });

  document.getElementById('btnChooseLocal').addEventListener('click', () => {
    setAlert('modeChoiceError', '');
    void ipcRenderer.invoke('gitu:launcher:choose-mode', {
      mode: 'local',
      rememberChoice: Boolean(rememberEl && rememberEl.checked),
    });
  });

  document.getElementById('btnSignOut').addEventListener('click', () => {
    void ipcRenderer.invoke('gitu:launcher:sign-out');
  });

  // Cloud setup actions
  document.getElementById('btnCloudBack').addEventListener('click', () => {
    void ipcRenderer.invoke('gitu:launcher:back-to-choice');
  });
  document.getElementById('btnCloudRefresh').addEventListener('click', () => {
    void ipcRenderer.invoke('gitu:launcher:refresh-cloud');
  });
  document.getElementById('btnCloudTopup').addEventListener('click', () => {
    void ipcRenderer.invoke('gitu:launcher:open-topup');
  });

  document.getElementById('btnClaimFree').addEventListener('click', async () => {
    const btn = document.getElementById('btnClaimFree');
    const nameInput = document.getElementById('inputFreeClaimName');
    btn.disabled = true;
    setAlert('cloudError', '');
    try {
      const res = await ipcRenderer.invoke('gitu:launcher:claim-free', {
        instanceName: nameInput ? nameInput.value.trim() : '',
      });
      if (res && !res.ok && res.error) setAlert('cloudError', res.error);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btnBuyCloud').addEventListener('click', async () => {
    const btn = document.getElementById('btnBuyCloud');
    const nameInput = document.getElementById('inputCloudName');
    const paySelect = document.getElementById('selectPaymentMethod');
    if (!selectedPlanId) {
      setAlert('cloudError', 'Select a Cloud Server plan first.');
      return;
    }
    btn.disabled = true;
    setAlert('cloudError', '');
    try {
      const res = await ipcRenderer.invoke('gitu:launcher:buy-cloud', {
        planId: selectedPlanId,
        instanceName: nameInput ? nameInput.value.trim() : '',
        paymentMethod: paySelect ? paySelect.value : 'WALLET',
      });
      if (!res || !res.ok) {
        setAlert('cloudError', (res && res.error) || 'Could not deploy Cloud Server.');
        return;
      }
      if (res.pendingPayment && res.reference) {
        pendingReference = res.reference;
        setHidden('btnVerifyOrder', false);
      }
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btnVerifyOrder').addEventListener('click', async () => {
    if (!pendingReference) return;
    const btn = document.getElementById('btnVerifyOrder');
    btn.disabled = true;
    setAlert('cloudError', '');
    try {
      const res = await ipcRenderer.invoke('gitu:launcher:verify-order', pendingReference);
      if (!res || !res.ok) {
        setAlert('cloudError', (res && res.error) || 'Payment not verified yet.');
        return;
      }
      pendingReference = '';
      setHidden('btnVerifyOrder', true);
    } finally {
      btn.disabled = false;
    }
  });

  // Local PC Control permission checkboxes
  const pcCheckMap = [
    ['chkPcEnabled', 'enabled'],
    ['chkPcScreen', 'allowScreenControl'],
    ['chkPcRead', 'allowReadFiles'],
    ['chkPcWrite', 'allowWrites'],
    ['chkPcCommands', 'allowCommands'],
    ['chkPcUrls', 'allowOpenUrl'],
  ];
  for (const [elId, key] of pcCheckMap) {
    const box = document.getElementById(elId);
    if (box) {
      box.addEventListener('change', () => {
        void ipcRenderer.invoke('gitu:launcher:update-pc-policy', { [key]: box.checked });
      });
    }
  }

  // Download actions
  document.getElementById('btnDownloadCancel').addEventListener('click', () => {
    void ipcRenderer.invoke('gitu:launcher:cancel-download');
  });
  document.getElementById('btnDownloadRetry').addEventListener('click', () => {
    setAlert('downloadError', '');
    setHidden('btnDownloadRetry', true);
    void ipcRenderer.invoke('gitu:launcher:choose-mode', {
      mode: 'local',
      rememberChoice: Boolean(rememberEl && rememberEl.checked),
    });
  });

  function renderInstances(instances, instancesError) {
    const list = document.getElementById('cloudInstanceList');
    if (!list) return;
    list.textContent = '';
    if (!Array.isArray(instances) || instances.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'subtitle';
      empty.textContent = instancesError
        ? 'Could not load your Cloud Servers. Click Refresh to try again.'
        : 'No Cloud Servers yet. Claim a free trial or deploy one below.';
      list.appendChild(empty);
      return;
    }

    for (const inst of instances) {
      const statusUpper = String(inst.status || '').toUpperCase();
      const row = document.createElement('div');
      row.className = 'instance-item';

      const meta = document.createElement('div');
      meta.className = 'instance-meta';
      const title = document.createElement('div');
      title.className = 'instance-name';
      title.textContent = inst.name || 'Cloud Server';
      const sub = document.createElement('div');
      sub.className = 'instance-sub';
      sub.textContent = inst.agentUrl || inst.customDomain || inst.domain || inst.plan || '';
      meta.appendChild(title);
      meta.appendChild(sub);

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;align-items:center;gap:8px';
      const chip = document.createElement('span');
      chip.className = `status-chip ${statusUpper === 'ACTIVE' ? 'active' : statusUpper === 'PROVISIONING' ? 'prov' : ''}`;
      chip.textContent = statusUpper;
      actions.appendChild(chip);

      if (statusUpper === 'ACTIVE') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-primary btn-sm';
        btn.textContent = 'Connect';
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          btn.textContent = 'Connecting…';
          setAlert('cloudError', '');
          try {
            const res = await ipcRenderer.invoke('gitu:launcher:connect-cloud', inst.id);
            if (res && !res.ok && res.error) {
              setAlert('cloudError', res.error);
              btn.disabled = false;
              btn.textContent = 'Connect';
            }
          } catch (err) {
            setAlert('cloudError', err && err.message ? err.message : 'Could not connect.');
            btn.disabled = false;
            btn.textContent = 'Connect';
          }
        });
        actions.appendChild(btn);
      }

      row.appendChild(meta);
      row.appendChild(actions);
      list.appendChild(row);
    }
  }

  function renderPlans(plans) {
    const grid = document.getElementById('cloudPlanGrid');
    const buyCard = document.getElementById('cloudBuyCard');
    if (!grid || !buyCard) return;
    grid.textContent = '';
    if (!Array.isArray(plans) || plans.length === 0) {
      buyCard.hidden = true;
      return;
    }
    buyCard.hidden = false;
    if (!selectedPlanId || !plans.some((p) => p.id === selectedPlanId)) {
      const pop = plans.find((p) => p.isPopular) || plans[0];
      selectedPlanId = pop ? pop.id : '';
    }
    for (const plan of plans) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `plan-card ${selectedPlanId === plan.id ? 'selected' : ''}`;
      const nameEl = document.createElement('strong');
      nameEl.textContent = plan.name;
      const priceEl = document.createElement('div');
      priceEl.className = 'plan-price';
      priceEl.textContent = `$${Number(plan.priceUsd || 0).toFixed(2)}/mo`;
      const specEl = document.createElement('div');
      specEl.className = 'subtitle';
      specEl.style.marginTop = '0';
      specEl.textContent = `${plan.vCpus} vCPU · ${plan.ramGb} GB · ${plan.storageGb} GB ${plan.storageType || ''}`;
      btn.appendChild(nameEl);
      btn.appendChild(priceEl);
      btn.appendChild(specEl);
      btn.addEventListener('click', () => {
        selectedPlanId = plan.id;
        renderPlans(plans);
      });
      grid.appendChild(btn);
    }
  }

  ipcRenderer.on('gitu:launcher:state', (_event, payload) => {
    if (!payload || typeof payload !== 'object') return;
    latestState = payload;
    showView(payload.view || 'splash');

    if (payload.view === 'signin') {
      setAlert('signInError', payload.error || '');
      setHidden('signInWaiting', true);
      setHidden('btnCancelSignIn', true);
      document.getElementById('btnPikpamSignIn').disabled = false;
    }

    if (payload.view === 'choice') {
      const email = payload.user && payload.user.email ? payload.user.email : 'Pikpam signed in';
      const paidUsd = payload.wallet && typeof payload.wallet.paidAvailableUsd === 'number'
        ? ` · $${payload.wallet.paidAvailableUsd.toFixed(2)}`
        : '';
      setText('choiceUserPill', `${email}${paidUsd}`);
      setAlert('modeChoiceError', payload.error || '');
      const badge = document.getElementById('localServerBadge');
      if (badge) {
        badge.textContent = payload.serverStatus && payload.serverStatus.installed
          ? 'Installed on this PC'
          : 'Downloads server (~120 MB)';
      }
      if (rememberEl && typeof payload.rememberChoice === 'boolean') {
        rememberEl.checked = payload.rememberChoice;
      }
    }

    if (payload.view === 'cloud') {
      const w = payload.wallet || {};
      const paidUsd = Number(w.paidAvailableUsd ?? 0);
      const available = Number(w.available ?? w.balance ?? 0);
      const bonus = Number(w.bonusBalance ?? 0);
      const email = payload.user && payload.user.email ? `${payload.user.email} · ` : '';
      const bonusSuffix = bonus > 0 && bonus < available ? ` (${Math.round(bonus).toLocaleString()} bonus)` : '';
      setText('cloudWalletLine', `${email}Wallet $${paidUsd.toFixed(2)} · ${Math.round(available).toLocaleString()} credits${bonusSuffix}`);
      setAlert('cloudError', payload.error || '');
      renderInstances(payload.instances || [], payload.instancesError || '');
      renderPlans(payload.plans || []);

      const freeClaim = payload.freeClaim;
      const freeCard = document.getElementById('cloudFreeClaimCard');
      if (freeCard) {
        if (freeClaim && freeClaim.canClaim && freeClaim.plan) {
          freeCard.hidden = false;
          setText('freeClaimTitle', `Free 30-day ${freeClaim.plan.name} Cloud Server`);
          setText('freeClaimSpecs', `${freeClaim.plan.vCpus} vCPU · ${freeClaim.plan.ramGb} GB RAM · ${freeClaim.plan.storageGb} GB ${freeClaim.plan.storageType || ''}`);
        } else {
          freeCard.hidden = true;
        }
      }

      if (payload.pcPolicy) {
        document.getElementById('chkPcEnabled').checked = payload.pcEnabled !== false;
        document.getElementById('chkPcScreen').checked = payload.pcPolicy.allowScreenControl !== false;
        document.getElementById('chkPcRead').checked = payload.pcPolicy.allowReadFiles !== false;
        document.getElementById('chkPcWrite').checked = payload.pcPolicy.allowWrites !== false;
        document.getElementById('chkPcCommands').checked = payload.pcPolicy.allowCommands !== false;
        document.getElementById('chkPcUrls').checked = payload.pcPolicy.allowOpenUrl !== false;
      }
    }

    if (payload.view === 'download') {
      setText('downloadStageText', payload.message || 'Preparing local server download…');
      setAlert('downloadError', payload.error || '');
      setHidden('btnDownloadRetry', !payload.error);
      if (typeof payload.percent === 'number') {
        document.getElementById('downloadFill').style.width = `${Math.max(0, Math.min(100, payload.percent))}%`;
        setText('downloadPercent', `${payload.percent}%`);
      }
    }
  });

  ipcRenderer.on('gitu:launcher:download-progress', (_event, progress) => {
    if (!progress || typeof progress !== 'object') return;
    if (currentView !== 'download') showView('download');
    setText('downloadStageText', progress.message || 'Downloading local server…');
    if (typeof progress.percent === 'number') {
      const pct = Math.max(0, Math.min(100, progress.percent));
      document.getElementById('downloadFill').style.width = `${pct}%`;
      setText('downloadPercent', `${pct}%`);
    } else {
      setText('downloadPercent', progress.stage === 'extracting' ? 'Installing…' : 'Working…');
    }
    const total = formatBytes(progress.totalBytes);
    const recv = formatBytes(progress.receivedBytes);
    setText('downloadBytes', recv && total ? `${recv} / ${total}` : recv || '');
  });
});
