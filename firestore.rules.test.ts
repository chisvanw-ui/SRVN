import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('firestore.rules hardened security invariants', () => {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('starts with rules_version = 2 and default-deny catch-all', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain('match /{document=**}');
    expect(rules).toContain('allow read, write: if false;');
  });

  it('enforces verified email on bootstrapped admin and prevents unverified spoofing', () => {
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain("request.auth.token.email.lower() == 'chisvanw@gmail.com'");
  });

  it('isolates PII inside private subcollection restricted to owner or admin', () => {
    expect(rules).toContain('match /private/{docId}');
    expect(rules).toContain('request.auth.uid == userId || isAdmin()');
  });

  it('locks self-registration to sales_executive + PENDING status', () => {
    expect(rules).toContain("incoming().role == 'sales_executive' && incoming().status == 'PENDING'");
  });

  it('protects audit_logs as immutable append-only records', () => {
    expect(rules).toContain('match /audit_logs/{logId}');
    expect(rules).toContain('allow update, delete: if false;');
  });

  it('locks CONVERTED quotations against non-admin mutation', () => {
    expect(rules).toContain("existing().status != 'CONVERTED'");
  });

  it('enforces email-locked single-use atomic Admin invitations without super_admin self-claim', () => {
    expect(rules).toContain('match /invites/{inviteId}');
    expect(rules).toContain('allow list: if isVerified() && isAdmin();');
    expect(rules).toContain("getAfter(/databases/$(database)/documents/invites/$(data.inviteId)).data.status == 'ACCEPTED'");
    expect(rules).toContain("data.role != 'super_admin'");
    expect(rules).toContain('existing().expiresAt > request.time');
  });

  it('accepts TRUCKING transport mode and excludes AIR from isValidMode', () => {
    expect(rules).toContain("'TRUCKING'");
    expect(rules).not.toContain("'AIR'");
  });
});
