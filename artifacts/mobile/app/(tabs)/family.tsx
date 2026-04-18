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
  PillButton,
  ScreenHeader,
  SectionHeader,
} from "@/components/ui";
import { useHouseholdAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { GRANTABLE, memberCan } from "@/data/permissions";
import { router } from "expo-router";
import { ROLE_LABEL, type Member, type Role } from "@/data/types";
import { useColors } from "@/hooks/useColors";
import { ApiError, api } from "@/lib/api";

function syncStatusLabel(
  state: "idle" | "syncing" | "offline" | "error",
  lastSyncedAt: string | null,
): string {
  if (state === "syncing") return "Syncing…";
  if (state === "offline") return "Offline · changes saved locally";
  if (state === "error") return "Sync error";
  if (!lastSyncedAt) return "Synced";
  const t = new Date(lastSyncedAt);
  const diff = Math.max(0, Math.round((Date.now() - t.getTime()) / 1000));
  if (diff < 5) return "Synced just now";
  if (diff < 60) return `Synced ${diff}s ago`;
  return `Synced at ${t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

const ROLES: Role[] = [
  "manager",
  "co_manager",
  "adult_helper",
  "limited_member",
  "child_requester",
];

const ROLE_TONE: Record<Role, "success" | "info" | "muted"> = {
  manager: "success",
  co_manager: "info",
  adult_helper: "muted",
  limited_member: "muted",
  child_requester: "muted",
};

type Tab = "members" | "requests" | "activity";
type ActivityFilter = "all" | "request" | "approval" | "denial" | "cart" | "pantry" | "plan";

const FILTERS: { id: ActivityFilter; label: string; kinds: string[] }[] = [
  { id: "all", label: "All", kinds: [] },
  { id: "request", label: "Requests", kinds: ["request"] },
  { id: "approval", label: "Approvals", kinds: ["approval"] },
  { id: "denial", label: "Denials", kinds: ["denial"] },
  { id: "cart", label: "Cart", kinds: ["cart_add", "cart_purchase"] },
  { id: "pantry", label: "Pantry", kinds: ["pantry_restock"] },
  { id: "plan", label: "Plan", kinds: ["plan_regenerate"] },
];

export default function FamilyScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const {
    household,
    currentUser,
    setCurrentUser,
    upsertMember,
    removeMember,
    setMemberRole,
    transferOwnership,
    decideApproval,
    submitRequest,
    castVote,
    grantCapability,
    revokeCapability,
    resetDemo,
    syncState,
    lastSyncedAt,
    isRecentlyChanged,
  } = useHousehold();
  const { auth, signOut } = useHouseholdAuth();

  const [tab, setTab] = useState<Tab>("members");
  const [editing, setEditing] = useState<Member | null>(null);
  const [showRequest, setShowRequest] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [revising, setRevising] = useState<string | null>(null);
  const [reviseNote, setReviseNote] = useState("");
  const [requestTitle, setRequestTitle] = useState("");
  const [requestDetail, setRequestDetail] = useState("");
  const [requestPrice, setRequestPrice] = useState("");
  const [requestStore, setRequestStore] = useState(household.stores[0]!.id);

  const pendingApprovals = household.approvals.filter(
    (a) => a.status === "pending",
  );
  const decidedApprovals = household.approvals
    .filter((a) => a.status !== "pending")
    .slice(0, 10);

  const canApprove = memberCan(currentUser, "approve_requests");
  const canVote = memberCan(currentUser, "vote");
  const canManageMembers = memberCan(currentUser, "manage_members");

  const [dietary, setDietary] = useState("");
  const [dislikes, setDislikes] = useState("");
  const [likes, setLikes] = useState("");
  const [fallbacks, setFallbacks] = useState("");
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<Role>("limited_member");
  const [editNotes, setEditNotes] = useState("");
  const [editNotify, setEditNotify] = useState(true);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [resendStatus, setResendStatus] = useState<{
    memberId: string;
    kind: "ok" | "error";
    message: string;
  } | null>(null);
  const [transferTarget, setTransferTarget] = useState<Member | null>(null);
  // When set, show the “you’re the only Owner” coaching modal. The action
  // tells the modal which entry point the user came from so we can tailor
  // the title and which escape-hatch button (if any) to surface.
  const [ownerExitPrompt, setOwnerExitPrompt] = useState<
    null | "sign_out" | "leave"
  >(null);

  const isOwner = currentUser.role === "manager";

  // If the viewer loses the right to manage members while a member-edit
  // modal is open, close it so they don't keep typing into a form whose
  // save button will silently fail.
  useEffect(() => {
    if (!canManageMembers && editing) setEditing(null);
  }, [canManageMembers, editing]);
  // Adults eligible to be promoted/demoted or to receive ownership.
  const adultMembers = useMemo(
    () =>
      household.members.filter(
        (m) => m.role !== "child_requester" && m.id !== currentUser.id,
      ),
    [household.members, currentUser.id],
  );
  // Eligible recipients for ownership: any non-child adult that has already
  // accepted their invite (an outstanding invitee can't receive ownership).
  const ownershipCandidates = useMemo(
    () => adultMembers.filter((m) => !m.invitePending),
    [adultMembers],
  );

  const handleSignOutPress = () => {
    if (isOwner) {
      setOwnerExitPrompt("sign_out");
      return;
    }
    void signOut();
  };

  const handleLeavePress = () => {
    // Owner can't leave — coach them through transfer first.
    if (isOwner) {
      setOwnerExitPrompt("leave");
      return;
    }
    const result = removeMember(currentUser.id);
    if (result.ok) {
      void signOut();
    } else if (result.reason === "owner_must_transfer") {
      // Defensive: in case role changed under us mid-render.
      setOwnerExitPrompt("leave");
    }
  };

  const resendInvite = async (member: Member) => {
    if (!auth) return;
    setResendingId(member.id);
    setResendStatus(null);
    try {
      const res = await api.resendInvite(
        auth.householdId,
        member.id,
        auth.token,
      );
      upsertMember({
        ...member,
        inviteSentAt: res.sentAt,
        inviteLastError: undefined,
      });
      setResendStatus({
        memberId: member.id,
        kind: "ok",
        message: "Invite email sent.",
      });
    } catch (err) {
      let message = "Couldn't send invite. Try again later.";
      if (err instanceof ApiError) {
        if (err.code === "email_not_configured") {
          message =
            "Email delivery isn't configured on the server yet. Share the invite code in person for now.";
        } else if (err.code === "no_invite_email") {
          message = "This member doesn't have an email on file.";
        } else if (err.code === "member_already_joined") {
          message = "This member has already joined.";
        } else if (err.code === "not_allowed") {
          message = "Only managers can resend invites.";
        }
      }
      setResendStatus({ memberId: member.id, kind: "error", message });
      upsertMember({
        ...member,
        inviteLastError: err instanceof ApiError ? err.code : "send_failed",
      });
    } finally {
      setResendingId(null);
    }
  };

  const openEdit = (m: Member) => {
    setEditing(m);
    setEditName(m.name);
    setEditRole(m.role);
    setEditNotes(m.notes ?? "");
    setEditNotify(m.notify);
    setDietary(m.dietary.join(", "));
    setDislikes(m.dislikes.join(", "));
    setLikes(m.likes.join(", "));
    setFallbacks(m.fallbacks.join(", "));
  };

  const saveEdit = () => {
    if (!editing) return;
    const parse = (s: string) =>
      s
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
    // Save profile fields with the member's *existing* role so we never
    // overwrite the role from this modal (role changes go through
    // setMemberRole / transferOwnership, which enforce single-Owner).
    upsertMember({
      ...editing,
      name: editName || editing.name,
      role: editing.role,
      notes: editNotes,
      notify: editNotify,
      dietary: parse(dietary),
      dislikes: parse(dislikes),
      likes: parse(likes),
      fallbacks: parse(fallbacks),
    });
    if (
      editRole !== editing.role &&
      editing.role !== "manager" &&
      editRole !== "manager"
    ) {
      setMemberRole(editing.id, editRole);
    }
    setEditing(null);
  };

  const submitNewRequest = () => {
    if (!requestTitle.trim()) return;
    submitRequest({
      type: "request",
      title: `${currentUser.name}: ${requestTitle.trim()}`,
      detail: requestDetail.trim() || "(no details)",
      requestedById: currentUser.id,
      cartItemDraft: {
        name: requestTitle.trim(),
        category: "pantry",
        storeId: requestStore,
        qty: 1,
        unit: "ct",
        estimatedPrice: parseFloat(requestPrice) || 0,
        priority: "nice",
      },
    });
    setRequestTitle("");
    setRequestDetail("");
    setRequestPrice("");
    setShowRequest(false);
    if (Platform.OS !== "web")
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const styles = StyleSheet.create({
    tab: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 999,
      alignItems: "center",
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

  const memberById = useMemo(() => {
    const out: Record<string, Member> = {};
    for (const m of household.members) out[m.id] = m;
    return out;
  }, [household.members]);

  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + (isWeb ? 100 : 100) }}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Family"
          subtitle={`${household.members.length} members`}
          trailing={
            <PillButton
              label="Request"
              icon="plus-circle"
              small
              onPress={() => setShowRequest(true)}
            />
          }
        />

        {/* Tab pill */}
        <View
          style={{
            flexDirection: "row",
            gap: 4,
            paddingHorizontal: 16,
            backgroundColor: c.muted,
            borderRadius: 999,
            padding: 4,
            marginHorizontal: 16,
          }}
        >
          {(
            [
              { id: "members", label: "Members" },
              { id: "requests", label: `Requests${pendingApprovals.length ? ` · ${pendingApprovals.length}` : ""}` },
              { id: "activity", label: "Activity" },
            ] as { id: Tab; label: string }[]
          ).map((t) => {
            const active = tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                style={[
                  styles.tab,
                  active ? { backgroundColor: c.background } : null,
                ]}
              >
                <Text
                  style={{
                    fontFamily: "Inter_600SemiBold",
                    fontSize: 13,
                    color: active ? c.foreground : c.mutedForeground,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tab === "members" ? (
          <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
            <SectionHeader
              title="Currently signed in as"
              subtitle="Switch to test other roles"
            />
            <Card>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {household.members.map((m) => {
                  const active = m.id === currentUser.id;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => setCurrentUser(m.id)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        paddingVertical: 6,
                        paddingHorizontal: 10,
                        paddingRight: 12,
                        borderRadius: 999,
                        backgroundColor: active ? c.foreground : c.muted,
                      }}
                    >
                      <Avatar
                        initials={m.initials}
                        color={m.avatarColor}
                        size={22}
                      />
                      <Text
                        style={{
                          fontFamily: "Inter_600SemiBold",
                          fontSize: 12,
                          color: active ? c.background : c.foreground,
                        }}
                      >
                        {m.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>

            <SectionHeader
              title="Household members"
              style={{ marginTop: 20 }}
            />
            <View style={{ gap: 10 }}>
              {household.members.map((m) => (
                <Pressable
                  key={m.id}
                  onPress={() => router.push(`/member/${m.id}`)}
                  onLongPress={() => openEdit(m)}
                  style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
                >
                  <Card>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                      }}
                    >
                      <Avatar
                        initials={m.initials}
                        color={m.avatarColor}
                        size={48}
                      />
                      <View style={{ flex: 1 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: "Inter_700Bold",
                              fontSize: 16,
                              color: c.foreground,
                            }}
                          >
                            {m.name}
                          </Text>
                          {m.age ? (
                            <Text
                              style={{
                                fontFamily: "Inter_500Medium",
                                fontSize: 12,
                                color: c.mutedForeground,
                              }}
                            >
                              {m.age}
                            </Text>
                          ) : null}
                        </View>
                        <View
                          style={{
                            flexDirection: "row",
                            gap: 6,
                            flexWrap: "wrap",
                            marginTop: 4,
                          }}
                        >
                          <Badge
                            label={ROLE_LABEL[m.role]}
                            tone={ROLE_TONE[m.role]}
                          />
                          {m.invitePending ? (
                            <Badge
                              label={
                                m.inviteSentAt
                                  ? "Invite sent"
                                  : m.inviteLastError
                                    ? "Invite failed"
                                    : "Pending"
                              }
                              tone={m.inviteLastError ? "warn" : "muted"}
                            />
                          ) : null}
                        </View>
                      </View>
                      <Feather name="chevron-right" size={18} color={c.mutedForeground} />
                    </View>

                    {m.invitePending && m.inviteEmail && canManageMembers ? (
                      <View
                        style={{
                          marginTop: 10,
                          paddingTop: 10,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: c.border,
                          gap: 6,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: "Inter_500Medium",
                            fontSize: 12,
                            color: c.mutedForeground,
                          }}
                        >
                          {m.inviteSentAt
                            ? `Last emailed ${new Date(m.inviteSentAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} → ${m.inviteEmail}`
                            : `Invite queued for ${m.inviteEmail}`}
                        </Text>
                        {resendStatus && resendStatus.memberId === m.id ? (
                          <Text
                            style={{
                              fontFamily: "Inter_500Medium",
                              fontSize: 12,
                              color:
                                resendStatus.kind === "ok"
                                  ? c.primary
                                  : c.destructive,
                            }}
                          >
                            {resendStatus.message}
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: "row", gap: 8 }}>
                          <PillButton
                            label={
                              resendingId === m.id
                                ? "Sending…"
                                : m.inviteSentAt || m.inviteLastError
                                  ? "Resend invite email"
                                  : "Send invite email"
                            }
                            small
                            variant="ghost"
                            icon="mail"
                            disabled={resendingId === m.id}
                            onPress={() => {
                              void resendInvite(m);
                            }}
                          />
                        </View>
                      </View>
                    ) : null}

                    {(m.dietary.length > 0 ||
                      m.dislikes.length > 0 ||
                      m.likes.length > 0) && (
                      <View
                        style={{
                          marginTop: 12,
                          paddingTop: 12,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: c.border,
                          gap: 4,
                        }}
                      >
                        {m.dietary.length > 0 ? (
                          <Text
                            style={{
                              fontFamily: "Inter_500Medium",
                              fontSize: 12,
                              color: c.foreground,
                            }}
                          >
                            Dietary: {m.dietary.join(", ")}
                          </Text>
                        ) : null}
                        {m.dislikes.length > 0 ? (
                          <Text
                            style={{
                              fontFamily: "Inter_400Regular",
                              fontSize: 12,
                              color: c.mutedForeground,
                            }}
                          >
                            Avoid: {m.dislikes.join(", ")}
                          </Text>
                        ) : null}
                        {m.likes.length > 0 ? (
                          <Text
                            style={{
                              fontFamily: "Inter_400Regular",
                              fontSize: 12,
                              color: c.mutedForeground,
                            }}
                          >
                            Loves: {m.likes.join(", ")}
                          </Text>
                        ) : null}
                        {m.notes ? (
                          <Text
                            style={{
                              fontFamily: "Inter_400Regular",
                              fontSize: 12,
                              color: c.mutedForeground,
                              fontStyle: "italic",
                              marginTop: 4,
                            }}
                          >
                            “{m.notes}”
                          </Text>
                        ) : null}
                      </View>
                    )}
                  </Card>
                </Pressable>
              ))}
            </View>

            {isOwner ? (
              <>
                <SectionHeader
                  title="Owner controls"
                  subtitle="Promote co-admins or hand off ownership"
                  style={{ marginTop: 24 }}
                />
                {adultMembers.length === 0 ? (
                  <Card>
                    <EmptyState
                      icon="user-plus"
                      title="You're the only adult"
                      body="Invite another adult before signing out — otherwise nobody can take over if you lose access. Once they join, you can promote them to Co-admin or transfer ownership."
                    />
                  </Card>
                ) : ownershipCandidates.length === 0 ? (
                  <Card style={{ marginBottom: 10 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        gap: 10,
                        alignItems: "flex-start",
                      }}
                    >
                      <Feather
                        name="alert-circle"
                        size={18}
                        color={c.mutedForeground}
                        style={{ marginTop: 2 }}
                      />
                      <Text
                        style={{
                          flex: 1,
                          fontFamily: "Inter_400Regular",
                          fontSize: 12.5,
                          color: c.mutedForeground,
                          lineHeight: 18,
                        }}
                      >
                        No one has accepted their invite yet. Invite or remind
                        another adult so you have someone to hand ownership to
                        before signing out.
                      </Text>
                    </View>
                  </Card>
                ) : null}
                {adultMembers.length === 0 ? null : (
                  <View style={{ gap: 10 }}>
                    {adultMembers.map((m) => {
                      const isCoAdmin = m.role === "co_manager";
                      return (
                        <Card key={m.id}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 10,
                            }}
                          >
                            <Avatar
                              initials={m.initials}
                              color={m.avatarColor}
                              size={36}
                            />
                            <View style={{ flex: 1 }}>
                              <Text
                                style={{
                                  fontFamily: "Inter_700Bold",
                                  fontSize: 14,
                                  color: c.foreground,
                                }}
                              >
                                {m.name}
                              </Text>
                              <Text
                                style={{
                                  fontFamily: "Inter_500Medium",
                                  fontSize: 12,
                                  color: c.mutedForeground,
                                  marginTop: 2,
                                }}
                              >
                                {ROLE_LABEL[m.role]}
                                {m.invitePending ? " · invite pending" : ""}
                              </Text>
                            </View>
                          </View>
                          <View
                            style={{
                              flexDirection: "row",
                              flexWrap: "wrap",
                              gap: 8,
                              marginTop: 10,
                            }}
                          >
                            <PillButton
                              label={
                                isCoAdmin ? "Remove Co-admin" : "Make Co-admin"
                              }
                              small
                              variant={isCoAdmin ? "ghost" : "primary"}
                              icon={isCoAdmin ? "user-minus" : "user-plus"}
                              onPress={() => {
                                setMemberRole(
                                  m.id,
                                  isCoAdmin ? "adult_helper" : "co_manager",
                                );
                              }}
                            />
                            <PillButton
                              label="Transfer ownership"
                              small
                              variant="ghost"
                              icon="key"
                              disabled={m.invitePending}
                              onPress={() => setTransferTarget(m)}
                            />
                          </View>
                          {m.invitePending ? (
                            <Text
                              style={{
                                marginTop: 8,
                                fontFamily: "Inter_400Regular",
                                fontSize: 11,
                                color: c.mutedForeground,
                              }}
                            >
                              They need to accept their invite before you can
                              hand off ownership.
                            </Text>
                          ) : null}
                        </Card>
                      );
                    })}
                  </View>
                )}
              </>
            ) : null}

            <View
              style={{
                marginTop: 20,
                flexDirection: "row",
                justifyContent: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <PillButton
                label="Reset demo data"
                variant="ghost"
                icon="rotate-ccw"
                onPress={resetDemo}
              />
              <PillButton
                label="Sign out"
                variant="ghost"
                icon="log-out"
                onPress={handleSignOutPress}
              />
              {canManageMembers ? (
                <PillButton
                  label="Leave household"
                  variant="ghost"
                  icon="user-x"
                  onPress={handleLeavePress}
                />
              ) : null}
            </View>
            {auth ? (
              <Text
                style={{
                  marginTop: 12,
                  textAlign: "center",
                  fontSize: 11,
                  color: c.mutedForeground,
                  fontFamily: "Inter_500Medium",
                }}
              >
                Invite code:{" "}
                <Text style={{ fontFamily: "Inter_600SemiBold" }} selectable>
                  {household.inviteCode ?? auth.code}
                </Text>{" "}
                · {syncStatusLabel(syncState, lastSyncedAt)}
              </Text>
            ) : null}
          </View>
        ) : null}

        {tab === "requests" ? (
          <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
            <SectionHeader
              title="Pending"
              subtitle={
                canApprove
                  ? "You can approve, deny, or revise"
                  : "Awaiting a manager"
              }
            />
            {pendingApprovals.length === 0 ? (
              <Card>
                <EmptyState
                  icon="check-circle"
                  title="No pending requests"
                  body="Submit a request from the top right."
                />
              </Card>
            ) : (
              <View style={{ gap: 10 }}>
                {pendingApprovals.map((a) => {
                  const requester = memberById[a.requestedById];
                  const highlighted = isRecentlyChanged(a.id);
                  return (
                    <Card
                      key={a.id}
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
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        {requester ? (
                          <Avatar
                            initials={requester.initials}
                            color={requester.avatarColor}
                            size={36}
                          />
                        ) : null}
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontFamily: "Inter_600SemiBold",
                              fontSize: 14.5,
                              color: c.foreground,
                            }}
                            numberOfLines={1}
                          >
                            {a.title}
                          </Text>
                          <Text
                            style={{
                              fontFamily: "Inter_400Regular",
                              fontSize: 12.5,
                              color: c.mutedForeground,
                              marginTop: 2,
                            }}
                          >
                            {a.detail}
                          </Text>
                          {a.cartItemDraft ? (
                            <Text
                              style={{
                                fontFamily: "Inter_500Medium",
                                fontSize: 11,
                                color: c.mutedForeground,
                                marginTop: 4,
                              }}
                            >
                              ~${(a.cartItemDraft.estimatedPrice ?? 0).toFixed(2)} ·{" "}
                              {household.stores.find(
                                (s) => s.id === a.cartItemDraft!.storeId,
                              )?.name}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {(() => {
                        const ups = (a.votes ?? []).filter(
                          (v) => v.vote === "up",
                        );
                        const downs = (a.votes ?? []).filter(
                          (v) => v.vote === "down",
                        );
                        const myVote = (a.votes ?? []).find(
                          (v) => v.memberId === currentUser.id,
                        )?.vote;
                        return (
                          <View style={{ marginTop: 10, gap: 8 }}>
                            {ups.length + downs.length > 0 ? (
                              <Text
                                style={{
                                  fontFamily: "Inter_500Medium",
                                  fontSize: 11.5,
                                  color: c.mutedForeground,
                                }}
                              >
                                {ups.length} for · {downs.length} against
                              </Text>
                            ) : null}
                            <View
                              style={{
                                flexDirection: "row",
                                gap: 8,
                                justifyContent: "flex-end",
                                flexWrap: "wrap",
                              }}
                            >
                              {canVote && !canApprove ? (
                                <>
                                  <PillButton
                                    label={myVote === "down" ? "Voted no" : "Vote no"}
                                    variant={myVote === "down" ? "primary" : "ghost"}
                                    small
                                    icon="thumbs-down"
                                    onPress={() => castVote(a.id, "down")}
                                  />
                                  <PillButton
                                    label={myVote === "up" ? "Voted yes" : "Vote yes"}
                                    variant={myVote === "up" ? "primary" : "ghost"}
                                    small
                                    icon="thumbs-up"
                                    onPress={() => castVote(a.id, "up")}
                                  />
                                </>
                              ) : null}
                              {canApprove ? (
                                <>
                                  <PillButton
                                    label="Revise"
                                    variant="ghost"
                                    small
                                    icon="edit-3"
                                    onPress={() => {
                                      setRevising(a.id);
                                      setReviseNote("");
                                    }}
                                  />
                                  <PillButton
                                    label="Deny"
                                    variant="ghost"
                                    small
                                    onPress={() =>
                                      decideApproval(a.id, "denied")
                                    }
                                  />
                                  <PillButton
                                    label="Approve"
                                    small
                                    icon="check"
                                    onPress={() =>
                                      decideApproval(a.id, "approved")
                                    }
                                  />
                                </>
                              ) : !canVote ? (
                                <Text
                                  style={{
                                    fontFamily: "Inter_500Medium",
                                    fontSize: 12,
                                    color: c.mutedForeground,
                                  }}
                                >
                                  Waiting on a manager…
                                </Text>
                              ) : null}
                            </View>
                          </View>
                        );
                      })()}
                    </Card>
                  );
                })}
              </View>
            )}

            <SectionHeader title="Recently decided" style={{ marginTop: 20 }} />
            {decidedApprovals.length === 0 ? (
              <Card>
                <EmptyState
                  icon="archive"
                  title="No history"
                  body="Decisions will show up here."
                />
              </Card>
            ) : (
              <Card>
                {decidedApprovals.map((a, i) => {
                  const requester = memberById[a.requestedById];
                  const decider = a.decidedById ? memberById[a.decidedById] : undefined;
                  const highlighted = isRecentlyChanged(a.id);
                  return (
                    <View
                      key={a.id}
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
                      <View style={{ paddingVertical: 10 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            justifyContent: "space-between",
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: "Inter_600SemiBold",
                              fontSize: 13,
                              color: c.foreground,
                              flex: 1,
                            }}
                            numberOfLines={1}
                          >
                            {a.title}
                          </Text>
                          <Badge
                            label={a.status}
                            tone={a.status === "approved" ? "success" : "danger"}
                          />
                        </View>
                        <Text
                          style={{
                            fontFamily: "Inter_400Regular",
                            fontSize: 11,
                            color: c.mutedForeground,
                            marginTop: 3,
                          }}
                        >
                          {requester?.name ?? "—"} →{" "}
                          {decider?.name ?? "—"}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </Card>
            )}
          </View>
        ) : null}

        {tab === "activity" ? (
          <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
            <SectionHeader title="Activity log" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, paddingBottom: 10 }}
            >
              {FILTERS.map((f) => {
                const active = activityFilter === f.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setActivityFilter(f.id)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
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
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {(() => {
              const allowed = FILTERS.find((f) => f.id === activityFilter)!.kinds;
              const filtered =
                allowed.length === 0
                  ? household.activity
                  : household.activity.filter((a) => allowed.includes(a.kind));
              if (filtered.length === 0) {
                return (
                  <Card>
                    <EmptyState
                      icon="activity"
                      title="Nothing here"
                      body={
                        activityFilter === "all"
                          ? "Approvals, requests, and updates will appear here."
                          : "No matching activity. Try another filter."
                      }
                    />
                  </Card>
                );
              }
              return null;
            })()}
            {(() => {
              const allowed = FILTERS.find((f) => f.id === activityFilter)!.kinds;
              const filtered =
                allowed.length === 0
                  ? household.activity
                  : household.activity.filter((a) => allowed.includes(a.kind));
              if (filtered.length === 0) return null;
              return (
                <Card>
                  {filtered.slice(0, 30).map((a, i) => {
                    const actor = memberById[a.actorId];
                    return (
                      <View key={a.id}>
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
                            gap: 10,
                            paddingVertical: 10,
                          }}
                        >
                          {actor ? (
                            <Avatar
                              initials={actor.initials}
                              color={actor.avatarColor}
                              size={28}
                            />
                          ) : null}
                          <View style={{ flex: 1 }}>
                            <Text
                              style={{
                                fontFamily: "Inter_500Medium",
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
                                marginTop: 2,
                              }}
                            >
                              {actor?.name ?? "—"} •{" "}
                              {new Date(a.at).toLocaleString(undefined, {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              })}
                            </Text>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </Card>
              );
            })()}
          </View>
        ) : null}
      </ScrollView>

      {/* Edit member modal */}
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
                gap: 12,
                maxHeight: "92%",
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
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
              >
                <Text
                  style={{
                    fontFamily: "Inter_700Bold",
                    fontSize: 22,
                    color: c.foreground,
                  }}
                >
                  Edit {editing.name}
                </Text>
                <TextInput
                  value={editName}
                  onChangeText={setEditName}
                  style={styles.input}
                  placeholder="Name"
                  placeholderTextColor={c.mutedForeground}
                />
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Role
                </Text>
                {editing.role === "manager" ? (
                  <Text
                    style={{
                      fontFamily: "Inter_400Regular",
                      fontSize: 12,
                      color: c.mutedForeground,
                    }}
                  >
                    {editing.name} is the household Owner. Use “Transfer
                    ownership” in the Owner controls below to change this.
                  </Text>
                ) : (
                  <>
                    <View
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                    >
                      {ROLES.filter((r) => r !== "manager").map((r) => {
                        const active = editRole === r;
                        return (
                          <Pressable
                            key={r}
                            onPress={() => setEditRole(r)}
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
                              {ROLE_LABEL[r]}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    {isOwner && editing.role !== "child_requester" ? (
                      <Text
                        style={{
                          fontFamily: "Inter_400Regular",
                          fontSize: 12,
                          color: c.mutedForeground,
                        }}
                      >
                        To make {editing.name} the new Owner, use “Transfer
                        ownership” in the Owner controls below.
                      </Text>
                    ) : null}
                  </>
                )}
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Dietary tags (comma separated)
                </Text>
                <TextInput
                  value={dietary}
                  onChangeText={setDietary}
                  style={styles.input}
                  placeholder="low-carb, no-pork"
                  placeholderTextColor={c.mutedForeground}
                />
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Dislikes
                </Text>
                <TextInput
                  value={dislikes}
                  onChangeText={setDislikes}
                  style={styles.input}
                  placeholder="mushrooms, spicy"
                  placeholderTextColor={c.mutedForeground}
                />
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Loves
                </Text>
                <TextInput
                  value={likes}
                  onChangeText={setLikes}
                  style={styles.input}
                  placeholder="bacon, snacks"
                  placeholderTextColor={c.mutedForeground}
                />
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Fallback foods
                </Text>
                <TextInput
                  value={fallbacks}
                  onChangeText={setFallbacks}
                  style={styles.input}
                  placeholder="cereal, pb&j"
                  placeholderTextColor={c.mutedForeground}
                />
                <Text
                  style={{
                    fontFamily: "Inter_500Medium",
                    fontSize: 11,
                    color: c.mutedForeground,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Notes
                </Text>
                <TextInput
                  value={editNotes}
                  onChangeText={setEditNotes}
                  style={[styles.input, { minHeight: 70 }]}
                  multiline
                  placeholder="Anything else worth remembering"
                  placeholderTextColor={c.mutedForeground}
                />

                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginTop: 4,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text
                      style={{
                        fontFamily: "Inter_600SemiBold",
                        fontSize: 14,
                        color: c.foreground,
                      }}
                    >
                      Notifications
                    </Text>
                    <Text
                      style={{
                        fontFamily: "Inter_400Regular",
                        fontSize: 12,
                        color: c.mutedForeground,
                        marginTop: 2,
                      }}
                    >
                      Send approvals, low-stock alerts, and store-run pings.
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => setEditNotify((v) => !v)}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: editNotify }}
                    style={{
                      width: 48,
                      height: 28,
                      borderRadius: 14,
                      backgroundColor: editNotify ? c.primary : c.muted,
                      padding: 3,
                      alignItems: editNotify ? "flex-end" : "flex-start",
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

                {canManageMembers && editing.role !== "manager" ? (
                  <View style={{ gap: 8 }}>
                    <Text
                      style={{
                        fontFamily: "Inter_500Medium",
                        fontSize: 11,
                        color: c.mutedForeground,
                        textTransform: "uppercase",
                        letterSpacing: 0.6,
                      }}
                    >
                      Extra powers granted
                    </Text>
                    <Text
                      style={{
                        fontFamily: "Inter_400Regular",
                        fontSize: 12,
                        color: c.mutedForeground,
                      }}
                    >
                      Add specific permissions on top of the {ROLE_LABEL[editing.role]} defaults.
                    </Text>
                    <View
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                    >
                      {GRANTABLE.map((cap) => {
                        const granted = (editing.extraCapabilities ?? []).includes(cap);
                        const labels: Record<string, string> = {
                          approve_requests: "Approve requests",
                          edit_budget: "Edit budget",
                          edit_pantry: "Edit pantry",
                          edit_cart: "Edit cart",
                          edit_plan: "Edit plan",
                          manage_members: "Manage members",
                        };
                        return (
                          <Pressable
                            key={cap}
                            onPress={() => {
                              if (!editing) return;
                              if (granted) revokeCapability(editing.id, cap);
                              else grantCapability(editing.id, cap);
                              setEditing({
                                ...editing,
                                extraCapabilities: granted
                                  ? (editing.extraCapabilities ?? []).filter(
                                      (c) => c !== cap,
                                    )
                                  : [
                                      ...(editing.extraCapabilities ?? []),
                                      cap,
                                    ],
                              });
                            }}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              borderRadius: 999,
                              backgroundColor: granted
                                ? c.foreground
                                : c.muted,
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: "Inter_600SemiBold",
                                fontSize: 12,
                                color: granted ? c.background : c.foreground,
                              }}
                            >
                              {labels[cap] ?? cap}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                  <PillButton
                    label="Cancel"
                    variant="ghost"
                    onPress={() => setEditing(null)}
                    style={{ flex: 1, justifyContent: "center" }}
                  />
                  <PillButton
                    label="Save"
                    icon="check"
                    onPress={saveEdit}
                    style={{ flex: 1, justifyContent: "center" }}
                  />
                </View>
              </ScrollView>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>

      {/* New request modal */}
      <Modal
        visible={showRequest}
        animationType="slide"
        transparent
        onRequestClose={() => setShowRequest(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "flex-end",
          }}
          onPress={() => setShowRequest(false)}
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
              Submit a request
            </Text>
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 12.5,
                color: c.mutedForeground,
              }}
            >
              {canApprove
                ? "Even managers submit requests so the household has a record."
                : "A manager will review and approve."}
            </Text>
            <TextInput
              placeholder="What do you want?"
              placeholderTextColor={c.mutedForeground}
              value={requestTitle}
              onChangeText={setRequestTitle}
              style={styles.input}
            />
            <TextInput
              placeholder="Why? Any details?"
              placeholderTextColor={c.mutedForeground}
              value={requestDetail}
              onChangeText={setRequestDetail}
              multiline
              style={[styles.input, { minHeight: 60 }]}
            />
            <TextInput
              placeholder="Estimated price"
              placeholderTextColor={c.mutedForeground}
              value={requestPrice}
              onChangeText={setRequestPrice}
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
              }}
            >
              Suggested store
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {household.stores.map((s) => {
                const active = requestStore === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => setRequestStore(s.id)}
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
            <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
              <PillButton
                label="Cancel"
                variant="ghost"
                onPress={() => setShowRequest(false)}
                style={{ flex: 1, justifyContent: "center" }}
              />
              <PillButton
                label="Submit"
                icon="send"
                onPress={submitNewRequest}
                disabled={!requestTitle.trim()}
                style={{ flex: 1, justifyContent: "center" }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Transfer ownership confirmation modal */}
      <Modal
        visible={!!transferTarget}
        animationType="fade"
        transparent
        onRequestClose={() => setTransferTarget(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "center",
            paddingHorizontal: 24,
          }}
          onPress={() => setTransferTarget(null)}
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
              Transfer ownership?
            </Text>
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
              }}
            >
              {transferTarget
                ? `${transferTarget.name} will become the new household Owner with full control of members, budget, and settings. You'll stay on as a Co-admin and can be promoted back later.`
                : ""}
            </Text>
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                justifyContent: "flex-end",
                marginTop: 4,
              }}
            >
              <PillButton
                label="Cancel"
                variant="ghost"
                small
                onPress={() => setTransferTarget(null)}
              />
              <PillButton
                label="Transfer"
                small
                icon="key"
                variant="danger"
                onPress={() => {
                  if (transferTarget) {
                    transferOwnership(transferTarget.id);
                    if (Platform.OS !== "web")
                      Haptics.notificationAsync(
                        Haptics.NotificationFeedbackType.Success,
                      );
                  }
                  setTransferTarget(null);
                }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Owner exit (sign out / leave) coaching modal */}
      <Modal
        visible={ownerExitPrompt !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setOwnerExitPrompt(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "center",
            paddingHorizontal: 24,
          }}
          onPress={() => setOwnerExitPrompt(null)}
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
              {ownerExitPrompt === "leave"
                ? "You're the only Owner — you can't leave yet"
                : "You're the only Owner"}
            </Text>
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
                lineHeight: 19,
              }}
            >
              {ownershipCandidates.length === 0
                ? adultMembers.length === 0
                  ? ownerExitPrompt === "leave"
                    ? "Invite another adult first, then hand ownership to them. Otherwise your household would be left with no Owner."
                    : "If you sign out without inviting another adult, your household could lose admin access. Invite someone first, then transfer ownership before signing out."
                  : "Nobody has accepted their invite yet. Wait for another adult to join, then transfer ownership before " +
                    (ownerExitPrompt === "leave" ? "leaving." : "signing out.")
                : "Transfer ownership to another adult first so your household keeps an active Owner."}
            </Text>
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                justifyContent: "flex-end",
                marginTop: 4,
                flexWrap: "wrap",
              }}
            >
              <PillButton
                label="Cancel"
                variant="ghost"
                small
                onPress={() => setOwnerExitPrompt(null)}
              />
              {ownershipCandidates.length > 0 ? (
                <PillButton
                  label="Transfer first"
                  small
                  icon="key"
                  onPress={() => {
                    setOwnerExitPrompt(null);
                    setTransferTarget(ownershipCandidates[0]!);
                  }}
                />
              ) : null}
              {ownerExitPrompt === "sign_out" ? (
                <PillButton
                  label="Sign out anyway"
                  variant="danger"
                  small
                  icon="log-out"
                  onPress={() => {
                    setOwnerExitPrompt(null);
                    void signOut();
                  }}
                />
              ) : null}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Revise approval modal */}
      <Modal
        visible={!!revising}
        animationType="fade"
        transparent
        onRequestClose={() => setRevising(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(28,38,32,0.4)",
            justifyContent: "center",
            paddingHorizontal: 24,
          }}
          onPress={() => setRevising(null)}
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
              Send back with a note
            </Text>
            <Text
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 13,
                color: c.mutedForeground,
              }}
            >
              Tell the requester what to change. The request will be denied so
              they can resubmit a revised version.
            </Text>
            <TextInput
              value={reviseNote}
              onChangeText={setReviseNote}
              placeholder="e.g. pick a smaller size, or try Aldi instead"
              placeholderTextColor={c.mutedForeground}
              multiline
              style={{
                fontFamily: "Inter_400Regular",
                fontSize: 14,
                color: c.foreground,
                backgroundColor: c.muted,
                borderRadius: 12,
                padding: 12,
                minHeight: 90,
                textAlignVertical: "top",
              }}
            />
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                justifyContent: "flex-end",
              }}
            >
              <PillButton
                label="Cancel"
                variant="ghost"
                small
                onPress={() => setRevising(null)}
              />
              <PillButton
                label="Send back"
                small
                icon="corner-up-left"
                disabled={!reviseNote.trim()}
                onPress={() => {
                  if (revising && reviseNote.trim()) {
                    decideApproval(revising, "denied", reviseNote.trim());
                    setRevising(null);
                    setReviseNote("");
                  }
                }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
