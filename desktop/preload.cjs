const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gituDesktop', {
  openProjectFolder: (folderPath) => ipcRenderer.invoke('gitu:open-project-folder', folderPath),
  pickProjectFolder: () => ipcRenderer.invoke('gitu:pick-project-folder'),
  openAppSignIn: (url) => ipcRenderer.invoke('gitu:open-app-sign-in', url),
  openAuthBrowser: (url) => ipcRenderer.invoke('gitu:open-auth-browser', url),
  phoneAccess: () => ipcRenderer.invoke('gitu:phone-access'),
  allowPhoneAccess: () => ipcRenderer.invoke('gitu:allow-phone-access'),
  cloudAgent: {
    status: () => ipcRenderer.invoke('gitu:cloud-agent:status'),
    refresh: () => ipcRenderer.invoke('gitu:cloud-agent:refresh'),
    connect: (vpsId) => ipcRenderer.invoke('gitu:cloud-agent:connect', vpsId),
    switchToLocal: () => ipcRenderer.invoke('gitu:cloud-agent:switch-local'),
    claimFree: (params) => ipcRenderer.invoke('gitu:cloud-agent:claim-free', params),
    buy: (params) => ipcRenderer.invoke('gitu:cloud-agent:buy', params),
    verifyOrder: (reference) => ipcRenderer.invoke('gitu:cloud-agent:verify-order', reference),
    setAutoConnect: (enabled) => ipcRenderer.invoke('gitu:cloud-agent:set-auto-connect', enabled),
    openTopup: () => ipcRenderer.invoke('gitu:cloud-agent:open-topup'),
    openModePicker: () => ipcRenderer.invoke('gitu:cloud-agent:open-mode-picker'),
    signOut: () => ipcRenderer.invoke('gitu:cloud-agent:sign-out'),
    serverStatus: () => ipcRenderer.invoke('gitu:cloud-agent:server-status'),
  },
  localPc: {
    status: () => ipcRenderer.invoke('gitu:local-pc:status'),
    updatePolicy: (patch) => ipcRenderer.invoke('gitu:local-pc:update-policy', patch),
    pickFolder: () => ipcRenderer.invoke('gitu:local-pc:pick-folder'),
    reconnect: () => ipcRenderer.invoke('gitu:local-pc:reconnect'),
    disconnect: () => ipcRenderer.invoke('gitu:local-pc:disconnect'),
  },
  dock: {
    status: () => ipcRenderer.invoke('gitu:dock:status'),
    setEnabled: (enabled) => ipcRenderer.invoke('gitu:dock:set-enabled', enabled),
    setEdge: (edge) => ipcRenderer.invoke('gitu:dock:set-edge', edge),
    openChat: (payload) => ipcRenderer.invoke('gitu:dock:open-chat', payload),
    refresh: () => ipcRenderer.invoke('gitu:dock:refresh'),
  },
  hostHud: {
    open: (payload) => ipcRenderer.invoke('gitu:host-hud:open', payload),
    close: () => ipcRenderer.invoke('gitu:host-hud:close'),
    status: () => ipcRenderer.invoke('gitu:host-hud:status'),
  },
});

// The main process validates the sender for both appearance and sign-in.
window.addEventListener('DOMContentLoaded', () => {
  let previous;
  const syncTheme = () => {
    const theme = document.documentElement.getAttribute('data-theme');
    if ((theme === 'light' || theme === 'dark') && theme !== previous) {
      previous = theme;
      ipcRenderer.send('gitu:theme', theme);
    }
  };
  new MutationObserver(syncTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  syncTheme();
}, { once: true });
