import type { NotificationSoundId } from '@onechat/shared';

interface ToneStep {
  frequency: number;
  start: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

/** Synthesized tone sequences for each selectable per-app notification sound (no audio assets). */
export const SOUND_PATTERNS: Record<
  Exclude<NotificationSoundId, 'default' | 'none'>,
  ToneStep[]
> = {
  chime: [
    { frequency: 880, start: 0, duration: 0.18 },
    { frequency: 1318.5, start: 0.12, duration: 0.32 },
  ],
  pop: [{ frequency: 520, start: 0, duration: 0.09, type: 'triangle', gain: 0.35 }],
  ding: [{ frequency: 1567.98, start: 0, duration: 0.45, gain: 0.22 }],
  soft: [
    { frequency: 587.33, start: 0, duration: 0.22, gain: 0.16 },
    { frequency: 739.99, start: 0.16, duration: 0.28, gain: 0.14 },
  ],
};

let sharedContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (sharedContext) {
    return sharedContext;
  }
  const Ctor =
    typeof window !== 'undefined'
      ? (window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;
  if (!Ctor) {
    return null;
  }
  try {
    sharedContext = new Ctor();
  } catch {
    sharedContext = null;
  }
  return sharedContext;
}

/**
 * Plays a short synthesized notification sound.
 *
 * @param soundId - Sound to play; `default` and `none` are silent here (Windows plays its
 *   own chime).
 * @returns True when a sound was scheduled.
 */
export function playNotificationSound(soundId: NotificationSoundId | undefined): boolean {
  if (!soundId || soundId === 'default' || soundId === 'none') {
    return false;
  }
  const pattern = SOUND_PATTERNS[soundId];
  const ctx = getAudioContext();
  if (!pattern || !ctx) {
    return false;
  }
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    pattern.forEach((step) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type ?? 'sine';
      osc.frequency.setValueAtTime(step.frequency, now + step.start);
      const peak = step.gain ?? 0.25;
      gain.gain.setValueAtTime(0.0001, now + step.start);
      gain.gain.exponentialRampToValueAtTime(peak, now + step.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + step.start + step.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + step.start);
      osc.stop(now + step.start + step.duration + 0.02);
    });
    return true;
  } catch {
    return false;
  }
}
