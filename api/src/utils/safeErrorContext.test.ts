import {describe,it,expect} from "vitest";
import {safeErrorContext} from "./safeErrorContext.js";
describe("production error context",()=>{
  it("retains a diagnostic code without serializing secret-bearing provider messages or request bodies",()=>{
    const error=Object.assign(Error("private-provider-token-must-not-appear"),{code:"ETIMEDOUT",body:{password:"private-password"},connectionString:"postgres://private"});
    const result=JSON.stringify(safeErrorContext(error));
    expect(result).toContain("ETIMEDOUT");expect(result).not.toContain("private-");expect(result).not.toContain("connectionString");
  });
});
