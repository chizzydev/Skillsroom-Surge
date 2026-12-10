import { useEffect, type ReactNode } from "react";

import { ActionFeedbackProvider } from "./ActionFeedbackProvider";
import { useAuthStore } from "../store/auth-store";

export function ChampionshipRuntimeBridge({ children }: { children: ReactNode }) {
  const bootstrap = useAuthStore((state) => state.bootstrap);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return <ActionFeedbackProvider>{children}</ActionFeedbackProvider>;
}