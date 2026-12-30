import React, { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DocumentsModule } from '../../src/modules/DocumentsModule';
import { WorkspaceChatPanel } from '../../src/components/chat/WorkspaceChatPanel';
import { SunriseConnectModule } from '../../src/components/connect/SunriseConnectModule';
import { PrivateFilesFixtureProvider, resetFixtureIdentity } from './privateFilesContext';
import '../../src/index.css';

if (!['127.0.0.1', 'localhost'].includes(location.hostname) || location.pathname !== '/tests/browser/private-files.html') {
  throw new Error('Private-file UI fixtures require the isolated loopback test page.');
}
resetFixtureIdentity();
function Harness() {
  const [view, setView] = useState<'documents' | 'team' | 'connect'>('documents');
  return <PrivateFilesFixtureProvider><main className="min-h-screen bg-slate-100 p-4 text-slate-900">
    <h1 className="text-lg font-semibold">Private originals — isolated rendered UI fixture</h1>
    <nav className="my-3 flex gap-3">{(['documents', 'team', 'connect'] as const).map((mode) =>
      <button type="button" key={mode} data-testid={'fixture-view-' + mode} onClick={() => setView(mode)}
        className="rounded bg-slate-800 px-3 py-1 text-white">{mode}</button>)}</nav>
    <section data-testid="private-files-view" className="min-h-[650px]">
      {view === 'documents' ? <DocumentsModule /> : view === 'team' ? <WorkspaceChatPanel /> : <SunriseConnectModule />}
    </section>
  </main></PrivateFilesFixtureProvider>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Harness /></StrictMode>);
