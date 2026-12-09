import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { registry } from "./registry";
import { API_VERSION } from "./version";

export function buildOpenApiDocument() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Sarvix Core API",
      version: API_VERSION,
      description: "Contract shared by the Sarvix web and Flutter clients.",
    },
    servers: [{ url: "/" }],
  });
}
