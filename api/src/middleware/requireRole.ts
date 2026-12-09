import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";

const roleRank: Record<UserRole, number> = {
  player: 1,
  support: 2,
  moderator: 3,
  admin: 4,
  owner: 5
};

export function requireRole(minRole: UserRole) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user || roleRank[user.role] < roleRank[minRole]) {
      next(new AppError("You do not have access to this resource.", 403, "FORBIDDEN"));
      return;
    }
    next();
  };
}

export function requireAnyRole(allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user || !allowedRoles.includes(user.role)) {
      next(new AppError("You do not have access to this resource.", 403, "FORBIDDEN"));
      return;
    }
    next();
  };
}
