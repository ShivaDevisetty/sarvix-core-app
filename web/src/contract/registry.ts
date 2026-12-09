import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { ApiError } from "./common";
import { HealthResponse } from "./health";
import { AccountExport, MeResponse, Settings, UpdateSettingsRequest } from "./me";
import { RegionsResponse } from "./regions";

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

// Account endpoints accept either the session cookie (web) or
// `Authorization: Bearer <token>` (Flutter; token from sign-in's
// `set-auth-token` response header).
const bearer = registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
});
const authed = [{ [bearer.name]: [] }];
const errors = {
  400: { description: "Invalid request", content: { "application/json": { schema: ApiError } } },
  401: { description: "Not signed in", content: { "application/json": { schema: ApiError } } },
};

registry.registerPath({
  method: "get",
  path: "/api/v1/regions",
  operationId: "listRegions",
  summary: "Supported countries and their default formats",
  tags: ["settings"],
  responses: { 200: { description: "Regions", content: { "application/json": { schema: RegionsResponse } } } },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/me",
  operationId: "getMe",
  summary: "Signed-in user and their settings",
  tags: ["settings"],
  security: authed,
  responses: {
    200: { description: "Current user", content: { "application/json": { schema: MeResponse } } },
    401: errors[401],
  },
});

registry.registerPath({
  method: "patch",
  path: "/api/v1/me/settings",
  operationId: "updateSettings",
  summary: "Change settings, or finish onboarding",
  tags: ["settings"],
  security: authed,
  request: { body: { content: { "application/json": { schema: UpdateSettingsRequest } } } },
  responses: {
    200: { description: "Updated settings", content: { "application/json": { schema: Settings } } },
    ...errors,
  },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/me/export",
  operationId: "exportAccount",
  summary: "Download everything Sarvix holds about the account",
  tags: ["settings"],
  security: authed,
  responses: {
    200: { description: "Account export", content: { "application/json": { schema: AccountExport } } },
    401: errors[401],
  },
});
