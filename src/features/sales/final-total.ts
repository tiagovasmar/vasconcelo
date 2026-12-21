/** Allocate in whole pesos or USD cents. Cumulative rounding leaves no residual. */
export function allocateSaleTotal(rows: { quantity: number; listMinor: number }[], target: number, quantum: 1 | 100) {
  if (!Number.isSafeInteger(target) || target <= 0 || target % quantum || !rows.length ||
      rows.some(r => !Number.isSafeInteger(r.quantity) || r.quantity < 1 || !Number.isSafeInteger(r.listMinor) || r.listMinor < 0)) return null;
  const weighted = rows.every(r => r.listMinor > 0);
  const weights = rows.map(r => BigInt(r.quantity) * BigInt(weighted ? r.listMinor : 1));
  const sum = weights.reduce((a,b) => a+b);
  let cumulative = BigInt(0), prev = 0;
  return rows.map(({ quantity, listMinor }, i) => {
    cumulative += weights[i];
    const next = Number((BigInt(target / quantum) * cumulative + sum / BigInt(2)) / sum) * quantum;
    const net = next - prev;
    prev = next;
    const unit = Math.max(Math.ceil(listMinor / quantum), Math.ceil(net / (quantity * quantum)), 1) * quantum;
    return { unit, off: unit * quantity - net };
  });
}
