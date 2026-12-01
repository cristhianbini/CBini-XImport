// Regra de negócio fictícia: total = quantidade × preço; cupom CBINI10 dá 10% de desconto; nunca negativo.
export function orderTotal(qty, price, coupon = '') {
  const q = Math.max(0, Math.floor(Number(qty) || 0));
  const p = Math.max(0, Number(price) || 0);
  const gross = Math.round(q * p * 100);
  const discount = coupon.trim().toUpperCase() === 'CBINI10' ? Math.round(gross * 0.1) : 0;
  return (gross - discount) / 100;
}
