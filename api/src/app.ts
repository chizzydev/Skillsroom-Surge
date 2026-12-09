import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { requestContext } from "./middleware/requestContext.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { apiRateLimiter } from "./middleware/rateLimiter.js";
import { trustedOrigin } from "./middleware/trustedOrigin.js";
import { registerRoutes } from "./routes/index.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.use(
    cors({
      credentials: true,
      origin: env.WEB_APP_ORIGIN
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(requestContext);
  app.use(requestLogger);
  app.use(trustedOrigin);
  app.use(apiRateLimiter);

  registerRoutes(app);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
