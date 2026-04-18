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
  Badge,
  Card,
  EmptyState,
  PillButton,
  ScreenHeader,
  SectionHeader,
  Stepper,
} from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import {
  CATEGORY_LABEL,
  type CartItem,
  type ItemCategory,
  PRIORITY_LABEL,
  type Priority,
  type StoreStrategy,
} from "@/data/types";
import { useColors } from "@/hooks/useColors";

const PRIORITY_RANK: Record<Priority, number> = { must: 0, nice: 1, later: 2 };
const STATUS_LABEL: Record<CartItem["status"], string> = {
  pending: "Pending",
  approved: "Approved",
  purchased: "Purchased",
};

export default function CartScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const {
    household,
    addCartItem,
    updateCartItem,
    removeCartItem,
    syncCartFromPantryAndPlan,
    linkCartItemToRun,
    canDo,
    isRecentlyChanged,
  } = useHousehold();
  const canEditCart = canDo("edit_cart");
  const [tagging, setTagging] = useState<CartItem | null>(null);

  const upcomingRunsForTag = useMemo(
    () =>
      household.storeRuns
        .filter((r) => r.status !== "done")
        .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor)),
    [household.storeRuns],
  );

  const [strategy, setStrategy] = useState<StoreStrategy>("balanced");
  const [adding, setAdding] = useState(false);

  // Close any open cart-editing modals if the viewer loses cart-edit
  // permission while interacting with them (e.g. demoted live by an owner).
  useEffect(() => {
    if (!canEditCart) {
      if (tagging) setTagging(null);
      if (adding) setAdding(false);
    }
  }, [canEditCart, tagging, adding]);

  const [draftName, setDraftName] = useState("");
  const [draftStore, setDraftStore] = useState(household.stores[0]!.id);
  const [draftPrice, setDraftPrice] = useState("");
  const [draftPriority, setDraftPriority] = useState<Priority>("must");
  const [draftCategory, setDraftCategory] = useState<ItemCategory>("pantry");

  const activeCart = household.cart.filter((c) => c.status !== "purchased");
  const purchased = household.cart.filter((c) => c.status === "purchased");

  const grouped = useMemo(() => {
    const sortedStores = [...household.stores].sort((a, b) => {
      const at = activeCart
        .filter((c) => c.storeId === a.id)
        .reduce((s, c) => s + c.estimatedPrice * c.qty, 0);
      const bt = activeCart
        .filter((c) => c.storeId === b.id)
        .reduce((s, c) => s + c.estimatedPrice * c.qty, 0);
      const aCount = activeCart.filter((c) => c.storeId === a.id).length;
      const bCount = activeCart.filter((c) => c.storeId === b.id).length;
      if (strategy === "cheapest") return at - bt;
      if (strategy === "fewest_stops") return bCount - aCount;
      // balanced: must-buy items first
      const aMust = activeCart.filter(
        (c) => c.storeId === a.id && c.priority === "must",
      ).length;
      const bMust = activeCart.filter(
        (c) => c.storeId === b.id && c.priority === "must",
      ).length;
      return bMust - aMust;
    });
    return sortedStores
      .map((store) => ({
        store,
        items: activeCart
          .filter((c) => c.storeId === store.id)
          .sort(
            (a, b) =>
              PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
              a.name.localeCompare(b.name),
          ),
      }))
      .filter((g) => g.items.length > 0);
  }, [activeCart, household.stores, strategy]);

  const totalCost = activeCart.reduce(
    (s, c) => s + c.estimatedPrice * c.qty,
    0,
  );
  const mustCount = activeCart.filter((c) => c.priority === "must").length;

  const cyclePriority = (item: CartItem) => {
    const next: Priority =
      item.priority === "must"
        ? "nice"
        : item.priority === "nice"
          ? "later"
          : "must";
    updateCartItem(item.id, { priority: next });
  };

  const cycleStatus = (item: CartItem) => {
    const next: CartItem["status"] =
      item.status === "pending"
        ? "approved"
        : item.status === "approved"
          ? "purchased"
          : "pending";
    if (Platform.OS !== "web") Haptics.selectionAsync();
    updateCartItem(item.id, { status: next });
  };

  const handleAdd = () => {
    if (!draftName.trim()) return;
    addCartItem({
      name: draftName.trim(),
      storeId: draftStore,
      estimatedPrice: parseFloat(draftPrice) || 0,
      priority: draftPriority,
      category: draftCategory,
      source: "manual",
      status: "approved",
    });
    setDraftName("");
    setDraftPrice("");
    setAdding(false);
    if (Platform.OS !== "web")
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const styles = StyleSheet.create({
    strategyChip: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 999,
      borderWidth: 1,
      alignItems: "center",
    },
    priorityDot: { width: 8, height: 8, borderRadius: 4 },
    input: {
      backgroundColor: c.muted,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontFamily: "Inter_400Regular",
      fontSize: 14,
      color: c.foreground,
    },
  });

  const priorityColor = (p: Priority) =>
    p === "must" ? c.destructive : p === "nice" ? c.warning : c.mutedForeground;

  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + (isWeb ? 100 : 100) }}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Cart"
          subtitle={`${activeCart.length} items • ~$${totalCost.toFixed(0)} • ${mustCount} must-buy`}
          trailing={
            canEditCart ? (
              <PillButton
                label="Add"
                icon="plus"
                small
                onPress={() => setAdding(true)}
              />
            ) : undefined
          }
        />
        {!canEditCart ? (
          <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
            <Card style={{ backgroundColor: "#fff6e8", borderColor: "#f0d9a8" }}>
              <Text
                style={{
                  fontFamily: "Inter_500Medium",
                  fontSize: 12.5,
                  color: c.warning,
                }}
              >
                Your role can view the cart but not edit it. Submit a request
                from the Family tab and a manager will approve.
              </Text>
            </Card>
          </View>
        ) : null}

        {/* Strategy */}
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
              Multi-store strategy
            </Text>
            <View style={{ flexDirection: "row", gap: 6, marginTop: 10 }}>
              {(
                [
                  { id: "balanced", label: "Balanced", icon: "compass" },
                  { id: "cheapest", label: "Cheapest", icon: "trending-down" },
                  { id: "fewest_stops", label: "Fewest stops", icon: "map-pin" },
                ] as { id: StoreStrategy; label: string; icon: keyof typeof Feather.glyphMap }[]
              ).map((s) => {
                const active = strategy === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => setStrategy(s.id)}
                    style={[
                      styles.strategyChip,
                      {
                        backgroundColor: active ? c.foreground : c.card,
                        borderColor: active ? c.foreground : c.border,
                        flexDirection: "row",
                        gap: 6,
                        justifyContent: "center",
                      },
                    ]}
                  >
                    <Feather
                      name={s.icon}
                      size={13}
                      color={active ? c.background : c.foreground}
                    />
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
            <PillButton
              label="Auto-fill from plan & low stock"
              icon="zap"
              variant="secondary"
              onPress={syncCartFromPantryAndPlan}
              style={{ marginTop: 12, alignSelf: "flex-start" }}
              small
              disabled={!canEditCart}
            />
          </Card>
        </View>

        {/* Per-store groups */}
        <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
          {grouped.length === 0 ? (
            <Card>
              <EmptyState
                icon="shopping-cart"
                title="Cart is empty"
                body="Add items manually or auto-fill from your plan."
                action={
                  <PillButton
                    label="Auto fill"
                    icon="zap"
                    onPress={syncCartFromPantryAndPlan}
                  />
                }
              />
            </Card>
          ) : (
            grouped.map(({ store, items }) => {
              const total = items.reduce(
                (s, c) => s + c.estimatedPrice * c.qty,
                0,
              );
              return (
                <View key={store.id} style={{ marginBottom: 18 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      marginBottom: 8,
                    }}
                  >
                    <View
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: store.color,
                      }}
                    />
                    <Text
                      style={{
                        fontFamily: "Inter_700Bold",
                        fontSize: 16,
                        color: c.foreground,
                        flex: 1,
                      }}
                    >
                      {store.name}
                    </Text>
                    <Text
                      style={{
                        fontFamily: "Inter_600SemiBold",
                        fontSize: 13,
                        color: c.mutedForeground,
                      }}
                    >
                      {items.length} • ${total.toFixed(0)}
                    </Text>
                  </View>
                  <Card>
                    {items.map((item, i) => {
                      const highlighted = isRecentlyChanged(item.id);
                      return (
                      <View
                        key={item.id}
                        style={
                          highlighted
                            ? {
                                backgroundColor: "#fff6e8",
                                borderRadius: 10,
                                marginHorizontal: -4,
                                paddingHorizontal: 4,
                              }
                            : undefined
                        }
                      >
                        {i > 0 ? (
                          <View
                            style={{
                              height: StyleSheet.hairlineWidth,
                              backgroundColor: c.border,
                            }}
                          />
                        ) : null}
                        <View
                          style={{
                            paddingVertical: 12,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                          }}
                        >
                          <Pressable
                            onPress={() => cyclePriority(item)}
                            hitSlop={8}
                            disabled={!canEditCart}
                          >
                            <View
                              style={[
                                styles.priorityDot,
                                { backgroundColor: priorityColor(item.priority) },
                              ]}
                            />
                          </Pressable>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={{
                                fontFamily: "Inter_600SemiBold",
                                fontSize: 14.5,
                                color:
                                  item.status === "purchased"
                                    ? c.mutedForeground
                                    : c.foreground,
                                textDecorationLine:
                                  item.status === "purchased"
                                    ? "line-through"
                                    : "none",
                              }}
                              numberOfLines={1}
                            >
                              {item.name}
                            </Text>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 6,
                                marginTop: 4,
                                flexWrap: "wrap",
                              }}
                            >
                              <Text
                                style={{
                                  fontFamily: "Inter_500Medium",
                                  fontSize: 12,
                                  color: c.mutedForeground,
                                }}
                              >
                                {item.qty} {item.unit} • $
                                {(item.estimatedPrice * item.qty).toFixed(2)}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: c.mutedForeground,
                                }}
                              >
                                •
                              </Text>
                              <Text
                                style={{
                                  fontFamily: "Inter_600SemiBold",
                                  fontSize: 11,
                                  color: priorityColor(item.priority),
                                  textTransform: "uppercase",
                                  letterSpacing: 0.4,
                                }}
                              >
                                {PRIORITY_LABEL[item.priority]}
                              </Text>
                              {item.source !== "manual" ? (
                                <Badge
                                  label={
                                    item.source === "staple"
                                      ? "Staple"
                                      : item.source === "plan"
                                        ? "Plan"
                                        : "Request"
                                  }
                                  tone="muted"
                                />
                              ) : null}
                              {item.storeRunId ? (() => {
                                const run = household.storeRuns.find(
                                  (r) => r.id === item.storeRunId,
                                );
                                if (!run) return null;
                                const d = new Date(run.scheduledFor);
                                return (
                                  <Badge
                                    icon="calendar"
                                    label={`Run ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
                                    tone="info"
                                  />
                                );
                              })() : null}
                            </View>
                          </View>
                          <View style={{ alignItems: "flex-end", gap: 6 }}>
                            <Pressable
                              onPress={() => cycleStatus(item)}
                              disabled={!canEditCart}
                            >
                              <Badge
                                label={STATUS_LABEL[item.status]}
                                tone={
                                  item.status === "approved"
                                    ? "success"
                                    : item.status === "pending"
                                      ? "warn"
                                      : "muted"
                                }
                              />
                            </Pressable>
                            <Stepper
                              value={item.qty}
                              onChange={(v) =>
                                updateCartItem(item.id, { qty: Math.max(1, v) })
                              }
                              min={1}
                            />
                            {canEditCart ? (
                              <Pressable
                                onPress={() => setTagging(item)}
                                hitSlop={8}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 4,
                                  paddingHorizontal: 8,
                                  paddingVertical: 4,
                                  borderRadius: 999,
                                  backgroundColor: c.muted,
                                }}
                              >
                                <Feather
                                  name="map-pin"
                                  size={11}
                                  color={c.mutedForeground}
                                />
                                <Text
                                  style={{
                                    fontFamily: "Inter_600SemiBold",
                                    fontSize: 11,
                                    color: c.mutedForeground,
                                  }}
                                >
                                  {item.storeRunId ? "Re-tag" : "Tag to run"}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        </View>
                      </View>
                      );
                    })}
                  </Card>
                </View>
              );
            })
          )}
        </View>

        {/* Purchased */}
        {purchased.length > 0 ? (
          <View style={{ paddingHorizontal: 20, marginTop: 8 }}>
            <SectionHeader
              title="Purchased"
              subtitle={`${purchased.length} items completed`}
            />
            <Card>
              {purchased.slice(0, 8).map((item, i) => (
                <View key={item.id}>
                  {i > 0 ? (
                    <View
                      style={{
                        height: StyleSheet.hairlineWidth,
                        backgroundColor: c.border,
                      }}
                    />
                  ) : null}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingVertical: 10,
                    }}
                  >
                    <Feather
                      name="check"
                      size={14}
                      color={c.success}
                      style={{ marginRight: 10 }}
                    />
                    <Text
                      style={{
                        flex: 1,
                        fontFamily: "Inter_500Medium",
                        fontSize: 13,
                        color: c.mutedForeground,
                        textDecorationLine: "line-through",
                      }}
                    >
                      {item.name}
                    </Text>
                    <Pressable
                      onPress={() => removeCartItem(item.id)}
                      hitSlop={8}
                      disabled={!canEditCart}
                    >
                      <Feather name="x" size={14} color={c.mutedForeground} />
                    </Pressable>
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}
      </ScrollView>

      {/* Add modal */}
      <Modal
        visible={adding}
        animationType="slide"
        transparent
        onRequestClose={() => setAdding(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "flex-end",
          }}
          onPress={() => setAdding(false)}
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
              Add to cart
            </Text>
            <TextInput
              placeholder="Item name"
              placeholderTextColor={c.mutedForeground}
              value={draftName}
              onChangeText={setDraftName}
              style={styles.input}
            />
            <TextInput
              placeholder="Estimated price"
              placeholderTextColor={c.mutedForeground}
              value={draftPrice}
              onChangeText={setDraftPrice}
              keyboardType="decimal-pad"
              style={styles.input}
            />
            <Text
              style={{
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                color: c.mutedForeground,
                textTransform: "uppercase",
                letterSpacing: 0.6,
                marginTop: 4,
              }}
            >
              Store
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {household.stores.map((s) => {
                const active = draftStore === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => setDraftStore(s.id)}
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
            <Text
              style={{
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                color: c.mutedForeground,
                textTransform: "uppercase",
                letterSpacing: 0.6,
                marginTop: 4,
              }}
            >
              Priority
            </Text>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {(["must", "nice", "later"] as Priority[]).map((p) => {
                const active = draftPriority === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setDraftPriority(p)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 12,
                      backgroundColor: active ? priorityColor(p) : c.muted,
                      alignItems: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: "Inter_600SemiBold",
                        fontSize: 12,
                        color: active ? "#fff" : c.foreground,
                      }}
                    >
                      {PRIORITY_LABEL[p]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text
              style={{
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                color: c.mutedForeground,
                textTransform: "uppercase",
                letterSpacing: 0.6,
                marginTop: 4,
              }}
            >
              Category
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {(Object.keys(CATEGORY_LABEL) as ItemCategory[]).map((cat) => {
                const active = draftCategory === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setDraftCategory(cat)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: active ? c.foreground : c.muted,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: "Inter_500Medium",
                        fontSize: 11,
                        color: active ? c.background : c.foreground,
                      }}
                    >
                      {CATEGORY_LABEL[cat]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
              <PillButton
                label="Cancel"
                variant="ghost"
                onPress={() => setAdding(false)}
                style={{ flex: 1, justifyContent: "center" }}
              />
              <PillButton
                label="Add to cart"
                icon="plus"
                onPress={handleAdd}
                disabled={!draftName.trim()}
                style={{ flex: 1, justifyContent: "center" }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Tag-to-run sheet */}
      <Modal
        visible={tagging !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setTagging(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "flex-end",
          }}
          onPress={() => setTagging(null)}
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
              Tag to a store run
            </Text>
            {tagging ? (
              <Text
                style={{
                  fontFamily: "Inter_500Medium",
                  fontSize: 13,
                  color: c.mutedForeground,
                }}
              >
                {tagging.name} will be marked purchased automatically when the
                run is done.
              </Text>
            ) : null}
            {upcomingRunsForTag.length === 0 ? (
              <EmptyState
                icon="map-pin"
                title="No upcoming runs"
                body="Plan a store run from the Home tab first."
              />
            ) : (
              <View style={{ gap: 8 }}>
                {upcomingRunsForTag.map((r) => {
                  const store = household.stores.find((s) => s.id === r.storeId);
                  const assigned = household.members.find(
                    (m) => m.id === r.assignedToId,
                  );
                  const d = new Date(r.scheduledFor);
                  const active = tagging?.storeRunId === r.id;
                  return (
                    <Pressable
                      key={r.id}
                      onPress={() => {
                        if (!tagging) return;
                        linkCartItemToRun(tagging.id, r.id);
                        setTagging(null);
                      }}
                      style={{
                        padding: 12,
                        borderRadius: 14,
                        backgroundColor: active ? c.foreground : c.muted,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: store?.color ?? c.border,
                        }}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontFamily: "Inter_600SemiBold",
                            fontSize: 14,
                            color: active ? c.background : c.foreground,
                          }}
                        >
                          {store?.name ?? "Store"}
                        </Text>
                        <Text
                          style={{
                            fontFamily: "Inter_500Medium",
                            fontSize: 12,
                            color: active ? c.background : c.mutedForeground,
                            marginTop: 2,
                          }}
                        >
                          {d.toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}{" "}
                          •{" "}
                          {d.toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {assigned ? ` • ${assigned.name}` : ""}
                        </Text>
                      </View>
                      {active ? (
                        <Feather name="check" size={16} color={c.background} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            )}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
              {tagging?.storeRunId ? (
                <PillButton
                  label="Untag"
                  variant="ghost"
                  icon="x"
                  onPress={() => {
                    if (!tagging) return;
                    linkCartItemToRun(tagging.id, null);
                    setTagging(null);
                  }}
                />
              ) : null}
              <View style={{ flex: 1 }} />
              <PillButton
                label="Close"
                variant="ghost"
                onPress={() => setTagging(null)}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
