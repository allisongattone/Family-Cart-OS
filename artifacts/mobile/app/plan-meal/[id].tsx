import { Feather } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, router } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Badge, Card, EmptyState, PillButton, SectionHeader } from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import { compatibility } from "@/data/planner";
import { MEAL_LABEL } from "@/data/types";
import { useColors } from "@/hooks/useColors";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function PlanMealDetailScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    household,
    swapMealAt,
    togglePinMeal,
    removeMealAt,
    canDo,
  } = useHousehold();
  const canEdit = canDo("edit_plan");

  const planned = household.plan.find((p) => p.id === id);
  const meal = planned
    ? household.meals.find((m) => m.id === planned.mealId)
    : undefined;

  if (!planned || !meal) {
    return (
      <View style={{ flex: 1, backgroundColor: c.background, padding: 20 }}>
        <Stack.Screen options={{ title: "Meal" }} />
        <EmptyState
          icon="x-circle"
          title="Plan slot not found"
          body="This planned meal may have been removed."
        />
      </View>
    );
  }

  const compat = compatibility(meal, household);

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: meal.name }} />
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
            {meal.name}
          </Text>
          <Text
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 13,
              color: c.mutedForeground,
              marginTop: 2,
            }}
          >
            {DAYS[planned.day]} · {MEAL_LABEL[planned.slot]} · ~$
            {meal.estimatedCost.toFixed(0)}
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 6,
              marginTop: 12,
            }}
          >
            <Badge label={`${meal.effort} effort`} tone="muted" />
            {meal.microwaveable ? (
              <Badge label="Microwave" tone="info" />
            ) : null}
            {meal.lowCarb ? <Badge label="Low-carb" tone="success" /> : null}
            {meal.spicy ? <Badge label="Spicy" tone="warn" /> : null}
            {meal.acidic ? <Badge label="Acidic" tone="warn" /> : null}
            {planned.pinned ? <Badge label="Pinned" tone="info" /> : null}
          </View>
        </Card>

        <SectionHeader title="Ingredients" />
        <Card>
          {meal.ingredients.map((ing, i) => {
            const item = household.pantry.find(
              (p) => p.name.toLowerCase() === ing.toLowerCase(),
            );
            const has = item && item.stock > item.lowThreshold;
            return (
              <View
                key={`${ing}_${i}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 8,
                  borderBottomWidth:
                    i < meal.ingredients.length - 1
                      ? StyleSheet.hairlineWidth
                      : 0,
                  borderBottomColor: c.border,
                }}
              >
                <Feather
                  name={has ? "check-circle" : "alert-circle"}
                  size={16}
                  color={has ? c.foreground : c.destructive}
                />
                <Text
                  style={{
                    flex: 1,
                    marginLeft: 8,
                    fontFamily: "Inter_500Medium",
                    fontSize: 14,
                    color: c.foreground,
                  }}
                >
                  {ing}
                </Text>
                <Badge
                  label={has ? "in pantry" : item ? "low" : "needs buying"}
                  tone={has ? "success" : "warn"}
                />
              </View>
            );
          })}
        </Card>

        <SectionHeader title="Who it works for" />
        <Card>
          <Text
            style={{
              fontFamily: "Inter_600SemiBold",
              fontSize: 14,
              color: c.foreground,
            }}
          >
            {compat.satisfied} happy · {compat.conflicts.length} conflict
            {compat.conflicts.length === 1 ? "" : "s"}
          </Text>
          {compat.conflicts.length > 0 ? (
            <Text
              style={{
                marginTop: 6,
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
              }}
            >
              Conflicts: {compat.conflicts.map((m) => m.name).join(", ")}
            </Text>
          ) : null}
        </Card>

        {canEdit ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <PillButton
              label={planned.pinned ? "Unpin" : "Pin"}
              icon={planned.pinned ? "bookmark" : "bookmark"}
              variant="ghost"
              onPress={() => togglePinMeal(planned.id)}
              style={{ flex: 1, justifyContent: "center" }}
            />
            <PillButton
              label="Swap"
              icon="refresh-cw"
              onPress={() => swapMealAt(planned.day, planned.slot)}
              style={{ flex: 1, justifyContent: "center" }}
            />
            <PillButton
              label="Remove"
              icon="trash-2"
              variant="danger"
              onPress={() => {
                removeMealAt(planned.day, planned.slot);
                router.back();
              }}
              style={{ flex: 1, justifyContent: "center" }}
            />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
