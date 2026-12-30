/** Local report search. Build with npm ci && npm run build in frontend/. */
interface PortalFinder {
  index(label: string, id: string): (query: string) => boolean;
  query(value: string): string;
}
interface Window { J365Finder?: PortalFinder }

(() => {
  // Catalog and workspace use different IDs for some of the same reports.
  // Only the label of an item already visible to the current profile is indexed.
  const names: ReadonlyMap<string, string> = new Map([
    ['aigov', 'AI IA agentes agents agent identity governanca governance inteligencia artificial intelligence'],
    ['mfa', 'MFA 2fa multifator multifactor authenticator passkey phishing'],
    ['changes', 'Entra auditoria audit logs directory changes cambios alterações'],
    ['defender', 'Defender XDR incidents incidentes alertas alerts'],
    ['ca', 'Entra CA acesso condicional conditional access acceso condicional'],
    ['privileged', 'Entra PIM privileged privilegios'],
    ['posture', 'MITRE ATT&CK postura posture KQL'],
    ['copilot', 'Copilot adocao adoption adopcion D28'],
    ['mailboxes', 'Exchange mailboxes correo correio'],
    ['storage', 'OneDrive SharePoint storage armazenamento almacenamiento'],
    ['licensing', 'licencas licenses licencias SKU custo costs precio'],
    ['devices', 'Intune MDM conformity compliance conformidade cumplimiento'],
    ['devicescore', 'Intune endpoint analytics'],
    ['appsec', 'OAuth consent consentimentos consentimientos certificados credentials'],
    ['authpolicies', 'SSPR authentication autenticacao autenticacion'],
    ['users', 'Entra users usuarios identidade identity identidad'],
    ['guests', 'B2B externos guests convidados invitados'],
    ['health', 'status health saude incidentes serviços service health'],
    ['usage', 'adocao adoption adopcion M365 Microsoft 365'],
  ]);
  const ids: ReadonlyMap<string, string> = new Map([
    ['shield_checkmark','ca'], ['person_key', 'mfa'], ['phone_laptop', 'devices'], ['identity', 'users'], ['people_team', 'users'],
    ['document_lock','posture'], ['dismiss_circle','defender'],
    ['lock_shield','privileged'], ['contact_card','appsec'], ['coin_multiple','licensing'],
    ['data_trending','usage'], ['mail','mailboxes'], ['cloud','storage'], ['cloud_dismiss','health'],
    ['guest','guests'], ['lock_closed','authpolicies']
  ]);

  const fold = (input: string) => input.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const query = (input: string) => fold(input.slice(0, 256));
  function index(label: string, id: string) {
    const terms = new Set(fold(label + ' ' + (names.get(ids.get(id) ?? id) ?? '')).split(' '));
    const words = [...terms];
    // In particular: don't find "IA" at the end of "auditoria".
    return (value: string) => !value || value.split(' ').every(part =>
      part.length < 3 ? terms.has(part) : words.some(word => word.includes(part)));
  }
  window.J365Finder = Object.freeze({ index, query });
})();
