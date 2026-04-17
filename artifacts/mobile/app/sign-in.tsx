import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PillButton } from "@/components/ui";
import { useHouseholdAuth } from "@/contexts/AuthContext";
import { seedHousehold } from "@/data/seed";
import { useColors } from "@/hooks/useColors";
import { ApiError } from "@/lib/api";

type Mode = "join" | "create";

export default function SignInScreen() {
  const c = useColors();
  const { signIn, signUp } = useHouseholdAuth();

  const [mode, setMode] = useState<Mode>("join");
  const [code, setCode] = useState("");
  const [memberName, setMemberName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seedNames = React.useMemo(
    () => seedHousehold().members.map((m) => m.name),
    [],
  );

  const handleSubmit = async () => {
    setError(null);
    const trimmedCode = code.trim();
    const trimmedName = memberName.trim();
    if (!trimmedCode) {
      setError("Enter a household code");
      return;
    }
    if (!trimmedName) {
      setError("Enter your name");
      return;
    }
    setBusy(true);
    try {
      if (mode === "create") {
        // Seed a fresh household; the chosen name must exist in the seed roster
        // (anyone can pick a starter family member).
        const seed = seedHousehold();
        const found = seed.members.find(
          (m) => m.name.toLowerCase() === trimmedName.toLowerCase(),
        );
        if (!found) {
          setError(
            `Pick one of the starter members: ${seedNames.join(", ")}`,
          );
          setBusy(false);
          return;
        }
        await signUp({
          code: trimmedCode,
          memberName: found.name,
          household: { ...seed, currentUserId: found.id },
        });
      } else {
        await signIn({ code: trimmedCode, memberName: trimmedName });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(prettyError(err.code ?? err.message));
      } else {
        setError("Could not reach the server. Check your connection.");
      }
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: 24, paddingTop: 48, gap: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: 8 }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                backgroundColor: c.primary,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Feather name="shopping-cart" size={28} color={c.primaryForeground} />
            </View>
            <Text
              style={{
                fontFamily: "Inter_700Bold",
                fontSize: 28,
                color: c.foreground,
                letterSpacing: -0.5,
              }}
            >
              Family Cart OS
            </Text>
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 15,
                color: c.mutedForeground,
                lineHeight: 21,
              }}
            >
              Share your pantry, plan, and cart across every phone in the
              household.
            </Text>
          </View>

          <View
            style={{
              flexDirection: "row",
              backgroundColor: c.muted,
              borderRadius: 12,
              padding: 4,
              gap: 4,
            }}
          >
            {(["join", "create"] as Mode[]).map((m) => {
              const active = mode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => {
                    setMode(m);
                    setError(null);
                  }}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 10,
                    alignItems: "center",
                    backgroundColor: active ? c.card : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontFamily: "Inter_600SemiBold",
                      fontSize: 13,
                      color: active ? c.foreground : c.mutedForeground,
                    }}
                  >
                    {m === "join" ? "Join household" : "Create household"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ gap: 16 }}>
            <Field
              label="Household code"
              hint={
                mode === "create"
                  ? "Pick a code your family will share."
                  : "Use the code from someone in your family."
              }
              value={code}
              onChangeText={setCode}
              placeholder="e.g. cooper-fam"
              autoCapitalize="none"
            />
            <Field
              label="Your name"
              hint={
                mode === "create"
                  ? `Pick a starter member: ${seedNames.join(", ")}`
                  : "Match the name your manager set up."
              }
              value={memberName}
              onChangeText={setMemberName}
              placeholder="e.g. Diana"
              autoCapitalize="words"
            />
          </View>

          {error ? (
            <View
              style={{
                backgroundColor: "#f3d5d1",
                padding: 12,
                borderRadius: 12,
              }}
            >
              <Text
                style={{
                  color: c.destructive,
                  fontFamily: "Inter_500Medium",
                  fontSize: 13,
                }}
              >
                {error}
              </Text>
            </View>
          ) : null}

          <PillButton
            label={
              busy
                ? "Working…"
                : mode === "create"
                  ? "Create household"
                  : "Sign in"
            }
            onPress={handleSubmit}
            icon={busy ? undefined : "arrow-right"}
            disabled={busy}
          />
          {busy ? (
            <ActivityIndicator color={c.primary} />
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const Field: React.FC<{
  label: string;
  hint?: string;
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
  autoCapitalize?: "none" | "words";
}> = ({ label, hint, value, onChangeText, placeholder, autoCapitalize }) => {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text
        style={{
          fontFamily: "Inter_600SemiBold",
          fontSize: 13,
          color: c.foreground,
        }}
      >
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.mutedForeground}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        style={{
          backgroundColor: c.card,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 12,
          paddingHorizontal: 14,
          paddingVertical: 12,
          fontFamily: "Inter_500Medium",
          fontSize: 15,
          color: c.foreground,
        }}
      />
      {hint ? (
        <Text
          style={{
            fontFamily: "Inter_400Regular",
            fontSize: 12,
            color: c.mutedForeground,
          }}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({});
void styles;

function prettyError(code: string): string {
  switch (code) {
    case "household_not_found":
      return "No household found with that code. Check spelling, or create a new one.";
    case "member_not_found":
      return "That name isn't on the household. Ask the manager to add you.";
    case "household_exists":
      return "That household code is already taken — try a different one or sign in instead.";
    case "member_not_in_household":
      return "That name isn't in the starter family. Try one of the suggested names.";
    case "code_required":
      return "Enter a household code.";
    case "member_name_required":
      return "Enter your name.";
    default:
      return code;
  }
}
