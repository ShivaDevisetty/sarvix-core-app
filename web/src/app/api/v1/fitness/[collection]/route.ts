import { FITNESS } from "@/modules/fitness/server/fitness";
import { collectionRoutes } from "@/server/record-routes";
import type { Collection } from "@/server/records";

export const { GET, POST } = collectionRoutes(FITNESS as unknown as Record<string, Collection>);
