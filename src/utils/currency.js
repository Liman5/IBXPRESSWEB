// Conversion rates mock (should be fetched from an API in production)
export const RATES = {
  USD: 1,
  EUR: 0.95,
  MAD: 10.5,
  GBP: 0.82,
  CHF: 0.91,
  CAD: 1.36,
  XOF: 620
};

export function convertPrice(amount, from, to) {
  if (!RATES[from] || !RATES[to]) return amount;
  return (amount / RATES[from]) * RATES[to];
}

export function formatPrice(amount, currency) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: currency || 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}
