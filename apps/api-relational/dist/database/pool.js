import { readFileSync } from "node:fs";
import { Pool } from "pg";
export function createPool(environment = process.env) {
    const ssl = environment.PGSSL === "true" ? {
        rejectUnauthorized: true,
        ...(environment.PGSSL_CA ? { ca: readFileSync(environment.PGSSL_CA, "utf8") } : {}),
    } : undefined;
    return new Pool({
        connectionString: environment.DATABASE_URL,
        ...(!environment.DATABASE_URL ? {
            host: environment.PGHOST ?? environment.DB_HOST ?? "localhost",
            port: Number(environment.PGPORT ?? environment.DB_PORT ?? 5432),
            database: environment.PGDATABASE ?? environment.DB_NAME ?? "universidade",
            user: environment.PGUSER ?? environment.DB_USER ?? "universidade",
            password: environment.PGPASSWORD ?? environment.DB_PASSWORD,
        } : {}),
        ssl,
        connectionTimeoutMillis: 5000,
        max: 10,
        idleTimeoutMillis: 30000,
    });
}
//# sourceMappingURL=pool.js.map