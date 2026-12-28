import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";
import doShardedTagCache from "@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache";

// Páginas guardadas en R2; la renovación (src/server/paginas.ts) se anota en Durable Objects. Ver docs/CLOUDFLARE.md.
export default defineCloudflareConfig({ incrementalCache: r2IncrementalCache, queue: doQueue, tagCache: doShardedTagCache({ baseShardSize: 4 }), enableCacheInterception: true });
