import type { Database } from "bun:sqlite";
import type { SessionUser } from "./sessions";

// Shared route environment. Kept in its own file so the HTTP surface, the guards and
// each route module can refer to one definition without importing each other.
export type AppEnv = {
  Variables: {
    db: Database;
    session: SessionUser | null;
    sessionToken: string | undefined;
  };
};