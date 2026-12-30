import React, { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OsProvider, useOs } from '../../src/store/OsContext';
import { DocumentsModule } from '../../src/modules/DocumentsModule';
import { WorkspaceChatPanel } from '../../src/components/chat/WorkspaceChatPanel';
import { SunriseConnectModule } from '../../src/components/connect/SunriseConnectModule';
import { AdminModule } from '../../src/modules/AdminModule';
import { actor, fixtureTransport, put } from './privateFilesStoreTransport';
import '../../src/index.css';

if (location.hostname !== '127.0.0.1' || location.pathname !== '/tests/browser/private-files-store.html') {
  throw new Error('Real provider fixture must run on its isolated loopback page.');
}
localStorage.setItem('sunrise_business_os_ui_prefs', JSON.stringify({ lang: 'en', theme: 'light', season: 'default', highContrast: false, reducedMotion: true }));
put('chat_thread', { id: 'general', type: 'CHANNEL', channelKind: 'COMPANY', name: 'General', visibility: 'PUBLIC',
  participantIds: [actor.uid], adminIds: [actor.uid], createdBy: actor.uid, createdAt: '2026-12-29T00:00:00.000Z', companyId: 'sunrise-vn' } as { id: string }, false);

declare global { interface Window { __fileStoreTest: { os: ReturnType<typeof useOs>; transport: typeof fixtureTransport; signIn(): void; signOut(): void } } }
function SharedFxObserver() {
  const { state } = useOs();
  return <output data-testid="shared-fx-observer" className="block text-xs">
    {JSON.stringify({ eur: state.company.usdToCurrency.EUR, vnd: state.company.usdToCurrency.VND,
      jpy: state.company.usdToCurrency.JPY, eurToUsd: state.company.exchangeRatesToUsd.EUR })}
  </output>;
}
function Harness() {
  const os = useOs(); const [view, setView] = useState<'documents' | 'team' | 'connect' | 'admin'>('documents');
  window.__fileStoreTest = { os, transport: fixtureTransport,
    signIn() { fixtureTransport.replaceSession(true); os.syncCloudUser(actor); },
    signOut() { fixtureTransport.replaceSession(false); os.signOut(); } };
  return <main className="min-h-screen bg-slate-50 p-4 text-slate-900">
    <button data-testid="store-cloud-sign-in" onClick={() => window.__fileStoreTest.signIn()}>Sign in to isolated cloud</button>
    <p data-testid="store-cloud-state">{os.state.isAuthenticated ? 'SIGNED IN' : 'SIGNED OUT'} · {os.connectConnectionStatus}</p>
    <SharedFxObserver />
    <nav>{(['documents', 'team', 'connect', 'admin'] as const).map((name) => <button className="m-2 rounded bg-slate-900 px-4 py-2 text-white" key={name} data-testid={'file-store-view-' + name} onClick={() => setView(name)}>{name}</button>)}</nav>
    {view === 'documents' ? <DocumentsModule /> : view === 'team' ? <WorkspaceChatPanel /> : view === 'connect' ? <SunriseConnectModule /> : <AdminModule />}
  </main>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><OsProvider><Harness /></OsProvider></StrictMode>);
