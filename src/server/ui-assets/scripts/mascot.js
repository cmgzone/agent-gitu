(function () {
  var p = (window.location && window.location.pathname || '').replace(/\/+$/, '') || '/';
  if (p === '/inbox') return;
  var avatar = document.getElementById('mascotAvatar');
  if (!avatar) return;
  var nameEl = document.getElementById('mascotName');
  var MODES = {
    thinking: ['thinking', 'ponder'],
    speaking: ['speaking', 'speak'],
    reading: ['focused', 'read'],
    searching: ['focused', 'search'],
    coding: ['focused', 'type'],
    testing: ['focused', 'run'],
    browsing: ['focused', 'orbit'],
    celebrate: ['happy', 'celebrate'],
    shield: ['surprised', 'nod'],
    shoot: ['surprised', 'shake'],
    walk: ['idle', 'bounce'],
    idle: ['idle', null]
  };
  var mode = '';
  function apply(next) {
    if (next === mode) return;
    mode = next;
    var state = MODES[mode] || MODES.idle;
    avatar.setAttribute('expression', state[0]);
    if (state[1]) avatar.playMove(state[1], true);
    else avatar.stopMove();
    if (nameEl) nameEl.style.opacity = '1';
  }
  window.__mascot = { setMode: function (m) { apply(Object.prototype.hasOwnProperty.call(MODES, m) ? m : 'idle'); } };
  apply('idle');
})();
