// What a new bill takes from the same customer's last one: how the goods went, and what that cost.
//
// Never for a cash sale. That account is shared by everyone who walks in, so its last bill belongs to somebody
// else: their delivery charge and rider landed on the next buyer's bill. It starts as an empty bill does, which
// also clears anything carried in from a customer picked by mistake a moment before.
import { isCashCustomer } from './cashCustomer';
import { isTransportMethod } from './transport';

export const carryOver = (customer, lastInv, vehicleTypes, defaultVehicle) => {
  const last = (!isCashCustomer(customer) && lastInv) || {};
  const courier = !!last.vehicle && isTransportMethod(vehicleTypes, last.vehicle);
  return {
    vehicle: last.vehicle || defaultVehicle,
    transportCompany: courier ? (last.transportCompany || '') : '',
    biltyNumber: courier ? (last.biltyNumber || '') : '',
    driverName: last.driverName || '', driverPhone: last.driverPhone || '', riderId: last.riderId || '',
    deliveryAddressKey: last.deliveryAddressKey || 'address1',
    deliveryBilled: last.deliveryBilled || 0, transportExpense: last.transportExpense || 0,
  };
};
