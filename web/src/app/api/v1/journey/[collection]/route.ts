import { JOURNEY } from "@/modules/journey/server/journey";
import { collectionRoutes } from "@/server/record-routes";
import type { Collection } from "@/server/records";

export const { GET, POST } = collectionRoutes(JOURNEY as unknown as Record<string, Collection>);
