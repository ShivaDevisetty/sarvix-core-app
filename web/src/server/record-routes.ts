import "server-only";
import { authedRoute } from "@/modules/auth/server/route";
import { json, notFound, readJson } from "@/server/api";
import { type Collection, createRecord, deleteRecord, getRecord, listRecords, readListQuery, updateRecord } from "@/server/records";

/**
 * GET/POST /api/v1/{module}/{collection} and GET/PATCH/DELETE
 * /api/v1/{module}/{collection}/{id} for every collection of a module.
 */
export function collectionRoutes(collections: Record<string, Collection>) {
  const pick = (name: string) => {
    const c = collections[name];
    if (!c) throw notFound("Page");
    return c;
  };
  return {
    GET: authedRoute<{ collection: string }>(async ({ url, params, user, db }) => ({
      items: await listRecords(db, pick(params.collection), user.id, readListQuery(url)),
    })),
    POST: authedRoute<{ collection: string }>(async ({ request, params, user, db }) =>
      json(await createRecord(db, pick(params.collection), user.id, await readJson(request)), { status: 201 }),
    ),
  };
}

export function itemRoutes(collections: Record<string, Collection>) {
  const pick = (name: string) => {
    const c = collections[name];
    if (!c) throw notFound("Page");
    return c;
  };
  type P = { collection: string; id: string };
  return {
    GET: authedRoute<P>(async ({ params, user, db }) => getRecord(db, pick(params.collection), user.id, params.id)),
    PATCH: authedRoute<P>(async ({ request, params, user, db }) => updateRecord(db, pick(params.collection), user.id, params.id, await readJson(request))),
    DELETE: authedRoute<P>(async ({ params, user, db }) => {
      await deleteRecord(db, pick(params.collection), user.id, params.id);
      return new Response(null, { status: 204 });
    }),
  };
}
