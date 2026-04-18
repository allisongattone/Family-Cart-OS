import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useHousehold } from "@/contexts/HouseholdContext";
import { useColors } from "@/hooks/useColors";

/**
 * A floating, dismissable stack of "someone else changed something" toasts.
 * Renders nothing when there are no notices, so it's safe to mount once at
 * the root of the app.
 */
export const RemoteChangeToasts: React.FC = () => {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { remoteNotices, dismissNotice, household } = useHousehold();

  if (remoteNotices.length === 0) return null;

  const memberById = new Map(household.members.map((m) => [m.id, m]));

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: insets.top + 8,
        left: 12,
        right: 12,
        gap: 8,
        zIndex: 1000,
      }}
    >
      {remoteNotices.map((n) => {
        const member = memberById.get(n.actorId);
        const dot = member?.avatarColor ?? c.primary;
        return (
          <View
            key={n.id}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              backgroundColor: c.card,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: c.border,
              paddingHorizontal: 12,
              paddingVertical: 10,
              shadowColor: "#1c2620",
              shadowOpacity: 0.12,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 6 },
              elevation: 4,
            }}
          >
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: dot,
              }}
            />
            <Text
              accessibilityRole={Platform.OS === "web" ? undefined : "alert"}
              style={{
                flex: 1,
                fontFamily: "Inter_500Medium",
                fontSize: 13,
                color: c.foreground,
              }}
              numberOfLines={2}
            >
              {n.summary}
            </Text>
            <Pressable
              onPress={() => dismissNotice(n.id)}
              hitSlop={10}
              accessibilityLabel="Dismiss notification"
              style={({ pressed }) => ({
                opacity: pressed ? 0.5 : 0.7,
                padding: 2,
              })}
            >
              <Feather name="x" size={16} color={c.mutedForeground} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
};
