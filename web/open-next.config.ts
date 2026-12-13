import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache override yet: Sarvix pages are per-user and dynamic.
// Add an R2 or KV cache here if static or ISR pages are introduced.
export default defineCloudflareConfig({});
