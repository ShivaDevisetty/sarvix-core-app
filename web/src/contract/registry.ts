import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { ApiError } from "./common";
import { HealthResponse } from "./health";

/**
 * Every API route is registered here. `pnpm contract` turns this registry into
 * contract/openapi.json, which the Flutter client is generated from.
 */
export const registry = new OpenAPIRegistry();

registry.register("ApiError", ApiError);

registry.registerPath({
  method: "get",
  path: "/api/v1/health",
  operationId: "getHealth",
  summary: "Service and database health",
  tags: ["system"],
  responses: {
    200: {
      description: "Service is running",
      content: { "application/json": { schema: HealthResponse } },
    },
  },
});
