import { describe, it, expect } from 'vitest';
import { carryOver } from './carryOver';

const types = [{ name: 'Rider', requiresRider: true }, { name: 'Coach', requiresRider: false }, { name: 'Self-Pickup', requiresRider: false }];
const last = { vehicle: 'Rider', riderId: 7, driverName: 'A Rider', driverPhone: '0300', deliveryBilled: 400, transportExpense: 300, deliveryAddressKey: 'address2' };
const EMPTY = { vehicle: 'Self-Pickup', transportCompany: '', biltyNumber: '', driverName: '', driverPhone: '', riderId: '', deliveryAddressKey: 'address1', deliveryBilled: 0, transportExpense: 0 };

describe('what a new bill takes from the last one', () => {
  it('a cash sale takes nothing, whether ticked or only named so', () => {
    expect(carryOver({ name: 'Counter', isCashCustomer: true }, last, types, 'Self-Pickup')).toEqual(EMPTY);
    expect(carryOver({ name: 'Cash Sale (Walk in Customer)' }, last, types, 'Self-Pickup')).toEqual(EMPTY);
  });
  it('every field is given a value, so nothing stays from a customer picked a moment before', () => {
    expect({ ...last, biltyNumber: 'B-1', ...carryOver({ isCashCustomer: true }, last, types, 'Self-Pickup') }).toEqual(EMPTY);
  });
  it('a regular customer keeps their usual delivery, as before', () => {
    expect(carryOver({ name: 'A Dairy Farm' }, last, types, 'Self-Pickup')).toEqual({ ...EMPTY, ...last });
    expect(carryOver({ name: 'Cash Sales Traders', isCashCustomer: false }, last, types, 'Self-Pickup').deliveryBilled).toBe(400);
    expect(carryOver({ name: 'A Dairy Farm' }, undefined, types, 'Self-Pickup')).toEqual(EMPTY);
  });
  it('courier details only with a courier method', () => {
    const c = { transportCompany: 'A Coach', biltyNumber: 'B-1' };
    expect(carryOver({ name: 'X' }, { ...c, vehicle: 'Coach' }, types, 'Self-Pickup')).toMatchObject(c);
    expect(carryOver({ name: 'X' }, { ...c, vehicle: 'Rider' }, types, 'Self-Pickup')).toMatchObject({ transportCompany: '', biltyNumber: '' });
  });
});
