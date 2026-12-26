import { CHECKPOINT_COUNT } from './track';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type RaceMode =
  | 'race'
  | 'timeattack'
  | 'hungaroring'
  | 'spa'
  | 'silverstone'
  | 'imola'
  | 'zandvoort';

export interface RacerProgress {
  id: string;
  name: string;
  isPlayer: boolean;
  lap: number; // 1-based current lap
  lastT: number;
  maxCheckpointPassed: number; // 0..CHECKPOINT_COUNT-1
  totalProgress: number; // monotonic (lap - 1) + normalized t
  finished: boolean;
  finishTimeSec: number | null;
  currentLapStartSec: number;
  lastLapTimeSec: number | null;
  bestLapTimeSec: number | null;
}

export interface RaceFinishSnapshot {
  mode: RaceMode;
  position: number;
  totalRacers: number;
  totalTimeSec: number;
  bestLapTimeSec: number | null;
  driftScore: number;
  carName: string;
  isNewRecord: boolean;
}

export interface RaceSessionState {
  mode: RaceMode;
  totalLaps: number;
  elapsedSec: number;
  racers: RacerProgress[];
  playerPosition: number;
  driftTotalScore: number;
  driftCurrentCombo: number;
  driftMultiplier: number;
  driftGraceTimer: number;
  lastLapBannerText: string | null;
  lastLapBannerTimer: number;
  finished: boolean;
  finishSnapshot: RaceFinishSnapshot | null;
}

const BEST_LAP_STORAGE_KEY = 'apex_horizon_best_lap_sec_v1';

function bestLapKey(trackId: string): string {
  return trackId === 'alpine-gp' ? BEST_LAP_STORAGE_KEY : `${BEST_LAP_STORAGE_KEY}_${trackId}`;
}

export function loadBestLapRecord(trackId = 'alpine-gp'): number | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(bestLapKey(trackId));
    if (!raw) return null;
    const val = Number(raw);
    return Number.isFinite(val) && val > 5 ? val : null;
  } catch {
    return null;
  }
}

export function saveBestLapRecord(seconds: number, trackId = 'alpine-gp'): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(bestLapKey(trackId), seconds.toFixed(3));
  } catch {
    // Ignore storage quota errors
  }
}

export function createRaceSession(
  mode: RaceMode,
  racerEntries: ReadonlyArray<{ id: string; name: string; isPlayer: boolean; startT: number }>,
  totalLaps = 3,
): RaceSessionState {
  const racers: RacerProgress[] = racerEntries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    isPlayer: entry.isPlayer,
    lap: 1,
    lastT: entry.startT,
    // Start behind finish line (t near 0.96..0.99); require passing checkpoints before lap 1 completes
    maxCheckpointPassed: 0,
    totalProgress: entry.startT > 0.5 ? entry.startT - 1 : entry.startT,
    finished: false,
    finishTimeSec: null,
    currentLapStartSec: 0,
    lastLapTimeSec: null,
    bestLapTimeSec: null,
  }));

  return {
    mode,
    totalLaps: mode === 'timeattack' ? 99 : totalLaps,
    elapsedSec: 0,
    racers,
    playerPosition: racers.length,
    driftTotalScore: 0,
    driftCurrentCombo: 0,
    driftMultiplier: 1,
    driftGraceTimer: 0,
    lastLapBannerText: null,
    lastLapBannerTimer: 0,
    finished: false,
    finishSnapshot: null,
  };
}

export interface RaceStepResult {
  lapCompletedByPlayer: boolean;
  raceJustFinished: boolean;
  bestLapImproved: boolean;
}

export function updateRaceSession(
  session: RaceSessionState,
  racerTrackTs: ReadonlyArray<{ id: string; t: number }>,
  playerDriftInfo: { isDrifting: boolean; driftAngleDeg: number; speedMs: number; onAsphalt: boolean },
  carName: string,
  dt: number,
  storedBestLap: number | null,
): RaceStepResult {
  if (session.finished) {
    return { lapCompletedByPlayer: false, raceJustFinished: false, bestLapImproved: false };
  }

  session.elapsedSec += dt;
  if (session.lastLapBannerTimer > 0) {
    session.lastLapBannerTimer = Math.max(0, session.lastLapBannerTimer - dt);
    if (session.lastLapBannerTimer === 0) session.lastLapBannerText = null;
  }

  let lapCompletedByPlayer = false;
  let raceJustFinished = false;
  let bestLapImproved = false;

  // Update each racer's checkpoints and lap counter
  for (const item of racerTrackTs) {
    const r = session.racers.find((x) => x.id === item.id);
    if (!r || r.finished) continue;

    const prevT = r.lastT;
    const currT = ((item.t % 1) + 1) % 1;

    // Track ordered checkpoints strictly within bounded track sectors (prevents grid t~0.97 from advancing checkpoints)
    if (r.maxCheckpointPassed === 0 && currT >= 0.20 && currT < 0.48) {
      r.maxCheckpointPassed = 1;
    } else if (r.maxCheckpointPassed === 1 && currT >= 0.45 && currT < 0.74) {
      r.maxCheckpointPassed = 2;
    } else if (r.maxCheckpointPassed === 2 && currT >= 0.70 && currT < 0.94) {
      r.maxCheckpointPassed = 3;
    }

    // Detect crossing start/finish forward (prevT > 0.85 -> currT < 0.15)
    const crossedForward = prevT > 0.82 && currT < 0.18;
    if (crossedForward) {
      if (r.maxCheckpointPassed >= CHECKPOINT_COUNT - 1) {
        // Completed a valid lap!
        const lapTime = session.elapsedSec - r.currentLapStartSec;
        r.lastLapTimeSec = lapTime;
        r.currentLapStartSec = session.elapsedSec;
        if (r.bestLapTimeSec === null || lapTime < r.bestLapTimeSec) {
          r.bestLapTimeSec = lapTime;
          if (r.isPlayer && (storedBestLap === null || lapTime < storedBestLap)) {
            bestLapImproved = true;
          }
        }
        r.maxCheckpointPassed = 0;

        if (r.isPlayer) {
          lapCompletedByPlayer = true;
        }

        const hasLapLimit = session.mode === 'race' || session.totalLaps < 90;
        if (hasLapLimit && r.lap >= session.totalLaps) {
          r.finished = true;
          r.finishTimeSec = session.elapsedSec;
          r.totalProgress = session.totalLaps + 0.01;
          if (r.isPlayer) {
            raceJustFinished = true;
          }
        } else {
          r.lap += 1;
          if (r.isPlayer) {
            session.lastLapBannerText =
              hasLapLimit && r.lap === session.totalLaps
                ? `LETZTE RUNDE · ${formatLapTime(lapTime)}`
                : `RUNDE ${r.lap} · ${formatLapTime(lapTime)}`;
            session.lastLapBannerTimer = 3.2;
          }
        }
      } else {
        // Initial crossing from starting grid (t ~ 0.97 -> 0.01) starts Lap 1 clock cleanly
        r.currentLapStartSec = session.elapsedSec;
      }
    }

    r.lastT = currT;
    if (!r.finished) {
      // Handle starting behind the line on lap 1 before passing start line
      const normalizedLapT = r.lap === 1 && r.maxCheckpointPassed === 0 && currT > 0.7 ? currT - 1 : currT;
      r.totalProgress = r.lap - 1 + normalizedLapT;
    }
  }

  // Sort standings to compute live player position
  const sorted = [...session.racers].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeSec ?? 9999) - (b.finishTimeSec ?? 9999);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  const playerRankIdx = sorted.findIndex((r) => r.isPlayer);
  session.playerPosition = playerRankIdx >= 0 ? playerRankIdx + 1 : 1;

  // Drift scoring & multiplier
  if (playerDriftInfo.isDrifting && playerDriftInfo.onAsphalt) {
    const rate = Math.abs(playerDriftInfo.driftAngleDeg) * playerDriftInfo.speedMs * 0.45;
    session.driftCurrentCombo += rate * dt;
    session.driftMultiplier = Math.min(5, 1 + Math.floor(session.driftCurrentCombo / 650));
    session.driftGraceTimer = 1.15;
  } else if (session.driftGraceTimer > 0) {
    session.driftGraceTimer = Math.max(0, session.driftGraceTimer - dt);
    if (session.driftGraceTimer === 0 && session.driftCurrentCombo > 0) {
      session.driftTotalScore += Math.round(session.driftCurrentCombo * session.driftMultiplier);
      session.driftCurrentCombo = 0;
      session.driftMultiplier = 1;
    }
  }

  if (raceJustFinished) {
    // Bank any live drift combo on finish
    if (session.driftCurrentCombo > 0) {
      session.driftTotalScore += Math.round(session.driftCurrentCombo * session.driftMultiplier);
      session.driftCurrentCombo = 0;
    }
    const player = session.racers.find((r) => r.isPlayer);
    const bestLap = player?.bestLapTimeSec ?? null;
    session.finished = true;
    session.finishSnapshot = {
      mode: session.mode,
      position: session.playerPosition,
      totalRacers: session.racers.length,
      totalTimeSec: session.elapsedSec,
      bestLapTimeSec: bestLap,
      driftScore: session.driftTotalScore,
      carName,
      isNewRecord: bestLap !== null && (storedBestLap === null || bestLap < storedBestLap),
    };
  }

  return { lapCompletedByPlayer, raceJustFinished, bestLapImproved };
}

export function formatLapTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--.--';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const hundredths = Math.floor((seconds * 100) % 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}
