/**
 * Contexto de Cloudflare Workers del pedido en curso (null en Node: desarrollo, pruebas, scripts y Netlify). Lo publica el adaptador OpenNext en este símbolo.
 * En Workers una conexión pertenece al pedido que la abrió: usarla desde otro falla. Por eso la base y la autenticación se crean una vez POR PEDIDO.
 */
type Contexto = { env: Record<string, unknown>; ctx: object };
export function contextoWorkers(): Contexto | null {
  return ((globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] as Contexto | undefined) ?? null;
}

/** Devuelve la misma instancia durante todo el pedido (Workers) o durante todo el proceso (Node). */
export function unaPorPedido<T>(crear: () => T): () => T {
  const porPedido = new WeakMap<object, T>();
  let unica: { valor: T } | undefined;
  return () => {
    const pedido = contextoWorkers()?.ctx;
    if (!pedido) return (unica ??= { valor: crear() }).valor;
    let valor = porPedido.get(pedido);
    if (valor === undefined) porPedido.set(pedido, (valor = crear()));
    return valor;
  };
}
