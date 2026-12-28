/** Lo único que se usa del módulo propio de Cloudflare. */
declare module "cloudflare:workers" {
  export const cache: { purge(o: { purgeEverything: true }): Promise<{ success: boolean; errors: unknown[] }> };
}
