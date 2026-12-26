

  function openRunTagPicker(runId) {
    var modal = document.createElement('div');
    modal.className = 'modal cw-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Tag project, folder, or file');
    modal.innerHTML =
      '<div class="box"><div class="bar"><span style="font-weight:600;font-size:13.5px">Tag project, folder, or file</span><span style="flex:1"></span><button type="button" class="btn ghost" id="runTagClose">Close</button></div>' +
      '<div class="cw-body">' +
        '<div id="runTagTabs" style="display:flex;gap:6px;margin-bottom:8px" hidden>' +
          '<button type="button" class="cw-fd-btn" id="runTagOnline">Online folders</button>' +
          '<button type="button" class="cw-fd-btn" id="runTagLocal">Local PC folders</button>' +
        '</div>' +
        '<input type="search" id="runTagSearch" placeholder="Filter projects or files…" aria-label="Filter projects or files" style="width:100%;margin-bottom:8px">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">' +
          '<div class="meta" id="runTagCrumb" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Added projects</div>' +
          '<div style="display:flex;gap:6px;flex:none">' +
            '<button type="button" class="cw-fd-btn" id="runTagBack" hidden>Back</button>' +
            '<button type="button" class="cw-fd-btn is-primary" id="runTagCurrent" hidden>Tag this folder</button>' +
          '</div>' +
        '</div>' +
        '<div id="runTagList" style="max-height:320px;overflow:auto;border:1px solid var(--border);border-radius:10px;background:var(--card2)"></div>' +
      '</div></div>';
    document.body.appendChild(modal);
    var state = { projects: [], source: 'online', project: null, rel: '', entries: [], loading: true, error: '', query: '' };
    function joinChild(root, rel) {
      var r = String(root || '').trim(), c = String(rel || '').trim().replace(/^[/\\]+|[/\\]+$/g, '');
      if (!c) return r;
      return (r.indexOf('\\') >= 0 || /^[a-zA-Z]:/.test(r))
        ? r.replace(/[/\\]+$/, '') + '\\' + c.replace(/\//g, '\\')
        : (r === '/' ? '' : r.replace(/\/+$/, '')) + '/' + c.replace(/\\/g, '/');
    }
    function normKey(p) { return String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); }
    function taggedMap() {
      var sess = S.sessions[runId], list = (sess && (sess.taggedFolders || (sess.session && sess.session.taggedFolders))) || [], map = Object.create(null);
      list.forEach(function (p) { if (p) map[normKey(p)] = true; });
      return map;
    }
    function tagTarget(targetPath) {
      api('/api/runs/' + encodeURIComponent(runId) + '/folders', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: targetPath })
      }).then(function (data) {
        var sess = S.sessions[runId];
        if (sess) {
          sess.taggedFolders = data.folders || [];
          sess.writableFolders = data.writableFolders || [];
          if (sess.session) sess.session.taggedFolders = data.folders || [];
          if (sess.session) sess.session.writableFolders = data.writableFolders || [];
        }
        if (S.active === runId && typeof renderTaggedFolders === 'function') renderTaggedFolders(runId);
        toast('Tagged for read-only reference');
        render();
      }).catch(function (error) { toast((error && error.message) || 'Could not tag item.', true); });
    }
    function openDir(proj, rel) {
      state.project = proj; state.rel = String(rel || '').replace(/^\/+|\/+$/g, ''); state.loading = true; state.error = ''; state.entries = []; state.query = '';
      var inp = modal.querySelector('#runTagSearch'); if (inp) inp.value = '';
      render();
      api('/api/mobile/files?root=' + encodeURIComponent(proj.path) + '&path=' + encodeURIComponent(state.rel)).then(function (d) {
        if (state.project !== proj) return;
        state.loading = false;
        state.entries = Array.isArray(d && d.entries) ? d.entries.slice() : [];
        state.entries.sort(function (a, b) {
          if (Boolean(b.directory) !== Boolean(a.directory)) return b.directory ? 1 : -1;
          return String(a.name || '').toLowerCase().localeCompare(String(b.name || '').toLowerCase());
        });
        render();
      }).catch(function (e) { if (state.project !== proj) return; state.loading = false; state.error = (e && e.message) || 'Could not load folder.'; render(); });
    }
    function render() {
      var listEl = modal.querySelector('#runTagList'), crumbEl = modal.querySelector('#runTagCrumb'), backEl = modal.querySelector('#runTagBack'), curEl = modal.querySelector('#runTagCurrent');
      var tabsEl = modal.querySelector('#runTagTabs'), tOn = modal.querySelector('#runTagOnline'), tLoc = modal.querySelector('#runTagLocal');
      var tagged = taggedMap(), hasLocal = state.projects.some(function (p) { return Boolean(p && p.localPc); });
      if (tabsEl) tabsEl.hidden = Boolean(state.project) || !hasLocal;
      if (tOn && tLoc) { tOn.className = 'cw-fd-btn' + (state.source === 'online' ? ' is-primary' : ''); tLoc.className = 'cw-fd-btn' + (state.source === 'local' ? ' is-primary' : ''); }
      if (backEl) backEl.hidden = !state.project;
      if (curEl) {
        if (state.project) {
          var full = joinChild(state.project.path, state.rel), done = Boolean(tagged[normKey(full)]);
          curEl.hidden = false; curEl.disabled = done; curEl.textContent = done ? 'Tagged' : 'Tag this folder';
        } else curEl.hidden = true;
      }
      var q = String(state.query || '').trim().toLowerCase();
      if (!state.project) {
        crumbEl.textContent = hasLocal ? (state.source === 'local' ? 'Local PC projects' : 'Online projects') : 'Added projects';
        if (state.loading) { listEl.innerHTML = '<div class="meta" style="padding:12px">Loading added projects…</div>'; return; }
        if (state.error) { listEl.innerHTML = '<div class="meta" style="padding:12px;color:var(--err)">' + esc(state.error) + '</div>'; return; }
        var filtered = state.projects.filter(function (p) {
          if (hasLocal && state.source === 'local' && !p.localPc) return false;
          if (hasLocal && state.source === 'online' && p.localPc) return false;
          return !q || String(p.name || '').toLowerCase().indexOf(q) >= 0 || String(p.path || '').toLowerCase().indexOf(q) >= 0;
        });
        if (!filtered.length) { listEl.innerHTML = '<div class="meta" style="padding:14px">No added projects available to tag.</div>'; return; }
        listEl.innerHTML = filtered.map(function (p, i) {
          var done = Boolean(tagged[normKey(p.path)]);
          return '<div class="frow" style="justify-content:space-between;gap:8px;padding:8px 10px">' +
            '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;cursor:pointer" data-rt-open="' + i + '"><span class="ico">' + icon('folder') + '</span><span style="min-width:0"><strong style="display:block;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name || p.path) + '</strong><small style="display:block;font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.path) + '</small></span></div>' +
            '<div style="display:flex;gap:6px;flex:none"><button type="button" class="cw-fd-btn" data-rt-open="' + i + '">Open</button><button type="button" class="cw-fd-btn' + (done ? '' : ' is-primary') + '" data-rt-tag="' + i + '"' + (done ? ' disabled' : '') + '>' + (done ? 'Tagged' : 'Tag') + '</button></div></div>';
        }).join('');
        listEl.querySelectorAll('[data-rt-open]').forEach(function (el) { el.onclick = function () { var p = filtered[Number(el.getAttribute('data-rt-open'))]; if (p) openDir(p, ''); }; });
        listEl.querySelectorAll('[data-rt-tag]').forEach(function (el) { el.onclick = function () { var p = filtered[Number(el.getAttribute('data-rt-tag'))]; if (p) tagTarget(p.path); }; });
        return;
      }
      crumbEl.textContent = state.project.name + (state.rel ? ' / ' + state.rel : '');
      if (state.loading) { listEl.innerHTML = '<div class="meta" style="padding:12px">Loading files…</div>'; return; }
      if (state.error) { listEl.innerHTML = '<div class="meta" style="padding:12px;color:var(--err)">' + esc(state.error) + '</div>'; return; }
      var items = state.entries.filter(function (e) { return !q || String(e.name || '').toLowerCase().indexOf(q) >= 0; });
      if (!items.length) { listEl.innerHTML = '<div class="meta" style="padding:14px">No matching items in this folder.</div>'; return; }
      listEl.innerHTML = items.map(function (entry, i) {
        var full = joinChild(state.project.path, entry.path || (state.rel ? state.rel + '/' + entry.name : entry.name)), done = Boolean(tagged[normKey(full)]);
        return '<div class="frow" style="justify-content:space-between;gap:8px;padding:7px 10px">' +
          '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;' + (entry.directory ? 'cursor:pointer' : '') + '"' + (entry.directory ? ' data-rt-sub="' + i + '"' : '') + '><span class="ico">' + icon(entry.directory ? 'folder' : 'file') + '</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px">' + esc(entry.name) + '</span></div>' +
          '<div style="display:flex;gap:6px;flex:none">' + (entry.directory ? '<button type="button" class="cw-fd-btn" data-rt-sub="' + i + '">Open</button>' : '') + '<button type="button" class="cw-fd-btn' + (done ? '' : ' is-primary') + '" data-rt-tag-entry="' + i + '"' + (done ? ' disabled' : '') + '>' + (done ? 'Tagged' : 'Tag') + '</button></div></div>';
      }).join('');
      listEl.querySelectorAll('[data-rt-sub]').forEach(function (el) { el.onclick = function () { var item = items[Number(el.getAttribute('data-rt-sub'))]; if (item && item.directory) openDir(state.project, item.path || (state.rel ? state.rel + '/' + item.name : item.name)); }; });
      listEl.querySelectorAll('[data-rt-tag-entry]').forEach(function (el) { el.onclick = function () { var item = items[Number(el.getAttribute('data-rt-tag-entry'))]; if (item) tagTarget(joinChild(state.project.path, item.path || (state.rel ? state.rel + '/' + item.name : item.name))); }; });
    }
    modal.querySelector('#runTagClose').onclick = function () { modal.remove(); };
    modal.querySelector('#runTagOnline').onclick = function () { state.source = 'online'; render(); };
    modal.querySelector('#runTagLocal').onclick = function () { state.source = 'local'; render(); };
    modal.querySelector('#runTagSearch').oninput = function (e) { state.query = e.target.value || ''; render(); };
    modal.querySelector('#runTagBack').onclick = function () {
      if (!state.project) return;
      if (!state.rel) { state.project = null; state.entries = []; render(); }
      else openDir(state.project, state.rel.indexOf('/') >= 0 ? state.rel.slice(0, state.rel.lastIndexOf('/')) : '');
    };
    modal.querySelector('#runTagCurrent').onclick = function () { if (state.project) tagTarget(joinChild(state.project.path, state.rel)); };
    render();
    api('/api/projects').then(function (d) {
      state.loading = false;
      state.projects = Array.isArray(d && d.projects) ? d.projects : [];
      var hasOnline = state.projects.some(function (p) { return p && !p.localPc; });
      var hasLocal = state.projects.some(function (p) { return Boolean(p && p.localPc); });
      if (!hasOnline && hasLocal) state.source = 'local';
      render();
    }).catch(function (e) { state.loading = false; state.error = (e && e.message) || 'Could not load projects.'; render(); });
  }

  function openFolderBrowser(mode,targetPath,onPicked) {
    if (mode === 'tag' && S.active !== 'home' && !onPicked) {
      openRunTagPicker(S.active);
      return;
    }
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