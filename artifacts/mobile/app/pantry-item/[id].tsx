import { Feather } from "@expo/vector-icons";
import { Stack, useLocalSearchParams } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Badge, Card, EmptyState, PillButton, SectionHeader } from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import { CATEGORY_LABEL, PANTRY_LABEL } from "@/data/types";
import { useColors } from "@/hooks/useColors";

export default function PantryItemDetailScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { household, adjustStock, canDo } = useHousehold();
  const item = household.pantry.find((p) => p.id === id);
  const canEdit = canDo("edit_pantry");

  if (!item) {
    return (
      <View style={{ flex: 1, backgroundColor: c.background, padding: 20 }}>
        <Stack.Screen options={{ title: "Item" }} />
        <EmptyState
          icon="package"
          title="Item not found"
          body="This pantry record may have been removed."
        />
      </View>
    );
  }

  const log = (item.restockLog ?? []).slice().reverse();
  const memberName = (mid?: string) =>
    household.members.find((m) => m.id === mid)?.name ?? "Someone";
  const stockTone: "danger" | "warn" | "success" =
    item.stock <= 0
      ? "danger"
      : item.stock <= item.lowThreshold
        ? "warn"
        : "success";

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: item.name }} />
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingBottom: insets.bottom + 32,
          gap: 12,
        }}
      >
        <Card>
          <Text
            style={{
              fontFamily: "Inter_700Bold",
              fontSize: 22,
              color: c.foreground,
            }}
          >
            {item.name}
          </Text>
          <Text
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 13,
              color: c.mutedForeground,
              marginTop: 2,
            }}
          >
            {CATEGORY_LABEL[item.category]} · {PANTRY_LABEL[item.location]}
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              marginTop: 14,
              gap: 8,
            }}
          >
            <Badge
              label={`${item.stock} of ${item.capacity} ${item.unit}`}
              tone={stockTone}
            />
            {item.recurringStaple ? (
              <Badge label="Staple" tone="info" />
            ) : null}
            {item.autoAddToCart ? (
              <Badge label="Auto-cart" tone="muted" />
            ) : null}
          </View>
          {item.freshnessDays ? (
            <Text
              style={{
                marginTop: 8,
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
              }}
            >
              Fresh for ~{item.freshnessDays} days after restock
              {item.lastRestockedAt
                ? ` (last restocked ${new Date(item.lastRestockedAt).toLocaleDateString()})`
                : ""}
              .
            </Text>
          ) : null}
          {item.archived ? (
            <View style={{ marginTop: 8, flexDirection: "row" }}>
              <Badge label="Archived" tone="muted" />
            </View>
          ) : null}
          {item.notes ? (
            <Text
              style={{
                marginTop: 12,
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
              }}
            >
              {item.notes}
            </Text>
          ) : null}

          {canEdit ? (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
              <PillButton
                label="-1"
                small
                variant="ghost"
                onPress={() => adjustStock(item.id, -1)}
                style={{ flex: 1, justifyContent: "center" }}
              />
              <PillButton
                label="+1"
                small
                icon="plus"
                onPress={() => adjustStock(item.id, 1)}
                style={{ flex: 1, justifyContent: "center" }}
              />
              <PillButton
                label="Refill"
                small
                icon="refresh-cw"
                onPress={() => adjustStock(item.id, item.capacity - item.stock)}
                style={{ flex: 1, justifyContent: "center" }}
              />
            </View>
          ) : null}
        </Card>

        <SectionHeader
          title="Restock history"
          subtitle="Most recent changes first"
        />
        <Card>
          {log.length === 0 ? (
            <EmptyState
              icon="clock"
              title="No restock activity"
              body="Adjust the stock to start a history."
            />
          ) : (
            log.map((entry, i) => (
              <View
                key={`${entry.at}_${i}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 8,
                  borderBottomWidth:
                    i < log.length - 1 ? StyleSheet.hairlineWidth : 0,
                  borderBottomColor: c.border,
                }}
              >
                <Feather
                  name={entry.delta >= 0 ? "arrow-up" : "arrow-down"}
                  size={16}
                  color={entry.delta >= 0 ? c.foreground : c.destructive}
                />
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text
                    style={{
                      fontFamily: "Inter_500Medium",
                      fontSize: 13,
                      color: c.foreground,
                    }}
                  >
                    {entry.delta > 0 ? `+${entry.delta}` : entry.delta}{" "}
                    {item.unit} by {memberName(entry.by)}
                  </Text>
                  <Text
                    style={{
                      fontFamily: "Inter_400Regular",
                      fontSize: 11,
                      color: c.mutedForeground,
                    }}
                  >
                    {new Date(entry.at).toLocaleString()}
                  </Text>
                </View>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </View>
  );
}
