import { authedRoute } from "@/modules/auth/server/route";
import { FITNESS, libraryExercises } from "@/modules/fitness/server/fitness";
import { listRecords } from "@/server/records";

/** The built-in exercise library plus the person's own exercises. */
export const GET = authedRoute(async ({ user, db }) => ({ exercises: [...libraryExercises(), ...(await listRecords(db, FITNESS.exercises, user.id))] }));
