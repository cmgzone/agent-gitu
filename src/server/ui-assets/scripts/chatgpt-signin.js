  function showSubscriptionSignIn(container, result, options) {
    options = options || {};
    var providerLabel = options.providerLabel || 'ChatGPT';
    var eyebrow = options.eyebrow || ('CONNECT ' + providerLabel.toUpperCase());
    var statusEndpoint = options.statusEndpoint || '/api/chatgpt/auth';
    var codeEndpoint = options.codeEndpoint || '';
    if (container.chatgptSignInStop) container.chatgptSignInStop();
    var previous = container.querySelector('.chatgpt-signin');
    if (previous) previous.remove();
    if (result && result.alreadySignedIn) { if (options.onConnected) options.onConnected(); return; }
    var authUrl = (result && (result.url || result.authUrl)) || '';
    var needsCode = Boolean(result && result.needsCode && codeEndpoint);
    var card = document.createElement('section');
    card.className = 'chatgpt-signin'; card.setAttribute('aria-label', 'Connect your ' + providerLabel + ' account');
    var bodyHtml = '<div class="chatgpt-signin-eyebrow">' + esc(eyebrow) + '</div><h3>Finish signing in</h3>';
    if (result && result.userCode) {
      bodyHtml += '<p>Your sign-in code is right here. You do not need a terminal.</p>' +
        '<label class="chatgpt-signin-label">Your one-time code<input class="chatgpt-signin-code" aria-label="Your one-time sign-in code" readonly autocomplete="off" spellcheck="false"></label>' +
        '<div class="chatgpt-signin-actions"><button type="button" class="btn ghost" data-copy-code>Copy code</button>' +
        (authUrl ? '<a class="btn dark" data-open-signin target="_blank" rel="noopener">Open ' + esc(providerLabel) + '</a>' : '') + '</div>' +
        '<ol><li>Copy the code above.</li><li>Open ' + esc(providerLabel) + ' and paste it into the code boxes.</li><li>Approve access, then return here. We will connect automatically.</li></ol>';
    } else if (needsCode) {
      var instText = (result && result.instructions)
        ? '<p>' + esc(result.instructions) + '</p>'
        : '<p>1. Open ' + esc(providerLabel) + ' to sign in.<br>2. If the browser ends on a <code>127.0.0.1</code> page that cannot connect, copy the full URL from the address bar (or the code shown) and paste it below.</p>';
      bodyHtml += instText +
        (authUrl ? '<div class="chatgpt-signin-actions"><a class="btn dark" data-open-signin target="_blank" rel="noopener">Open ' + esc(providerLabel) + '</a></div>' : '') +
        '<div class="chatgpt-signin-actions" style="margin-top:10px">' +
          '<input class="chatgpt-signin-paste" data-paste-code placeholder="Paste authorization code or http://127.0.0.1:... callback URL" autocomplete="off" spellcheck="false" style="flex:1;min-width:180px">' +
          '<button type="button" class="btn dark" data-submit-code>Verify &amp; connect</button>' +
        '</div>';
    } else {
      bodyHtml += '<p>Open ' + esc(providerLabel) + ', approve access to your subscription, then return here.</p>' +
        (authUrl ? '<div class="chatgpt-signin-actions"><a class="btn dark" data-open-signin target="_blank" rel="noopener">Open ' + esc(providerLabel) + '</a></div>' : '') +
        (codeEndpoint
          ? '<details style="margin-top:10px"><summary class="meta" style="cursor:pointer">Paste authorization code manually</summary>' +
            '<div class="chatgpt-signin-actions" style="margin-top:8px">' +
              '<input class="chatgpt-signin-paste" data-paste-code placeholder="Paste authorization code or redirect URL" autocomplete="off" spellcheck="false" style="flex:1;min-width:180px">' +
              '<button type="button" class="btn dark" data-submit-code>Verify &amp; connect</button>' +
            '</div></details>'
          : '');
    }
    bodyHtml += '<p class="chatgpt-signin-status" role="status" aria-live="polite">Waiting for you to approve in ' + esc(providerLabel) + '…</p>' +
      '<button type="button" class="btn ghost" data-retry-signin hidden>Try again</button>';
    card.innerHTML = bodyHtml;

    var status = card.querySelector('.chatgpt-signin-status');
    var code = card.querySelector('.chatgpt-signin-code');
    var copy = card.querySelector('[data-copy-code]');
    var link = card.querySelector('[data-open-signin]');
    var pasteInput = card.querySelector('[data-paste-code]');
    var submitBtn = card.querySelector('[data-submit-code]');
    if (link && authUrl) link.href = authUrl;
    if (code) code.value = result.userCode;
    if (copy) copy.onclick = function () {
      code.focus(); code.select();
      Promise.resolve().then(function () { return navigator.clipboard.writeText(result.userCode); }).then(function () {
        copy.textContent = 'Copied'; status.textContent = 'Code copied. Open ' + providerLabel + ', then paste it into the code boxes.';
      }).catch(function () { status.textContent = 'The code is selected. Use Copy on your device, then open ' + providerLabel + '.'; });
    };
    if (submitBtn && pasteInput && codeEndpoint) {
      submitBtn.onclick = function () {
        var val = String(pasteInput.value || '').trim();
        if (!val) { status.textContent = 'Paste the authorization code first.'; pasteInput.focus(); return; }
        submitBtn.disabled = true;
        submitBtn.textContent = 'Connecting…';
        status.textContent = 'Completing ' + providerLabel + ' sign-in…';
        api(codeEndpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ loginId: (result && result.loginId) || '', code: val }),
        }).then(function (resp) {
          if (resp && resp.loggedIn) {
            stop(); card.dataset.state = 'connected';
            card.innerHTML = '<h3>' + esc(providerLabel) + ' connected</h3><p role="status">You are ready to use your ' + esc(providerLabel) + ' subscription in Agent Gitu.</p>';
            if (options.onConnected) options.onConnected();
          } else {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Verify & connect';
            status.textContent = 'Could not verify code. Try again.';
          }
        }).catch(function (err) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Verify & connect';
          status.textContent = (err && err.message) || 'Verification failed.';
        });
      };
    }

    container.appendChild(card);
    card.scrollIntoView({ block: 'start', behavior: 'instant' });
    var timer, stopped = false, deadline = Date.now() + 5 * 60 * 1000;
    function stop() { stopped = true; clearTimeout(timer); }
    container.chatgptSignInStop = stop;
    function expired() {
      stop(); card.dataset.state = 'expired';
      status.textContent = 'This sign-in attempt ended. Try again.';
      if (copy) copy.disabled = true;
      if (link) link.hidden = true;
      var retry = card.querySelector('[data-retry-signin]'); retry.hidden = false;
      retry.onclick = function () { if (options.onRetry) options.onRetry(); };
      if (options.onEnded) options.onEnded();
    }
    function poll() {
      if (stopped || !card.isConnected) { stop(); return; }
      if (Date.now() >= deadline) { expired(); return; }
      api(statusEndpoint).then(function (state) {
        if (stopped || !card.isConnected) return;
        if (state && state.loggedIn) {
          stop(); card.dataset.state = 'connected';
          card.innerHTML = '<h3>' + esc(providerLabel) + ' connected</h3><p role="status">You are ready to use your ' + esc(providerLabel) + ' subscription in Agent Gitu.</p>';
          if (options.onConnected) options.onConnected();
          return;
        }
        if (state && state.loginPending === false) { expired(); return; }
        timer = setTimeout(poll, 2000);
      }).catch(function () { if (!stopped) timer = setTimeout(poll, 2000); });
    }
    timer = setTimeout(poll, 1500);
    if (!result.userCode && !needsCode && authUrl) window.open(authUrl, '_blank', 'noopener');
    return { stop: stop, card: card };
  }

  function showChatgptSignIn(container, result, options) {
    return showSubscriptionSignIn(container, result, Object.assign({
      providerLabel: 'ChatGPT',
      eyebrow: 'CONNECT CHATGPT',
      statusEndpoint: '/api/chatgpt/auth',
    }, options || {}));
  }
