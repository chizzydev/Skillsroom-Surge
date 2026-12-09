import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import type { ZodSchema } from "zod";
import { AppError } from "../utils/AppError.js";

type Schemas = {
  body?: ZodSchema;
  params?: ZodSchema;
  query?: ZodSchema;
};

export function validateRequest(schemas: Schemas) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.params) req.params = schemas.params.parse(req.params) as typeof req.params;
      if (schemas.query) schemas.query.parse(req.query);
      next();
    } catch (error) {
      const details = error instanceof ZodError ? { issues: error.issues } : undefined;
      next(new AppError("Invalid request payload.", 400, "VALIDATION_ERROR", details));
    }
  };
}
