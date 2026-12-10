import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ChevronRight, Clock3, ExternalLink, MessageCircle, Plus, ShieldCheck, Swords, Trophy, Wallet } from "lucide-react-native";
import { useEffect, useState } from "react";
import { router } from "expo-router";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { trackAnalyticsEvent } from "../../../api/analytics";
import { listChannels, listDmRequests } from "../../../api/chat";
import { plainApiError } from "../../../api/errors";
import { listNotifications, listRoomInvites } from "../../../api/notifications";
import { playerHomeSummary, type PlayerHomeReadiness, type PlayerHomeRoomPreview } from "../../../api/player";
import { profileOverview } from "../../../api/profile";
import { joinRoom } from "../../../api/rooms";
import { AppScreen } from "../../../components/screen/AppScreen";
import { AppButton } from "../../../components/ui/AppButton";
import { Badge } from "../../../components/ui/Badge";
import { FeedbackState } from "../../../components/ui/FeedbackState";
import { FormNotice } from "../../../components/ui/FormNotice";
import { SurfaceCard } from "../../../components/ui/SurfaceCard";
import { env } from "../../../config/env";
import { colors, radius, shadow, spacing } from "../../../constants/theme";
import { useActionFeedback } from "../../../providers/ActionFeedbackProvider";
import { useAuthStore } from "../../../store/auth-store";

type Tone = "cyan" | "green" | "amber" | "red";
type Notice = { tone: "error" | "success" | "info"; message: string } | null;
const roomSteps = [
  ["Open", "Find an opponent or share the room code."],
  ["Confirm", "Both players confirm entry before play starts."],
  ["Play", "Run the match under the room rules."],
  ["Resolve", "Submit the result and screenshots so the winner is paid correctly."]
] as const;
const communityArtwork = require("../../../../assets/marketing/skillsroom-premium/community-premium.png");

function money(minor?: number, currency = "NGN") {
  return `${currency} ${Math.round((minor ?? 0) / 100).toLocaleString()}`;
}

function compactMoney(minor?: number, currency = "NGN") {
  const amount = Math.round((minor ?? 0) / 100);
  const absolute = Math.abs(amount);
  if (absolute >= 1_000_000) return `${currency} ${(amount / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 }).replace(/\.0$/, "")}M`;
  if (absolute >= 10_000) return `${currency} ${(amount / 1_000).toLocaleString(undefined, { maximumFractionDigits: 1 }).replace(/\.0$/, "")}K`;
  return money(minor, currency);
}

function firstName(value?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return "player";
  return trimmed.split(/\s+/)[0];
}

function userGreetingName(user: ReturnType<typeof useAuthStore.getState>["user"], profileName?: string | null) {
  return profileName ?? user?.display_name ?? user?.username ?? user?.email?.split("@")[0] ?? null;
}

function roomLabel(room: PlayerHomeRoomPreview) {
  return room.game_name ?? room.game_slug ?? "Match room";
}

function roomDetail(room: PlayerHomeRoomPreview) {
  const rules = room.ruleset_title ?? room.ruleset_slug ?? "Standard rules";
  return `${money(room.entry_amount_minor, room.currency)} entry - ${rules} - ${room.participant_count ?? 0}/${room.max_participants ?? 2} players`;
}

function createdDateLabel(value?: string | null) {
  if (!value) return "Created time unavailable";
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "Created time unavailable";
  return `Created ${new Date(time).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}`;
}

function newestRoomsFirst(rooms: PlayerHomeRoomPreview[]) {
  return [...rooms].sort((left, right) => {
    const leftTime = Date.parse(String(left.created_at ?? ""));
    const rightTime = Date.parse(String(right.created_at ?? ""));
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
  });
}

function readinessFallback(kind: "profile" | "wallet", missingProfileItems: number): PlayerHomeReadiness {
  if (kind === "profile") {
    return missingProfileItems === 0
      ? { status: "ready", label: "Profile ready", detail: "Ready for rooms, prizes, and tournaments.", missing: [] }
      : { status: "needs_profile", label: "Finish profile", detail: `${missingProfileItems} setup item${missingProfileItems === 1 ? "" : "s"} left.`, missing: [] };
  }
  return { status: "needs_profile", label: "Check wallet", detail: "Open Wallet to confirm balance before paid play.", missing: [] };
}

export function HomeScreen() {
  const queryClient = useQueryClient();
  const { pushFeedback } = useActionFeedback();
  const user = useAuthStore((state) => state.user);
  const updateUserIdentity = useAuthStore((state) => state.updateUserIdentity);
  const [joinCode, setJoinCode] = useState("");
  const [joinNotice, setJoinNotice] = useState<Notice>(null);
  const summaryQuery = useQuery({ queryKey: ["home", "summary"], queryFn: playerHomeSummary });
  const profileQuery = useQuery({ queryKey: ["home", "profile"], queryFn: profileOverview });
  const channelsQuery = useQuery({ queryKey: ["home", "channels"], queryFn: listChannels });
  const dmRequestsQuery = useQuery({ queryKey: ["home", "dm-requests"], queryFn: listDmRequests });
  const notificationsQuery = useQuery({ queryKey: ["notifications", "unread"], queryFn: () => listNotifications("unread") });
  const roomInvitesQuery = useQuery({ queryKey: ["notifications", "room-invites"], queryFn: () => listRoomInvites("pending") });

  useEffect(() => {
    trackAnalyticsEvent({
      eventName: "screen.viewed",
      screen: "home",
      metadata: { tab: "home" }
    });
  }, []);

  const summary = summaryQuery.data;
  const openRooms = newestRoomsFirst(summary?.open_room_previews ?? []);
  const recommendedRooms = newestRoomsFirst(summary?.recommended_room_previews ?? []);
  const activeRooms = newestRoomsFirst(summary?.active_room_previews ?? []);
  const reviewRooms = summary?.active_review_previews ?? [];
  const reviewQueueCount = reviewRooms.filter((room) => room.status === "under_review").length;
  const disputedQueueCount = reviewRooms.filter((room) => room.status === "disputed").length;
  const reviewPanelDetail =
    reviewQueueCount > 0 && disputedQueueCount > 0
      ? "Review and disputed rooms are split inside Room activity."
      : disputedQueueCount > 0
        ? "Open the Disputed queue to check proof and dispute status."
        : "Open the Review queue to check proof and next steps.";
  const unreadChannels = (channelsQuery.data ?? []).reduce((sum, channel) => sum + (channel.unread_count ?? 0), 0);
  const dmRequests = (dmRequestsQuery.data ?? []).filter((request) => request.status === "pending").length;
  const unreadNotifications = Math.max(summary?.unread_notification_count ?? 0, notificationsQuery.data?.length ?? 0);
  const pendingRoomInvites = roomInvitesQuery.data?.length ?? 0;
  const inboxAttentionCount = Math.max(unreadNotifications, pendingRoomInvites) + dmRequests;
  const profile = profileQuery.data;
  const profileName = userGreetingName(user, profile?.profile?.display_name ?? profile?.profile?.username ?? profile?.user?.display_name ?? profile?.user?.username);
  const missingProfileItems = profile?.completion?.missing?.length ?? 0;
  const profileReadiness = summary?.profile_readiness ?? readinessFallback("profile", missingProfileItems);
  const profileReady = Boolean(profile?.completion?.complete || profileReadiness.status === "ready");
  const walletReadiness = summary?.wallet_readiness ?? readinessFallback("wallet", missingProfileItems);
  const balance = summary?.wallet_mini_balance;
  const walletValue = walletReadiness.status === "ready" ? compactMoney((balance?.available_balance_minor ?? 0) + (balance?.winnings_balance_minor ?? 0), balance?.currency ?? "NGN") : walletReadiness.label;
  const openTournaments = summary?.open_tournament_previews ?? [];
  const missions = summary?.missions ?? [];
  const nextMission = missions.find((mission) => !mission.completed) ?? missions[0];
  const dailyLeader = summary?.daily_ladders?.[0];
  const playCounts = summary?.play_now_counts;
  const notifyJoin = (notice: NonNullable<Notice>) => {
    setJoinNotice(notice);
    pushFeedback({
      tone: notice.tone,
      title: notice.tone === "error" ? "Room could not be joined" : "Room joined",
      message: notice.message
    });
  };
  const joinMutation = useMutation({
    mutationFn: () => {
      const roomCode = joinCode.trim().replace(/\s+/g, "");
      if (!profileReady) throw new Error("Finish your Profile setup before joining rooms with entry fees.");
      if (roomCode.length < 4) throw new Error("Enter the room code your opponent shared.");
      return joinRoom(roomCode);
    },
    onSuccess: async (result) => {
      trackAnalyticsEvent({
        eventName: "room.join_code_succeeded",
        screen: "home",
        matchRoomId: result.room?.id,
        metadata: { source: "home_join_code" }
      });
      setJoinCode("");
      notifyJoin({ tone: "success", message: `Joined ${result.room?.room_code ?? "the room"}. Complete your entry when the room asks for it.` });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["home"] }),
        queryClient.invalidateQueries({ queryKey: ["rooms"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      if (result.room?.id) undefined;
    },
    onError: (error) => notifyJoin({ tone: "error", message: plainApiError(error, "Could not join room.") })
  });

  useEffect(() => {
    const identity = profile?.profile ?? profile?.user;
    if (!identity?.username && !identity?.display_name) return;
    updateUserIdentity({
      username: identity.username,
      display_name: identity.display_name
    });
  }, [profile?.profile, profile?.user, updateUserIdentity]);

  return (
    <AppScreen>
      <SurfaceCard dark style={styles.hero}>
        <View style={styles.heroTop}>
          <Badge tone="cyan">Skillsroom</Badge>
          <Badge tone="amber">Shortage rescue</Badge>
          <View style={styles.inboxButton}>
            <Bell color={colors.white} size={19} strokeWidth={2.5} />
            {inboxAttentionCount > 0 ? <Text style={styles.inboxCount}>{inboxAttentionCount}</Text> : null}
          </View>
        </View>
        <Text style={styles.heroTitle}>What can you play now, {firstName(profileName)}?</Text>
        <Text style={styles.heroCopy}>See what needs a player now, what is already active, and where your next match can start.</Text>
        <View style={styles.heroActions}>


          <Pressable accessibilityRole="button" accessibilityLabel="Open Surge Ready Now" onPress={() => router.push("/(app)/surge")} style={styles.heroAction}><Badge tone="green">Ready now</Badge></Pressable>
        </View>
        <View style={styles.joinCodePanel}>
          <Text style={styles.joinCodeLabel}>Join room code</Text>
          <TextInput
            value={joinCode}
            onChangeText={setJoinCode}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="SR8K21"
            placeholderTextColor={colors.faint}
            style={styles.joinCodeInput}
          />
          <View style={styles.joinCodeActions}>
            <AppButton
              loading={joinMutation.isPending}
              disabled={!joinCode.trim()}
              loadingLabel="Joining"
              style={styles.joinCodeButton}
              onPress={() => joinMutation.mutate()}
            >
              Join
            </AppButton>

          </View>
          {joinNotice ? <FormNotice tone={joinNotice.tone} message={joinNotice.message} /> : null}
        </View>
      </SurfaceCard>

      <View style={styles.statsGrid}>
        <MetricCard label="Rooms" value={playCounts?.open_rooms ?? openRooms.length} detail="Open now" tone="cyan" icon={<Swords color={colors.cyan} size={20} />} />
        <MetricCard label="Matches" value={playCounts?.recommended_matches ?? recommendedRooms.length} detail="Recommended" tone="green" icon={<ShieldCheck color={colors.greenDark} size={20} />} />
        <MetricCard label="Tourneys" value={playCounts?.open_tournaments ?? openTournaments.length} detail="Open entries" tone="amber" icon={<Trophy color={colors.amber} size={20} />} />
        <MetricCard label="Reviews" value={playCounts?.active_reviews ?? reviewRooms.length} detail="Needs action" tone="red" icon={<MessageCircle color={colors.red} size={20} />} />
      </View>

      {summaryQuery.isError || profileQuery.isError ? (
        <FeedbackState tone="error" title="Some dashboard data could not load" body="The app is still usable. Open a section directly or retry when the connection settles." actionLabel="Retry" onAction={() => {
          void summaryQuery.refetch();
          void profileQuery.refetch();
        }} />
      ) : null}

      <View style={styles.quickGrid}>
        <ActionTile title="Wallet" value={walletValue} detail={walletReadiness.detail} icon={<Wallet color={colors.greenDark} size={20} />} />
        <ActionTile title="Profile" value={profileReadiness.label} detail={profileReadiness.detail} icon={<ShieldCheck color={colors.cyan} size={20} />} />
      </View>

      <SurfaceCard>
        <SectionHeader eyebrow="Play now" title="Best things to join" />
        {summaryQuery.isLoading ? <Text style={styles.copy}>Checking what is open now...</Text> : null}
        {!summaryQuery.isLoading && recommendedRooms.length === 0 && openRooms.length === 0 && openTournaments.length === 0 ? (
          <EmptyPanel title="Nothing open yet" body="Create a challenge and share it, or open a private room with a room code." />
        ) : null}
        {recommendedRooms.map((room) => (
          <PlayNowRow
            detail={roomDetail(room)}
            icon={<ShieldCheck color={colors.greenDark} size={20} />}
            key={room.id}
            title={room.title ?? `${roomLabel(room)} match`}
            timestamp={createdDateLabel(room.created_at)}
          />
        ))}
        {openRooms.slice(0, 2).map((room) => (
          <PlayNowRow
            detail={roomDetail(room)}
            icon={<Swords color={colors.cyan} size={20} />}
            key={room.id}
            title={room.title ?? "Open room"}
            timestamp={createdDateLabel(room.created_at)}
          />
        ))}
        {openTournaments.map((tournament) => (
          <PlayNowRow
            detail={`${tournament.game_name ?? tournament.game_slug ?? "Tournament"} - ${tournament.registered_entry_count ?? 0}/${tournament.max_entries} entries`}
            icon={<Trophy color={colors.amber} size={20} />}
            key={tournament.id}
            title={tournament.title}
          />
        ))}
        {reviewRooms.length ? (
          <View
            style={styles.disputePanel}
          >
            <Clock3 color={colors.red} size={20} />
            <View style={styles.roomMain}>
              <Text style={styles.roomTitle}>{reviewRooms.length} room{reviewRooms.length === 1 ? "" : "s"} need review</Text>
              <Text style={styles.roomMeta}>{reviewPanelDetail}</Text>
            </View>

          </View>
        ) : null}
      </SurfaceCard>

      <SurfaceCard>
        <SectionHeader eyebrow="Progress" title="Ladders and missions" />
        {summaryQuery.isLoading ? <Text style={styles.copy}>Loading progress...</Text> : null}
        {dailyLeader ? (
          <PlayNowRow
            detail={`${dailyLeader.game_name} - ${dailyLeader.wins} wins - ${dailyLeader.score} points`}
            icon={<Trophy color={colors.amber} size={20} />}
            title={`#${dailyLeader.rank} ${dailyLeader.display_name ?? dailyLeader.username ?? "Skillsroom player"}`}
          />
        ) : null}
        {nextMission ? (
          <MissionPreview mission={nextMission} />
        ) : !summaryQuery.isLoading ? (
          <EmptyPanel title="No missions yet" body="Finish your setup and play activity will start turning into missions." />
        ) : null}
      </SurfaceCard>

      <SurfaceCard>
        <SectionHeader eyebrow="Lobby" title="Rooms needing action" />
        {summaryQuery.isLoading ? <Text style={styles.copy}>Loading room activity...</Text> : null}
        {!summaryQuery.isLoading && activeRooms.length === 0 ? (
          <EmptyPanel title="No active rooms yet" body="Create a room for your game or join with a code from your community." />
        ) : null}
        {activeRooms.map((room) => (
          <View key={room.id} style={styles.roomRow}>
            <View style={styles.roomMain}>
              <Text style={styles.roomTitle}>{room.title ?? "Private match room"}</Text>
              <Text style={styles.roomMeta}>{room.room_code ?? "No code"} - {roomDetail(room)}</Text>
              <Text style={styles.roomTimestamp}>{createdDateLabel(room.created_at)}</Text>
            </View>

          </View>
        ))}
      </SurfaceCard>

      <SurfaceCard>
        <SectionHeader eyebrow="Events" title="Tournament board" />
        {summaryQuery.isLoading ? <Text style={styles.copy}>Loading tournaments...</Text> : null}
        {!summaryQuery.isLoading && openTournaments.length === 0 ? <Text style={styles.copy}>No published tournaments are available yet.</Text> : null}
        {openTournaments.slice(0, 2).map((tournament) => (
          <View key={tournament.id} style={styles.eventRow}>
            <View style={styles.eventText}>
              <Text style={styles.roomTitle}>{tournament.title}</Text>
              <Text style={styles.roomMeta}>{tournament.game_name ?? tournament.game_slug ?? "Tournament"} - {tournament.registered_entry_count ?? 0}/{tournament.max_entries} entries</Text>
            </View>
            <Badge tone={tournament.status === "in_progress" ? "amber" : "cyan"}>{String(tournament.status).replaceAll("_", " ")}</Badge>
          </View>
        ))}
      </SurfaceCard>

      <SurfaceCard>
        <SectionHeader eyebrow="Community" title="Chat and DMs" />
        <View style={styles.communityRow}>
          <MessageCircle color={colors.cyan} size={24} />
          <View style={styles.roomMain}>
            <Text style={styles.roomTitle}>{unreadChannels > 0 ? `${unreadChannels} unread message${unreadChannels === 1 ? "" : "s"}` : "No unread messages"}</Text>
            <Text style={styles.roomMeta}>Global chat, game channels, room chats, and DMs stay in one place.</Text>
          </View>
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <Text style={styles.eyebrow}>Room flow</Text>
        <Text style={styles.sectionTitle}>How every room moves</Text>
        <View style={styles.steps}>
          {roomSteps.map(([label, detail], index) => (
            <View key={label} style={styles.stepRow}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumberText}>{index + 1}</Text>
              </View>
              <View style={styles.roomMain}>
                <Text style={styles.stepTitle}>{label}</Text>
                <Text style={styles.copy}>{detail}</Text>
              </View>
            </View>
          ))}
        </View>
      </SurfaceCard>

      <SurfaceCard style={styles.communityHub}>
        <Text style={styles.eyebrow}>Community hub</Text>
        <Text style={styles.sectionTitle}>See what is happening around Skillsroom</Text>
        <Text style={styles.copy}>Find platform news, tournament updates, clans, player highlights, and winner posts without digging through menus.</Text>
        <Image source={communityArtwork} style={styles.communityImage} resizeMode="cover" />
        <View style={styles.linkGrid}>
          <LinkButton title="Open Community hub" />
          <LinkButton title="View highlights" variant="secondary" />
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <Text style={styles.eyebrow}>Trust</Text>
        <Text style={styles.sectionTitle}>Before you play</Text>
        <TrustNote text="Room entries are checked before play. Results need clear screenshots before prizes are released." />
        <TrustNote text="Keep your game handle and screenshots clear so reviews can move quickly." />
      </SurfaceCard>

      <View style={styles.footer}>
        <View style={styles.footerBrand}>
          <Text style={styles.footerMark}>SR</Text>
          <Text style={styles.footerTitle}>Skillsroom</Text>
        </View>
        <Text style={styles.footerCopy}>Private competitive rooms with clear rules, entry checks, result records, and support when something goes wrong.</Text>
        <View style={styles.footerLinks}>
          {([
            ["Guide", () => undefined],
            ["Rules", () => undefined],
            ["Trust", () => undefined],
            ["Support", () => undefined],
            ["Prizes", () => undefined],
            ["Disputes", () => undefined]
          ] satisfies Array<[string, () => void]>).map(([label, onPress]) => (
            <Pressable key={label} style={styles.footerLink} onPress={onPress}>
              <Text style={styles.footerLinkText}>{label}</Text>
              <ExternalLink color={colors.faint} size={12} />
            </Pressable>
          ))}
        </View>
      </View>
    </AppScreen>
  );
}

function SectionHeader({ eyebrow, title, action, onPress }: { eyebrow: string; title: string; action?: string; onPress?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.roomMain}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <Pressable style={styles.sectionAction} onPress={onPress}>
        <Text style={styles.sectionActionText}>{action}</Text>
      </Pressable>
    </View>
  );
}

function PlayNowRow({
  action,
  detail,
  icon,
  onPress,
  timestamp,
  title
}: {
  action?: string;
  detail: string;
  icon: React.ReactNode;
  onPress?: () => void;
  timestamp?: string;
  title: string;
}) {
  return (
    <Pressable style={styles.playRow} onPress={onPress}>
      <View style={styles.playIcon}>{icon}</View>
      <View style={styles.roomMain}>
        <Text style={styles.roomTitle}>{title}</Text>
        <Text style={styles.roomMeta}>{detail}</Text>
        {timestamp ? <Text style={styles.roomTimestamp}>{timestamp}</Text> : null}
      </View>
      <Text style={styles.playAction}>{action}</Text>
    </Pressable>
  );
}

function MissionPreview({ mission, onPress }: { mission: { title: string; detail: string; progress: number; target: number; completed: boolean }; onPress?: () => void }) {
  const percent = mission.target > 0 ? Math.max(0, Math.min(100, Math.round((mission.progress / mission.target) * 100))) : 0;
  return (
    <Pressable style={styles.missionPreview} onPress={onPress}>
      <View style={styles.missionTop}>
        <Badge tone={mission.completed ? "green" : "cyan"}>{mission.completed ? "Done" : "Next mission"}</Badge>
        <Text style={styles.missionCount}>{mission.progress}/{mission.target}</Text>
      </View>
      <Text style={styles.roomTitle}>{mission.title}</Text>
      <Text style={styles.roomMeta}>{mission.detail}</Text>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${percent}%` }]} />
      </View>
    </Pressable>
  );
}

function MetricCard({ label, value, detail, tone, icon, onPress }: { label: string; value: number; detail: string; tone: Tone; icon: React.ReactNode; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.metric, onPress && styles.metricPressable, pressed && styles.pressed]}>
      <View style={[styles.metricIcon, styles[`${tone}Soft`]]}>{icon}</View>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
    </Pressable>
  );
}

function ActionTile({ title, value, detail, icon, onPress }: { title: string; value: string; detail: string; icon: React.ReactNode; onPress?: () => void }) {
  return (
    <Pressable style={styles.actionTile} onPress={onPress}>
      <View style={styles.tileIcon}>{icon}</View>
      <Text style={styles.tileTitle}>{title}</Text>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileDetail}>{detail}</Text>
    </Pressable>
  );
}

function EmptyPanel({ title, body, action, onPress }: { title: string; body: string; action?: string; onPress?: () => void }) {
  return (
    <View style={styles.emptyPanel}>
      <Text style={styles.roomTitle}>{title}</Text>
      <Text style={styles.copy}>{body}</Text>
      <Pressable style={styles.emptyAction} onPress={onPress}>
        <Plus color={colors.navy} size={18} strokeWidth={2.5} />
        <Text style={styles.emptyActionText}>{action}</Text>
      </Pressable>
    </View>
  );
}

function LinkButton({ title, variant, onPress }: { title: string; variant?: "secondary"; onPress?: () => void }) {
  return (
    <Pressable style={[styles.linkButton, variant === "secondary" && styles.linkButtonSecondary]} onPress={onPress}>
      <Text style={[styles.linkButtonText, variant === "secondary" && styles.linkButtonTextSecondary]}>{title}</Text>
    </Pressable>
  );
}

function TrustNote({ text }: { text: string }) {
  return (
    <View style={styles.trustNote}>
      <ShieldCheck color={colors.greenDark} size={19} style={styles.trustIcon} />
      <Text style={[styles.copy, styles.trustCopy]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: spacing.lg },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inboxButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "#1d3147",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.navySoft
  },
  inboxCount: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    overflow: "hidden",
    backgroundColor: colors.red,
    color: colors.white,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "900"
  },
  heroTitle: { color: colors.white, fontSize: 34, lineHeight: 39, fontWeight: "900" },
  heroCopy: { color: "#c8d4df", fontSize: 16, lineHeight: 24 },
  heroActions: { flexDirection: "row", gap: spacing.md },
  heroAction: { flex: 1 },
  joinCodePanel: {
    borderWidth: 1,
    borderColor: "#1d3147",
    borderRadius: radius.md,
    backgroundColor: colors.navySoft,
    padding: spacing.md,
    gap: spacing.sm
  },
  joinCodeLabel: {
    color: "#b8f8ff",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 2,
    textTransform: "uppercase"
  },
  joinCodeInput: {
    minHeight: 52,
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: "#dbe5ee",
    paddingHorizontal: spacing.md,
    color: colors.ink,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: 2
  },
  joinCodeActions: { flexDirection: "row", gap: spacing.sm },
  joinCodeButton: { flex: 1, minHeight: 48, borderRadius: radius.sm },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  metric: {
    flexBasis: "47%",
    flexGrow: 1,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.sm,
    ...shadow.card
  },
  metricPressable: { minHeight: 132 },
  pressed: { opacity: 0.82 },
  metricIcon: { width: 38, height: 38, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  cyanSoft: { backgroundColor: colors.cyanSoft },
  greenSoft: { backgroundColor: colors.greenSoft },
  amberSoft: { backgroundColor: colors.amberSoft },
  redSoft: { backgroundColor: colors.redSoft },
  metricLabel: { color: colors.faint, textTransform: "uppercase", letterSpacing: 2, fontWeight: "900", fontSize: 10 },
  metricValue: { color: colors.ink, fontSize: 32, fontWeight: "900" },
  metricDetail: { color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  quickGrid: { flexDirection: "row", gap: spacing.md },
  actionTile: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    padding: spacing.md,
    gap: spacing.sm,
    ...shadow.card
  },
  tileIcon: { width: 38, height: 38, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" },
  tileTitle: { color: colors.faint, textTransform: "uppercase", letterSpacing: 1.6, fontWeight: "900", fontSize: 10 },
  tileValue: { color: colors.ink, fontSize: 21, fontWeight: "900" },
  tileDetail: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  sectionAction: { minHeight: 36, borderRadius: radius.pill, backgroundColor: colors.cyanSoft, paddingHorizontal: spacing.md, alignItems: "center", justifyContent: "center" },
  sectionActionText: { color: colors.ink, fontSize: 12, fontWeight: "900" },
  eyebrow: { color: colors.cyan, textTransform: "uppercase", letterSpacing: 2, fontWeight: "900", fontSize: 11 },
  sectionTitle: { color: colors.ink, fontSize: 24, lineHeight: 29, fontWeight: "900" },
  copy: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  roomRow: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
    backgroundColor: colors.surfaceAlt
  },
  roomMain: { flex: 1, minWidth: 0 },
  roomTitle: { color: colors.ink, fontSize: 16, lineHeight: 21, fontWeight: "900" },
  roomMeta: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  roomTimestamp: { color: colors.faint, fontSize: 12, lineHeight: 18, fontWeight: "800", marginTop: 2 },
  eventRow: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: spacing.md, gap: spacing.md, backgroundColor: colors.surfaceAlt },
  eventText: { gap: spacing.xs },
  communityRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surfaceAlt },
  playRow: { flexDirection: "row", gap: spacing.md, alignItems: "center", borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surfaceAlt },
  playIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  playAction: { color: colors.ink, fontSize: 12, fontWeight: "900", textTransform: "uppercase" },
  disputePanel: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", borderWidth: 1, borderColor: "#ffc6d0", borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.redSoft },
  missionPreview: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, padding: spacing.md, gap: spacing.sm },
  missionTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  missionCount: { color: colors.faint, fontSize: 12, fontWeight: "900" },
  progressTrack: { height: 10, borderRadius: radius.pill, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: radius.pill, backgroundColor: colors.green },
  emptyPanel: { borderWidth: 1, borderColor: colors.line, borderStyle: "dashed", borderRadius: radius.md, backgroundColor: colors.surfaceAlt, padding: spacing.lg, gap: spacing.sm },
  emptyAction: { alignSelf: "flex-start", minHeight: 38, borderRadius: radius.pill, backgroundColor: colors.green, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.md },
  emptyActionText: { color: colors.navy, fontWeight: "900" },
  steps: { gap: spacing.lg },
  stepRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  stepNumber: { width: 42, height: 42, borderRadius: radius.md, backgroundColor: colors.cyanSoft, alignItems: "center", justifyContent: "center" },
  stepNumberText: { color: colors.cyan, fontWeight: "900", fontSize: 16 },
  stepTitle: { color: colors.ink, fontSize: 17, fontWeight: "900", marginBottom: 4 },
  communityHub: { overflow: "hidden" },
  communityImage: { width: "100%", height: 178, borderRadius: radius.md, backgroundColor: colors.navy },
  linkGrid: { gap: spacing.sm },
  linkButton: { minHeight: 46, borderRadius: radius.sm, backgroundColor: colors.green, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  linkButtonSecondary: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  linkButtonText: { color: colors.navy, fontWeight: "900" },
  linkButtonTextSecondary: { color: colors.ink },
  trustNote: { flexDirection: "row", gap: spacing.md, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surfaceAlt, alignItems: "flex-start" },
  trustIcon: { marginTop: 2 },
  trustCopy: { flex: 1, minWidth: 0 },
  footer: { backgroundColor: colors.navy, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, marginBottom: spacing.md },
  footerBrand: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  footerMark: { width: 34, height: 34, borderRadius: radius.sm, overflow: "hidden", textAlign: "center", textAlignVertical: "center", backgroundColor: colors.navySoft, color: colors.green, fontWeight: "900" },
  footerTitle: { color: colors.white, fontWeight: "900", fontSize: 16 },
  footerCopy: { color: "#c8d4df", fontSize: 13, lineHeight: 19 },
  footerLinks: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footerLink: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: "#1d3147", borderRadius: radius.pill, paddingHorizontal: spacing.sm, minHeight: 34 },
  footerLinkText: { color: "#dbe7f0", fontSize: 12, fontWeight: "900" }
});
