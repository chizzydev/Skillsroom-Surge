import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";

type PgLikeError = Error & {
  code?: string;
  constraint?: string;
  detail?: string;
};

function normalizeUnexpectedError(error: unknown) {
  if (error instanceof AppError) return error;
  const parser=error as {type?:string};
  if(parser?.type==="entity.parse.failed")return new AppError("Request JSON is invalid.",400,"INVALID_JSON");
  if(parser?.type==="entity.too.large")return new AppError("Request is too large.",413,"REQUEST_TOO_LARGE");

  const pgError = error as PgLikeError | null;
  if (pgError?.code === "55P03" || pgError?.code === "40P01")
    return new AppError("This action is being updated. Retry the same request.", 409, "CONCURRENT_STATE_CHANGE");
  if (pgError?.code === "23503") {
    return new AppError(
      "The room data changed while this action was being saved. Refresh the room and submit the result again.",
      409,
      "RELATED_RECORD_NOT_READY",
    );
  }

  if (pgError?.code === "23505") {
    return new AppError(
      "This action was already recorded. Refresh the room to see the latest state.",
      409,
      "DUPLICATE_ACTION",
    );
  }

  if (pgError?.code === "22P02" || pgError?.code === "23514" || pgError?.code === "23502") {
    return new AppError(
      "Submitted data did not pass server validation. Review the form and try again.",
      400,
      "INVALID_PERSISTED_INPUT",
    );
  }

  if (pgError?.code === "42703" || pgError?.code === "42P01" || pgError?.code === "42883") {
    return new AppError(
      "Settlement data is out of sync with the current deploy. Refresh the page and verify the latest migration is live.",
      500,
      "SETTLEMENT_SCHEMA_OUT_OF_SYNC",
    );
  }

  return new AppError("Something went wrong.", 500, "INTERNAL_SERVER_ERROR");
}

export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction) {
  const appError = normalizeUnexpectedError(error);

  if (appError.statusCode >= 500) {
    logger.error({ err: error, requestId: req.requestId }, "Unhandled request error");
  }

  res.status(appError.statusCode).json({
    ok: false,
    error: {
      code: appError.code,
      message: appError.message,
      requestId: req.requestId,
      details: env.NODE_ENV === "production" ? undefined : appError.details,
    },
  });
}
