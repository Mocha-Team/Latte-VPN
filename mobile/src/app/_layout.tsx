import { JetBrainsMono_400Regular } from "@expo-google-fonts/jetbrains-mono/400Regular";
import { Lora_400Regular_Italic } from "@expo-google-fonts/lora/400Regular_Italic";
import { Outfit_400Regular } from "@expo-google-fonts/outfit/400Regular";
import { Outfit_500Medium } from "@expo-google-fonts/outfit/500Medium";
import { Outfit_600SemiBold } from "@expo-google-fonts/outfit/600SemiBold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createApi, DEFAULT_BASE_URL } from "../lib/api";
import { API_KEY_NAME, AuthProvider, useAuth } from "../lib/auth";
import { installCrashReporting } from "../lib/crash";
import { secureStore } from "../lib/deviceStore";
import { colors } from "../lib/theme";
import { ToastProvider } from "../lib/toast";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

installCrashReporting(Constants.expoConfig?.version ?? "unknown", async (report) => {
  const key = await secureStore.getItemAsync(API_KEY_NAME);
  if (!key) return;
  await createApi({ baseUrl: DEFAULT_BASE_URL, getKey: () => key }).reportCrash(report);
});

function Routes() {
  const { ready } = useAuth();
  const [fontsLoaded, fontError] = useFonts({ Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold, JetBrainsMono_400Regular, Lora_400Regular_Italic });
  const loaded = ready && (fontsLoaded || !!fontError);

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded]);

  if (!loaded) return null;

  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "fade" }} />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ToastProvider>
        <AuthProvider>
          <StatusBar style="light" />
          <Routes />
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}
