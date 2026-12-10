import { QueryClientProvider } from "@tanstack/react-query";
import { Slot } from "expo-router";

import { ActionFeedbackProvider } from "../src/providers/ActionFeedbackProvider";
import { queryClient } from "../src/providers/query-client";

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <ActionFeedbackProvider>
        <Slot />
      </ActionFeedbackProvider>
    </QueryClientProvider>
  );
}
