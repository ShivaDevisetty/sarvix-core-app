import "server-only";
import type { z } from "@/contract/zod";
import { parseWith } from "@/server/api";

/** Parses a route's query string with a contract schema. */
export function q<S extends z.ZodType>(schema: S, url: URL): z.infer<S> {
  return parseWith(schema, Object.fromEntries(url.searchParams)) as z.infer<S>;
}
