import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import rateLimit from "express-rate-limit";
import { dbPool } from "../config/db.js";
import { assertE5dDatabase } from "./e5d/fixtures.js";
import { PostgresRateLimitStore } from "../middleware/postgresRateLimitStore.js";
import { runMigrations, verifyMigrationCompatibility } from "../db/migrate.js";
import { env } from "../config/env.js";
import { ownedAuthService } from "./ownedAuthService.js";
import {judgeReleaseGuard} from "../middleware/judgeReleaseGuard.js";
import * as authEmail from "./authEmailService.js";
import { AppError } from "../utils/AppError.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { errorHandler } from "../middleware/errorHandler.js";

describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)(
  "release real PostgreSQL deployment/rate boundary",
  () => {
    beforeAll(() => assertE5dDatabase());
    afterAll(() => dbPool.end());
    it("matches Express routing case for cash guards while keeping zero-entry actions available",async()=>{
      const original=env.NODE_ENV,mode=env.RELEASE_JUDGE_MODE;env.NODE_ENV="production";env.RELEASE_JUDGE_MODE=true;
      const app=express();app.use(express.json());app.use(judgeReleaseGuard);
      app.post("/wallet/topups",(_req,res)=>res.status(201).json({unsafeCashRouteReached:true}));
      app.post("/match-rooms/challenges",(_req,res)=>res.status(201).json({zeroEntryAllowed:true}));
      app.use(errorHandler);
      try{
        for(const path of ["/wallet/topups","/WaLlEt/topups","/ADMIN/FUNDING/review"]){
          const response=await request(app).post(path).send({});
          expect(response.status).toBe(403);expect(response.body.error?.code).toBe("CASH_DISABLED_IN_DEVNET_RELEASE");
        }
        expect((await request(app).post("/MaTcH-RoOmS/challenges").send({entry_amount_minor:100})).status).toBe(403);
        expect((await request(app).post("/MaTcH-RoOmS/challenges").send({entry_amount_minor:0})).status).toBe(201);
      }finally{env.NODE_ENV=original;env.RELEASE_JUDGE_MODE=mode;}
    });
    it("returns a primary game's identity for the owning profile without cross-user rows",async()=>{
      const user=randomUUID(),slug='release-profile-'+randomUUID();
      await dbPool.query("INSERT INTO app_users(id,role,status) VALUES($1,'player','active')",[user]);
      const game=(await dbPool.query("INSERT INTO games(slug,name,platform) VALUES($1,'Release profile game','Mobile') RETURNING id",[slug])).rows[0];
      await dbPool.query("INSERT INTO user_game_accounts(user_id,game_id,handle,handle_normalized,platform,region,is_primary) VALUES($1,$2,'ReleaseLab','releaselab','Mobile','NG',TRUE)",[user,game.id]);
      expect(await profileQueries.listGameAccounts(user)).toMatchObject([{game_slug:slug,game_name:'Release profile game',handle:'ReleaseLab',is_primary:true}]);
      expect(await profileQueries.listGameAccounts(randomUUID())).toEqual([]);
    });
    it("registration and recovery never claim delivery after the email provider rejects", async () => {
      const original=env.NODE_ENV; env.NODE_ENV="production";
      const email=`release-${randomUUID()}@example.com`, username=`r${randomUUID().replaceAll('-','').slice(0,15)}`;
      const rejection=new AppError("Email delivery failed. Retry shortly.",503,"AUTH_EMAIL_DELIVERY_FAILED");
      const configured=vi.spyOn(authEmail,"authEmailConfigured").mockReturnValue(true);
      const verification=vi.spyOn(authEmail,"sendVerificationEmail").mockRejectedValue(rejection);
      const reset=vi.spyOn(authEmail,"sendPasswordResetEmail").mockRejectedValue(rejection);
      try {
        await expect(ownedAuthService.register({email,username,password:"Release-Test-Only!2026",password_confirm:"Release-Test-Only!2026"},{})).rejects.toMatchObject({code:"AUTH_EMAIL_DELIVERY_FAILED"});
        expect((await dbPool.query("SELECT email_verified FROM app_users WHERE email=$1",[email])).rows[0].email_verified).toBe(false);
        await expect(ownedAuthService.requestEmailVerification({email},{})).rejects.toMatchObject({code:"AUTH_EMAIL_DELIVERY_FAILED"});
        await expect(ownedAuthService.requestPasswordReset({email},{})).rejects.toMatchObject({code:"AUTH_EMAIL_DELIVERY_FAILED"});
      } finally { configured.mockRestore(); verification.mockRestore(); reset.mockRestore(); env.NODE_ENV=original; }
    });
  it("devnet release blocks legacy cash actions without blocking wallet identity",()=>{
    const original=env.NODE_ENV,mode=env.RELEASE_JUDGE_MODE;env.NODE_ENV="production";env.RELEASE_JUDGE_MODE=true;
    try{
      const check=(path:string,body:object={})=>{let error:unknown;judgeReleaseGuard({path,method:"POST",body} as never,{} as never,(e?:unknown)=>{error=e;});return error;};
      expect(check("/wallet/topups")).toMatchObject({code:"CASH_DISABLED_IN_DEVNET_RELEASE"});
      expect(check("/match-rooms/challenges",{entry_amount_minor:100})).toMatchObject({code:"CASH_DISABLED_IN_DEVNET_RELEASE"});
      expect(check("/network/wallet/challenge")).toBeUndefined();
      expect(check("/match-rooms/challenges",{entry_amount_minor:0})).toBeUndefined();
    }finally{env.NODE_ENV=original;env.RELEASE_JUDGE_MODE=mode;}
  });
    it("production cannot claim first owner through the public setup flow", async () => {
      const original = env.NODE_ENV;
      env.NODE_ENV = "production";
      try {
        await expect(
          ownedAuthService.setupFirstOwner(
            {
              email: "attacker@example.com",
              password: "not-an-operator-password",
            },
            {},
          ),
        ).rejects.toMatchObject({ code: "PUBLIC_OWNER_SETUP_DISABLED" });
      } finally {
        env.NODE_ENV = original;
      }
    });
    it("serializes concurrent migration runners and verifies every checksum", async () => {
      await Promise.all([runMigrations(), runMigrations()]);
      const schema = await verifyMigrationCompatibility();
      expect(schema.latest).toBe("100_autonomous_campaign_settlement.sql");
    });
    it("limits concurrent requests globally across two independent API instances", async () => {
      const namespace = "release-race-" + randomUUID();
      const app = () => {
        const a = express();
        a.use(
          rateLimit({
            windowMs: 60000,
            limit: 3,
            store: new PostgresRateLimitStore(namespace),
            keyGenerator: () => "one-user",
            validate: false,
          }),
        );
        a.get("/", (_q, r) => r.send("ok"));
        return a;
      };
      const a = app(),
        b = app();
      const responses = await Promise.all(
        Array.from({ length: 12 }, (_, i) => request(i % 2 ? a : b).get("/")),
      );
      expect(responses.filter((r) => r.status === 200)).toHaveLength(3);
      expect(responses.filter((r) => r.status === 429)).toHaveLength(9);
      const restarted = app();
      expect((await request(restarted).get("/")).status).toBe(429);
      await dbPool.query("DELETE FROM release_rate_limits WHERE namespace=$1", [
        namespace,
      ]);
    });
    it("a DB fault cannot silently replace the shared limiter with unlimited local memory", async () => {
      const bad = {
        query: async () => {
          throw Error("database unavailable");
        },
      } as unknown as typeof dbPool;
      const store = new PostgresRateLimitStore("fault", bad);
      await expect(store.increment("someone")).rejects.toThrow(
        "database unavailable",
      );
    });
  },
);
