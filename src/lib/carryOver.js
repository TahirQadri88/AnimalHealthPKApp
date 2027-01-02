// What a new bill takes from the same customer's last one: how the goods went, and what that cost.
//
// Never for a cash sale. That account is shared by everyone who walks in, so its last bill belongs to somebody
// else: their delivery charge and rider landed on the next buyer's bill. It starts empty, which also
// clears anything carried in from a customer picked by mistake a moment before, and at Self-Pickup: the buyer is standing
// there. Only if the shop still has a method of that name, or the form would show one method and save another.
//
// Never the consignment number: every consignment has its own. One typed on this bill is left alone.
import { isCashCustomer } from './cashCustomer';
import { isTransportMethod, isKnownVehicleType } from './transport';

export const carryOver = (customer, lastInv, vehicleTypes, defaultVehicle) => {
  const cash = isCashCustomer(customer), last = (!cash && lastInv) || {};
  const pickup = cash && (!vehicleTypes?.length || isKnownVehicleType(vehicleTypes, 'Self-Pickup'));
  const courier = !!last.vehicle && isTransportMethod(vehicleTypes, last.vehicle);
  return {
    vehicle: last.vehicle || (pickup ? 'Self-Pickup' : defaultVehicle),
    transportCompany: courier ? (last.transportCompany || '') : '',
    ...(courier ? {} : { biltyNumber: '' }),
    driverName: last.driverName || '', driverPhone: last.driverPhone || '', riderId: last.riderId || '',
    deliveryAddressKey: last.deliveryAddressKey || 'address1',
    deliveryBilled: last.deliveryBilled || 0, transportExpense: last.transportExpense || 0,
  };
};
