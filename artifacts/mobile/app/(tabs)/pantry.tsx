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
  ProgressBar,
  ScreenHeader,
  SectionHeader,
} from "@/components/ui";
import { useHousehold } from "@/contexts/HouseholdContext";
import { router } from "expo-router";
import {
  CATEGORY_LABEL,
  type ItemCategory,
  PANTRY_LABEL,
  type PantryItem,
  type PantryLocation,
} from "@/data/types";
import { useColors } from "@/hooks/useColors";

const LOCATIONS: PantryLocation[] = [
  "pantry",
  "fridge",
  "freezer",
  "snacks",
  "household",
];

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export default function PantryScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const {
    household,
    adjustStock,
    toggleStaple,
    toggleAutoAdd,
    upsertPantryItem,
    removePantryItem,
    archivePantryItem,
    unarchivePantryItem,
    canDo,
    isRecentlyChanged,
  } = useHousehold();
  const canEditPantry = canDo("edit_pantry");

  const [tab, setTab] = useState<PantryLocation>("pantry");
  const [editing, setEditing] = useState<PantryItem | null>(null);
  const [adding, setAdding] = useState(false);

  // If the viewer's pantry-edit permission disappears mid-edit (because an
  // owner demoted them remotely), close any open editor or add-item sheet.
  useEffect(() => {
    if (!canEditPantry) {
      if (editing) setEditing(null);
      if (adding) setAdding(false);
    }
  }, [canEditPantry, editing, adding]);

  const [draftName, setDraftName] = useState("");
  const [draftLoc, setDraftLoc] = useState<PantryLocation>("pantry");
  const [draftCat, setDraftCat] = useState<ItemCategory>("pantry");
  const [draftCapacity, setDraftCapacity] = useState("4");
  const [draftPrice, setDraftPrice] = useState("");

  const itemsForTab = useMemo(
    () =>
      household.pantry
        .filter((p) => p.location === tab && !p.archived)
        .sort((a, b) => {
          const aLow = a.stock <= a.lowThreshold ? 0 : 1;
          const bLow = b.stock <= b.lowThreshold ? 0 : 1;
          if (aLow !== bLow) return aLow - bLow;
          return a.name.localeCompare(b.name);
        }),
    [household.pantry, tab],
  );

  const counts = useMemo(() => {
    const out: Record<PantryLocation, number> = {
      pantry: 0,
      fridge: 0,
      freezer: 0,
      snacks: 0,
      household: 0,
    };
    for (const p of household.pantry) out[p.location]++;
    return out;
  }, [household.pantry]);

  const lowCounts = useMemo(() => {
    const out: Record<PantryLocation, number> = {
      pantry: 0,
      fridge: 0,
      freezer: 0,
      snacks: 0,
      household: 0,
    };
    for (const p of household.pantry) {
      if (p.stock <= p.lowThreshold) out[p.location]++;
    }
    return out;
  }, [household.pantry]);

  const handleAdd = () => {
    if (!draftName.trim()) return;
    const cap = parseFloat(draftCapacity) || 1;
    upsertPantryItem({
      id: newId("p"),
      name: draftName.trim(),
      category: draftCat,
      location: draftLoc,
      unit: "ct",
      stock: cap,
      capacity: cap,
      lowThreshold: Math.max(1, Math.floor(cap / 3)),
      recurringStaple: false,
      autoAddToCart: false,
      estimatedPrice: parseFloat(draftPrice) || 0,
      preferredStoreId: household.stores[0]!.id,
      lastRestockedAt: new Date().toISOString(),
    });
    setDraftName("");
    setDraftPrice("");
    setDraftCapacity("4");
    setAdding(false);
  };

  const styles = StyleSheet.create({
    locTab: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 12,
      alignItems: "center",
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      gap: 2,
    },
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

  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + (isWeb ? 100 : 100) }}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Pantry"
          subtitle={`${household.pantry.length} tracked items`}
          trailing={
            canEditPantry ? (
              <PillButton
                label="Add"
                icon="plus"
                small
                onPress={() => setAdding(true)}
              />
            ) : undefined
          }
        />

        {/* Location tabs */}
        <View
          style={{
            flexDirection: "row",
            gap: 6,
            paddingHorizontal: 16,
            marginTop: 4,
          }}
        >
          {LOCATIONS.map((loc) => {
            const active = tab === loc;
            return (
              <Pressable
                key={loc}
                onPress={() => setTab(loc)}
                style={[
                  styles.locTab,
                  active
                    ? { backgroundColor: c.foreground, borderColor: c.foreground }
                    : null,
                ]}
              >
                <Text
                  style={{
                    fontFamily: "Inter_700Bold",
                    fontSize: 11,
                    color: active ? c.background : c.foreground,
                    textTransform: "uppercase",
                    letterSpacing: 0.5,
                  }}
                >
                  {PANTRY_LABEL[loc].slice(0, 5)}
                </Text>
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 10,
                    color: active ? c.background : c.mutedForeground,
                  }}
                >
                  {counts[loc]}
                  {lowCounts[loc] > 0 ? ` · ${lowCounts[loc]} low` : ""}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Items */}
        <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
          <SectionHeader
            title={PANTRY_LABEL[tab]}
            subtitle={
              lowCounts[tab] > 0
                ? `${lowCounts[tab]} below threshold`
                : "All stocked"
            }
          />
          {itemsForTab.length === 0 ? (
            <Card>
              <EmptyState
                icon="box"
                title="Nothing here yet"
                body={`Add items to your ${PANTRY_LABEL[tab].toLowerCase()}.`}
                action={
                  <PillButton
                    label="Add item"
                    icon="plus"
                    onPress={() => {
                      setDraftLoc(tab);
                      setAdding(true);
                    }}
                  />
                }
              />
            </Card>
          ) : (
            <View style={{ gap: 10 }}>
              {itemsForTab.map((item) => {
                const ratio = Math.max(
                  0,
                  Math.min(1, item.stock / Math.max(item.capacity, 1)),
                );
                const low = item.stock <= item.lowThreshold;
                const out = item.stock <= 0;
                const expDays = item.expiresAt
                  ? Math.round(
                      (new Date(item.expiresAt).getTime() - Date.now()) /
                        86400000,
                    )
                  : null;
                const highlighted = isRecentlyChanged(item.id);
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setEditing(item)}
                    onLongPress={() => router.push(`/pantry-item/${item.id}`)}
                    style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
                  >
                    <Card
                      style={
                        highlighted
                          ? {
                              backgroundColor: "#fff6e8",
                              borderColor: "#f0d9a8",
                            }
                          : undefined
                      }
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                        }}
                      >
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text
                            style={{
                              fontFamily: "Inter_700Bold",
                              fontSize: 16,
                              color: c.foreground,
                              letterSpacing: -0.2,
                            }}
                            numberOfLines={1}
                          >
                            {item.name}
                          </Text>
                          <Text
                            style={{
                              fontFamily: "Inter_500Medium",
                              fontSize: 12,
                              color: c.mutedForeground,
                              marginTop: 2,
                            }}
                          >
                            {CATEGORY_LABEL[item.category]} • {item.stock}{" "}
                            {item.unit} of {item.capacity}
                          </Text>
                        </View>
                        {canEditPantry ? (
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <Pressable
                              onPress={() => {
                                if (Platform.OS !== "web")
                                  Haptics.selectionAsync();
                                adjustStock(item.id, -1);
                              }}
                              hitSlop={6}
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 16,
                                backgroundColor: c.muted,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Feather name="minus" size={14} color={c.foreground} />
                            </Pressable>
                            <Pressable
                              onPress={() => {
                                if (Platform.OS !== "web")
                                  Haptics.impactAsync(
                                    Haptics.ImpactFeedbackStyle.Light,
                                  );
                                adjustStock(item.id, 1);
                              }}
                              hitSlop={6}
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 16,
                                backgroundColor: c.foreground,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Feather name="plus" size={14} color={c.background} />
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                      <ProgressBar
                        value={ratio}
                        color={
                          out ? c.destructive : low ? c.warning : c.success
                        }
                        style={{ marginTop: 12 }}
                      />
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          gap: 5,
                          marginTop: 10,
                        }}
                      >
                        {out ? (
                          <Badge label="Out" tone="danger" />
                        ) : low ? (
                          <Badge label="Low" tone="warn" />
                        ) : null}
                        {item.recurringStaple ? (
                          <Badge label="Staple" tone="info" icon="repeat" />
                        ) : null}
                        {item.autoAddToCart ? (
                          <Badge label="Auto-add" tone="muted" icon="shopping-cart" />
                        ) : null}
                        {expDays !== null ? (
                          <Badge
                            label={
                              expDays < 0
                                ? "Expired"
                                : expDays === 0
                                  ? "Today"
                                  : `${expDays}d left`
                            }
                            tone={
                              expDays < 0
                                ? "danger"
                                : expDays <= 2
                                  ? "warn"
                                  : "muted"
                            }
                            icon="clock"
                          />
                        ) : null}
                      </View>
                    </Card>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Edit modal */}
      <Modal
        visible={!!editing}
        animationType="slide"
        transparent
        onRequestClose={() => setEditing(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "flex-end",
          }}
          onPress={() => setEditing(null)}
        >
          {editing ? (
            <Pressable
              onPress={() => {}}
              style={{
                backgroundColor: c.background,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                padding: 20,
                paddingBottom: insets.bottom + 20,
                gap: 14,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: c.border,
                  alignSelf: "center",
                }}
              />
              <Text
                style={{
                  fontFamily: "Inter_700Bold",
                  fontSize: 22,
                  color: c.foreground,
                }}
              >
                {editing.name}
              </Text>
              <Text
                style={{
                  fontFamily: "Inter_500Medium",
                  fontSize: 13,
                  color: c.mutedForeground,
                }}
              >
                {CATEGORY_LABEL[editing.category]} •{" "}
                {PANTRY_LABEL[editing.location]}
              </Text>

              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginTop: 4,
                }}
              >
                <Text
                  style={{
                    fontFamily: "Inter_600SemiBold",
                    fontSize: 14,
                    color: c.foreground,
                  }}
                >
                  Recurring staple
                </Text>
                <Pressable
                  onPress={() => toggleStaple(editing.id)}
                  style={{
                    width: 48,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: editing.recurringStaple
                      ? c.primary
                      : c.muted,
                    padding: 3,
                    alignItems: editing.recurringStaple ? "flex-end" : "flex-start",
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: "#fff",
                    }}
                  />
                </Pressable>
              </View>

              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text
                  style={{
                    fontFamily: "Inter_600SemiBold",
                    fontSize: 14,
                    color: c.foreground,
                  }}
                >
                  Auto-add to cart when low
                </Text>
                <Pressable
                  onPress={() => toggleAutoAdd(editing.id)}
                  style={{
                    width: 48,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: editing.autoAddToCart ? c.primary : c.muted,
                    padding: 3,
                    alignItems: editing.autoAddToCart ? "flex-end" : "flex-start",
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: "#fff",
                    }}
                  />
                </Pressable>
              </View>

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
                  Item details
                </Text>

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: "Inter_400Regular",
                        fontSize: 11,
                        color: c.mutedForeground,
                        marginBottom: 4,
                      }}
                    >
                      Low when ≤
                    </Text>
                    <TextInput
                      defaultValue={String(editing.lowThreshold)}
                      keyboardType="numeric"
                      onEndEditing={(e) => {
                        const n = parseInt(e.nativeEvent.text, 10);
                        if (!Number.isFinite(n) || n < 0) return;
                        upsertPantryItem({ ...editing, lowThreshold: n });
                      }}
                      style={styles.input}
                      placeholder="3"
                      placeholderTextColor={c.mutedForeground}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: "Inter_400Regular",
                        fontSize: 11,
                        color: c.mutedForeground,
                        marginBottom: 4,
                      }}
                    >
                      Fresh days
                    </Text>
                    <TextInput
                      defaultValue={
                        editing.freshnessDays != null
                          ? String(editing.freshnessDays)
                          : ""
                      }
                      keyboardType="numeric"
                      onEndEditing={(e) => {
                        const t = e.nativeEvent.text.trim();
                        const n = t === "" ? undefined : parseInt(t, 10);
                        if (n != null && (!Number.isFinite(n) || n < 0)) return;
                        upsertPantryItem({ ...editing, freshnessDays: n });
                      }}
                      style={styles.input}
                      placeholder="7"
                      placeholderTextColor={c.mutedForeground}
                    />
                  </View>
                </View>

                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 11,
                    color: c.mutedForeground,
                  }}
                >
                  Expiration date (YYYY-MM-DD)
                </Text>
                <TextInput
                  defaultValue={
                    editing.expiresAt
                      ? editing.expiresAt.slice(0, 10)
                      : ""
                  }
                  onEndEditing={(e) => {
                    const t = e.nativeEvent.text.trim();
                    if (t === "") {
                      upsertPantryItem({ ...editing, expiresAt: undefined });
                      return;
                    }
                    const d = new Date(t);
                    if (Number.isNaN(d.getTime())) return;
                    upsertPantryItem({
                      ...editing,
                      expiresAt: d.toISOString(),
                    });
                  }}
                  style={styles.input}
                  placeholder="2026-05-01"
                  placeholderTextColor={c.mutedForeground}
                />

                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 11,
                    color: c.mutedForeground,
                  }}
                >
                  Preferred store
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {household.stores.map((s) => {
                    const active = editing.preferredStoreId === s.id;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() =>
                          upsertPantryItem({
                            ...editing,
                            preferredStoreId: s.id,
                          })
                        }
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 999,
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
                          {s.shortName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 11,
                    color: c.mutedForeground,
                  }}
                >
                  Notes
                </Text>
                <TextInput
                  defaultValue={editing.notes ?? ""}
                  onEndEditing={(e) =>
                    upsertPantryItem({
                      ...editing,
                      notes: e.nativeEvent.text,
                    })
                  }
                  style={[styles.input, { minHeight: 60 }]}
                  multiline
                  placeholder="Optional"
                  placeholderTextColor={c.mutedForeground}
                />
              </View>

              {editing.lastRestockedAt ? (
                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 12,
                    color: c.mutedForeground,
                  }}
                >
                  Last restocked{" "}
                  {new Date(editing.lastRestockedAt).toLocaleDateString()}
                </Text>
              ) : null}

              {editing.restockLog && editing.restockLog.length > 0 ? (
                <View style={{ marginTop: 4, gap: 4 }}>
                  <Text
                    style={{
                      fontFamily: "Inter_500Medium",
                      fontSize: 11,
                      color: c.mutedForeground,
                      textTransform: "uppercase",
                      letterSpacing: 0.6,
                    }}
                  >
                    Recent activity
                  </Text>
                  <ScrollView
                    style={{ maxHeight: 140 }}
                    showsVerticalScrollIndicator={false}
                  >
                    {editing.restockLog.slice(0, 8).map((entry, i) => {
                      const who = household.members.find(
                        (m) => m.id === entry.by,
                      );
                      return (
                        <View
                          key={`${entry.at}_${i}`}
                          style={{
                            flexDirection: "row",
                            justifyContent: "space-between",
                            paddingVertical: 5,
                            borderBottomWidth:
                              i < editing.restockLog!.length - 1
                                ? StyleSheet.hairlineWidth
                                : 0,
                            borderBottomColor: c.border,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: "Inter_500Medium",
                              fontSize: 12.5,
                              color:
                                entry.delta > 0 ? c.success : c.destructive,
                            }}
                          >
                            {entry.delta > 0 ? "+" : ""}
                            {entry.delta} {editing.unit}
                          </Text>
                          <Text
                            style={{
                              fontFamily: "Inter_400Regular",
                              fontSize: 11.5,
                              color: c.mutedForeground,
                            }}
                          >
                            {who?.name ?? "—"} •{" "}
                            {new Date(entry.at).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </Text>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              {editing.freshnessDays ? (
                <Text
                  style={{
                    fontFamily: "Inter_400Regular",
                    fontSize: 12,
                    color: c.mutedForeground,
                  }}
                >
                  Stays fresh ~{editing.freshnessDays} days after restock.
                </Text>
              ) : null}

              <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                <PillButton
                  label={editing.archived ? "Unarchive" : "Archive"}
                  variant="ghost"
                  icon={editing.archived ? "rotate-ccw" : "archive"}
                  onPress={() => {
                    if (editing.archived) unarchivePantryItem(editing.id);
                    else archivePantryItem(editing.id);
                    setEditing(null);
                  }}
                  style={{ flex: 1, justifyContent: "center" }}
                />
                <PillButton
                  label="Delete"
                  variant="danger"
                  icon="trash-2"
                  onPress={() => {
                    removePantryItem(editing.id);
                    setEditing(null);
                  }}
                  style={{ flex: 1, justifyContent: "center" }}
                />
                <PillButton
                  label="Done"
                  icon="check"
                  onPress={() => setEditing(null)}
                  style={{ flex: 1, justifyContent: "center" }}
                />
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>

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
              }}
            />
            <Text
              style={{
                fontFamily: "Inter_700Bold",
                fontSize: 20,
                color: c.foreground,
              }}
            >
              Add pantry item
            </Text>
            <TextInput
              placeholder="Item name"
              placeholderTextColor={c.mutedForeground}
              value={draftName}
              onChangeText={setDraftName}
              style={styles.input}
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                placeholder="Capacity"
                placeholderTextColor={c.mutedForeground}
                value={draftCapacity}
                onChangeText={setDraftCapacity}
                keyboardType="decimal-pad"
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                placeholder="Unit price"
                placeholderTextColor={c.mutedForeground}
                value={draftPrice}
                onChangeText={setDraftPrice}
                keyboardType="decimal-pad"
                style={[styles.input, { flex: 1 }]}
              />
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
              Location
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {LOCATIONS.map((l) => {
                const active = draftLoc === l;
                return (
                  <Pressable
                    key={l}
                    onPress={() => setDraftLoc(l)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 999,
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
                      {PANTRY_LABEL[l]}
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
              }}
            >
              Category
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {(Object.keys(CATEGORY_LABEL) as ItemCategory[]).map((cat) => {
                const active = draftCat === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setDraftCat(cat)}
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
                label="Add item"
                icon="plus"
                onPress={handleAdd}
                disabled={!draftName.trim()}
                style={{ flex: 1, justifyContent: "center" }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
