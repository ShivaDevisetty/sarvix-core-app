import { z } from "./zod";

/** Error body returned by every API endpoint on failure. */
export const ApiError = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: "validation_failed" }),
      message: z.string().openapi({ example: "email is required" }),
    }),
  })
  .openapi("ApiError");

export type ApiError = z.infer<typeof ApiError>;
