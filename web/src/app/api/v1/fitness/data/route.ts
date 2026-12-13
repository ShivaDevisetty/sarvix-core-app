import { authedRoute } from "@/modules/auth/server/route";
import { DATA_TYPES, type DataType, deleteFitnessData } from "@/modules/fitness/server/fitness";
import { HttpError } from "@/server/api";

/** Deletes every record of the chosen types (?types=body,reports). */
export const DELETE = authedRoute(async ({ url, user, db }) => {
  const types = (url.searchParams.get("types") ?? "").split(",").filter((t): t is DataType => t in DATA_TYPES);
  if (!types.length) throw new HttpError(400, "invalid_type", "Choose what to delete");
  await deleteFitnessData(db, user.id, types);
  return new Response(null, { status: 204 });
});
