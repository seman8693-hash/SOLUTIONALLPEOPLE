# Security Spec — Solution All People (SOLAP) Cloud Firestore

## 1. Data Invariants
1. **Default Deny**: All unmatched paths deny read and write (`allow read, write: if false`).
2. **Admin Verification**: Administrative mutations and all PII/internal reads require a verified Firebase Auth identity (`request.auth != null && request.auth.token.email_verified == true`) that is either registered in `/admins/$(request.auth.uid)` or matches the bootstrapped admin email `seman8693@gmail.com`.
3. **ID Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates document IDs via `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, max 128 chars).
4. **Strict Keys & Type Bounds**: Every `create` verifies `hasAll` + `hasOnly` (no shadow fields), string `.size()` limits, numeric finite bounds, and server timestamps (`request.time`).
5. **PII Isolation**: `/customers`, `/sales`, `/shipments`, `/vendor_rates`, `/bookings`, and `/settings/workspace` deny all public reads and non-admin reads. Only `/products`, `/shipping_rates`, and `/settings/company` allow public read access.
6. **Public Booking Integrity**: Public callers may only `create` a `/bookings/{bookingId}` document with `status == 'pending'`, `noIssued == ''`, valid `moda` (`darat|udara|laut`), `createdAt == request.time`, and `updatedAt == request.time`. They cannot read, list, update, issue, or delete bookings.
7. **Terminal State Locking**: Once a booking reaches `issued` or `cancelled`, non-admins cannot mutate it; admins may override for corrections.
8. **Admin Registry Protection**: `/admins/{adminUid}` forbids all client-side writes (`allow create, update, delete: if false`).
9. **SOLAP AI COMPANY Isolation & Audit Trail**: `/users_roles`, `/transactions`, `/expenses`, `/receivables`, `/liabilities`, `/leads`, `/quotations`, `/orders`, `/vendors`, `/campaigns`, `/operations_tasks`, `/ceo_approvals`, `/ai_reports`, and `/audit_logs` allow verified CEO/admin (`seman8693@gmail.com`) access only; `/audit_logs` forbids all updates and deletes (`allow update, delete: if false`) to preserve an immutable audit trail.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing (Admin Email Unverified)**: Caller with `email: 'seman8693@gmail.com', email_verified: false` tries to write `/products/p1` → **DENIED**.
2. **Shadow Field Injection on Product**: Admin sends `{ id: 'p1', nama: 'APAR', isVerified: true, updatedAt: serverTimestamp() }` → **DENIED** by `hasOnly`.
3. **Self-Assigned Admin Escalation**: Signed-in user writes `/admins/attackerUid` with `{ email: 'x@y.com', role: 'admin' }` → **DENIED**.
4. **ID Poisoning**: Admin creates `/shipping_rates/${'A'.repeat(200)}` → **DENIED** by `isValidId`.
5. **Public PII Scraping on Customers**: Unauthenticated caller runs `list` on `/customers` → **DENIED**.
6. **Public Booking Hijack (Issued Status on Create)**: Anonymous user creates `/bookings/BKG-DRT-9999` with `status: 'issued'` and `noIssued: 'ISS-FAKE'` → **DENIED**.
7. **Booking PII Read Leak**: Unauthenticated or non-admin user runs `get` or `list` on `/bookings` → **DENIED**.
8. **Vendor Cost Quote Leak**: Non-admin authenticated user reads `/vendor_rates/VR-1` → **DENIED**.
9. **Client Timestamp Forgery**: Public user creates `/bookings/BKG-DRT-1001` with `createdAt: new Date('2020-01-01')` → **DENIED** by `== request.time`.
10. **Negative Rate Poisoning**: Admin writes `/shipping_rates/RATE-1` with `hargaPerKg: -5000` → **DENIED**.
11. **Oversized Payload Attack**: Public user creates `/bookings/BKG-DRT-1002` with `pengirim: 'X'.repeat(500)` → **DENIED**.
12. **Public Workspace Settings Leak**: Non-admin reads `/settings/workspace` → **DENIED**.
