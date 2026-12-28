import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";
import doShardedTagCache from "@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache";

// Páginas guardadas en R2; la renovación (src/server/paginas.ts) se anota en Durable Objects. Ver docs/CLOUDFLARE.md.
/** Al renovar la tienda (revalidatePath) también se borran las copias cercanas al visitante. La función la pone cloudflare/worker.ts. */
const borde = { name: "borde", invalidatePaths: async () => {}, invalidateTags: async () => { await (globalThis as { __borrarBorde?: () => Promise<unknown> }).__borrarBorde?.(); } };

export default defineCloudflareConfig({ incrementalCache: r2IncrementalCache, queue: doQueue, cachePurge: () => borde, tagCache: doShardedTagCache({ baseShardSize: 4 }), enableCacheInterception: true });
