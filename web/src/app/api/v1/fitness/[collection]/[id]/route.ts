import { FITNESS } from "@/modules/fitness/server/fitness";
import { itemRoutes } from "@/server/record-routes";
import type { Collection } from "@/server/records";

export const { GET, PATCH, DELETE } = itemRoutes(FITNESS as unknown as Record<string, Collection>);
