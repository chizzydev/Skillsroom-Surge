import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
vi.mock("../config/db.js",()=>({dbPool:{query:vi.fn(async()=>({rows:[]}))}}));
vi.mock("../config/env.js",()=>({env:{DEPLOYMENT_REVISION:"unit-revision"}}));
vi.mock("../utils/logger.js",()=>({logger:{warn:vi.fn()}}));
import {managedLoop} from "./managedLoop.js";
beforeEach(()=>vi.useFakeTimers());afterEach(()=>vi.useRealTimers());
describe("managed worker lifecycle",()=>{
  it("never overlaps work and drains the active tick before shutdown",async()=>{
    let finish:()=>void=()=>{};
    const work=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
    const loop=managedLoop("test",10,work);
    await vi.advanceTimersByTimeAsync(100);
    expect(work).toHaveBeenCalledTimes(1);expect(loop.ready()).toBe(true);
    let drained=false;const stopping=loop.stop().then(()=>{drained=true;});
    await Promise.resolve();expect(drained).toBe(false);finish();await stopping;
    await vi.advanceTimersByTimeAsync(100);expect(work).toHaveBeenCalledTimes(1);expect(loop.ready()).toBe(false);
  });
});
