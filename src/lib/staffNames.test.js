import { describe, it, expect } from 'vitest';
import { staffPrintName, printNameRows, cleanPrintNames } from './staffNames';

const S = { staffPrintNames: [{ login: 'animalhealthpk@gmail.com', name: ' Tahir ' }, { login: 'Ghousia', name: '' }] };

describe('the name printed for a login', () => {
  it('uses the label when one is set, whatever the case or spacing of the login', () => {
    expect(staffPrintName(S, 'animalhealthpk@gmail.com')).toBe('Tahir');
    expect(staffPrintName(S, ' AnimalHealthPK@Gmail.com ')).toBe('Tahir');
  });
  it('falls back to the login: no label, a blank label, no settings, or a broken list', () => {
    expect(staffPrintName(S, 'Ghousia')).toBe('Ghousia');
    expect(staffPrintName(S, 'Bilal')).toBe('Bilal');
    expect(staffPrintName(null, 'Bilal')).toBe('Bilal');
    expect(staffPrintName({ staffPrintNames: { a: 1 } }, 'Bilal')).toBe('Bilal');
    expect(staffPrintName(S, '')).toBe('');
    expect(staffPrintName(S, undefined)).toBe('');
  });
  it('gives the form one row per login and saves only the rows that carry a label', () => {
    const rows = printNameRows(S, ['animalhealthpk@gmail.com', 'Ghousia', 'ghousia', '', null, 'Bilal']);
    expect(rows).toEqual([{ login: 'animalhealthpk@gmail.com', name: ' Tahir ' }, { login: 'Ghousia', name: '' }, { login: 'Bilal', name: '' }]);
    // a label that equals the login on the way to something longer is kept while it is typed
    expect(printNameRows({ staffPrintNames: [{ login: 'Ali', name: 'Ali' }] }, ['Ali'])).toEqual([{ login: 'Ali', name: 'Ali' }]);
    expect(printNameRows({ staffPrintNames: [{ login: 'Ali', name: 'Ali ' }] }, ['Ali'])[0].name).toBe('Ali ');
    expect(cleanPrintNames([...rows, { login: 'Bilal', name: '  B. Khan ' }, { login: '', name: 'x' }])).toEqual([{ login: 'animalhealthpk@gmail.com', name: 'Tahir' }, { login: 'Bilal', name: 'B. Khan' }]);
  });
});
