import { z } from "./zod";

export const SearchHit = z
  .object({
    type: z.enum(["note", "task", "event", "file", "trip", "place", "milestone", "goal", "health_report", "exercise", "transaction", "bill"]),
    id: z.string(),
    title: z.string(),
    snippet: z.string(),
    link: z.string(),
    date: z.string().nullable().describe("Due date, event date, or last edit"),
  })
  .openapi("SearchHit");

export type SearchHit = z.infer<typeof SearchHit>;

export const SearchResponse = z.object({ query: z.string(), hits: z.array(SearchHit) }).openapi("SearchResponse");
