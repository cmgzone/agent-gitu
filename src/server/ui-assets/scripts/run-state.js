

  function updateProgress(L) {
    var p = $('progress');
    if (!p || !L) return;
    var done = 0;
    L.plan.forEach(function (s) { if (s.status === 'done') done++; });
    var total = L.plan.length;
    if (L.mode === 'agent' && !total) { p.style.display = 'none'; return; }
    p.style.display = 'flex';
    var pt = $('progText'); if (pt) pt.textContent = total ? 'Plan step ' + done + ' of ' + total : 'Planning…';
    var pm = $('progMeta'); if (pm) pm.textContent = L.actions.length + ' actions · ' + L.evidence.length + ' checks';
    var width = Math.min(100, Math.round((done / Math.max(1, total)) * 100));
    var pf = $('progFill'); if (pf) pf.style.width = width + '%';
  }

  // Flatten plan steps into the small, actionable checklist shown immediately
  // above the composer. A step with subtasks contributes its subtasks; a
  // simple step contributes itself. Only the first unfinished subtask of the
  // active step is marked as "working", so the list always has one clear next
  // item even when the ledger has not updated individual todo statuses yet.
  function composerTodoItems(ledger) {
    if (!ledger || !Array.isArray(ledger.plan)) return [];
    var items = [];
    ledger.plan.forEach(function (step) {
      if (!step) return;
      var stepText = String(step.description || '').trim();
      var stepStatus = String(step.status || 'pending');
      var todos = Array.isArray(step.subtasks) ? step.subtasks : [];
      if (!todos.length) {
        if (stepText) items.push({ text: stepText, parent: '', status: stepStatus, index: items.length });
        return;
      }
      var firstOpen = -1;
      todos.forEach(function (todo, todoIndex) {
        var done = typeof todo === 'string' ? false : Boolean(todo && todo.done);
        if (firstOpen === -1 && !done) firstOpen = todoIndex;
      });
      todos.forEach(function (todo, todoIndex) {
        var text = typeof todo === 'string' ? todo : String(todo && todo.text || '');
        text = String(text || '').trim();
        if (!text) return;
        var done = stepStatus === 'done' || (typeof todo !== 'string' && Boolean(todo && todo.done));
        var status = done ? 'done' : stepStatus;
        if (status === 'in_progress' && todoIndex !== firstOpen) status = 'pending';
        items.push({ text: text, parent: stepText, status: status, index: items.length });
      });
    });
    return items;
  }

  function composerTodoStatus(status) {
    if (status === 'in_progress') return { rank: 0, label: 'Working', className: 'active' };
    if (status === 'blocked') return { rank: 1, label: 'Needs you', className: 'blocked' };
    if (status === 'failed') return { rank: 1, label: 'Needs retry', className: 'failed' };
    if (status === 'done') return { rank: 3, label: 'Done', className: 'done' };
    return { rank: 2, label: 'Pending', className: 'pending' };
  }

  function renderComposerTodos(runId) {
    if (S.active !== runId) return;
    var panel = $('composerTodos');
    var sess = S.sessions[runId];
    if (!panel || !sess) return;
    if (panel.dataset.runId !== runId) {
      panel.dataset.runId = runId;
      panel.open = Boolean(sess.composerTodosOpen);
      panel.ontoggle = function () {
        var owner = S.sessions[this.dataset.runId];
        if (owner) owner.composerTodosOpen = this.open;
      };
      delete panel.dataset.signature;
    }
    var allItems = composerTodoItems(sess.ledger);
    if (!allItems.length) {
      panel.hidden = !sess.ledger;
      panel.innerHTML = sess.ledger ? '<summary class="composer-todos-head"><span class="composer-todos-title">To-do</span><span class="composer-todos-current">No checklist yet</span></summary><p class="composer-todo-text">The agent has not saved a task checklist yet.</p>' : '';
      panel.dataset.signature = 'empty';
      return;
    }
    var currentItems = allItems.filter(function (item) { return item.status !== 'done'; }).sort(function (a, b) {
      var ar = composerTodoStatus(a.status).rank;
      var br = composerTodoStatus(b.status).rank;
      return ar - br || a.index - b.index;
    });
    var done = allItems.filter(function (item) { return item.status === 'done'; }).length;
    var signature = allItems.map(function (item) { return [item.text, item.parent, item.status].join('\u0001'); }).join('\u0002');
    if (!panel.hidden && panel.dataset.signature === signature) return;
    panel.hidden = false;
    panel.dataset.signature = signature;
    var current = currentItems.length ? currentItems[0].text : 'Checklist complete';
    var count = done + '/' + allItems.length + ' done';
    panel.innerHTML = '<summary class="composer-todos-head"><span class="composer-todos-title">To-do</span><span class="composer-todos-current" title="' + esc(current) + '">' + esc(current) + '</span><span class="composer-todos-count">' + esc(count) + '</span></summary><ol class="composer-todo-list" aria-label="Task checklist">' +
      allItems.map(function (item) {
        var meta = composerTodoStatus(item.status);
        var parent = item.parent && item.parent !== item.text
          ? '<span class="composer-todo-parent" title="' + esc(item.parent) + '"> · ' + esc(item.parent) + '</span>'
          : '';
        var mark = meta.className === 'done' ? '&#10003;' : (meta.className === 'blocked' || meta.className === 'failed' ? '!' : '');
        return '<li class="composer-todo ' + meta.className + '"><span class="composer-todo-mark">' + mark + '</span><span class="composer-todo-text" title="' + esc(item.text) + '">' + esc(item.text) + parent + '</span><span class="composer-todo-state">' + esc(meta.label) + '</span></li>';
      }).join('') + '</ol>';
  }

  // Classify a raw provider/runtime error into a human headline plus a
  // recovery hint. Task details show the headline and retain the raw error
  // in a copyable failure card.
  function failureSummary(error) {
    var text = String(error || '').replace(/\s+/g, ' ').trim();
    if (!text) return { title: 'The run failed', hint: '', canSwitchModel: true };
    if (/Verification could not be completed after two correction opportunities/i.test(text)) {
      return { title: 'Verification stopped this run', hint: 'Review the checks in Technical evidence. Correct a failing check or command, then continue this session to verify again.', canSwitchModel: false };
    }
    if (/Work paused because/i.test(text)) {
      return { title: 'Work paused after no new progress', hint: 'Completed work is saved. Review the last action and continue with a different approach or additional information.', canSwitchModel: false };
    }
    if (/ChatGPT subscription runtime could not start|ChatGPT subscription request failed:\s*spawn\s+(?:EFTYPE|ENOENT|EACCES|EPERM)/i.test(text)) {
      return { title: 'The local Codex runtime could not start', hint: 'Restart Agent Gitu; if it persists, repair or reinstall Agent Gitu (or update Codex), then retry. Changing models will not fix this runtime error.', canSwitchModel: false };
    }
    if (/usage (?:limit|cap)|quota (?:exceeded|exhausted)|insufficient[_ -]quota|purchase more credits|no credits|insufficient balance|\bbilling\b|\b402\b/i.test(text)) {
      var isPik = /pikrouter|pikprovider/i.test(text) || (typeof window !== 'undefined' && window.__pikRouterActive);
      var reset = /(?:try again|resets?)\s+(at|in)\s+([^.;,)]+)/i.exec(text);
      var title = /chatgpt/i.test(text) ? 'ChatGPT plan usage limit reached' : (isPik ? 'PikRouter ran out of credits' : 'The selected model ran out of quota or credits');
      if (reset) title += ' — try again ' + reset[1].toLowerCase() + ' ' + reset[2].trim();
      var hint = isPik
        ? 'Top up your PikRouter credits to continue this task, or switch to another provider.'
        : 'Switch models to retry now, or wait for the quota to reset. Your task and history are preserved.';
      return { title: title, hint: hint, canSwitchModel: true, canTopup: isPik };
    }
    if (/\b401\b|invalid api key|incorrect api key|unauthorized|authentication failed/i.test(text)) {
      return { title: 'The provider rejected its API key', hint: 'Check the key in provider settings, then retry. Your task and history are preserved.', canSwitchModel: true };
    }
    if (/\b429\b|rate limit|too many requests/i.test(text)) {
      return { title: 'The provider rate-limited the request', hint: 'Wait a moment and retry, or switch to another model. Your task and history are preserved.', canSwitchModel: true };
    }
    if (/fetch failed|econnrefused|enotfound|etimedout|econnreset|socket hang up|network error|stream (?:disconnected|ended|closed)/i.test(text)) {
      return { title: 'Could not reach the model provider', hint: 'Check your connection and retry. Your task and history are preserved.', canSwitchModel: true };
    }
    return { title: shortText(text, 140), hint: 'Your task and history are preserved — pick an available model in the composer and send a message to retry.', canSwitchModel: true };
  }

  // Four user states — working, waiting on you, stuck, done — replace the raw
  // runtime vocabulary. Each carries one plain sentence: why, and what is next.
  function runWaitingSentence(waiting) {
    if (waiting === 'plan review') return 'The agent paused so you can approve its plan — review the plan card in the conversation.';
    if (waiting === 'your answer') return 'The agent needs an answer before it can continue — answer the question card in the conversation.';
    if (waiting === 'approval') return 'An action needs your approval before it can continue — review the approval card in the conversation.';
    if (waiting === 'secure connection setup') return 'A secure connection needs your input — finish the connection card in the conversation.';
    return 'The agent is waiting for you in the conversation.';
  }
  function runPlanStep(sess) {
    var plan = sess && sess.ledger && sess.ledger.plan;
    if (!Array.isArray(plan)) return '';
    var active = plan.filter(function (step) { return step && step.status === 'in_progress'; })[0] ||
      plan.filter(function (step) { return step && step.status === 'pending'; })[0];
    return active && active.description ? String(active.description) : '';
  }
  function runStatusFor(session, sess, nowMs) {
    if (!session) return null;
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var waiting = typeof waitingFor === 'function' ? waitingFor(session) : null;
    if (session.status === 'running') {
      if (waiting) return { state: 'waiting', label: 'Waiting on you', sentence: runWaitingSentence(waiting) };
      var step = runPlanStep(sess);
      return {
        state: 'working',
        label: 'Working',
        sentence: step
          ? 'Working on “' + shortText(step, 90) + '” — follow along or steer from the composer.'
          : 'Working on your task — follow along or steer from the composer.',
      };
    }
    if (session.status === 'waiting_for_model') {
      var retryAt = session.modelRecovery && session.modelRecovery.nextRetryAt;
      var retrySeconds = retryAt ? Math.max(0, Math.ceil((Date.parse(retryAt) - now) / 1000)) : 0;
      return {
        state: 'working',
        label: 'Recovering',
        sentence: 'The model is unavailable — retrying automatically' + (retrySeconds ? ' in ' + retrySeconds + 's' : '') + '. Your work is saved.',
        retry: true,
      };
    }
    if (session.status === 'completed') {
      var summary = session.report && (session.report.summary || session.report.title);
      return {
        state: 'done',
        label: 'Done',
        sentence: 'The task finished' + (summary ? ': ' + shortText(summary, 120) : '') + ' — review the result or send a follow-up.',
      };
    }
    if (session.status === 'aborted' || session.status === 'cancelled') {
      return { state: 'done', label: 'Done', sentence: 'You stopped this run — completed work is saved and you can continue anytime.' };
    }
    // A turn that answered a question and kept its unfinished plan is not a
    // failure. Older runs carry no flag, so their empty error and report are
    // the signature of the same pause.
    if (session.pausedForDiscussion || (session.status === 'blocked' && !session.error && !session.report)) {
      return {
        state: 'waiting',
        label: 'Waiting on you',
        sentence: 'The agent answered and paused the task — reply to continue it.',
      };
    }
    // Older builds parked a live run as blocked after an app restart. That is
    // a pause waiting for the user, not a stuck or failed task.
    if (session.status === 'blocked' && /interrupted by an application restart/i.test(String(session.error || ''))) {
      return {
        state: 'waiting',
        label: 'Waiting on you',
        sentence: 'The app restarted and paused this task — reply to continue it.',
      };
    }
    if (session.status === 'failed' || session.status === 'blocked' || session.status === 'stalled') {
      var failure = failureSummary(session.error);
      return {
        state: session.status === 'stalled' ? 'waiting' : 'stuck',
        label: session.status === 'failed' ? 'Failed' : session.status === 'blocked' ? 'Needs you' : 'Paused',
        sentence: shortText(failure.title + (failure.hint ? ' — ' + failure.hint : ''), 210),
        retry: Boolean(failure.canSwitchModel),
      };
    }
    return null;
  }
  function runIsCredits(session) {
    var usage = session && session.usage;
    return Boolean(
      (usage && usage.isCredits) ||
      (session && session.provider && /pikrouter|pikprovider|^pik$/i.test(session.provider)) ||
      (typeof window !== 'undefined' && window.__pikRouterActive)
    );
  }
  function runCreditText(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '';
    var text = (value % 1 === 0 ? value.toFixed(0) : value.toFixed(2)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return (text || '0') + (value === 1 ? ' credit' : ' credits');
  }
  function runSpendInfo(session) {
    var usage = session && session.usage;
    if (!usage) return null;
    var used;
    if (runIsCredits(session)) {
      used = typeof usage.creditsUsed === 'number' ? usage.creditsUsed : (typeof usage.costUsd === 'number' ? usage.costUsd * 100 : null);
      if (used === null) return null;
      var balance = typeof usage.creditsBalance === 'number'
        ? usage.creditsBalance
        : (typeof window !== 'undefined' && window.__pikRouterCredits && typeof window.__pikRouterCredits.balance === 'number'
          ? (window.__pikRouterCredits.available !== undefined ? window.__pikRouterCredits.available : window.__pikRouterCredits.balance)
          : null);
      return {
        text: runCreditText(used) + (balance !== null ? ' · ' + runCreditText(balance) + ' left' : ''),
        title: 'Credit usage for this task' + (balance !== null ? ' · ' + runCreditText(balance) + ' remaining' : ''),
      };
    }
    if (typeof usage.costUsd !== 'number') return null;
    var text = (usage.costIncomplete ? '~$' : '$') + usage.costUsd.toFixed(usage.costUsd < 1 ? 4 : 2);
    var ceiling = Number(S.sel && S.sel.spendCeilingUsd);
    if (String(S.sel && S.sel.spendCeilingUsd || '').trim() && Number.isFinite(ceiling) && ceiling > 0) {
      text += ' / $' + ceiling.toFixed(2);
    }
    return {
      text: text,
      title: 'Spend for this task · input ' + Number(usage.inputTokens || 0).toLocaleString() +
        ' · cached ' + Number(usage.cachedTokens || 0).toLocaleString() +
        ' · output ' + Number(usage.outputTokens || 0).toLocaleString() +
        ' · ' + Number(usage.messages || 0) + ' messages',
    };
  }
  function renderRunStatus(runId) {
    var root = $('runStatus');
    if (!root) return;
    var sess = S.sessions[runId];
    var info = runStatusFor(sess && sess.session, sess);
    if (!info) { root.hidden = true; return; }
    root.hidden = false;
    root.setAttribute('data-state', info.state);
    var label = $('runStateLabel');
    if (label) {
      var liveStart = info.state === 'working' && sess && sess.session ? Date.parse(sess.session.workingSince || sess.session.startedAt || '') : NaN;
      if (info.state === 'working' && Number.isFinite(liveStart)) {
        var liveText = 'Working for ' + (typeof homeElapsedText === 'function' ? homeElapsedText(Date.now() - liveStart) : Math.max(0, Math.floor((Date.now() - liveStart) / 1000)) + 's');
        label.textContent = liveText;
        label.setAttribute('data-session-live', '1');
        label.setAttribute('data-session-started', String(liveStart));
        label.setAttribute('aria-label', liveText);
      } else {
        label.textContent = info.label;
        label.removeAttribute('data-session-live');
        label.removeAttribute('data-session-started');
        label.removeAttribute('aria-label');
      }
    }
    var copy = $('runStateCopy');
    if (copy) { copy.textContent = info.sentence; copy.title = info.sentence; }
    var spend = runSpendInfo(sess && sess.session);
    var spendEl = $('runSpend');
    if (spendEl) {
      spendEl.hidden = !spend;
      spendEl.textContent = spend ? spend.text : '';
      spendEl.title = spend ? spend.title : '';
    }
    var retry = $('runRetry');
    if (retry) {
      retry.hidden = !info.retry;
      retry.textContent = 'Switch model & retry';
      retry.title = 'Pick another model and continue this task from where it stopped';
    }
    var lowRisk = $('runLowRisk');
    if (lowRisk) {
      var autoLow = Boolean(sess && sess.lowRiskAuto);
      lowRisk.hidden = !autoLow;
      if (autoLow) {
        var approvedCount = (sess && sess.lowRiskApproved) || 0;
        lowRisk.textContent = 'Low-risk reads auto-approved' + (approvedCount ? ' (' + approvedCount + ')' : '') + ' · Turn off';
        lowRisk.title = 'Read-only checks are approved automatically for this task. Commands, writes and destructive actions still ask.';
      }
    }
  }
  // A dead end becomes a recovery path: pick a model, then continue the same
  // task automatically instead of making the person explain it again.
  function notifyRunOutcome(runId, session) {
    if (!S.notifyOnDecision || typeof document === 'undefined' || !document.hidden || typeof gituNotify !== 'function') return;
    var sess = S.sessions[runId];
    if (!sess || sess.outcomeNotified === session.status + ':' + (session.finishedAt || '')) return;
    if (session.pausedForDiscussion) return;
    if (session.status === 'blocked' && /interrupted by an application restart/i.test(String(session.error || ''))) return;
    if (session.status !== 'completed' && session.status !== 'failed' && session.status !== 'blocked' && session.status !== 'stalled') return;
    sess.outcomeNotified = session.status + ':' + (session.finishedAt || '');
    var info = runStatusFor(session, sess);
    gituNotify(session.status === 'completed' ? 'Task finished' : 'Task needs attention', info ? info.sentence : '');
  }
  function requestModelRetry(runId) {
    var pick = $('modelPick');
    if (!pick || pick.disabled) {
      toast('Connect a model provider first — opening Providers', true);
      openSettings('providers');
      return;
    }
    S.retryModelFor = runId;
    openModelMenu();
    toast('Pick a model — the task will continue automatically.');
  }

  function pollRun(runId) {
    if (S.active !== runId) return;
    api('/api/runs/' + runId).then(function (session) {
      var sess = S.sessions[runId];
      if (!sess || S.active !== runId) return;
      S.pollFailures = 0;
      retainUsageEstimate(sess, session);
      sess.session = session;
      if (typeof persistOfflineMainRun === 'function') persistOfflineMainRun(runId);
      homeRunProjectLabel();
      renderCoworkCodingSource(session);
      sess.taggedFolders = session.taggedFolders || [];
      sess.writableFolders = session.writableFolders || [];
      renderTaggedFolders(runId);
      renderContextCard(runId);
      renderRunStatus(runId);
      notifyRunOutcome(runId, session);
      // A resumed run replays the whole history over SSE, re-creating tool
      // cards from earlier interrupted runs in the "working" state — those
      // suppress the thinking/reasoning/responding indicator for the entire
      // run. Keep sweeping anything that predates this run's start (5s clock-
      // skew margin); the run's own live tool cards are left alone.
      if (sess.runStartedAtMs) interruptWorkingToolRows(sess, sess.runStartedAtMs - 5000);
      // On opening a persisted task, place its model in the composer. That
      // makes continuing it stable; a later picker change is deliberate and
      // is sent as a one-session model override.
      // EXCEPT when the last attempt failed on billing: yanking the picker
      // back to the dead paid model would silently eat the user's free-model
      // recovery — leave the composer alone so their selection stands.
      var billingFail = !!(session.error && /(401|no credits|insufficient balance|billing|usage (?:limit|cap)|quota (?:exceeded|exhausted)|insufficient[_ -]quota|purchase more credits)/i.test(session.error));
      if (!sess.modelSynced && !sess.modelOverride && session.provider && session.model && !billingFail) {
        var sessionModel = session.provider + '::' + session.model;
        if (modelInfo(sessionModel)) {
          S.sel.model = sessionModel;
          var picker = $('model');
          if (picker) picker.value = sessionModel;
          syncModelLabel();
          updateAttachState();
          updateModelMeta();
        }
        sess.modelSynced = true;
      }
      // Session mode is durable. Never infer chat mode from an empty ledger:
      // a task can fail before it has planned anything and still be a task.
      sess.chatish = session.mode === 'chat';
      settleApproach(sess, session);
      renderTopbar();
      renderApprovals(runId, session);
      renderPlanReview(runId, session);
      renderQuestions(runId, session);
      renderConnectionRequest(runId, session);
      renderErrorCard(runId, session);
      if (typeof updateStageDotRail === 'function') updateStageDotRail(runId);
      var summaryKey = session.report && JSON.stringify([session.finishedAt, session.report]);
      if (sess.viewingStage == null && session.status !== 'running' && session.report && sess.summaryShown !== summaryKey) {
        appendSummary(runId, session);
        sess.summaryShown = summaryKey;
      }
      if (session.status === 'running') {
        sess.justOpened = false;
        if (!S.es) {
          connect(runId);
          S.poll = setInterval(function () { pollRun(runId); }, 1500);
        }
      }
      if (session.taskId) {
        api('/api/tasks/' + session.taskId).then(function (ledger) {
          var s2 = S.sessions[runId];
          if (s2 && S.active === runId) {
            s2.ledger = ledger;
            renderRunSide(runId);
            renderContextCard(runId);
            renderComposerTodos(runId);
            if (s2.chatish) { var pp = $('progress'); if (pp) pp.style.display = 'none'; } else updateProgress(ledger);
          }
        }).catch(function () {});
      } else renderRunSide(runId);
      if (session.status === 'waiting_for_model') {
        interruptWorkingToolRows(sess, undefined);
        var retryAt = session.modelRecovery && session.modelRecovery.nextRetryAt;
        var retrySeconds = retryAt ? Math.max(0, Math.ceil((Date.parse(retryAt) - Date.now()) / 1000)) : 0;
        setWorking('Waiting for the model — retrying automatically' + (retrySeconds ? ' in ' + retrySeconds + 's' : '') + '…');
        updateSendState();
        renderSidebar();
      } else if (session.status !== 'running') {
        retireAbubble(sess);
        closeThought(runId);
        interruptWorkingToolRows(sess, undefined);
        setWorking(null);
        if (S.es && sess.historyReady) { try { S.es.close(); } catch (e) {} S.es = null; }
        S.reconnecting = false;
        if (S.poll) { clearInterval(S.poll); S.poll = null; }
        renderSidebar();
      }
    }).catch(function () {
      // Silent network death used to leave the spinner forever. Count and
      // surface it; SSE onerror handles the visible reconnect state.
      S.pollFailures = (S.pollFailures || 0) + 1;
      if (S.pollFailures === 3) toast('Connection issues — retrying…', true);
    });
  }

  // Keep a stopped run discoverable without echoing the full provider error
  // into the conversation. Details contains the actionable error and retry
  // guidance; the stream only needs a quiet state marker.
  function renderErrorCard(runId, session) {
    var stream = $('stream');
    var sess = S.sessions[runId];
    if (!stream || !sess) return;
    var key = session && session.error ? String(session.error) : '';
    var existing = stream.querySelector('.run-stop-note');
    if (!key || session.status === 'running' || session.status === 'waiting_for_model' ||
        (session.status === 'blocked' && /interrupted by an application restart/i.test(key))) {
      if (existing) existing.remove();
      sess.errShownKey = '';
      return;
    }
    if (sess.errShownKey === key && existing) return;
    if (existing) existing.remove();
    sess.errShownKey = key;
    var div = document.createElement('div');
    div.className = 'run-stop-note';
    var isCreditsErr = /(?:no credits|insufficient balance|insufficient credits|out of credits|purchase more credits|\b402\b)/i.test(key) ||
      Boolean((session && session.provider && /pikrouter|pikprovider/i.test(session.provider) || (typeof window !== 'undefined' && window.__pikRouterActive)) && /billing|quota|credits/i.test(key));
    var failure = failureSummary(key);
    // A stopped run is a recovery moment, not a dead end. Offer the two actions
    // that actually move: top up if it is billing, or switch model and continue
    // the same task. Details stays available for the raw provider error.
    var actions = '';
    if (isCreditsErr) actions += '<button type="button" class="btn dark" data-stop-topup>Top up credits</button>';
    if (failure.canSwitchModel) actions += '<button type="button" class="btn ' + (isCreditsErr ? 'ghost' : 'dark') + '" data-stop-retry>Switch model &amp; retry</button>';
    actions += '<button type="button" class="btn ghost" data-stop-details>Details</button>';
    var stopLead = (session.status === 'aborted' || session.status === 'cancelled') ? 'Run stopped' : 'Run needs attention';
    div.innerHTML = '<span>' + stopLead + ' — ' + esc(failure.title) + '.</span><span class="run-stop-actions">' + actions + '</span>';
    var topup = div.querySelector('[data-stop-topup]');
    if (topup) topup.onclick = function () { if (typeof openPikRouterTopup === 'function') openPikRouterTopup(); };
    var retry = div.querySelector('[data-stop-retry]');
    if (retry) retry.onclick = function () { requestModelRetry(runId); };
    var details = div.querySelector('[data-stop-details]');
    if (details) details.onclick = function () { if (typeof openToolPanel === 'function') openToolPanel('state'); };
    var w = $('working');
    if (w) stream.insertBefore(div, w); else stream.appendChild(div);
    stickScroll(stream, true);
  }
