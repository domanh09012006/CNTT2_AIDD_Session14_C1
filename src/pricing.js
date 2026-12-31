export const SERVICE_PRICES = {
  wash: 15000,
  wash_dry: 20000,
  wash_iron: 30000,
};

export const DISCOUNT_MIN_WEIGHT = 5;
export const DISCOUNT_RATE = 0.1;
export const EXPRESS_SURCHARGE_RATE = 0.3;

export function calculateOrderTotal(service, weight, express = false) {
  const unitPrice = SERVICE_PRICES[service] || 0;
  const numericWeight = Number(weight);
  if (!(numericWeight > 0) || unitPrice === 0) return 0;

  let total = unitPrice * numericWeight;
  if (numericWeight >= DISCOUNT_MIN_WEIGHT) {
    total = total * (1 - DISCOUNT_RATE);
  }
  if (express) {
    total = total * (1 + EXPRESS_SURCHARGE_RATE);
  }
  return Math.round(total);
}
