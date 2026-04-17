import { Feather } from "@expo/vector-icons";
import { Stack, useLocalSearchParams } from "expo-router";
import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar, Badge, Card, EmptyState, SectionHeader } from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import { ROLE_LABEL } from "@/data/types";
import { useColors } from "@/hooks/useColors";

export default function MemberDetailScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { household } = useHousehold();
  const member = household.members.find((m) => m.id === id);

  const requests = useMemo(
    () => household.approvals.filter((a) => a.requestedById === id),
    [household.approvals, id],
  );

  const recentActivity = useMemo(
    () =>
      household.activity
        .filter((a) => a.actorId === id)
        .slice(0, 12),
    [household.activity, id],
  );

  if (!member) {
    return (
      <View
        style={{ flex: 1, backgroundColor: c.background, padding: 20 }}
      >
        <Stack.Screen options={{ title: "Member" }} />
        <EmptyState
          icon="user-x"
          title="Member not found"
          body="This member may have been removed."
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: member.name }} />
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingBottom: insets.bottom + 32,
          gap: 12,
        }}
      >
        <Card>
          <View
            style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <Avatar
              initials={member.initials}
              color={member.avatarColor}
              size={56}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontFamily: "Inter_700Bold",
                  fontSize: 20,
                  color: c.foreground,
                }}
              >
                {member.name}
                {member.age ? `, ${member.age}` : ""}
              </Text>
              <View style={{ marginTop: 4, flexDirection: "row" }}>
                <Badge label={ROLE_LABEL[member.role]} tone="info" />
              </View>
            </View>
          </View>
          {member.notes ? (
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 14,
                color: c.mutedForeground,
                marginTop: 12,
                fontStyle: "italic",
              }}
            >
              "{member.notes}"
            </Text>
          ) : null}
        </Card>

        <SectionHeader title="Food preferences" />
        <Card>
          <DetailRow label="Dietary" values={member.dietary} c={c} />
          <DetailRow label="Loves" values={member.likes} c={c} />
          <DetailRow label="Dislikes" values={member.dislikes} c={c} />
          <DetailRow label="Fallbacks" values={member.fallbacks} c={c} last />
        </Card>

        <SectionHeader
          title="Their requests"
          subtitle={`${requests.length} on record`}
        />
        <Card>
          {requests.length === 0 ? (
            <EmptyState
              icon="inbox"
              title="No requests yet"
              body="Their submitted requests will show up here."
            />
          ) : (
            requests.map((r, i) => (
              <View
                key={r.id}
                style={{
                  paddingVertical: 10,
                  borderBottomWidth:
                    i < requests.length - 1 ? StyleSheet.hairlineWidth : 0,
                  borderBottomColor: c.border,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: "Inter_600SemiBold",
                      fontSize: 14,
                      color: c.foreground,
                    }}
                  >
                    {r.title}
                  </Text>
                  <Badge
                    label={r.status}
                    tone={
                      r.status === "approved"
                        ? "success"
                        : r.status === "denied"
                          ? "danger"
                          : "warn"
                    }
                  />
                </View>
                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 12,
                    color: c.mutedForeground,
                    marginTop: 2,
                  }}
                >
                  {r.detail}
                </Text>
              </View>
            ))
          )}
        </Card>

        <SectionHeader title="Recent activity" />
        <Card>
          {recentActivity.length === 0 ? (
            <EmptyState
              icon="clock"
              title="Quiet so far"
              body="Their actions will appear here."
            />
          ) : (
            recentActivity.map((a, i) => (
              <View
                key={a.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 8,
                  borderBottomWidth:
                    i < recentActivity.length - 1
                      ? StyleSheet.hairlineWidth
                      : 0,
                  borderBottomColor: c.border,
                }}
              >
                <Feather
                  name="activity"
                  size={14}
                  color={c.mutedForeground}
                />
                <Text
                  style={{
                    flex: 1,
                    marginLeft: 8,
                    fontFamily: "Inter_400Regular",
                    fontSize: 13,
                    color: c.foreground,
                  }}
                >
                  {a.summary}
                </Text>
                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 11,
                    color: c.mutedForeground,
                  }}
                >
                  {new Date(a.at).toLocaleDateString()}
                </Text>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </View>
  );
}

function DetailRow({
  label,
  values,
  c,
  last,
}: {
  label: string;
  values: string[];
  c: ReturnType<typeof useColors>;
  last?: boolean;
}) {
  return (
    <View
      style={{
        paddingVertical: 8,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: c.border,
      }}
    >
      <Text
        style={{
          fontFamily: "Inter_500Medium",
          fontSize: 11,
          color: c.mutedForeground,
          textTransform: "uppercase",
          letterSpacing: 0.6,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          fontFamily: "Inter_400Regular",
          fontSize: 14,
          color: c.foreground,
          marginTop: 4,
        }}
      >
        {values.length === 0 ? "—" : values.join(", ")}
      </Text>
    </View>
  );
}
