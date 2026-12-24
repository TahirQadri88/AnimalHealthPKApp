// Order for "recent" lists: by the document's date, then by WHEN IT WAS MADE.
//
// The number cannot say which is newer. Each device reserves its own block of ten (lib/docNumberBlock.js),
// so INV-8481 can be made after INV-8495; and orders, estimates and returns run on their own small series.
// `createdAt` is stamped once, when a record gets its number. Records from before it keep the old number
// order, below the timed ones of the same day, which are newer by definition.
const num = (id) => parseInt(String(id || '').replace(/\D/g, ''), 10) || 0;

export const recentFirst = (a, b) =>
  String(b.date || '').localeCompare(String(a.date || ''))
  || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
  || num(b.id) - num(a.id);
