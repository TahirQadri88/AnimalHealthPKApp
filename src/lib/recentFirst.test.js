import { describe, it, expect } from 'vitest';
import { recentFirst } from './recentFirst';

const order = (rows) => [...rows].sort(recentFirst).map(r => r.id);
const d = '2026-12-24';

describe('recent bills', () => {
  it('a bill made now is on top, even from a lower block of numbers', () => {
    expect(order([
      { id: 'INV-8490', date: d, createdAt: 100 }, { id: 'INV-8491', date: d, createdAt: 200 },
      { id: 'INV-8481', date: d, createdAt: 300 },
    ])).toEqual(['INV-8481', 'INV-8491', 'INV-8490']);
  });
  it('a new order or return is not buried under invoices with bigger numbers', () => {
    expect(order([{ id: 'INV-8490', date: d, createdAt: 100 }, { id: 'ORD-0201', date: d, createdAt: 200 }])[0]).toBe('ORD-0201');
  });
  it('older records without a time keep the number order, below timed ones of that day', () => {
    expect(order([{ id: 'INV-8475', date: d }, { id: 'INV-8476', date: d }, { id: 'ORD-0001', date: d, createdAt: 5 }]))
      .toEqual(['ORD-0001', 'INV-8476', 'INV-8475']);
  });
  it('a back-dated bill stays at its date', () => {
    expect(order([{ id: 'INV-9', date: '2026-12-01', createdAt: 999 }, { id: 'INV-8', date: d, createdAt: 1 }])).toEqual(['INV-8', 'INV-9']);
  });
});
