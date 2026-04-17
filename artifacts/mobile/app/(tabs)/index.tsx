import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useMemo, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  InlineStat,
  PillButton,
  ProgressBar,
  RowItem,
  ScreenHeader,
  SectionHeader,
} from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import { ROLE_LABEL } from "@/data/types";
import { useColors } from "@/hooks/useColors";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function HomeScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const {
    household,
    currentUser,
    decideApproval,
    toggleTask,
    syncCartFromPantryAndPlan,
    setBudget,
    canDo,
  } = useHousehold();
  const canApprove = canDo("approve_requests");
  const canEditCart = canDo("edit_cart");
  const canEditBudget = canDo("edit_budget");
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState("");

  const projectedSpend = useMemo(
    () =>
      household.cart
        .filter((c) => c.status !== "purchased")
        .reduce((s, c) => s + c.estimatedPrice * c.qty, 0),
    [household.cart],
  );

  const lowStock = useMemo(
    () => household.pantry.filter((p) => p.stock <= p.lowThreshold),
    [household.pantry],
  );

  const expiringSoon = useMemo(() => {
    const now = Date.now();
    return household.pantry.filter((p) => {
      if (!p.expiresAt) return false;
      const ms = new Date(p.expiresAt).getTime() - now;
      const days = ms / 86400000;
      return days >= 0 && days <= 4;
    });
  }, [household.pantry]);

  const pendingApprovals = household.approvals.filter(
    (a) => a.status === "pending",
  );
  const upcomingRuns = household.storeRuns
    .filter((r) => r.status !== "done")
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
    .slice(0, 3);

  const today = new Date().getDay(); // 0 sun
  const todayIdx = today === 0 ? 6 : today - 1;
  const thisWeekPlan = household.plan.filter((p) => p.day >= todayIdx).slice(0, 6);

  const myTasks = household.tasks
    .filter((t) => !t.assignedToId || t.assignedToId === currentUser.id)
    .sort((a, b) => Number(a.done) - Number(b.done))
    .slice(0, 6);

  const budgetPct = Math.min(1, projectedSpend / household.weeklyBudget);
  const budgetTone =
    budgetPct < 0.85 ? "success" : budgetPct < 1 ? "warn" : "danger";

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 18) return "Good afternoon";
    return "Good evening";
  })();

  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}
    >
      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + (isWeb ? 100 : 100),
          paddingHorizontal: 0,
        }}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title={`${greeting}, ${currentUser.name}`}
          subtitle={`${household.name} • ${ROLE_LABEL[currentUser.role]}`}
          trailing={
            <Avatar initials={currentUser.initials} color={currentUser.avatarColor} />
          }
        />

        {/* Budget */}
        <View style={{ paddingHorizontal: 16 }}>
          <Pressable
            onPress={() => {
              if (!canEditBudget) return;
              setBudgetDraft(String(household.weeklyBudget));
              setEditingBudget(true);
            }}
            disabled={!canEditBudget}
          >
          <Card elevated>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <View>
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 12,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Weekly Budget
                </Text>
                <Text
                  style={{
                    fontFamily: "Inter_700Bold",
                    fontSize: 32,
                    color: c.foreground,
                    marginTop: 4,
                    letterSpacing: -0.8,
                  }}
                >
                  ${projectedSpend.toFixed(0)}
                  <Text
                    style={{
                      fontSize: 16,
                      fontFamily: "Inter_500Medium",
                      color: c.mutedForeground,
                    }}
                  >
                    {" "}
                    / ${household.weeklyBudget.toFixed(0)}
                  </Text>
                </Text>
              </View>
              <Badge
                label={
                  budgetTone === "success"
                    ? "On track"
                    : budgetTone === "warn"
                      ? "Tight"
                      : "Over"
                }
                tone={budgetTone}
                icon={
                  budgetTone === "success"
                    ? "check"
                    : budgetTone === "warn"
                      ? "alert-circle"
                      : "alert-triangle"
                }
              />
            </View>
            <ProgressBar
              value={budgetPct}
              color={
                budgetTone === "success"
                  ? c.success
                  : budgetTone === "warn"
                    ? c.warning
                    : c.destructive
              }
              style={{ marginTop: 14 }}
            />
            <View
              style={{
                flexDirection: "row",
                gap: 18,
                marginTop: 16,
              }}
            >
              <InlineStat
                label="Cart Items"
                value={String(
                  household.cart.filter((c) => c.status !== "purchased").length,
                )}
              />
              <InlineStat
                label="Stores"
                value={String(
                  new Set(
                    household.cart
                      .filter((c) => c.status !== "purchased")
                      .map((c) => c.storeId),
                  ).size,
                )}
              />
              <InlineStat
                label="Low Stock"
                value={String(lowStock.length)}
                tone={lowStock.length > 0 ? "warn" : "default"}
              />
            </View>
            {canEditBudget ? (
              <Text
                style={{
                  marginTop: 10,
                  fontFamily: "Inter_400Regular",
                  fontSize: 11,
                  color: c.mutedForeground,
                }}
              >
                Tap to adjust the weekly budget.
              </Text>
            ) : null}
          </Card>
          </Pressable>
        </View>

        {/* Approvals — only managers/co-managers can decide */}
        {canApprove ? (
        <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
          <SectionHeader
            title="Urgent approvals"
            subtitle={
              pendingApprovals.length > 0
                ? `${pendingApprovals.length} need a decision`
                : "Nothing waiting"
            }
            trailing={
              pendingApprovals.length > 0 ? (
                <Badge label={String(pendingApprovals.length)} tone="warn" />
              ) : undefined
            }
          />
          {pendingApprovals.length === 0 ? (
            <Card>
              <EmptyState
                icon="check-circle"
                title="All clear"
                body="No requests pending review."
              />
            </Card>
          ) : (
            <View style={{ gap: 10 }}>
              {pendingApprovals.slice(0, 3).map((a) => {
                const requester = household.members.find(
                  (m) => m.id === a.requestedById,
                );
                return (
                  <Card key={a.id}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      {requester ? (
                        <Avatar
                          initials={requester.initials}
                          color={requester.avatarColor}
                          size={32}
                        />
                      ) : null}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={{
                            fontFamily: "Inter_600SemiBold",
                            fontSize: 14,
                            color: c.foreground,
                          }}
                          numberOfLines={1}
                        >
                          {a.title}
                        </Text>
                        <Text
                          style={{
                            fontFamily: "Inter_400Regular",
                            fontSize: 12,
                            color: c.mutedForeground,
                            marginTop: 2,
                          }}
                          numberOfLines={2}
                        >
                          {a.detail}
                        </Text>
                      </View>
                    </View>
                    <View
                      style={{
                        flexDirection: "row",
                        gap: 8,
                        marginTop: 12,
                        justifyContent: "flex-end",
                      }}
                    >
                      <PillButton
                        label="Deny"
                        variant="ghost"
                        small
                        onPress={() => {
                          if (Platform.OS !== "web")
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          decideApproval(a.id, "denied");
                        }}
                      />
                      <PillButton
                        label="Approve"
                        small
                        icon="check"
                        onPress={() => {
                          if (Platform.OS !== "web")
                            Haptics.notificationAsync(
                              Haptics.NotificationFeedbackType.Success,
                            );
                          decideApproval(a.id, "approved");
                        }}
                      />
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
        </View>
        ) : pendingApprovals.length > 0 ? (
          <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
            <SectionHeader
              title="Pending requests"
              subtitle={`${pendingApprovals.length} awaiting a manager`}
            />
            <Card>
              <EmptyState
                icon="clock"
                title="A manager will review"
                body="You can submit your own from the Family tab."
              />
            </Card>
          </View>
        ) : null}

        {/* This week meals */}
        <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
          <SectionHeader
            title="This week's meals"
            subtitle={`${household.plan.length} meals planned`}
          />
          <Card>
            {thisWeekPlan.length === 0 ? (
              <EmptyState
                icon="calendar"
                title="No meals planned"
                body="Open Plan to generate this week."
              />
            ) : (
              thisWeekPlan.map((p, i) => {
                const meal = household.meals.find((m) => m.id === p.mealId);
                if (!meal) return null;
                return (
                  <View key={p.id}>
                    {i > 0 ? (
                      <View
                        style={{
                          height: StyleSheet.hairlineWidth,
                          backgroundColor: c.border,
                        }}
                      />
                    ) : null}
                    <RowItem
                      leading={
                        <View
                          style={{
                            width: 44,
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: "Inter_700Bold",
                              fontSize: 11,
                              color: c.mutedForeground,
                              textTransform: "uppercase",
                            }}
                          >
                            {DAY_NAMES[p.day]}
                          </Text>
                          <Text
                            style={{
                              fontFamily: "Inter_500Medium",
                              fontSize: 10,
                              color: c.mutedForeground,
                              marginTop: 1,
                            }}
                          >
                            {meal.slot}
                          </Text>
                        </View>
                      }
                      title={meal.name}
                      subtitle={`${meal.effort} effort • ~$${meal.estimatedCost.toFixed(0)}`}
                      trailing={
                        p.pinned ? <Feather name="bookmark" size={14} color={c.primary} /> : null
                      }
                    />
                  </View>
                );
              })
            )}
          </Card>
        </View>

        {/* Low stock */}
        <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
          <SectionHeader
            title="Low stock alerts"
            subtitle={
              lowStock.length === 0 ? "Everything stocked" : `${lowStock.length} items low`
            }
            trailing={
              lowStock.length > 0 && canEditCart ? (
                <PillButton
                  label="Sync to cart"
                  small
                  variant="secondary"
                  icon="shopping-cart"
                  onPress={syncCartFromPantryAndPlan}
                />
              ) : undefined
            }
          />
          <Card>
            {lowStock.length === 0 ? (
              <EmptyState
                icon="package"
                title="Pantry is full"
                body="Nothing below threshold right now."
              />
            ) : (
              lowStock.slice(0, 5).map((p, i) => (
                <View key={p.id}>
                  {i > 0 ? (
                    <View
                      style={{
                        height: StyleSheet.hairlineWidth,
                        backgroundColor: c.border,
                      }}
                    />
                  ) : null}
                  <RowItem
                    title={p.name}
                    subtitle={`${p.stock} ${p.unit} of ${p.capacity} ${p.unit}`}
                    trailing={
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        {p.stock === 0 ? (
                          <Badge label="Out" tone="danger" />
                        ) : (
                          <Badge label="Low" tone="warn" />
                        )}
                        {p.recurringStaple ? (
                          <Badge label="Staple" tone="muted" />
                        ) : null}
                      </View>
                    }
                  />
                </View>
              ))
            )}
          </Card>
        </View>

        {/* Expiring */}
        {expiringSoon.length > 0 ? (
          <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
            <SectionHeader
              title="Use first"
              subtitle="Expiring within 4 days"
            />
            <Card>
              {expiringSoon.map((p, i) => {
                const days = Math.max(
                  0,
                  Math.round(
                    (new Date(p.expiresAt!).getTime() - Date.now()) / 86400000,
                  ),
                );
                return (
                  <View key={p.id}>
                    {i > 0 ? (
                      <View
                        style={{
                          height: StyleSheet.hairlineWidth,
                          backgroundColor: c.border,
                        }}
                      />
                    ) : null}
                    <RowItem
                      title={p.name}
                      subtitle={`${p.stock} ${p.unit} • ${p.location}`}
                      trailing={
                        <Badge
                          label={days === 0 ? "Today" : `${days}d`}
                          tone={days <= 1 ? "danger" : "warn"}
                          icon="clock"
                        />
                      }
                    />
                  </View>
                );
              })}
            </Card>
          </View>
        ) : null}

        {/* Store runs */}
        <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
          <SectionHeader title="Store runs" subtitle="Upcoming trips" />
          <Card>
            {upcomingRuns.length === 0 ? (
              <EmptyState
                icon="map-pin"
                title="Nothing scheduled"
                body="Plan a run from the Cart tab."
              />
            ) : (
              upcomingRuns.map((r, i) => {
                const store = household.stores.find((s) => s.id === r.storeId)!;
                const assigned = household.members.find(
                  (m) => m.id === r.assignedToId,
                );
                const date = new Date(r.scheduledFor);
                return (
                  <View key={r.id}>
                    {i > 0 ? (
                      <View
                        style={{
                          height: StyleSheet.hairlineWidth,
                          backgroundColor: c.border,
                        }}
                      />
                    ) : null}
                    <RowItem
                      leading={
                        <View
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 18,
                            backgroundColor: store.color,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Feather
                            name="shopping-bag"
                            size={16}
                            color="#fff"
                          />
                        </View>
                      }
                      title={store.name}
                      subtitle={`${date.toLocaleDateString(undefined, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}${assigned ? ` • ${assigned.name}` : ""}`}
                      trailing={
                        <Badge
                          label={r.status === "in_progress" ? "Out now" : "Planned"}
                          tone={r.status === "in_progress" ? "info" : "muted"}
                        />
                      }
                    />
                  </View>
                );
              })
            )}
          </Card>
        </View>

        {/* Tasks */}
        <View
          style={{ paddingHorizontal: 20, marginTop: 24, marginBottom: 8 }}
        >
          <SectionHeader title="My tasks" />
          <Card>
            {myTasks.length === 0 ? (
              <EmptyState
                icon="check-square"
                title="Nothing assigned"
                body="No tasks for you right now."
              />
            ) : (
              myTasks.map((t, i) => (
                <View key={t.id}>
                  {i > 0 ? (
                    <View
                      style={{
                        height: StyleSheet.hairlineWidth,
                        backgroundColor: c.border,
                      }}
                    />
                  ) : null}
                  <Pressable
                    onPress={() => {
                      if (Platform.OS !== "web")
                        Haptics.selectionAsync();
                      toggleTask(t.id);
                    }}
                  >
                    <RowItem
                      leading={
                        <View
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 6,
                            borderWidth: 1.5,
                            borderColor: t.done ? c.primary : c.border,
                            backgroundColor: t.done ? c.primary : "transparent",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {t.done ? (
                            <Feather name="check" size={14} color="#fff" />
                          ) : null}
                        </View>
                      }
                      title={t.title}
                      titleStyle={
                        t.done
                          ? {
                              textDecorationLine: "line-through",
                              color: c.mutedForeground,
                            }
                          : undefined
                      }
                      subtitle={
                        t.due
                          ? `Due ${new Date(t.due).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                            })}`
                          : undefined
                      }
                    />
                  </Pressable>
                </View>
              ))
            )}
          </Card>
        </View>
      </ScrollView>

      <Modal
        visible={editingBudget}
        animationType="fade"
        transparent
        onRequestClose={() => setEditingBudget(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "center",
            paddingHorizontal: 24,
          }}
          onPress={() => setEditingBudget(false)}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: c.background,
              borderRadius: 20,
              padding: 20,
              gap: 12,
            }}
          >
            <Text
              style={{
                fontFamily: "Inter_700Bold",
                fontSize: 18,
                color: c.foreground,
              }}
            >
              Weekly budget
            </Text>
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
              }}
            >
              Sets the spending target the planner and cart use for projections
              and budget warnings.
            </Text>
            <TextInput
              value={budgetDraft}
              onChangeText={setBudgetDraft}
              keyboardType="numeric"
              placeholder="200"
              placeholderTextColor={c.mutedForeground}
              style={{
                backgroundColor: c.muted,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 12,
                fontFamily: "Inter_500Medium",
                fontSize: 16,
                color: c.foreground,
              }}
            />
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
              <PillButton
                label="Cancel"
                variant="ghost"
                onPress={() => setEditingBudget(false)}
                style={{ flex: 1, justifyContent: "center" }}
              />
              <PillButton
                label="Save"
                icon="check"
                onPress={() => {
                  const n = parseFloat(budgetDraft);
                  if (Number.isFinite(n) && n > 0) setBudget(n);
                  setEditingBudget(false);
                }}
                style={{ flex: 1, justifyContent: "center" }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
