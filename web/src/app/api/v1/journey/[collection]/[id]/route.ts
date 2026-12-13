import { JOURNEY } from "@/modules/journey/server/journey";
import { itemRoutes } from "@/server/record-routes";
import type { Collection } from "@/server/records";

export const { GET, PATCH, DELETE } = itemRoutes(JOURNEY as unknown as Record<string, Collection>);
