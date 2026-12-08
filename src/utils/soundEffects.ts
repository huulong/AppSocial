// Lightweight synthesized Web Audio sound effects (no external audio assets required)

let sharedAudioCtx: AudioContext | null = null;
const SOUND_PREF_KEY = 'socialapp_sound_enabled';

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function playToneSequence(
  notes: { freq: number; startOffset: number; duration: number; gain?: number; type?: OscillatorType }[]
): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const now = ctx.currentTime;
  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = note.type || 'sine';
    osc.frequency.setValueAtTime(note.freq, now + note.startOffset);

    const peak = note.gain ?? 0.09;
    const t0 = now + note.startOffset;
    const t1 = t0 + note.duration;

    gainNode.gain.setValueAtTime(0.0001, t0);
    gainNode.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  }
}

export function playMessageSound(): void {
  playToneSequence([
    { freq: 659.25, startOffset: 0, duration: 0.09, gain: 0.1, type: 'triangle' },
    { freq: 880, startOffset: 0.08, duration: 0.15, gain: 0.1, type: 'triangle' },
  ]);
}

export function playNotificationSound(): void {
  playToneSequence([
    { freq: 587.33, startOffset: 0, duration: 0.1, gain: 0.08, type: 'sine' },
    { freq: 783.99, startOffset: 0.09, duration: 0.16, gain: 0.08, type: 'sine' },
  ]);
}

export function playCallConnectedTone(): void {
  playToneSequence([
    { freq: 523.25, startOffset: 0, duration: 0.08, gain: 0.11, type: 'sine' },
    { freq: 783.99, startOffset: 0.08, duration: 0.14, gain: 0.11, type: 'sine' },
  ]);
}

export function playCallEndedTone(): void {
  playToneSequence([
    { freq: 440, startOffset: 0, duration: 0.12, gain: 0.09, type: 'sine' },
    { freq: 329.63, startOffset: 0.13, duration: 0.2, gain: 0.08, type: 'sine' },
  ]);
}

// Gentle outgoing phone ringback tone ("tút... tút...") while waiting for callee to answer
export function startRingbackLoop(): () => void {
  if (typeof window === 'undefined') return () => {};
  let stopped = false;

  const playBurst = () => {
    if (stopped || !isSoundEnabled()) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    const trigger = () => {
      if (stopped || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();

      oscA.type = 'sine';
      oscB.type = 'sine';
      oscA.frequency.setValueAtTime(440, now);
      oscB.frequency.setValueAtTime(480, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.04);
      gain.gain.setValueAtTime(0.055, now + 0.95);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(ctx.destination);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 1.08);
      oscB.stop(now + 1.08);
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(trigger).catch(() => {});
    } else {
      trigger();
    }
  };

  playBurst();
  const timer = window.setInterval(playBurst, 3400);

  return () => {
    stopped = true;
    window.clearInterval(timer);
  };
}

// Pleasant incoming ringtone loop while call is ringing
export function startIncomingRingLoop(): () => void {
  if (typeof window === 'undefined') return () => {};
  let stopped = false;

  const playRing = () => {
    if (stopped || !isSoundEnabled()) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    const trigger = () => {
      if (stopped || ctx.state !== 'running') return;
      playToneSequence([
        { freq: 587.33, startOffset: 0, duration: 0.14, gain: 0.11, type: 'sine' },
        { freq: 783.99, startOffset: 0.16, duration: 0.14, gain: 0.11, type: 'sine' },
        { freq: 987.77, startOffset: 0.32, duration: 0.24, gain: 0.11, type: 'sine' },
        { freq: 783.99, startOffset: 0.62, duration: 0.14, gain: 0.1, type: 'sine' },
        { freq: 987.77, startOffset: 0.78, duration: 0.28, gain: 0.11, type: 'sine' },
      ]);
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(trigger).catch(() => {});
    } else {
      trigger();
    }
  };

  playRing();
  const timer = window.setInterval(playRing, 2400);

  return () => {
    stopped = true;
    window.clearInterval(timer);
  };
}
