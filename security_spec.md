# Sunrise Business OS — Security Specification (Phase 0)

## 1. Data Invariants
1. **Verified Identity**: All reads/writes require an authenticated Firebase user with `request.auth.token.email_verified == true`.
2. **Zero Self-Assigned Privilege**: Non-admin users registering via Google Sign-In may only create `/users/{uid}` with `role == 'sales_executive'` and `status == 'PENDING'`. Only the bootstrapped verified Admin (`chisvanw@gmail.com`) or an existing `/admins/{uid}` holder can assign roles or activate accounts.
3. **PII Isolation**: User email, phone number, and registration notes live strictly inside `/users/{userId}/private/info` and are readable only by `userId == request.auth.uid` or `isAdmin()`.
4. **Role-Gated Business Writes**:
   - `/rates/{rateId}` (cost tariffs): write restricted to `pricing_ops` and `super_admin` (`isAdmin()`).
   - `/customers/{customerId}`: write restricted to `sales_executive`, `sales_manager`, `executive_director`, and `isAdmin()`.
   - `/quotations/{quotationId}`: write restricted to `sales_executive`, `sales_manager`, `executive_director`, and `isAdmin()`. Once `status == 'CONVERTED'`, only `isAdmin()` can modify.
   - `/settings/{settingId}`: write restricted to `isAdmin()`.
5. **Immutable Audit Trail**: `/audit_logs/{logId}` is append-only (`actorUid == request.auth.uid && createdAt == request.time`). Updates and deletes are denied unconditionally.
6. **Temporal & Structural Integrity**: `createdAt == request.time` on create, `updatedAt == request.time` on update, immutable ownership/timestamp fields, strict `hasAll`/`hasOnly` keys, and size bounds on every string and ID.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Privilege Escalation on Signup**: New user creates `/users/{uid}` with `{ role: "super_admin", status: "ACTIVE" }`.
2. **Self-Activation Bypass**: Pending user updates `/users/{uid}` changing `{ status: "ACTIVE" }`.
3. **Email Spoofing**: Token has `email: "chisvanw@gmail.com"` with `email_verified: false` attempting `/admins/{uid}` write.
4. **PII Cross-Read**: `sales_executive` reads `/users/{otherUid}/private/info`.
5. **Ghost/Shadow Field Injection**: Creating `/customers/c1` with extra unexpected key `isVerified: true`.
6. **ID Poisoning**: Creating `/rates/{1500-char-invalid-id}` with spaces/punctuation.
7. **Unauthorized Cost Rate Tampering**: `sales_executive` creates/updates `/rates/r1`.
8. **Audit Log Forgery**: User creates `/audit_logs/l1` with `actorUid: "someone-else"`.
9. **Audit Log Deletion**: Even an Admin attempts to delete `/audit_logs/l1`.
10. **Terminal State Mutation**: `sales_executive` updates a quotation whose existing `status == "CONVERTED"`.
11. **Timestamp Forgery**: Creating `/customers/c2` with client-supplied `createdAt` instead of `request.time`.
12. **Blanket Unauthenticated List**: Unauthenticated client calls `list` on `/users`, `/rates`, `/customers`, or `/quotations`.
