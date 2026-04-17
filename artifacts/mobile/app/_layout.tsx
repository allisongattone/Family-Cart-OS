import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as SecureStore from "expo-secure-store";
import { setAuthTokenGetter, setBaseUrl } from "@workspace/api-client-react";
import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  HouseholdAuthProvider,
  useHouseholdAuth,
} from "@/contexts/AuthContext";
import { HouseholdProvider } from "@/contexts/HouseholdContext";
import { AuthProvider, useAuth } from "@/lib/auth";

SplashScreen.preventAutoHideAsync();

const domain = process.env.EXPO_PUBLIC_DOMAIN;
if (domain) setBaseUrl(`https://${domain}`);
setAuthTokenGetter(() => SecureStore.getItemAsync("auth_session_token"));

const queryClient = new QueryClient();

function RootStack() {
  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="sign-in" options={{ headerShown: false }} />
    </Stack>
  );
}

function LoginScreen() {
  const { login, isLoading } = useAuth();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "#1e3a2a",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 32,
      }}
    >
      <Text
        style={{
          fontFamily: "Inter_700Bold",
          fontSize: 32,
          color: "#ffffff",
          letterSpacing: -0.6,
          marginBottom: 8,
        }}
      >
        Family Cart OS
      </Text>
      <Text
        style={{
          fontFamily: "Inter_400Regular",
          fontSize: 14,
          color: "rgba(255,255,255,0.75)",
          textAlign: "center",
          marginBottom: 32,
        }}
      >
        Plan meals, manage your pantry, and run the household together.
      </Text>
      <Pressable
        onPress={login}
        disabled={isLoading}
        style={{
          backgroundColor: "#ffffff",
          paddingHorizontal: 28,
          paddingVertical: 14,
          borderRadius: 999,
          opacity: isLoading ? 0.7 : 1,
        }}
      >
        <Text
          style={{
            fontFamily: "Inter_600SemiBold",
            fontSize: 15,
            color: "#1e3a2a",
          }}
        >
          {isLoading ? "Loading…" : "Log in to continue"}
        </Text>
      </Pressable>
    </View>
  );
}

function ReplitAuthGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: "#1e3a2a",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color="#ffffff" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  return <>{children}</>;
}

function HouseholdAuthGate({ children }: { children: React.ReactNode }) {
  const { auth, ready } = useHouseholdAuth();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (!ready) return;
    const inSignIn = segments[0] === "sign-in";
    if (!auth && !inSignIn) {
      router.replace("/sign-in");
    } else if (auth && inSignIn) {
      router.replace("/");
    }
  }, [auth, ready, segments, router]);

  return <>{children}</>;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView>
            <KeyboardProvider>
              <AuthProvider>
                <ReplitAuthGate>
                  <HouseholdAuthProvider>
                    <HouseholdProvider>
                      <HouseholdAuthGate>
                        <RootStack />
                      </HouseholdAuthGate>
                    </HouseholdProvider>
                  </HouseholdAuthProvider>
                </ReplitAuthGate>
              </AuthProvider>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
