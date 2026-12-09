import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

// Every contract schema imports `z` from here so it can carry OpenAPI metadata.
extendZodWithOpenApi(z);

export { z };
