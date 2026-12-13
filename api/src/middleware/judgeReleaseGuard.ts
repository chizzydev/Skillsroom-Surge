import type { Request,Response,NextFunction } from "express";
import {env} from "../config/env.js";
import {AppError} from "../utils/AppError.js";
export function judgeReleaseGuard(req:Request,_res:Response,next:NextFunction){
  if(env.NODE_ENV!=="production"||!env.RELEASE_JUDGE_MODE||!["POST","PUT","PATCH","DELETE"].includes(req.method)){next();return;}
  const path=req.path.toLowerCase(); // Express routers are case-insensitive by default.
  const cashRoute=/^\/(?:wallet|admin\/(?:wallet|funding|settlements))(?:\/|$)/.test(path)||/\/(?:funding-submissions|wallet-funding)(?:\/|$)/.test(path);
  const paidEntry=/^\/(?:match-rooms|tournaments)(?:\/|$)/.test(path)&&[req.body?.entry_amount_minor,req.body?.entry_fee_amount_minor].some(value=>Number(value)>0);
  if(cashRoute||paidEntry){next(new AppError("Cash deposits and cash-entry events are disabled in this devnet release. Use a zero-entry rescue.",403,"CASH_DISABLED_IN_DEVNET_RELEASE"));return;}
  next();
}
