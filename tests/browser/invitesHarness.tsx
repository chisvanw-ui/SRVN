import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BulkInvitePanel } from '../../src/components/admin/BulkInvitePanel';
import { inviteDocumentId } from '../../src/domain/invitationPolicy';
import type { BulkInviteRow, BulkInviteSettings } from '../../src/domain/bulkInvitations';
import type { CloudUserInvite } from '../../src/lib/cloudStore';
import '../../src/index.css';

// Explicitly isolated browser fixture: no Firebase, SMTP or backend network calls.
const people = Array.from({ length: 15 }, (_, index) => `Nhân sự ${index + 1} <staff${String(index + 1).padStart(2, '0')}@example.test>`);
const fixtureState = {
  input: people.join('\n'), calls: {} as Record<string, number>, created: [] as string[],
  active: 0, maxActive: 0, busy: false, actorId: 'fixture-admin-a',
};
(window as any).__bulkInviteTest = fixtureState;

function InvitationsHarness() {
  const [invites, setInvites] = useState<CloudUserInvite[]>([]);
  const [lang, setLang] = useState<'vi' | 'en'>('vi');
  const [actorId, setActorId] = useState('fixture-admin-a');
  const actorRef = useRef(actorId);
  actorRef.current = actorId;
  const createInvite = async (row: BulkInviteRow, settings: BulkInviteSettings): Promise<CloudUserInvite> => {
    fixtureState.calls[row.email] = (fixtureState.calls[row.email] || 0) + 1;
    fixtureState.active += 1;
    fixtureState.maxActive = Math.max(fixtureState.maxActive, fixtureState.active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (row.email === 'staff08@example.test' && fixtureState.calls[row.email] === 1) {
        throw Object.assign(new Error('Intentional isolated fixture failure; retry this row.'), { code: 'unavailable' });
      }
      fixtureState.created.push(row.email);
      return {
        inviteId: inviteDocumentId(row.email), inviteCode: `SR-FIXTURE${row.lineNumber.toString().padStart(3, '0')}`,
        email: row.email, displayName: row.displayName, departmentId: settings.departmentId,
        role: settings.role, managerId: settings.managerId, status: 'PENDING', invitedBy: actorId,
        expiresAt: '2099-12-31T12:00:00.000Z',
      };
    } finally { fixtureState.active -= 1; }
  };

  return <main className="min-h-screen bg-slate-100 p-3 sm:p-8 text-slate-900">
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="font-bold text-xl">Bulk invitation fixture</h1>
      <div className="flex flex-wrap gap-3">
        <button type="button" data-testid="fixture-language" onClick={() => setLang((value) => value === 'vi' ? 'en' : 'vi')}>VI / EN</button>
        <button type="button" data-testid="fixture-switch-actor" onClick={() => {
          const next = actorId === 'fixture-admin-a' ? 'fixture-admin-b' : 'fixture-admin-a';
          fixtureState.actorId = next; actorRef.current = next; setActorId(next);
        }}>Switch fixture actor</button>
      </div>
      <BulkInvitePanel
        actorId={actorId} canManage lang={lang}
        settings={{ role: 'sales_executive', departmentId: 'dept-sales', managerId: 'fixture-manager', expiresInDays: 7 }}
        departmentName="Phòng Kinh doanh"
        directory={[{ uid: 'fixture-manager', displayName: 'Quản lý kiểm thử', role: 'sales_manager', status: 'ACTIVE' }]}
        existingInvites={invites}
        isSessionCurrent={() => actorRef.current === actorId}
        createInvite={createInvite}
        onCreated={(invite) => setInvites((previous) => [...previous.filter((item) => item.inviteId !== invite.inviteId), invite])}
        onBusyChange={(busy) => { fixtureState.busy = busy; }}
      />
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<InvitationsHarness />);
