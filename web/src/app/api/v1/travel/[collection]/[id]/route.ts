import { TRAVEL } from "@/modules/travel/server/travel";
import { itemRoutes } from "@/server/record-routes";
import type { Collection } from "@/server/records";

export const { GET, PATCH, DELETE } = itemRoutes(TRAVEL as unknown as Record<string, Collection>);
