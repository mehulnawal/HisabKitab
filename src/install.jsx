import React, { useState, useSyncExternalStore } from 'react';
import { Modal } from './components.jsx';
import { Icon } from './icons.jsx';

let promptEvent = null;
let installed = window.matchMedia('(display-mode: standalone)').matches || Boolean(navigator.standalone);
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  notify();
});
window.addEventListener('appinstalled', () => {
  promptEvent = null;
  installed = true;
  notify();
});
window.matchMedia('(display-mode: standalone)').addEventListener('change', event => {
  installed = event.matches || Boolean(navigator.standalone);
  notify();
});
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => installed ? 'installed' : promptEvent ? 'ready' : 'manual';

export function InstallApp() {
  const state = useSyncExternalStore(subscribe, snapshot);
  const [help, setHelp] = useState(false);
  const [failed, setFailed] = useState(false);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  async function install() {
    if (!promptEvent) { setHelp(true); return; }
    const event = promptEvent;
    promptEvent = null;
    notify();
    try { await event.prompt(); await event.userChoice; }
    catch { setFailed(true); setHelp(true); }
  }
  if (state === 'installed') return null;
  return <>
    <button type="button" className="secondary install-button" onClick={install}>
      <Icon name="download" size={19} /> Install app
    </button>
    {help && <Modal title="Install Hisab Kitab" onClose={() => { setHelp(false); setFailed(false); }}>
      <div className="modal-body form-stack">
        {failed && <p className="muted">The install prompt was unavailable. You can use the browser menu.</p>}
        {ios ? <p>Open this site in Safari, tap Share, then Add to Home Screen. Enable Open as Web App if shown, then tap Add.</p>
          : <p>Open your browser menu and choose Install app or Add to Home screen. In Chrome on Android, look in the three-dot menu.</p>}
        <button className="primary full" onClick={() => { setHelp(false); setFailed(false); }}>Done</button>
      </div>
    </Modal>}
  </>;
}
