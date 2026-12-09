import type { Request, Response } from "express";

export function notFound(req: Request, res: Response) {
  res.status(404).json({
    ok: false,
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.path} was not found.`,
      requestId: req.requestId
    }
  });
}
