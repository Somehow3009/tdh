import "dotenv/config";
import express from "express";
import quotationsRouter, { analyticsRouter } from "./routes/quotations";
import authRouter from "./routes/auth";
import mastersRouter from "./routes/masters";
import executiveRouter from "./routes/executive";
import usersRouter from "./routes/users";
import { logger } from "./utils/logger";
import { bigintJsonReplacer } from "./utils/json";

const app = express();
app.set("json replacer", bigintJsonReplacer);
app.use(express.json());
app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/masters", mastersRouter);
app.use("/api/v1/executive", executiveRouter);
app.use("/api/v1/quotations", quotationsRouter);
app.use("/api/v1/analytics", analyticsRouter);
app.use("/api/v1/admin/users", usersRouter);

const port = Number(process.env.API_PORT ?? 4000);
app.listen(port, () => logger.info({ event: "API_LISTENING", port }));
