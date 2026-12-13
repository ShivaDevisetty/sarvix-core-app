// Loads web/.env for tests that use the local database. CI sets the
// variables directly, so a missing file is fine.
import { config } from "dotenv";

config({ quiet: true });
