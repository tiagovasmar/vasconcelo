export const ENCARGOS_ACTIVOS: boolean = false;
export function encargoPausado(body: unknown) {
  if (ENCARGOS_ACTIVOS || !body || typeof body !== "object") return false;
  const { items, lines } = body as Record<string, unknown>;
  return [items, lines].some((rows) => Array.isArray(rows) && rows.some((r) => r?.mode === "encargo" || r?.fulfillment === "encargo"));
}
