export type ConservationMissionId =
  | "ocean-cleanup"
  | "coral-reef"
  | "kelp-forest"
  | "marine-wildlife";

export interface ConservationMission {
  id: ConservationMissionId;
  name: string;
  shortName: string;
  tagline: string;
  unitLabel: string;
  dollarsPerUnit: number;
  accent: string;
  badge: string;
}

export const CONSERVATION_MISSIONS: ConservationMission[] = [
  {
    id: "ocean-cleanup",
    name: "Ocean Plastic Recovery",
    shortName: "Ocean Cleanup",
    tagline: "Divert home clutter into coastal & gyre plastic extraction.",
    unitLabel: "lbs of ocean plastic removed",
    dollarsPerUnit: 2.5,
    accent: "#2ee6d6",
    badge: "GYRE",
  },
  {
    id: "coral-reef",
    name: "Coral Reef Restoration",
    shortName: "Coral Reefs",
    tagline: "Turn resale proceeds into heat-resilient coral outplanting.",
    unitLabel: "coral fragments outplanted",
    dollarsPerUnit: 15,
    accent: "#34f5a8",
    badge: "REEF",
  },
  {
    id: "kelp-forest",
    name: "Kelp & Coastal Rewilding",
    shortName: "Kelp & Earth",
    tagline: "Fund blue-carbon kelp beds and coastal watershed trees.",
    unitLabel: "kelp & coastal trees funded",
    dollarsPerUnit: 4,
    accent: "#5ef2c2",
    badge: "KELP",
  },
  {
    id: "marine-wildlife",
    name: "Marine Wildlife Sanctuary",
    shortName: "Marine Life",
    tagline: "Support sea turtle, whale, and seabird rehabilitation.",
    unitLabel: "marine rescue meals & care",
    dollarsPerUnit: 10,
    accent: "#38bdf8",
    badge: "TIDE",
  },
];

export function getMissionById(id: ConservationMissionId): ConservationMission {
  return (
    CONSERVATION_MISSIONS.find((m) => m.id === id) ?? CONSERVATION_MISSIONS[0]
  );
}

export interface OceanImpactSummary {
  totalCataloged: number;
  divertedCount: number;
  divertedLbs: number;
  co2SavedKg: number;
  totalResaleUsd: number;
  missionUnits: number;
  rankTitle: string;
  nextRankAt: number;
  rankProgressPct: number;
}

export function calculateOceanImpact(
  items: Array<{ disposition?: string | null; estimated_value?: number | null }>,
  missionId: ConservationMissionId
): OceanImpactSummary {
  const mission = getMissionById(missionId);
  const totalCataloged = items.length;
  const sellItems = items.filter((i) => i.disposition === "sell");
  const keepItems = items.filter((i) => i.disposition === "keep");
  const divertedCount = sellItems.length + keepItems.length;

  const divertedLbs = Math.round(divertedCount * 8.5);
  const co2SavedKg = Math.round(divertedCount * 14.2);
  const totalResaleUsd = sellItems.reduce((sum, item) => {
    const raw = item.estimated_value ?? 0;
    if (raw <= 0) return sum;
    return sum + Math.max(5, Math.round(raw / 5) * 5);
  }, 0);

  const missionUnits =
    totalResaleUsd > 0
      ? Math.max(1, Math.round(totalResaleUsd / mission.dollarsPerUnit))
      : 0;

  let rankTitle = "Tidepool Scout";
  let prevRankAt = 0;
  let nextRankAt = 3;
  if (totalCataloged >= 15) {
    rankTitle = "Ocean Guardian";
    prevRankAt = 15;
    nextRankAt = 25;
  } else if (totalCataloged >= 8) {
    rankTitle = "Deep Current Steward";
    prevRankAt = 8;
    nextRankAt = 15;
  } else if (totalCataloged >= 3) {
    rankTitle = "Reef Cataloger";
    prevRankAt = 3;
    nextRankAt = 8;
  }

  const rankProgressPct = Math.min(
    100,
    Math.round(
      ((totalCataloged - prevRankAt) / Math.max(1, nextRankAt - prevRankAt)) *
        100
    )
  );

  return {
    totalCataloged,
    divertedCount,
    divertedLbs,
    co2SavedKg,
    totalResaleUsd,
    missionUnits,
    rankTitle,
    nextRankAt,
    rankProgressPct,
  };
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/** Gentle bioluminescent sonar ping when a new specimen is scanned. */
export function playSonarPing(muted: boolean) {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.45);
  } catch {
    // Ignore audio context restrictions
  }
}

/** Tactile water droplet pop when sorting an item (Sell / Keep / Junk). */
export function playWaterDrop(muted: boolean) {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  } catch {
    // Ignore audio context restrictions
  }
}

/** Celebratory warm ocean chord when hitting a streak or completing a step. */
export function playReefChime(muted: boolean) {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      gain.gain.setValueAtTime(0.0001, now + i * 0.055);
      gain.gain.linearRampToValueAtTime(0.05, now + i * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.5);
    });
  } catch {
    // Ignore audio context restrictions
  }
}
