

  function openFolderBrowser(mode,targetPath,onPicked) {
    S.browseInspect=mode==='inspect';
    S.browsePickCallback=typeof onPicked==='function'?onPicked:null;
    $('browseUse').hidden=S.browseInspect;
    S.browseTagRun = mode === 'tag' && S.active !== 'home' ? S.active : null;
    if ($('browseNewProject')) {
      $('browseNewProject').hidden = Boolean(S.browseInspect || S.browseTagRun || S.browsePickCallback);
      $('browseNewProject').onclick = function () {
        $('browseModal').hidden = true;
        if (typeof newProject === 'function') newProject('local');
      };
    }
    var pathForm = $('browsePathForm'), pathInput = $('browsePathInput');
    if (pathForm && pathInput) {
      pathForm.onsubmit = function (e) {
        e.preventDefault();
        var typed = pathInput.value.trim();
        browseTo(typed || '');
      };
    }
    if ($('browseClear')) {
      $('browseClear').hidden = Boolean(S.browseInspect || S.browseTagRun || S.browsePickCallback);
      $('browseClear').onclick = function () {
        S.settings.projectPath = '';
        S.lastProjectPath = '';
        if (typeof persist === 'function') persist();
        if (typeof updateProjChip === 'function') updateProjChip();
        api('/api/model-selection', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectPath: '' }) }).catch(function () {});
        if (typeof cwSyncActiveProject === 'function') cwSyncActiveProject('', '', true);
        if (typeof cwEnsure === 'function') { var cwState = cwEnsure(); if (cwState) cwState.projectCleared = true; }
        $('browseModal').hidden = true;
        toast('Switched to Default workspace (General)');
        if (S.active === 'home') openHome();
      };
    }
    $('browseTitle').textContent = S.browseInspect?'Project folder':S.browseTagRun ? 'Tag a read-only reference folder' : 'Choose a local folder';
    $('browseUse').textContent = S.browseTagRun ? 'Tag folder' : 'Use this folder';
    $('browseModal').hidden = false;
    var sess = S.browseTagRun && S.sessions[S.browseTagRun];
    browseTo(targetPath||(sess && sess.session && sess.session.projectPath) || effectiveProjectPath());
  }

  function browseTo(p, isFallback) {
    // Instant loading row: the list used to sit blank mid-navigation.
    var bl = $('browseList');
    if (bl) bl.innerHTML = '<div class="meta" style="padding:8px">loading…</div>';
    api('/api/browse?path=' + encodeURIComponent(p || '')).then(renderBrowser).catch(function (e) {
      if (!isFallback) { browseTo('', true); } else { toast(e.message, true); }
    });
  }

  function renderBrowser(d) {
    var box = $('browseList');
    var html = '';
    if (!d.atRoot && d.path) {
      html += '<div class="frow" data-up="1"><span class="ico">' + icon('back') + '</span><span style="color:var(--muted)">..</span></div>';
    }
    if (d.atRoot) html += '<div class="empty" style="padding:6px 10px">This computer — pick a drive</div>';
    html += (d.dirs || []).map(function (n) {
      var leaf = String(n).split(/[\\/]/).filter(Boolean).pop() || n;
      return '<div class="frow" data-dir="' + esc(n) + '" title="' + esc(n) + '"><span class="ico">' + icon('folder') + '</span>' + esc(leaf) + '</div>';
    }).join('');
    if (!d.atRoot && !(d.dirs || []).length) html += '<div class="empty" style="padding:6px 10px">no subfolders</div>';
    box.innerHTML = html;
    $('browseCrumb').textContent = d.atRoot ? 'This computer' : d.path;
    if ($('browsePathInput')) $('browsePathInput').value = d.atRoot ? '' : (d.path || '');
    $('browseProjChip').style.display = d.isProject ? '' : 'none';
    box.querySelectorAll('[data-dir]').forEach(function (el) {
      el.onclick = function () {
        // The server returns fully-joined native paths — navigate with them
        // as-is; never hand-concatenate separators here.
        browseTo(el.getAttribute('data-dir'));
      };
    });
    var up = box.querySelector('[data-up]');
    if (up) up.onclick = function () { browseTo(d.parent || ''); };
    $('browseUse').onclick = function () {
      if(S.browseInspect)return;
      if (d.atRoot || !d.path) { toast('Open a folder first', true); return; }
      if (S.browseTagRun) {
        var runId = S.browseTagRun;
        api('/api/runs/' + encodeURIComponent(runId) + '/folders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: d.path }) })
          .then(function (data) {
            var sess = S.sessions[runId];
            if (sess) {
              sess.taggedFolders = data.folders || [];
              sess.writableFolders = data.writableFolders || [];
              if (sess.session) sess.session.taggedFolders = data.folders || [];
              if (sess.session) sess.session.writableFolders = data.writableFolders || [];
            }
            if (S.active === runId) renderTaggedFolders(runId);
            $('browseModal').hidden = true;
            S.browseTagRun = null;
            toast('Folder tagged for read-only access');
          }).catch(function (error) { toast(error.message, true); });
        return;
      }
      if (S.browsePickCallback) {
        var cb = S.browsePickCallback;
        S.browsePickCallback = null;
        $('browseModal').hidden = true;
        cb(d.path);
        return;
      }
      api('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: d.path }) })
        .catch(function () {})
        .finally(function () {
          homeSelectProject({path:d.path,name:basename(d.path)});
          api('/api/model-selection', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectPath: d.path }) }).catch(function () {});
          if (typeof cwSyncActiveProject === 'function') cwSyncActiveProject(d.path, basename(d.path));
          var cards = $('homeProjectCards');
          if (cards) cards._markup = null;
          $('browseModal').hidden = true;
          toast('Project set to ' + d.path);
          if (typeof renderSidebar === 'function') renderSidebar();
          if (S.active === 'home') openHome();
        });
    };
  }