import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  CAPABILITY_LABEL,
  useHousehold,
} from "@/contexts/HouseholdContext";
import { useColors } from "@/hooks/useColors";

/**
 * A persistent top banner shown when the current viewer's role or capabilities
 * were changed remotely (typically by an owner promoting/demoting them or
 * transferring ownership). Stays on screen until dismissed so the user has
 * time to read what they can and can't do now — unlike the auto-dismissing
 * remote-change toasts.
 *
 * Renders nothing when no role change is pending, so it's safe to mount once
 * at the root of the app.
 */
export const RoleChangeBanner: React.FC = () => {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { roleChangeNotice, acknowledgeRoleChange } = useHousehold();

  if (!roleChangeNotice) return null;

  const { prevRole, newRole, newRoleLabel, gained, lost, actorName, becameOwner } =
    roleChangeNotice;

  const roleChanged = prevRole !== newRole;
  const headline = becameOwner
    ? `${actorName} made you the Owner`
    : roleChanged
      ? `${actorName} changed your role to ${newRoleLabel}`
      : lost.length > 0 && gained.length === 0
        ? `${actorName} updated your permissions`
        : gained.length > 0 && lost.length === 0
          ? `${actorName} gave you new permissions`
          : `${actorName} updated your permissions`;

  // Build a short, plain-English description of what's different now. We
  // prioritize losses (so the user knows what they can no longer do before
  // they hit a silent failure) and cap each list to keep the banner compact.
  const fmtList = (items: string[]): string => {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0]!;
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
  };

  const lostText =
    lost.length > 0
      ? `You can no longer ${fmtList(lost.map((cap) => CAPABILITY_LABEL[cap]))}.`
      : "";
  const gainedText =
    gained.length > 0
      ? `You can now ${fmtList(gained.map((cap) => CAPABILITY_LABEL[cap]))}.`
      : "";

  // If neither list is populated (rare — would mean the role label changed
  // but the effective capabilities didn't), fall back to a generic line.
  const detail =
    [lostText, gainedText].filter(Boolean).join(" ") ||
    `Your permissions are now those of a ${newRoleLabel}.`;

  const accent = lost.length > 0 ? c.destructive : c.primary;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: insets.top + 8,
        left: 12,
        right: 12,
        zIndex: 1100,
      }}
    >
      <View
        accessibilityRole={Platform.OS === "web" ? undefined : "alert"}
        style={{
          backgroundColor: c.card,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: c.border,
          paddingHorizontal: 14,
          paddingVertical: 12,
          shadowColor: "#1c2620",
          shadowOpacity: 0.18,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 6,
          gap: 8,
        }}
      >
        <View
          style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: accent,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Feather
              name={becameOwner ? "key" : lost.length > 0 ? "user-x" : "user-check"}
              size={15}
              color={c.background}
            />
          </View>
          <Text
            style={{
              flex: 1,
              fontFamily: "Inter_700Bold",
              fontSize: 14,
              color: c.foreground,
            }}
            numberOfLines={2}
          >
            {headline}
          </Text>
          <Pressable
            onPress={acknowledgeRoleChange}
            hitSlop={10}
            accessibilityLabel="Dismiss role change notice"
            style={({ pressed }) => ({
              opacity: pressed ? 0.5 : 0.7,
              padding: 2,
            })}
          >
            <Feather name="x" size={18} color={c.mutedForeground} />
          </Pressable>
        </View>
        <Text
          style={{
            fontFamily: "Inter_500Medium",
            fontSize: 13,
            color: c.mutedForeground,
            lineHeight: 18,
          }}
        >
          {detail}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <Pressable
            onPress={acknowledgeRoleChange}
            style={({ pressed }) => ({
              backgroundColor: pressed ? c.muted : c.foreground,
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 999,
            })}
            accessibilityRole="button"
          >
            <Text
              style={{
                fontFamily: "Inter_600SemiBold",
                fontSize: 12,
                color: c.background,
              }}
            >
              Got it
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};
