import { router } from "expo-router";
import { ChevronRight, MessageCircle, ShieldCheck, Swords, Trophy, Users, WalletCards } from "lucide-react-native";
import type { ReactNode } from "react";
import { ImageBackground, Pressable, StyleSheet, Text, View } from "react-native";
import { AppWordmark } from "../../../components/layout/AppWordmark";
import { AppScreen } from "../../../components/screen/AppScreen";
import { AppButton } from "../../../components/ui/AppButton";
import { Badge } from "../../../components/ui/Badge";
import { colors, radius, shadow, spacing } from "../../../constants/theme";

const heroArtwork = require("../../../../assets/marketing/skillsroom-premium/community-premium.png");
const tournamentArtwork = require("../../../../assets/marketing/skillsroom-premium/tournaments-premium.png");

const trustCards = [
  {
    eyebrow: "One player short?",
    copy: "A missing player should not end the match. Surge finds someone compatible who is ready now."
  },
  {
    eyebrow: "Reach the right phone",
    copy: "An urgent offer opens the exact rescue. Availability and offers expire on the server."
  },
  {
    eyebrow: "Proof before a reward",
    copy: "Result images, agreement or review, a locked CoinGecko rate and exact SOL all stay connected."
  }
];

const flowSteps = [
  ["Be ready", "Choose your game, platform and region. Availability ends automatically."],
  ["Rescue a match", "Surge tries free discovery first, then the smallest supported incentive."],
  ["Play and prove", "Play in your game, then upload the result image. Score and link are optional."],
  ["See the outcome", "Follow qualification, the locked CoinGecko conversion and exact Solana amount."]
] as const;

export function PublicWelcomeScreen() {
  return (
    <AppScreen>
      <AppWordmark />

      <ImageBackground source={heroArtwork} imageStyle={styles.heroImage} style={styles.hero}>
        <View style={styles.heroOverlay}>
          <Badge tone="cyan">Competitive liquidity network</Badge>
          <Text style={styles.heroTitle}>A player is missing. Be the match.</Text>
          <Text style={styles.heroCopy}>
            Surge reaches compatible players when a match needs them. Go Ready Now, rescue a seat, and keep the result and reward tied to one clear record.
          </Text>
          <View style={styles.heroActions}>
            <AppButton onPress={() => router.push("/(auth)/register")}>Create account</AppButton>
            <AppButton variant="secondary" onPress={() => router.push("/(auth)/login")}>Sign in</AppButton>

          </View>
        </View>
      </ImageBackground>

      <View style={styles.trustStack}>
        {trustCards.map((card) => (
          <View key={card.eyebrow} style={styles.trustCard}>
            <Text style={styles.eyebrow}>{card.eyebrow}</Text>
            <Text style={styles.trustCopy}>{card.copy}</Text>
          </View>
        ))}
      </View>

      <ImageBackground source={tournamentArtwork} imageStyle={styles.artImage} style={styles.artPanel}>
        <View style={styles.artOverlay}>
          <FeatureBand icon={<Users size={21} color={colors.cyan} />} title="Find your next match" copy="Radar shows current shortages, games, regions and incentives. Push takes you straight to a compatible offer." />
          <FeatureBand icon={<ShieldCheck size={21} color={colors.cyan} />} title="Economics with a reason" copy="CoinGecko data controls reward conversion and SOL coverage. Old quotes stay locked when the market moves." />
        </View>
      </ImageBackground>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.eyebrow}>How it works</Text>
          <Text style={styles.sectionTitle}>One match record from start to finish.</Text>
        </View>
        <View style={styles.flowList}>
          {flowSteps.map(([title, copy], index) => (
            <View key={title} style={styles.flowRow}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumberText}>{index + 1}</Text>
              </View>
              <View style={styles.flowText}>
                <Text style={styles.flowTitle}>{title}</Text>
                <Text style={styles.flowCopy}>{copy}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.capabilityGrid}>
        <Capability icon={<Swords size={22} color={colors.cyan} />} title="Ready Now" copy="Find matches that fit when you can actually play." />
        <Capability icon={<Trophy size={22} color={colors.amber} />} title="Event rescue" copy="Fill a missing seat while preserving the event record." />
        <Capability icon={<MessageCircle size={22} color={colors.greenDark} />} title="Phone-first" copy="Targeted push, rescue QR codes and a timestamped widget." />
        <Capability icon={<WalletCards size={22} color={colors.red} />} title="Verified wallet" copy="Connect and sign a wallet-control message. Your Skillsroom account stays yours." />
      </View>

      <View style={styles.publicPanel}>
        <Text style={styles.eyebrow}>DEVNET CHAMPIONSHIP RELEASE</Text>
        <Text style={styles.sectionTitle}>Try the full rescue journey.</Text>
        <Text style={styles.finalCopy}>USD figures are reference valuations. New payouts are paused in this release; verified settlement evidence is labeled separately.</Text>
      </View>

      <View style={styles.finalCta}>
        <Text style={styles.finalTitle}>Don’t let one missing player end the match.</Text>
        <Text style={styles.finalCopy}>Create your player profile now, or sign in if you already have a Skillsroom account.</Text>
        <View style={styles.finalActions}>
          <AppButton onPress={() => router.push("/(auth)/register")}>Create account</AppButton>
          <AppButton variant="secondary" onPress={() => router.push("/(auth)/login")}>Sign in</AppButton>
        </View>
      </View>
    </AppScreen>
  );
}

function FeatureBand({ icon, title, copy }: { icon: ReactNode; title: string; copy: string }) {
  return (
    <View style={styles.featureBand}>
      {icon}
      <View style={styles.flowText}>
        <Text style={styles.featureTitle}>{title}</Text>
        <Text style={styles.featureCopy}>{copy}</Text>
      </View>
    </View>
  );
}

function Capability({ icon, title, copy }: { icon: ReactNode; title: string; copy: string }) {
  return (
    <View style={styles.capability}>
      <View style={styles.capabilityIcon}>{icon}</View>
      <Text style={styles.capabilityTitle}>{title}</Text>
      <Text style={styles.capabilityCopy}>{copy}</Text>
    </View>
  );
}

function PublicLink({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={styles.publicLink}>
      <Text style={styles.publicLinkText}>{title}</Text>
      <ChevronRight size={17} color={colors.faint} strokeWidth={2.6} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: {
    overflow: "hidden",
    minHeight: 610,
    borderRadius: radius.lg,
    backgroundColor: colors.navy,
    ...shadow.card
  },
  heroImage: {
    borderRadius: radius.lg
  },
  heroOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: "rgba(6, 19, 35, 0.76)"
  },
  heroTitle: {
    color: colors.white,
    fontSize: 38,
    lineHeight: 44,
    fontWeight: "900"
  },
  heroCopy: {
    color: "#d1deea",
    fontSize: 16,
    lineHeight: 25
  },
  heroActions: {
    gap: spacing.sm
  },
  trustStack: {
    gap: spacing.sm
  },
  trustCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(34, 199, 232, 0.18)",
    backgroundColor: colors.navySoft,
    padding: spacing.lg,
    gap: spacing.sm
  },
  eyebrow: {
    color: colors.cyan,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 3,
    textTransform: "uppercase"
  },
  trustCopy: {
    color: "#d8e4ee",
    fontSize: 16,
    lineHeight: 25
  },
  artPanel: {
    overflow: "hidden",
    minHeight: 360,
    borderRadius: radius.lg,
    backgroundColor: colors.navy
  },
  artImage: {
    borderRadius: radius.lg
  },
  artOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: "rgba(6, 19, 35, 0.34)"
  },
  featureBand: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.13)",
    backgroundColor: "rgba(6, 19, 35, 0.78)",
    padding: spacing.md
  },
  featureTitle: {
    color: colors.white,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 2.5,
    textTransform: "uppercase"
  },
  featureCopy: {
    color: "#dce7f0",
    fontSize: 15,
    lineHeight: 23
  },
  section: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    overflow: "hidden",
    ...shadow.card
  },
  sectionHeader: {
    padding: spacing.lg,
    gap: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.line
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "900"
  },
  flowList: {
    padding: spacing.lg,
    gap: spacing.md
  },
  flowRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md
  },
  stepNumber: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.cyanSoft
  },
  stepNumberText: {
    color: colors.cyan,
    fontWeight: "900",
    fontSize: 16
  },
  flowText: {
    flex: 1,
    gap: spacing.xs
  },
  flowTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: "900"
  },
  flowCopy: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 23
  },
  capabilityGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md
  },
  capability: {
    flexBasis: "47%",
    flexGrow: 1,
    minWidth: 150,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.xs,
    ...shadow.card
  },
  capabilityIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceAlt
  },
  capabilityTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: "900"
  },
  capabilityCopy: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20
  },
  publicPanel: {
    borderRadius: radius.lg,
    backgroundColor: colors.navy,
    padding: spacing.lg,
    gap: spacing.md
  },
  publicLinks: {
    gap: spacing.sm
  },
  publicLink: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md
  },
  publicLinkText: {
    flex: 1,
    color: colors.white,
    fontSize: 15,
    fontWeight: "900"
  },
  finalCta: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card
  },
  finalTitle: {
    color: colors.ink,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "900"
  },
  finalCopy: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 23
  },
  finalActions: {
    gap: spacing.sm
  }
});
