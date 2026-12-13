package com.solanamobile.mobilewalletadapter.reactnative;

import java.util.HashMap;
import java.util.Map;
import java.util.function.IntConsumer;

/** Per-association Android results and one-shot background-task cleanup. */
public final class AssociationResultRegistry {
    private static final class Entry {
        final IntConsumer result;
        final Runnable finish;
        Entry(IntConsumer result, Runnable finish) { this.result = result; this.finish = finish; }
    }
    private final Map<Integer, Entry> pending = new HashMap<>();
    private int nextCode = 0x5000;

    public synchronized int register(IntConsumer result, Runnable finish) {
        // Do not recycle identities while a late Android callback can still arrive.
        if (nextCode > 0x7fff) throw new IllegalStateException("Reopen Skillsroom before another wallet request.");
        int code = nextCode++;
        pending.put(code, new Entry(result, finish));
        return code;
    }

    public synchronized boolean resolve(int code, int resultCode) {
        Entry entry = pending.remove(code);
        if (entry == null) return false;
        try { entry.result.accept(resultCode); }
        finally { entry.finish.run(); }
        return true;
    }

    public synchronized void retire(Integer code) {
        Entry entry = code == null ? null : pending.remove(code);
        if (entry != null) entry.finish.run();
    }
}
