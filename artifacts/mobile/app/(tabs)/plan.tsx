import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  PillButton,
  ScreenHeader,
  SectionHeader,
} from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import {
  compatibility,
  missingIngredients,
  planEstimatedCost,
  planHouseholdEssentials,
  planMicrowaveKit,
} from "@/data/planner";
import { MEAL_LABEL, type MealSlot } from "@/data/types";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];

type Effort = "low" | "medium" | "high";

export default function PlanScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const {
    household,
    regeneratePlan,
    swapMealAt,
    togglePinMeal,
    removeMealAt,
    syncCartFromPantryAndPlan,
    canDo,
  } = useHousehold();
  const canEditPlan = canDo("edit_plan");
  const canEditCart = canDo("edit_cart");
  const [effort, setEffort] = useState<Effort>("medium");
  const [selectedDay, setSelectedDay] = useState(0);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiSuggestion, setAiSuggestion] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const askAI = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    setAiSuggestion("");
    try {
      const token = await SecureStore.getItemAsync("auth_session_token");
      const apiBase = process.env.EXPO_PUBLIC_DOMAIN
        ? `https://${process.env.EXPO_PUBLIC_DOMAIN}`
        : "";
      const pantry = household.pantry
        .filter((p) => !p.archived && p.stock > 0)
        .map((p) => p.name);
      const restrictions = Array.from(
        new Set(household.members.flatMap((m) => m.dietary ?? [])),
      );
      const dislikes = Array.from(
        new Set(household.members.flatMap((m) => m.dislikes ?? [])),
      );
      const res = await fetch(`${apiBase}/api/ai/suggest-meal`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          prompt,
          pantry,
          restrictions,
          dislikes,
          effort,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setAiError(
          (data as { error?: string }).error ?? `Request failed (${res.status})`,
        );
        return;
      }
      const data = (await res.json()) as { suggestion?: string };
      setAiSuggestion(data.suggestion ?? "");
    } catch {
      setAiError("Could not reach the AI service.");
    } finally {
      setAiLoading(false);
    }
  };

  const dayPlan = useMemo(
    () => household.plan.filter((p) => p.day === selectedDay),
    [household.plan, selectedDay],
  );

  const totalCost = useMemo(
    () => planEstimatedCost(household.plan, household.meals),
    [household.plan, household.meals],
  );

  const missing = useMemo(
    () => missingIngredients(household.plan, household),
    [household],
  );

  const microwaveKit = useMemo(
    () => planMicrowaveKit(household),
    [household],
  );

  const householdEssentials = useMemo(
    () => planHouseholdEssentials(household),
    [household],
  );

  const styles = StyleSheet.create({
    chipsRow: {
      flexDirection: "row",
      gap: 6,
      paddingHorizontal: 16,
    },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 999,
      borderWidth: 1,
      alignItems: "center",
      minWidth: 44,
    },
    dayTitle: { fontFamily: "Inter_700Bold", fontSize: 13 },
    daySub: {
      fontFamily: "Inter_500Medium",
      fontSize: 11,
      marginTop: 1,
    },
  });

  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + (isWeb ? 100 : 100) }}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Weekly Plan"
          subtitle={`Estimated meal cost ~$${totalCost.toFixed(0)}`}
        />

        {/* Effort selector + regenerate */}
        <View style={{ paddingHorizontal: 16 }}>
          <Card>
            <Text
              style={{
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                color: c.mutedForeground,
                textTransform: "uppercase",
                letterSpacing: 0.6,
              }}
            >
              Effort level
            </Text>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
              {(["low", "medium", "high"] as Effort[]).map((e) => {
                const active = effort === e;
                return (
                  <Pressable
                    key={e}
                    onPress={() => setEffort(e)}
                    style={[
                      styles.chip,
                      {
                        flex: 1,
                        backgroundColor: active ? c.primary : c.card,
                        borderColor: active ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: "Inter_600SemiBold",
                        fontSize: 13,
                        color: active ? c.primaryForeground : c.foreground,
                        textTransform: "capitalize",
                      }}
                    >
                      {e}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                marginTop: 14,
              }}
            >
              <PillButton
                label="Regenerate"
                icon="refresh-cw"
                onPress={() => {
                  if (Platform.OS !== "web")
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  regeneratePlan(effort);
                }}
                style={{ flex: 1 }}
                disabled={!canEditPlan}
              />
              <PillButton
                label="Sync to cart"
                icon="shopping-cart"
                variant="secondary"
                onPress={syncCartFromPantryAndPlan}
                style={{ flex: 1 }}
                disabled={!canEditCart}
              />
            </View>
          </Card>

          {missing.length > 0 ? (
            <Card style={{ marginTop: 10, backgroundColor: "#fff6e8", borderColor: "#f0d9a8" }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <Feather name="alert-circle" size={14} color={c.warning} />
                <Text
                  style={{
                    fontFamily: "Inter_600SemiBold",
                    fontSize: 13,
                    color: c.warning,
                  }}
                >
                  Missing for plan
                </Text>
              </View>
              <Text
                style={{
                  fontFamily: "Inter_400Regular",
                  fontSize: 12.5,
                  color: c.foreground,
                }}
              >
                {missing.join(" · ")}
              </Text>
            </Card>
          ) : null}
        </View>

        {/* Day chips */}
        <View style={{ marginTop: 18 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {DAYS.map((d, i) => {
              const active = selectedDay === i;
              const count = household.plan.filter((p) => p.day === i).length;
              return (
                <Pressable
                  key={d}
                  onPress={() => setSelectedDay(i)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? c.foreground : c.card,
                      borderColor: active ? c.foreground : c.border,
                      paddingHorizontal: 16,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayTitle,
                      { color: active ? c.background : c.foreground },
                    ]}
                  >
                    {d}
                  </Text>
                  <Text
                    style={[
                      styles.daySub,
                      {
                        color: active ? c.background : c.mutedForeground,
                      },
                    ]}
                  >
                    {count} planned
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Day detail */}
        <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
          <SectionHeader title={`${DAYS[selectedDay]} schedule`} />
          {SLOTS.map((slot) => {
            const planned = dayPlan.find((p) => p.slot === slot);
            const meal = planned
              ? household.meals.find((m) => m.id === planned.mealId)
              : null;
            const compat = meal ? compatibility(meal, household) : null;
            return (
              <Card key={slot} style={{ marginBottom: 10 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 6,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: "Inter_700Bold",
                      fontSize: 11,
                      color: c.mutedForeground,
                      textTransform: "uppercase",
                      letterSpacing: 0.8,
                    }}
                  >
                    {MEAL_LABEL[slot]}
                  </Text>
                  {planned && canEditPlan ? (
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      <Pressable
                        onPress={() => togglePinMeal(planned.id)}
                        hitSlop={8}
                      >
                        <Feather
                          name="bookmark"
                          size={16}
                          color={planned.pinned ? c.primary : c.mutedForeground}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => swapMealAt(selectedDay, slot)}
                        hitSlop={8}
                      >
                        <Feather
                          name="refresh-cw"
                          size={15}
                          color={c.mutedForeground}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => removeMealAt(selectedDay, slot)}
                        hitSlop={8}
                      >
                        <Feather name="x" size={16} color={c.mutedForeground} />
                      </Pressable>
                    </View>
                  ) : null}
                </View>
                {meal ? (
                  <>
                    <Text
                      style={{
                        fontFamily: "Inter_700Bold",
                        fontSize: 17,
                        color: c.foreground,
                        letterSpacing: -0.3,
                      }}
                    >
                      {meal.name}
                    </Text>
                    <Text
                      style={{
                        fontFamily: "Inter_400Regular",
                        fontSize: 12.5,
                        color: c.mutedForeground,
                        marginTop: 4,
                      }}
                    >
                      {meal.ingredients.join(" · ")}
                    </Text>
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: 6,
                        marginTop: 10,
                      }}
                    >
                      <Badge
                        label={`${meal.effort} effort`}
                        tone="muted"
                        icon="clock"
                      />
                      <Badge
                        label={`~$${meal.estimatedCost.toFixed(0)}`}
                        tone="muted"
                        icon="dollar-sign"
                      />
                      {meal.microwaveable ? (
                        <Badge label="Microwave" tone="info" />
                      ) : null}
                      {meal.lowCarb ? (
                        <Badge label="Low-carb" tone="success" />
                      ) : null}
                    </View>
                    {compat ? (
                      <View
                        style={{
                          marginTop: 12,
                          paddingTop: 12,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: c.border,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: "Inter_600SemiBold",
                              fontSize: 12,
                              color: c.foreground,
                            }}
                          >
                            Works for {compat.satisfied}/{household.members.length}
                          </Text>
                          {compat.conflicts.length > 0 ? (
                            <Text
                              style={{
                                fontFamily: "Inter_500Medium",
                                fontSize: 11,
                                color: c.destructive,
                              }}
                            >
                              {compat.conflicts.length} can't eat
                            </Text>
                          ) : null}
                        </View>
                        <View
                          style={{
                            flexDirection: "row",
                            gap: 4,
                            marginTop: 8,
                          }}
                        >
                          {household.members.map((m) => {
                            const conflict = compat.conflicts.includes(m);
                            return (
                              <View
                                key={m.id}
                                style={{
                                  opacity: conflict ? 0.3 : 1,
                                  position: "relative",
                                }}
                              >
                                <Avatar
                                  initials={m.initials}
                                  color={m.avatarColor}
                                  size={26}
                                />
                                {conflict ? (
                                  <View
                                    style={{
                                      position: "absolute",
                                      right: -2,
                                      bottom: -2,
                                      width: 13,
                                      height: 13,
                                      borderRadius: 6.5,
                                      backgroundColor: c.destructive,
                                      alignItems: "center",
                                      justifyContent: "center",
                                      borderWidth: 1.5,
                                      borderColor: c.card,
                                    }}
                                  >
                                    <Feather name="x" size={7} color="#fff" />
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}
                  </>
                ) : (
                  <EmptyState
                    icon="plus-circle"
                    title="Nothing planned"
                    body={`Add a ${slot} for ${DAYS[selectedDay]}.`}
                    action={
                      canEditPlan ? (
                        <PillButton
                          label="Auto pick"
                          icon="zap"
                          small
                          onPress={() => swapMealAt(selectedDay, slot)}
                        />
                      ) : undefined
                    }
                  />
                )}
              </Card>
            );
          })}
        </View>

        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <SectionHeader
            title="Microwave kit"
            subtitle="Reheat-ready meals already in this week's plan"
          />
          <Card>
            {microwaveKit.length === 0 ? (
              <EmptyState
                icon="zap"
                title="Nothing reheatable yet"
                body="Pick microwaveable meals (or switch to low-effort) and they'll show up here."
              />
            ) : (
              microwaveKit.map((mk, i) => (
                <Pressable
                  key={mk.planId}
                  onPress={() => router.push(`/plan-meal/${mk.planId}`)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: 10,
                    borderBottomWidth:
                      i < microwaveKit.length - 1 ? StyleSheet.hairlineWidth : 0,
                    borderBottomColor: c.border,
                  }}
                >
                  <Feather name="zap" size={16} color={c.accent} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text
                      style={{
                        fontFamily: "Inter_600SemiBold",
                        fontSize: 14,
                        color: c.foreground,
                      }}
                    >
                      {mk.mealName}
                    </Text>
                    <Text
                      style={{
                        fontFamily: "Inter_400Regular",
                        fontSize: 12,
                        color: c.mutedForeground,
                        marginTop: 2,
                      }}
                    >
                      {DAYS[mk.day]} · {MEAL_LABEL[mk.slot]}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={c.mutedForeground} />
                </Pressable>
              ))
            )}
          </Card>
        </View>

        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <SectionHeader
            title="Household essentials this week"
            subtitle="Non-food staples to top up alongside groceries"
          />
          <Card>
            {householdEssentials.length === 0 ? (
              <EmptyState
                icon="check-circle"
                title="All stocked"
                body="No household items need attention this week."
              />
            ) : (
              householdEssentials.map((he, i) => {
                const tone: "danger" | "warn" | "muted" =
                  he.reason === "out"
                    ? "danger"
                    : he.reason === "low"
                      ? "warn"
                      : "muted";
                const label =
                  he.reason === "out"
                    ? "Out"
                    : he.reason === "low"
                      ? "Low"
                      : "Expiring";
                return (
                  <Pressable
                    key={he.itemId}
                    onPress={() => router.push(`/pantry-item/${he.itemId}`)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingVertical: 10,
                      borderBottomWidth:
                        i < householdEssentials.length - 1
                          ? StyleSheet.hairlineWidth
                          : 0,
                      borderBottomColor: c.border,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontFamily: "Inter_600SemiBold",
                          fontSize: 14,
                          color: c.foreground,
                        }}
                      >
                        {he.name}
                      </Text>
                      <Text
                        style={{
                          fontFamily: "Inter_400Regular",
                          fontSize: 12,
                          color: c.mutedForeground,
                          marginTop: 2,
                        }}
                      >
                        Suggested qty {he.suggestedQty}
                      </Text>
                    </View>
                    <Badge label={label} tone={tone} />
                    <Feather
                      name="chevron-right"
                      size={18}
                      color={c.mutedForeground}
                      style={{ marginLeft: 8 }}
                    />
                  </Pressable>
                );
              })
            )}
          </Card>
        </View>

        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <SectionHeader
            title="Ask AI for a meal idea"
            subtitle="Suggestions consider pantry, restrictions, and dislikes"
          />
          <Card>
            <TextInput
              value={aiPrompt}
              onChangeText={setAiPrompt}
              placeholder="e.g. quick weeknight dinner using chicken"
              placeholderTextColor={c.mutedForeground}
              multiline
              style={{
                minHeight: 56,
                backgroundColor: c.muted,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontFamily: "Inter_500Medium",
                fontSize: 14,
                color: c.foreground,
                textAlignVertical: "top",
              }}
            />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: 10,
              }}
            >
              <Text
                style={{
                  flexShrink: 1,
                  fontFamily: "Inter_400Regular",
                  fontSize: 11,
                  color: c.mutedForeground,
                  marginRight: 12,
                }}
              >
                Effort: {effort}
              </Text>
              <PillButton
                label={aiLoading ? "Thinking…" : "Suggest a meal"}
                icon="zap"
                onPress={askAI}
                disabled={aiLoading || !aiPrompt.trim()}
              />
            </View>
            {aiError ? (
              <Text
                style={{
                  marginTop: 10,
                  fontFamily: "Inter_500Medium",
                  fontSize: 12,
                  color: c.destructive,
                }}
              >
                {aiError}
              </Text>
            ) : null}
            {aiLoading ? (
              <View style={{ marginTop: 12, alignItems: "center" }}>
                <ActivityIndicator color={c.foreground} />
              </View>
            ) : null}
            {aiSuggestion ? (
              <View
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: c.border,
                }}
              >
                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 13,
                    lineHeight: 19,
                    color: c.foreground,
                  }}
                >
                  {aiSuggestion}
                </Text>
              </View>
            ) : null}
          </Card>
        </View>

        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <SectionHeader
            title="Snacks & extras"
            subtitle="Always available from pantry"
          />
          <Card>
            {household.meals
              .filter((m) => m.slot === "snack")
              .map((m, i, arr) => (
                <View key={m.id}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingVertical: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontFamily: "Inter_600SemiBold",
                          fontSize: 14,
                          color: c.foreground,
                        }}
                      >
                        {m.name}
                      </Text>
                      <Text
                        style={{
                          fontFamily: "Inter_400Regular",
                          fontSize: 12,
                          color: c.mutedForeground,
                          marginTop: 2,
                        }}
                      >
                        {m.tags.join(" · ")}
                      </Text>
                    </View>
                    <Badge
                      label={`~$${m.estimatedCost.toFixed(0)}`}
                      tone="muted"
                    />
                  </View>
                  {i < arr.length - 1 ? (
                    <View
                      style={{
                        height: StyleSheet.hairlineWidth,
                        backgroundColor: c.border,
                      }}
                    />
                  ) : null}
                </View>
              ))}
          </Card>
        </View>
      </ScrollView>
    </View>
  );
}
