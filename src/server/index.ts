import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import quotationsRouter, { analyticsRouter, materializeSalesManagerNotifications } from "./routes/quotations";
import authRouter from "./routes/auth";
import mastersRouter from "./routes/masters";
import executiveRouter from "./routes/executive";
import usersRouter from "./routes/users";
import salesApiRouter from "./routes/salesApi";
import { logger } from "./utils/logger";
import { bigintJsonReplacer } from "./utils/json";
import { startNotificationEmailOutboxWorker } from "./services/notificationEmailOutbox";
import { isRealEmailEnabled, isSmtpConfigured, smtpEnvironmentDiagnostics, verifySmtpConnection } from "./services/notificationEmail";

const app = express();
app.set("json replacer", bigintJsonReplacer);
app.use(express.json());

function redactErrorPayload(value: unknown, key = ""): unknown {
  if (/(password|token|authorization|secret|cookie|credential|customer|project|email|phone|address|fullName|username)/i.test(key)) return "[REDACTED]";
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => redactErrorPayload(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50)
      .map(([childKey, childValue]) => [childKey, redactErrorPayload(childValue, childKey)]));
  }
  if (typeof value === "string") return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value === "bigint") return value.toString();
  return value;
}

app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
app.use("/api/products", salesApiRouter);
app.use("/api/rfq", salesApiRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/masters", mastersRouter);
app.use("/api/v1/executive", executiveRouter);
app.use("/api/v1/quotations", quotationsRouter);
app.use("/api/v1/analytics", analyticsRouter);
app.use("/api/v1/admin/users", usersRouter);

app.use((error: unknown, request: Request, response: Response, next: NextFunction) => {
  if (response.headersSent) { next(error); return; }
  const cause = error instanceof Error ? error : new Error("Unhandled request error");
  const causeRecord = error && typeof error === "object" ? error as { code?: unknown; name?: unknown; statusCode?: unknown } : {};
  const auth = (request as Request & { auth?: { userId?: bigint | string } }).auth;
  logger.error({
    event: "HTTP_UNHANDLED_ERROR",
    errorCode: typeof causeRecord.code === "string" ? causeRecord.code : typeof causeRecord.name === "string" ? causeRecord.name : cause.name,
    stackTrace: cause.stack,
    userId: auth?.userId,
    rfqId: request.params?.id,
    payload: redactErrorPayload(request.body),
    method: request.method,
    path: request.path,
  });
  const requestedStatus = typeof causeRecord.statusCode === "number" ? causeRecord.statusCode : undefined;
  const statusCode = requestedStatus !== undefined && requestedStatus >= 400 && requestedStatus <= 599 ? requestedStatus : 500;
  const publicMessage = statusCode === 503
    ? "Hệ thống đang xử lý nhiều yêu cầu cùng lúc. Vui lòng thử lại sau ít phút."
    : "Hệ thống gặp sự cố khi xử lý. Vui lòng thử lại; nếu lỗi tiếp diễn, liên hệ Quản trị viên.";
  response.status(statusCode).json({ error: publicMessage });
});

const port = Number(process.env.API_PORT ?? 4000);
app.listen(port, () => {
  if (isRealEmailEnabled() && isSmtpConfigured()) {
    startNotificationEmailOutboxWorker(materializeSalesManagerNotifications);
    void verifySmtpConnection()
      .then(() => logger.info({ event: "SMTP_CONNECTION_VERIFIED" }))
      .catch((error: unknown) => {
        const errorCode = error && typeof error === "object" && "code" in error && typeof error.code === "string"
          ? error.code.slice(0, 100)
          : error instanceof Error ? error.name.slice(0, 100) : "UNKNOWN";
        logger.error({ event: "SMTP_CONNECTION_VERIFICATION_FAILED", errorCode });
      });
  } else {
    logger.warn({
      event: "SMTP_NOT_CONFIGURED",
      ...smtpEnvironmentDiagnostics(),
      message: "Email delivery is paused; missing settings are listed without exposing their values.",
    });
  }
  logger.info({ event: "API_LISTENING", port });
});
