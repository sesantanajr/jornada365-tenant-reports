/** Fictional report results in the format that the server delivers (finalize() of each report). */
'use strict';
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
const meta = (report, extra = {}) => ({ report, generated_at: day(0), params: [], warnings: [], issues: [], ...extra });

const user = (i, extra = {}) => ({
  id: 'u' + i, displayName: 'User ' + i, upn: `u${i}@contoso.example`, mail: `u${i}@contoso.example`, userType: 'Member', enabled: true, source: 'Cloud-only',
  created: day(900), daysSinceCreated: 900, lastSignIn: day(i % 200), lastInteractive: day(i % 200), lastNonInteractive: '', daysSinceSignIn: i % 200,
  licenses: ['Microsoft 365 E3'], licenseCodes: ['SPE_E3'], licensed: true, paidLicense: true, adminRoles: [], eligibleRoles: [], jobTitle: 'Analyst', department: 'IT', company: 'Contoso',
  guestState: '', pwdChanged: day(30), usageLocation: 'BR', lastSync: '', ...extra,
});
const identity = (rows, premium = true) => {
  const n = (fn) => rows.filter(fn).length;
  return { rows, summary: { total: rows.length, enabled: n((r) => r.enabled), disabled: n((r) => !r.enabled), members: n((r) => r.userType === 'Member'), guests: n((r) => r.userType === 'Guest'),
    synced: n((r) => r.source !== 'Cloud-only'), cloudOnly: n((r) => r.source === 'Cloud-only'), licensed: n((r) => r.licensed), unlicensed: n((r) => !r.licensed), paidLicensed: n((r) => r.paidLicense),
    admins: n((r) => r.adminRoles.length || r.eligibleRoles.length), neverSignIn: premium ? n((r) => r.daysSinceSignIn === null) : null, byLicense: { 'Microsoft 365 E3': n((r) => r.licensed) } }, _meta: meta('identity', { premium }) };
};
const domains = () => ({
  rows: [
    { name: 'contoso.example', isDefault: true, isInitial: false, isVerified: true, isRoot: true, authType: 'Managed', supportedServices: ['Email'], adminManaged: true, passwordValidity: null },
    { name: 'contoso.onmicrosoft.com', isDefault: false, isInitial: true, isVerified: true, isRoot: true, authType: 'Managed', supportedServices: [], adminManaged: true, passwordValidity: 2147483647 },
    { name: 'new.example', isDefault: false, isInitial: false, isVerified: false, isRoot: true, authType: 'Managed', supportedServices: [], adminManaged: true, passwordValidity: 90 },
  ],
  summary: { total: 3, verified: 2, unverified: 1, federated: 0, managed: 3 }, _meta: meta('domains'),
});

const device = (i, extra = {}) => ({
  id: 'd' + i, deviceId: 'dd' + i, name: 'NB-' + i, trustType: 'AzureAd', classification: 'Cloud-only (Entra joined)', enabled: true, lastSignInEntra: day(i), daysSinceEntra: i, registered: day(900),
  compliantEntra: true, managedEntra: true, ownership: 'Company', managementType: 'MDM', profileType: 'RegisteredDevice', syncedFromAd: false, manufacturer: 'Dell', model: 'Latitude', enrollmentProfile: 'Profile',
  inIntune: true, intuneId: 'i' + i, compliance: 'noncompliant', lastSyncIntune: day(i), daysSinceSync: i, joinType: 'azureADJoined', managementAgent: 'mdm', enrolled: day(800), enrollmentType: 'windowsAzureADJoin',
  primaryUser: 'u@contoso.example', serial: 'SN' + i, encrypted: true, autopilot: false, category: 'Category', supervised: null, stale: false, os: 'Windows', osVersion: '10.0.26100.1', platform: 'windows', osBuild: '26100',
  osRelease: 'Windows 11 24H2', support: 'supported', supportEnd: '2027-10-12', supportNote: '', ...extra,
});
const deviceSummary = (total, extra = {}) => ({ total, hybrid: 0, entraJoined: total, registered: 0, stale: 0, intuneManaged: total, notInIntune: 0, nonCompliant: total, unencrypted: 0, intuneStale: 0, intuneOrphans: 0,
  byPlatform: { windows: total }, byRelease: { 'Windows 11 24H2': total }, bySupport: { supported: total }, ...extra });

module.exports = { day, meta, user, identity, domains, device, deviceSummary };
