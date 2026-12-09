import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // A placeholder keeps `prisma generate` and `prisma validate` working in CI
    // without a database. Commands that connect need a real DATABASE_URL.
    url:
      process.env["DATABASE_URL"] ??
      "postgresql://placeholder:placeholder@localhost:5432/placeholder",
  },
});
