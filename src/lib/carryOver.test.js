import { describe, it, expect } from 'vitest';
import { carryOver } from './carryOver';

const types = [{ name: 'Rider', requiresRider: true }, { name: 'Coach', requiresRider: false }, { name: 'Self-Pickup', requiresRider: false }];
const last = { vehicle: 'Rider', riderId: 7, driverName: 'A Rider', driverPhone: '0300', deliveryBilled: 400, transportExpense: 300, deliveryAddressKey: 'address2' };
const EMPTY = { vehicle: 'Self-Pickup', transportCompany: '', biltyNumber: '', driverName: '', driverPhone: '', riderId: '', deliveryAddressKey: 'address1', deliveryBilled: 0, transportExpense: 0 };

describe('what a new bill takes from the last one', () => {
  it('a cash sale takes nothing, whether ticked or only named so', () => {
    expect(carryOver({ name: 'Counter', isCashCustomer: true }, last, types, 'Rider')).toEqual(EMPTY);
    expect(carryOver({ name: 'Cash Sale (Walk in Customer)' }, last, types, 'Rider')).toEqual(EMPTY);
  });
  it('every field is given a value, so nothing stays from a customer picked a moment before', () => {
    expect({ ...last, biltyNumber: 'B-1', ...carryOver({ isCashCustomer: true }, last, types, 'Rider') }).toEqual(EMPTY);
  });
  it('a regular customer keeps their usual delivery, as before', () => {
    expect(carryOver({ name: 'A Dairy Farm' }, last, types, 'Rider')).toEqual({ ...EMPTY, ...last });
    expect(carryOver({ name: 'Cash Sales Traders', isCashCustomer: false }, last, types, 'Rider').deliveryBilled).toBe(400);
    expect(carryOver({ name: 'A Dairy Farm' }, undefined, types, 'Rider')).toEqual({ ...EMPTY, vehicle: 'Rider' });
  });
  it('a cash sale starts at Self-Pickup only while the shop has that method', () => {
    const cash = { isCashCustomer: true };
    expect(carryOver(cash, last, [], 'Rider').vehicle).toBe('Self-Pickup');          // the built-in list has it
    expect(carryOver(cash, last, [{ name: 'Rider' }, { name: 'Counter' }], 'Rider').vehicle).toBe('Rider');
  });
  it('the courier company comes along, its old consignment number never', () => {
    const c = { transportCompany: 'A Coach', biltyNumber: 'B-1' };
    const courier = carryOver({ name: 'X' }, { ...c, vehicle: 'Coach' }, types, 'Rider');
    expect(courier.transportCompany).toBe('A Coach');
    expect({ biltyNumber: '', ...courier }.biltyNumber).toBe('');
    expect({ biltyNumber: 'B-2', ...courier }.biltyNumber).toBe('B-2');              // typed on this bill: kept
    expect(carryOver({ name: 'X' }, { ...c, vehicle: 'Rider' }, types, 'Rider')).toMatchObject({ transportCompany: '', biltyNumber: '' });
  });
});
