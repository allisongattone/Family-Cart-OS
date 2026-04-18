import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useState } from "react";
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
    createStoreRun,
    updateStoreRun,
    deleteStoreRun,
    canDo,
  } = useHousehold();
  const canApprove = canDo("approve_requests");
  const canEditCart = canDo("edit_cart");
  const canEditBudget = canDo("edit_budget");
  const canManageRuns = canDo("edit_cart");
  const [editingBudget, setEditingBudget] = useState(false);

  // If the viewer loses the relevant permission while a modal is open
  // (e.g. they were demoted by an owner remotely), close it so they don't
  // keep typing into a sheet whose save will silently fail.
  useEffect(() => {
    if (!canEditBudget && editingBudget) setEditingBudget(false);
  }, [canEditBudget, editingBudget]);
  const [budgetDraft, setBudgetDraft] = useState("");
  const [runEditor, setRunEditor] = useState<
    | { mode: "create" }
    | { mode: "edit"; runId: string }
    | null
  >(null);

  useEffect(() => {
    if (!canManageRuns && runEditor) setRunEditor(null);
  }, [canManageRuns, runEditor]);

  const [runStoreId, setRunStoreId] = useState(household.stores[0]?.id ?? "");
  const [runDate, setRunDate] = useState("");
  const [runTime, setRunTime] = useState("");
  const [runAssignee, setRunAssignee] = useState<string | undefined>(undefined);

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

  const pad2 = (n: number) => n.toString().padStart(2, "0");
  const formatDateInput = (d: Date) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const formatTimeInput = (d: Date) =>
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

  const openCreateRun = () => {
    if (household.stores.length === 0) return;
    const now = new Date();
    now.setHours(now.getHours() + 1, 0, 0, 0);
    setRunStoreId(household.stores[0]!.id);
    setRunDate(formatDateInput(now));
    setRunTime(formatTimeInput(now));
    setRunAssignee(undefined);
    setRunEditor({ mode: "create" });
  };

  const openEditRun = (runId: string) => {
    const run = household.storeRuns.find((r) => r.id === runId);
    if (!run) return;
    const d = new Date(run.scheduledFor);
    setRunStoreId(run.storeId);
    setRunDate(formatDateInput(d));
    setRunTime(formatTimeInput(d));
    setRunAssignee(run.assignedToId);
    setRunEditor({ mode: "edit", runId });
  };

  const closeRunEditor = () => setRunEditor(null);

  const parseRunDateTime = (): string | null => {
    const dm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(runDate.trim());
    const tm = /^(\d{1,2}):(\d{2})$/.exec(runTime.trim());
    if (!dm || !tm) return null;
    const yr = Number(dm[1]);
    const mo = Number(dm[2]) - 1;
    const dy = Number(dm[3]);
    const hr = Number(tm[1]);
    const mn = Number(tm[2]);
    const d = new Date(yr, mo, dy, hr, mn, 0, 0);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString();
  };

  const saveRun = () => {
    const iso = parseRunDateTime();
    if (!iso || !runStoreId) return;
    if (runEditor?.mode === "edit") {
      updateStoreRun(runEditor.runId, {
        storeId: runStoreId,
        scheduledFor: iso,
        assignedToId: runAssignee,
      });
    } else {
      createStoreRun({
        storeId: runStoreId,
        scheduledFor: iso,
        assignedToId: runAssignee,
      });
    }
    closeRunEditor();
    if (Platform.OS !== "web")
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const editingRun =
    runEditor?.mode === "edit"
      ? household.storeRuns.find((r) => r.id === runEditor.runId)
      : null;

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
          <SectionHeader
            title="Upcoming store runs"
            subtitle={
              upcomingRuns.length === 0
                ? "Nothing scheduled yet"
                : `${upcomingRuns.length} planned`
            }
            trailing={
              canManageRuns ? (
                <PillButton
                  label="Plan run"
                  icon="plus"
                  small
                  onPress={() => openCreateRun()}
                />
              ) : undefined
            }
          />
          <Card>
            {upcomingRuns.length === 0 ? (
              <EmptyState
                icon="map-pin"
                title="Nothing scheduled"
                body={
                  canManageRuns
                    ? "Tap Plan run to schedule a trip."
                    : "A manager hasn't planned a trip yet."
                }
              />
            ) : (
              upcomingRuns.map((r, i) => {
                const store = household.stores.find((s) => s.id === r.storeId)!;
                const assigned = household.members.find(
                  (m) => m.id === r.assignedToId,
                );
                const date = new Date(r.scheduledFor);
                const taggedCount = household.cart.filter(
                  (ci) => ci.storeRunId === r.id && ci.status !== "purchased",
                ).length;
                const subtitleParts = [
                  date.toLocaleDateString(undefined, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  }),
                  date.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                ];
                if (assigned) subtitleParts.push(assigned.name);
                if (taggedCount > 0)
                  subtitleParts.push(
                    `${taggedCount} tagged item${taggedCount === 1 ? "" : "s"}`,
                  );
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
                      onPress={
                        canManageRuns ? () => openEditRun(r.id) : undefined
                      }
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
                      subtitle={subtitleParts.join(" • ")}
                      trailing={
                        <Badge
                          label={
                            r.status === "in_progress" ? "Out now" : "Planned"
                          }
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

      {/* Store run editor */}
      <Modal
        visible={runEditor !== null}
        animationType="slide"
        transparent
        onRequestClose={closeRunEditor}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "flex-end",
          }}
          onPress={closeRunEditor}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: c.background,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
              paddingBottom: insets.bottom + 20,
              gap: 12,
            }}
          >
            <View
              style={{
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: c.border,
                alignSelf: "center",
                marginBottom: 4,
              }}
            />
            <Text
              style={{
                fontFamily: "Inter_700Bold",
                fontSize: 20,
                color: c.foreground,
              }}
            >
              {runEditor?.mode === "edit" ? "Edit store run" : "Plan a store run"}
            </Text>

            <Text
              style={{
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                color: c.mutedForeground,
                textTransform: "uppercase",
                letterSpacing: 0.6,
              }}
            >
              Store
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {household.stores.map((s) => {
                const active = runStoreId === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => setRunStoreId(s.id)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 999,
                      backgroundColor: active ? s.color : c.muted,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: "Inter_600SemiBold",
                        fontSize: 12,
                        color: active ? "#fff" : c.foreground,
                      }}
                    >
                      {s.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Date
                </Text>
                <TextInput
                  value={runDate}
                  onChangeText={setRunDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={c.mutedForeground}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    backgroundColor: c.muted,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    fontFamily: "Inter_500Medium",
                    fontSize: 14,
                    color: c.foreground,
                  }}
                />
              </View>
              <View style={{ width: 110, gap: 6 }}>
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Time
                </Text>
                <TextInput
                  value={runTime}
                  onChangeText={setRunTime}
                  placeholder="HH:MM"
                  placeholderTextColor={c.mutedForeground}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    backgroundColor: c.muted,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    fontFamily: "Inter_500Medium",
                    fontSize: 14,
                    color: c.foreground,
                  }}
                />
              </View>
            </View>

            <Text
              style={{
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                color: c.mutedForeground,
                textTransform: "uppercase",
                letterSpacing: 0.6,
              }}
            >
              Assign to (optional)
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Pressable
                onPress={() => setRunAssignee(undefined)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 999,
                  backgroundColor:
                    runAssignee === undefined ? c.foreground : c.muted,
                }}
              >
                <Text
                  style={{
                    fontFamily: "Inter_600SemiBold",
                    fontSize: 12,
                    color:
                      runAssignee === undefined ? c.background : c.foreground,
                  }}
                >
                  Unassigned
                </Text>
              </Pressable>
              {household.members
                .filter((m) => m.role !== "child_requester")
                .map((m) => {
                  const active = runAssignee === m.id;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => setRunAssignee(m.id)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 999,
                        backgroundColor: active ? m.avatarColor : c.muted,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: "Inter_600SemiBold",
                          fontSize: 12,
                          color: active ? "#fff" : c.foreground,
                        }}
                      >
                        {m.name}
                      </Text>
                    </Pressable>
                  );
                })}
            </View>

            {editingRun ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Status
                </Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {(
                    [
                      { id: "planned", label: "Planned" },
                      { id: "in_progress", label: "In progress" },
                      { id: "done", label: "Done" },
                    ] as { id: "planned" | "in_progress" | "done"; label: string }[]
                  ).map((s) => {
                    const active = editingRun.status === s.id;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() =>
                          updateStoreRun(editingRun.id, { status: s.id })
                        }
                        style={{
                          flex: 1,
                          paddingVertical: 10,
                          borderRadius: 12,
                          alignItems: "center",
                          backgroundColor: active ? c.foreground : c.muted,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: "Inter_600SemiBold",
                            fontSize: 12,
                            color: active ? c.background : c.foreground,
                          }}
                        >
                          {s.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
              {editingRun ? (
                <PillButton
                  label="Delete"
                  variant="danger"
                  small
                  icon="trash-2"
                  onPress={() => {
                    deleteStoreRun(editingRun.id);
                    closeRunEditor();
                  }}
                />
              ) : null}
              <View style={{ flex: 1 }} />
              <PillButton
                label="Cancel"
                variant="ghost"
                onPress={closeRunEditor}
              />
              <PillButton
                label="Save"
                icon="check"
                onPress={saveRun}
                disabled={parseRunDateTime() === null || !runStoreId}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
