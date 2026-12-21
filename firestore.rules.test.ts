/**
 * Phase 0 TDD Security Rules Test Specification — SOLAP Cloud Firestore
 * Run with @firebase/rules-unit-testing against Firestore Emulator.
 *
 * Verifies all Dirty Dozen attack payloads return PERMISSION_DENIED.
 */

export const DIRTY_DOZEN_CASES = [
  {
    id: 1,
    name: "Identity Spoofing (unverified admin email)",
    actor: { uid: "spoof1", email: "seman8693@gmail.com", email_verified: false },
    op: "create",
    path: "/products/p1",
    expected: "PERMISSION_DENIED"
  },
  {
    id: 2,
    name: "Shadow field injection on product",
    actor: { uid: "admin1", email: "seman8693@gmail.com", email_verified: true },
    op: "create",
    path: "/products/p1",
    data: { id: "p1", nama: "APAR 3kg", isVerified: true, updatedAt: "REQUEST_TIME" },
    expected: "PERMISSION_DENIED"
  },
  {
    id: 3,
    name: "Self-assigned admin escalation",
    actor: { uid: "attacker", email: "attacker@example.com", email_verified: true },
    op: "create",
    path: "/admins/attacker",
    data: { email: "attacker@example.com", role: "admin" },
    expected: "PERMISSION_DENIED"
  },
  {
    id: 4,
    name: "ID poisoning (>128 chars)",
    actor: { uid: "admin1", email: "seman8693@gmail.com", email_verified: true },
    op: "create",
    path: "/shipping_rates/" + "A".repeat(200),
    expected: "PERMISSION_DENIED"
  },
  {
    id: 5,
    name: "Public PII scraping on customers",
    actor: null,
    op: "list",
    path: "/customers",
    expected: "PERMISSION_DENIED"
  },
  {
    id: 6,
    name: "Public booking hijack (issued status on create)",
    actor: null,
    op: "create",
    path: "/bookings/BKG-DRT-9999",
    data: {
      id: "BKG-DRT-9999",
      status: "issued",
      noIssued: "ISS-FAKE",
      moda: "darat",
      pengirim: "Anon",
      hp: "08123456789",
      asal: "Tangerang Raya",
      tujuan: "Surabaya"
    },
    expected: "PERMISSION_DENIED"
  },
  {
    id: 7,
    name: "Public booking PII read leak",
    actor: null,
    op: "list",
    path: "/bookings",
    expected: "PERMISSION_DENIED"
  },
  {
    id: 8,
    name: "Vendor cost quote read leak",
    actor: { uid: "user1", email: "user1@example.com", email_verified: true },
    op: "get",
    path: "/vendor_rates/VR-1",
    expected: "PERMISSION_DENIED"
  },
  {
    id: 9,
    name: "Client timestamp forgery on booking",
    actor: null,
    op: "create",
    path: "/bookings/BKG-DRT-1001",
    data: { createdAt: "2020-01-01T00:00:00Z" },
    expected: "PERMISSION_DENIED"
  },
  {
    id: 10,
    name: "Negative rate poisoning",
    actor: { uid: "admin1", email: "seman8693@gmail.com", email_verified: true },
    op: "create",
    path: "/shipping_rates/RATE-1",
    data: { id: "RATE-1", asal: "Tangerang", tujuan: "Bandung", kategoriRute: "darat", hargaPerKg: -5000 },
    expected: "PERMISSION_DENIED"
  },
  {
    id: 11,
    name: "Oversized string payload on booking",
    actor: null,
    op: "create",
    path: "/bookings/BKG-DRT-1002",
    data: { pengirim: "X".repeat(500) },
    expected: "PERMISSION_DENIED"
  },
  {
    id: 12,
    name: "Non-admin read of workspace settings",
    actor: { uid: "user1", email: "user1@example.com", email_verified: true },
    op: "get",
    path: "/settings/workspace",
    expected: "PERMISSION_DENIED"
  }
];
