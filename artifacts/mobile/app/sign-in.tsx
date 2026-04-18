import { Feather } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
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
import {
  CREATE_ROLE_LABEL,
  type CreateMemberRole,
} from "@/data/types";
import { useColors } from "@/hooks/useColors";
import { ApiError, type AuthResponse, type SignupMemberInput } from "@/lib/api";

type Mode = "join" | "create";

type DraftMember = {
  key: string;
  name: string;
  age: string; // string while editing
  role: CreateMemberRole;
  invitePreference: "now" | "later";
  email: string;
};

const ADULT_ROLES: CreateMemberRole[] = ["co_admin", "adult", "teen"];

function newKey(): string {
  return Math.random().toString(36).slice(2, 9);
}

function emptyMember(): DraftMember {
  return {
    key: newKey(),
    name: "",
    age: "",
    role: "adult",
    invitePreference: "later",
    email: "",
  };
}

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

export default function SignInScreen() {
  const c = useColors();
  const { signIn, createHousehold, commitAuth } = useHouseholdAuth();
  const params = useLocalSearchParams<{
    code?: string;
    mode?: string;
    name?: string;
  }>();

  const [mode, setMode] = useState<Mode>(
    params.mode === "create" ? "create" : "join",
  );

  // Join-mode state
  const [joinCode, setJoinCode] = useState(
    typeof params.code === "string" ? params.code : "",
  );
  const [joinName, setJoinName] = useState(
    typeof params.name === "string" ? params.name : "",
  );

  // Apply incoming deep-link params (e.g. user taps a fresh invite link
  // while the sign-in screen is already mounted). Each new distinct code
  // OR member name overrides whatever was in the field and switches back
  // to the Join tab — so a follow-up link that targets a different
  // invitee on the same household still re-prefills correctly.
  const lastAppliedCode = useRef<string | null>(
    typeof params.code === "string" ? params.code : null,
  );
  const lastAppliedName = useRef<string | null>(
    typeof params.name === "string" ? params.name : null,
  );
  useEffect(() => {
    const incomingCode =
      typeof params.code === "string" ? params.code : null;
    const incomingName =
      typeof params.name === "string" ? params.name : null;
    const codeChanged =
      incomingCode != null && incomingCode !== lastAppliedCode.current;
    const nameChanged =
      incomingName != null && incomingName !== lastAppliedName.current;
    if (!codeChanged && !nameChanged) return;
    if (codeChanged) {
      lastAppliedCode.current = incomingCode;
      setJoinCode(incomingCode!);
    }
    if (nameChanged) {
      lastAppliedName.current = incomingName;
      setJoinName(incomingName!);
    }
    setMode("join");
  }, [params.code, params.name]);

  // Create-mode state
  const [householdName, setHouseholdName] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [memberCountText, setMemberCountText] = useState("1");
  const [inviteOthers, setInviteOthers] = useState(false);
  const [members, setMembers] = useState<DraftMember[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Outcome of a successful create — owner sees invite credential before
  // continuing into the household.
  const [createResult, setCreateResult] = useState<AuthResponse | null>(null);

  const totalMembers = useMemo(() => {
    const n = parseInt(memberCountText, 10);
    if (!Number.isFinite(n) || n < 1) return 1;
    if (n > 20) return 20;
    return n;
  }, [memberCountText]);

  const additionalCount = Math.max(0, totalMembers - 1);

  // Keep the members array in sync with the requested count.
  React.useEffect(() => {
    setMembers((prev) => {
      if (prev.length === additionalCount) return prev;
      if (prev.length < additionalCount) {
        const add: DraftMember[] = [];
        for (let i = prev.length; i < additionalCount; i++) {
          add.push(emptyMember());
        }
        return [...prev, ...add];
      }
      return prev.slice(0, additionalCount);
    });
  }, [additionalCount]);

  const updateMember = (key: string, patch: Partial<DraftMember>) => {
    setMembers((prev) =>
      prev.map((m) => (m.key === key ? { ...m, ...patch } : m)),
    );
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  const handleJoin = async () => {
    setError(null);
    const trimmedCode = joinCode.trim();
    const trimmedName = joinName.trim();
    if (!trimmedCode) {
      setError("Enter the household invite code.");
      return;
    }
    if (!trimmedName) {
      setError("Enter your name.");
      return;
    }
    setBusy(true);
    try {
      await signIn({ code: trimmedCode, memberName: trimmedName });
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    setError(null);
    const hh = householdName.trim();
    const creator = creatorName.trim();
    if (!hh) {
      setError("Enter a household name.");
      return;
    }
    if (!creator) {
      setError("Enter your name.");
      return;
    }
    if (!Number.isFinite(totalMembers) || totalMembers < 1) {
      setError("How many people live in the household?");
      return;
    }

    const payload: SignupMemberInput[] = [];
    for (let i = 0; i < members.length; i++) {
      const m = members[i]!;
      const name = m.name.trim();
      const ageNum = parseInt(m.age, 10);
      if (!name) {
        setError(`Enter a name for member ${i + 2}.`);
        return;
      }
      if (!Number.isFinite(ageNum) || ageNum < 0 || ageNum > 120) {
        setError(`Enter a valid age for ${name}.`);
        return;
      }
      const effectiveRole: CreateMemberRole = ageNum < 13 ? "child" : m.role;
      const invitePreference =
        inviteOthers && m.invitePreference === "now" ? "now" : "later";
      let email: string | undefined;
      if (invitePreference === "now") {
        if (!isEmail(m.email)) {
          setError(`Enter a valid email for ${name}.`);
          return;
        }
        email = m.email.trim();
      }
      payload.push({
        name,
        age: ageNum,
        role: effectiveRole,
        invitePreference,
        email,
      });
    }

    setBusy(true);
    try {
      const result = await createHousehold({
        householdName: hh,
        creatorName: creator,
        inviteOthers,
        members: payload,
      });
      setCreateResult(result);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleApiError = (err: unknown) => {
    if (err instanceof ApiError) {
      setError(prettyError(err.code ?? err.message));
    } else {
      setError("Could not reach the server. Check your connection.");
    }
  };

  if (createResult) {
    return (
      <CreatedScreen
        result={createResult}
        householdName={householdName.trim()}
        onContinue={() => commitAuth(createResult)}
      />
    );
  }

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
              <Feather
                name="shopping-cart"
                size={28}
                color={c.primaryForeground}
              />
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
                  onPress={() => switchMode(m)}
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

          {mode === "join" ? (
            <View style={{ gap: 16 }}>
              <Field
                label="Household invite code"
                hint="Use the code shared by someone already in your household."
                value={joinCode}
                onChangeText={setJoinCode}
                placeholder="e.g. abcd-2xyz"
                autoCapitalize="none"
              />
              <Field
                label="Your name"
                hint="Match the name the owner added for you."
                value={joinName}
                onChangeText={setJoinName}
                placeholder="Your name"
                autoCapitalize="words"
              />
            </View>
          ) : (
            <View style={{ gap: 16 }}>
              <Field
                label="Household name"
                hint="What you'd like to call your household. You can rename it later."
                value={householdName}
                onChangeText={setHouseholdName}
                placeholder="e.g. The Smith Family"
                autoCapitalize="words"
              />
              <Field
                label="Your name"
                hint="Your real display name in the household."
                value={creatorName}
                onChangeText={setCreatorName}
                placeholder="Your name"
                autoCapitalize="words"
              />

              <View style={{ gap: 6 }}>
                <Text style={labelStyle(c)}>Your role</Text>
                <View
                  style={{
                    backgroundColor: c.muted,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Feather name="shield" size={16} color={c.foreground} />
                  <Text
                    style={{
                      fontFamily: "Inter_600SemiBold",
                      fontSize: 14,
                      color: c.foreground,
                    }}
                  >
                    Owner of household
                  </Text>
                </View>
                <Text style={hintStyle(c)}>
                  The first person to set up a household is always the Owner.
                  Co-admins can be added later in household settings.
                </Text>
              </View>

              <Field
                label="How many members live here?"
                hint="Include yourself in the total."
                value={memberCountText}
                onChangeText={(v) => setMemberCountText(v.replace(/[^0-9]/g, ""))}
                placeholder="e.g. 4"
                autoCapitalize="none"
                keyboardType="number-pad"
              />

              <ToggleRow
                label="Would you like to invite others now?"
                hint="If yes, you can add an email for each member; otherwise you can share the invite code with them later."
                value={inviteOthers}
                onChange={setInviteOthers}
              />

              {additionalCount > 0 ? (
                <View style={{ gap: 12 }}>
                  <Text
                    style={{
                      fontFamily: "Inter_700Bold",
                      fontSize: 16,
                      color: c.foreground,
                    }}
                  >
                    Other household members
                  </Text>
                  {members.map((m, idx) => (
                    <MemberCard
                      key={m.key}
                      index={idx}
                      member={m}
                      inviteOthers={inviteOthers}
                      onChange={(patch) => updateMember(m.key, patch)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          )}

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
            onPress={mode === "create" ? handleCreate : handleJoin}
            icon={busy ? undefined : "arrow-right"}
            disabled={busy}
          />
          {busy ? <ActivityIndicator color={c.primary} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const MemberCard: React.FC<{
  index: number;
  member: DraftMember;
  inviteOthers: boolean;
  onChange: (patch: Partial<DraftMember>) => void;
}> = ({ index, member, inviteOthers, onChange }) => {
  const c = useColors();
  const ageNum = parseInt(member.age, 10);
  const isChildByAge = Number.isFinite(ageNum) && ageNum >= 0 && ageNum < 13;
  const effectiveRole: CreateMemberRole = isChildByAge ? "child" : member.role;

  return (
    <View
      style={{
        backgroundColor: c.card,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 14,
        padding: 14,
        gap: 12,
      }}
    >
      <Text
        style={{
          fontFamily: "Inter_600SemiBold",
          fontSize: 13,
          color: c.mutedForeground,
        }}
      >
        Member {index + 2}
      </Text>
      <Field
        label="Name"
        value={member.name}
        onChangeText={(v) => onChange({ name: v })}
        placeholder="Full name"
        autoCapitalize="words"
      />
      <Field
        label="Age"
        value={member.age}
        onChangeText={(v) => onChange({ age: v.replace(/[^0-9]/g, "") })}
        placeholder="e.g. 14"
        autoCapitalize="none"
        keyboardType="number-pad"
      />

      <View style={{ gap: 6 }}>
        <Text style={labelStyle(c)}>Role / access</Text>
        {isChildByAge ? (
          <View
            style={{
              backgroundColor: c.muted,
              borderRadius: 12,
              paddingHorizontal: 14,
              paddingVertical: 12,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Feather name="lock" size={14} color={c.foreground} />
            <Text
              style={{
                fontFamily: "Inter_600SemiBold",
                fontSize: 14,
                color: c.foreground,
              }}
            >
              Child
            </Text>
          </View>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {ADULT_ROLES.map((role) => {
              const active = effectiveRole === role;
              return (
                <Pressable
                  key={role}
                  onPress={() => onChange({ role })}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? c.primary : c.border,
                    backgroundColor: active ? c.primary : c.card,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: "Inter_600SemiBold",
                      fontSize: 13,
                      color: active ? c.primaryForeground : c.foreground,
                    }}
                  >
                    {CREATE_ROLE_LABEL[role]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {isChildByAge ? (
          <Text style={hintStyle(c)}>
            Members under 13 are automatically given the Child role.
          </Text>
        ) : null}
      </View>

      {inviteOthers ? (
        <View style={{ gap: 8 }}>
          <Text style={labelStyle(c)}>Invite</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["now", "later"] as const).map((opt) => {
              const active = member.invitePreference === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => onChange({ invitePreference: opt })}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 10,
                    alignItems: "center",
                    borderWidth: 1,
                    borderColor: active ? c.primary : c.border,
                    backgroundColor: active ? c.primary : c.card,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: "Inter_600SemiBold",
                      fontSize: 13,
                      color: active ? c.primaryForeground : c.foreground,
                    }}
                  >
                    {opt === "now" ? "Invite now" : "Invite later"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {member.invitePreference === "now" ? (
            <Field
              label="Email"
              value={member.email}
              onChangeText={(v) => onChange({ email: v })}
              placeholder="name@example.com"
              autoCapitalize="none"
              keyboardType="email-address"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const CreatedScreen: React.FC<{
  result: AuthResponse;
  householdName: string;
  onContinue: () => void;
}> = ({ result, householdName, onContinue }) => {
  const c = useColors();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(result.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 48, gap: 24 }}>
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
          <Feather name="check" size={28} color={c.primaryForeground} />
        </View>
        <Text
          style={{
            fontFamily: "Inter_700Bold",
            fontSize: 26,
            color: c.foreground,
            letterSpacing: -0.5,
          }}
        >
          {householdName} is ready
        </Text>
        <Text
          style={{
            fontFamily: "Inter_400Regular",
            fontSize: 15,
            color: c.mutedForeground,
            lineHeight: 21,
          }}
        >
          Share this invite code with anyone who should join from another
          phone. The household name and invite code are separate — renaming the
          household later won't change this code.
        </Text>

        {result.invites && (result.invites.sent > 0 || result.invites.failed > 0) ? (
          <View
            style={{
              backgroundColor:
                result.invites.failed === 0 ? "#e6f0ea" : "#fff4e0",
              borderRadius: 12,
              padding: 12,
              gap: 4,
            }}
          >
            <Text
              style={{
                fontFamily: "Inter_600SemiBold",
                fontSize: 13,
                color: c.foreground,
              }}
            >
              {result.invites.sent > 0
                ? `We emailed ${result.invites.sent} invite${
                    result.invites.sent === 1 ? "" : "s"
                  }.`
                : "Couldn't send invite emails yet."}
            </Text>
            {result.invites.failed > 0 ? (
              <Text
                style={{
                  fontFamily: "Inter_400Regular",
                  fontSize: 12,
                  color: c.mutedForeground,
                  lineHeight: 17,
                }}
              >
                {result.invites.configured
                  ? `${result.invites.failed} invite${
                      result.invites.failed === 1 ? "" : "s"
                    } didn't go through. You can resend from Family → member.`
                  : "Email delivery isn't configured on the server yet. Share the code below for now — owners can resend invites from the Family tab once email is set up."}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View
          style={{
            backgroundColor: c.muted,
            borderRadius: 14,
            padding: 16,
            gap: 8,
          }}
        >
          <Text
            style={{
              fontFamily: "Inter_500Medium",
              fontSize: 12,
              color: c.mutedForeground,
              textTransform: "uppercase",
              letterSpacing: 1,
            }}
          >
            Invite code
          </Text>
          <Text
            selectable
            style={{
              fontFamily: "Inter_700Bold",
              fontSize: 28,
              color: c.foreground,
              letterSpacing: 2,
            }}
          >
            {result.inviteCode}
          </Text>
          <Pressable
            onPress={copy}
            style={{
              alignSelf: "flex-start",
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingVertical: 6,
            }}
          >
            <Feather
              name={copied ? "check" : "copy"}
              size={14}
              color={c.primary}
            />
            <Text
              style={{
                fontFamily: "Inter_600SemiBold",
                fontSize: 13,
                color: c.primary,
              }}
            >
              {copied ? "Copied" : "Copy code"}
            </Text>
          </Pressable>
        </View>

        <PillButton
          label="Continue to household"
          onPress={onContinue}
          icon="arrow-right"
        />
      </ScrollView>
    </SafeAreaView>
  );
};

const ToggleRow: React.FC<{
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, hint, value, onChange }) => {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={labelStyle(c)}>{label}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {[
          { v: true, label: "Yes" },
          { v: false, label: "No" },
        ].map((opt) => {
          const active = value === opt.v;
          return (
            <Pressable
              key={opt.label}
              onPress={() => onChange(opt.v)}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 10,
                alignItems: "center",
                borderWidth: 1,
                borderColor: active ? c.primary : c.border,
                backgroundColor: active ? c.primary : c.card,
              }}
            >
              <Text
                style={{
                  fontFamily: "Inter_600SemiBold",
                  fontSize: 13,
                  color: active ? c.primaryForeground : c.foreground,
                }}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {hint ? <Text style={hintStyle(c)}>{hint}</Text> : null}
    </View>
  );
};

const Field: React.FC<{
  label: string;
  hint?: string;
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
  autoCapitalize?: "none" | "words";
  keyboardType?: "default" | "number-pad" | "email-address";
}> = ({
  label,
  hint,
  value,
  onChangeText,
  placeholder,
  autoCapitalize,
  keyboardType,
}) => {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={labelStyle(c)}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.mutedForeground}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardType={keyboardType ?? "default"}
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
      {hint ? <Text style={hintStyle(c)}>{hint}</Text> : null}
    </View>
  );
};

function labelStyle(c: ReturnType<typeof useColors>) {
  return {
    fontFamily: "Inter_600SemiBold" as const,
    fontSize: 13,
    color: c.foreground,
  };
}

function hintStyle(c: ReturnType<typeof useColors>) {
  return {
    fontFamily: "Inter_400Regular" as const,
    fontSize: 12,
    color: c.mutedForeground,
  };
}

const styles = StyleSheet.create({});
void styles;

function prettyError(code: string): string {
  switch (code) {
    case "household_not_found":
      return "No household found with that invite code. Check spelling, or create a new household instead.";
    case "member_not_found":
      return "That name isn't on the household yet. Ask the owner to add you.";
    case "household_exists":
      return "That household couldn't be created. Please try again.";
    case "household_name_required":
      return "Enter a household name.";
    case "household_name_too_long":
      return "Household name is too long.";
    case "creator_name_required":
      return "Enter your name.";
    case "creator_name_too_long":
      return "Your name is too long.";
    case "member_name_required":
      return "Enter a name for each household member.";
    case "member_name_too_long":
      return "A member name is too long.";
    case "member_age_invalid":
      return "Enter a valid age (0–120) for each household member.";
    case "member_role_invalid":
      return "Pick a role for each household member.";
    case "member_email_invalid":
      return "Enter a valid email for each member you're inviting now.";
    case "too_many_members":
      return "That's more members than we can set up at once.";
    case "code_required":
      return "Enter a household invite code.";
    case "invite_code_generation_failed":
      return "We couldn't generate an invite code. Please try again.";
    default:
      return code;
  }
}
