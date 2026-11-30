// The name printed after "by" on an invoice.
//
// An invoice stores the LOGIN name of whoever raised it, and some logins are not a name at all (the
// first admin account signs in with an email address). The login cannot simply be renamed: it is what
// the person types to sign in, and three records keep it in step (CLAUDE.md, Security). Reports also
// group sales by it. So the printed name is a separate, optional label kept in the business settings,
// which every device already loads: Settings > Business Profile > "Names printed on invoices".
//
//   appSettings.staffPrintNames = [{ login: 'animalhealthpk@gmail.com', name: 'Tahir' }]
//
// An array, not a map: the settings are saved with merge, which would keep a removed key in a map.
const key = (s) => String(s ?? '').trim().toLowerCase();

/** The label for a login, or the login itself when none is set. */
export const staffPrintName = (appSettings, login) => {
  const raw = String(login ?? '');
  if (!key(raw)) return raw;
  const hit = (Array.isArray(appSettings?.staffPrintNames) ? appSettings.staffPrintNames : []).find(e => key(e?.login) === key(raw));
  const label = String(hit?.name ?? '').trim();
  return label || raw;
};

/** The list as the Settings form edits it: one row per login, blank where nothing is set. */
export const printNameRows = (appSettings, logins) => {
  const seen = new Set();
  return (logins || []).map(l => String(l ?? '').trim()).filter(l => l && !seen.has(key(l)) && seen.add(key(l)))
    .map(login => {
      // What was typed, as typed. Not the printed name: that falls back to the login, and a field that
      // emptied itself when the label came to equal the login could never be typed past it
      // ("Ali" on the way to "Ali Raza").
      const hit = (Array.isArray(appSettings?.staffPrintNames) ? appSettings.staffPrintNames : []).find(e => key(e?.login) === key(login));
      return { login, name: String(hit?.name ?? '') };
    });
};

/** What to save: only the rows that carry a label. */
export const cleanPrintNames = (rows) => (rows || [])
  .map(r => ({ login: String(r?.login ?? '').trim(), name: String(r?.name ?? '').trim() }))
  .filter(r => r.login && r.name);
