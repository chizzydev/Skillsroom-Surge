import { useEffect, type ReactNode } from "react";
import { router, useRootNavigationState } from "expo-router";

import { ActionFeedbackProvider } from "./ActionFeedbackProvider";
import { useAuthStore } from "../store/auth-store";
import { consumeInterruptedWalletHandoff } from "../features/surge/wallet-handoff";

export function ChampionshipRuntimeBridge({ children }: { children: ReactNode }) {
  const bootstrap = useAuthStore((state) => state.bootstrap);
  const userId = useAuthStore((state) => state.user?.id);
  const isSignedIn = useAuthStore((state) => state.isSignedIn);
  const isBootstrapping = useAuthStore((state) => state.isBootstrapping);
  const navigation = useRootNavigationState();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (isBootstrapping || !isSignedIn || !userId || !navigation?.key) return;
    let active = true;
    void consumeInterruptedWalletHandoff(userId).then((interrupted) => {
      if (active && interrupted) router.replace({ pathname: "/(app)/surge", params: { walletInterrupted: "1" } });
    }).catch(() => { /* Recovery metadata must never block normal Auth/Home bootstrap. */ });
    return () => { active = false; };
  }, [isBootstrapping, isSignedIn, userId, navigation?.key]);

  return <ActionFeedbackProvider>{children}</ActionFeedbackProvider>;
}
