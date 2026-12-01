// Security rule test specification verifying owner isolation, schema bounds, and default deny.
// Designed for @firebase/rules-unit-testing against firestore.rules.

export const SECURITY_RULE_TEST_CASES = [
  {
    name: 'Unauthenticated users cannot read or write any document',
    path: '/users/alice',
    auth: null,
    expectedRead: 'DENY',
    expectedWrite: 'DENY',
  },
  {
    name: 'Authenticated user can create and read their own profile with valid schema',
    path: '/users/alice',
    auth: { uid: 'alice' },
    data: {
      uid: 'alice',
      email: 'alice@proagrisa.co.za',
      displayName: 'Alice',
      currency: 'ZAR',
      createdAt: '2026-11-30T00:00:00Z',
      updatedAt: '2026-11-30T00:00:00Z',
    },
    expectedRead: 'ALLOW',
    expectedWrite: 'ALLOW',
  },
  {
    name: 'Cross-tenant read/write is denied for another user',
    path: '/users/alice/savedPlaces/p1',
    auth: { uid: 'bob' },
    expectedRead: 'DENY',
    expectedWrite: 'DENY',
  },
  {
    name: 'Extra unapproved fields or invalid coordinates are denied',
    path: '/users/alice/savedPlaces/p2',
    auth: { uid: 'alice' },
    data: {
      uid: 'alice',
      name: 'Invalid',
      lat: 999,
      lng: 28.04,
      createdAt: '2026-11-30T00:00:00Z',
      role: 'admin',
    },
    expectedWrite: 'DENY',
  },
  {
    name: 'Unmatched collections are denied by default',
    path: '/secrets/global',
    auth: { uid: 'alice' },
    expectedRead: 'DENY',
    expectedWrite: 'DENY',
  },
] as const;
