import express from "express";
import { ApiError } from "./errors/ApiError.js";
import { errorHandler } from "./errors/errorHandler.js";
import { CrudRepository } from "./repositories/CrudRepository.js";
import { createRoutes } from "./routes/index.js";
import { CrudService } from "./services/CrudService.js";
export function createApp(database) {
    const app = express();
    app.disable("x-powered-by");
    app.use(express.json({ limit: "256kb" }));
    app.use((request, response, next) => {
        response.setHeader("Access-Control-Allow-Origin", process.env.CORS_ORIGIN ?? "http://localhost:3000");
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type");
        response.setHeader("Cache-Control", "no-store");
        if (request.method === "OPTIONS") {
            response.status(204).end();
            return;
        }
        next();
    });
    app.get("/health", async (_request, response) => {
        try {
            await database.query("SELECT 1");
            response.json({ status: "ok", database: "postgresql" });
        }
        catch {
            response.status(503).json({ status: "error", database: "postgresql", error: { code: "DATABASE_UNAVAILABLE", message: "O PostgreSQL está indisponível." } });
        }
    });
    app.use("/api/relacional", createRoutes(new CrudService(new CrudRepository(database))));
    app.use((_request, _response, next) => { next(new ApiError(404, "NOT_FOUND", "Rota não encontrada.")); });
    app.use(errorHandler);
    return app;
}
//# sourceMappingURL=app.js.map