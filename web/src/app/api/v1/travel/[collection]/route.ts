import { TRAVEL } from "@/modules/travel/server/travel";
import { collectionRoutes } from "@/server/record-routes";
import type { Collection } from "@/server/records";

export const { GET, POST } = collectionRoutes(TRAVEL as unknown as Record<string, Collection>);
