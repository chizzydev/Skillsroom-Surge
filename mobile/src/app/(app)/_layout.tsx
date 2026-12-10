import { Redirect, Stack } from "expo-router";
import { SessionBootstrapScreen } from "../../features/auth/screens/SessionBootstrapScreen";
import { useAuthStore } from "../../store/auth-store";

export default function AppLayout() {
  const isBootstrapping = useAuthStore((state) => state.isBootstrapping);
  const isSignedIn = useAuthStore((state) => state.isSignedIn);
  const bootstrapError = useAuthStore((state) => state.bootstrapError);

  if (isBootstrapping || bootstrapError) return <SessionBootstrapScreen />;

  if (!isSignedIn) return <Redirect href="/(auth)/login" />;

  return <Stack screenOptions={{ headerShown: false }} />;
}
