import type { ParsedLtcOrder } from "./ltcParse";
import type { CustomerBookingCargoInput, CustomerBookingInput } from "../data/store";

function join(...parts: Array<string | null | undefined>) {
  return parts.map((part) => part?.trim()).filter(Boolean).join(", ");
}

// Översätter ett inläst LTC-/orderblad till bokningsformuläret i kundportalen. Bara det som hittats fylls i.
export function ltcToBookingPatch(order: ParsedLtcOrder): Partial<CustomerBookingInput> {
  const patch: Partial<CustomerBookingInput> = {};
  const set = <K extends keyof CustomerBookingInput>(key: K, value: CustomerBookingInput[K] | null | undefined | "") => {
    if (value !== null && value !== undefined && value !== "") patch[key] = value;
  };
  set("loading_company_name", order.loadingCompany ?? order.senderCompany);
  set("loading_address", join(order.senderAddress, [order.senderPostnr, order.senderCity].filter(Boolean).join(" ")));
  set("loading_name", order.senderCity);
  set("loading_contact_name", order.customerContact);
  set("loading_contact_phone", order.customerPhone);
  set("unloading_company_name", order.deliveryCompany ?? order.recipientCompany);
  set("unloading_address", join(order.deliveryAddress, [order.deliveryPostnr, order.deliveryCity].filter(Boolean).join(" ")));
  set("unloading_name", order.deliveryCity);
  set("unloading_contact_name", order.recipientContact);
  set("unloading_contact_phone", order.recipientMobile ?? order.recipientPhone);
  set("planned_loading_date", order.loadingDate);
  set("planned_delivery_date", order.deliveryDate);
  if (order.deliveryTime) set("planned_delivery_time", order.deliveryTime);
  set("customer_reference", order.documentNumber);
  if (order.deliveryTerms) set("special_requirements", order.deliveryTerms);
  const cargo: CustomerBookingCargoInput[] = order.items.map((item) => ({
    description: item.typeName ?? item.goodsMark ?? "Gods",
    length_m: item.length_m,
    width_m: item.width_m,
    height_m: item.height_m,
    weight_ton: item.weight_ton,
    quantity: item.quantity ?? 1,
  }));
  if (cargo.length > 0) patch.cargo_items = cargo;
  return patch;
}
