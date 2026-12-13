package com.solanamobile.mobilewalletadapter.reactnative;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.CountDownLatch;

public final class AssociationResultRegistryTest {
    private static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }
    public static void main(String[] args) throws Exception {
        AssociationResultRegistry registry = new AssociationResultRegistry();
        AtomicInteger oldCancel = new AtomicInteger(), oldFinish = new AtomicInteger();
        AtomicInteger newCancel = new AtomicInteger(), newFinish = new AtomicInteger();
        int connection = registry.register(r -> oldCancel.incrementAndGet(), oldFinish::incrementAndGet);
        registry.retire(connection);
        int signature = registry.register(r -> newCancel.incrementAndGet(), newFinish::incrementAndGet);
        check(connection != signature, "Associations must have different result identities");
        check(!registry.resolve(connection, 0), "Retired connection cancellation must be ignored");
        check(oldCancel.get() == 0 && oldFinish.get() == 1 && newCancel.get() == 0 && newFinish.get() == 0,
              "Old cleanup must not cancel or finish the signature association");
        System.out.println("NATIVE_OLD_CONNECTION_CANNOT_CANCEL_SIGNATURE=PASS");

        check(registry.resolve(signature, 0), "Current genuine cancellation must be delivered");
        registry.retire(signature);
        check(!registry.resolve(signature, 0), "Duplicate callback must be ignored");
        check(newCancel.get() == 1 && newFinish.get() == 1, "Result and finish must occur once");
        System.out.println("NATIVE_REAL_CANCELLATION_AND_DUPLICATE_CLEANUP=PASS");

        check(!registry.resolve(19, 0) && !registry.resolve(0x10001, 0), "Unrelated picker results must remain unclaimed");
        System.out.println("NATIVE_NON_WALLET_RESULTS_UNCLAIMED=PASS");

        AtomicInteger throwFinish = new AtomicInteger();
        int throwing = registry.register(r -> { throw new IllegalStateException("synthetic callback fault"); }, throwFinish::incrementAndGet);
        try { registry.resolve(throwing, 0); throw new AssertionError("Expected callback failure"); }
        catch (IllegalStateException expected) { }
        registry.retire(throwing);
        check(throwFinish.get() == 1, "Throwing callback must still clean up exactly once");
        System.out.println("NATIVE_FAILURE_FINISHES_OWN_BACKGROUND_TASK=PASS");

        AtomicInteger racedResult = new AtomicInteger(), racedFinish = new AtomicInteger();
        int raced = registry.register(r -> racedResult.incrementAndGet(), racedFinish::incrementAndGet);
        CountDownLatch start = new CountDownLatch(1);
        Thread a = new Thread(() -> { try { start.await(); registry.resolve(raced, 0); } catch (InterruptedException e) { throw new RuntimeException(e); } });
        Thread b = new Thread(() -> { try { start.await(); registry.retire(raced); } catch (InterruptedException e) { throw new RuntimeException(e); } });
        a.start(); b.start(); start.countDown(); a.join(); b.join();
        check(racedFinish.get() == 1 && racedResult.get() <= 1, "Racing close/result must finish once");
        System.out.println("NATIVE_RACING_CLOSE_AND_RESULT_EXACTLY_ONCE=PASS");

        AssociationResultRegistry exhausted = new AssociationResultRegistry();
        for (int i = 0; i < 0x3000; i++) exhausted.retire(exhausted.register(r -> {}, () -> {}));
        try { exhausted.register(r -> {}, () -> {}); throw new AssertionError("Code identities must not wrap"); }
        catch (IllegalStateException expected) { }
        System.out.println("NATIVE_RESULT_IDENTITIES_DO_NOT_WRAP=PASS");
    }
}
