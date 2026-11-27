import "dotenv/config";
import { createApp } from "./app.js";
import { createPool } from "./database/pool.js";
const pool = createPool();
pool.on("error", () => { console.error("API relacional: conexão ociosa indisponível."); });
const server = createApp(pool).listen(Number(process.env.PORT ?? 3001), () => {
    console.log(`API relacional disponível na porta ${process.env.PORT ?? 3001}.`);
});
for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => { server.close(() => { void pool.end(); }); });
}
//# sourceMappingURL=server.js.map