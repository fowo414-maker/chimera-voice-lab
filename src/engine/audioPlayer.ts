import { unlockAudio } from "chimera-kit";
import type { PlaybackState } from "../types/voice";

export class AutoplayBlockedError extends Error {
  constructor() {
    super("The browser blocked audio playback. Press Play to start it.");
    this.name = "AutoplayBlockedError";
  }
}

type Listener = (state: PlaybackState) => void;

/** A section to repeat, in seconds of the buffer. */
export interface LoopRegion {
  start: number;
  end: number;
}

/**
 * Plays a rendered utterance through the Web Audio API:
 *
 *   AudioBufferSourceNode ──► AnalyserNode ──► destination (speakers)
 *
 * The AnalyserNode lets the visualizers read the samples that are actually playing.
 * A source node can only be started once, so pause/seek stop it and start a new one at an offset.
 *
 * Playback speed uses the source's `playbackRate` (tape-style: slower is also lower in pitch;
 * the engine's own speaking Rate re-synthesizes instead). A loop region uses the source's
 * native `loop`/`loopStart`/`loopEnd`, so the repeat is sample-accurate on the audio thread.
 */
export class AudioPlayer {
  #context: AudioContext | null = null;
  #analyser: AnalyserNode | null = null;
  #buffer: AudioBuffer | null = null;
  #source: AudioBufferSourceNode | null = null;
  /**
   * While playing: how the buffer position advances with context time. Each anchor says "at
   * context time `at` the (unwrapped) position was `raw`, advancing at `rate`". play() starts a
   * new list; speed/loop changes append, so a position up to the output latency in the past
   * (what is being heard) is still computed with the rate that was in effect then.
   */
  #anchors: { at: number; raw: number; rate: number }[] = [];
  /** The paused/stopped position (s). */
  #offset = 0;
  #state: PlaybackState = "stopped";
  /** Bumped by every stop/pause/load/dispose, so a play() waiting on resume() can tell it was overtaken. */
  #token = 0;
  #listeners = new Set<Listener>();
  #rate = 1;
  #loop: LoopRegion | null = null;
  #loopListeners = new Set<(loop: LoopRegion | null) => void>();

  get state(): PlaybackState {
    return this.#state;
  }

  get analyser(): AnalyserNode | null {
    return this.#analyser;
  }

  get duration(): number {
    return this.#buffer?.duration ?? 0;
  }

  get context(): AudioContext | null {
    return this.#context;
  }

  get rate(): number {
    return this.#rate;
  }

  get loop(): LoopRegion | null {
    return this.#loop;
  }

  /** The current playback position in seconds (where the source is reading the buffer). */
  get position(): number {
    if (this.#state === "playing" && this.#context) return this.#map(this.#rawAt(this.#context.currentTime));
    return this.#offset;
  }

  /** Unwrapped position at context time t (before the first anchor: held at its start). */
  #rawAt(t: number): number {
    const anchors = this.#anchors;
    if (anchors.length === 0) return this.#offset;
    let a = anchors[0];
    for (let i = anchors.length - 1; i >= 0; i--) {
      if (anchors[i].at <= t) {
        a = anchors[i];
        break;
      }
    }
    return a.raw + Math.max(0, t - a.at) * a.rate;
  }

  /**
   * The position being *heard* now: the source position minus what is still queued between
   * the audio thread and the speakers (baseLatency + outputLatency). Visuals synced to this
   * line up with the sound instead of running ahead of it by the device latency.
   */
  get heardPosition(): number {
    const context = this.#context;
    if (this.#state !== "playing" || !context) return this.position;
    const latency = (context.baseLatency || 0) + (context.outputLatency || 0);
    return this.#map(this.#rawAt(context.currentTime - latency));
  }

  /** Raw advanced position → buffer position (wrapping inside the loop region). */
  #map(raw: number): number {
    const loop = this.#loop;
    if (loop && raw >= loop.end) {
      const length = loop.end - loop.start;
      return length > 0 ? loop.start + ((raw - loop.start) % length) : loop.start;
    }
    return Math.min(raw, this.duration);
  }

  /** Playback speed (0.25–2). Takes effect immediately, keeping the position. */
  setRate(rate: number): void {
    const next = Math.max(0.25, Math.min(2, rate));
    if (next === this.#rate) return;
    this.#reanchor(next);
    this.#rate = next;
    if (this.#source) this.#source.playbackRate.value = next;
  }

  /** Called whenever the loop region changes (set, cleared by load/seek/dispose). */
  subscribeLoop(listener: (loop: LoopRegion | null) => void): () => void {
    this.#loopListeners.add(listener);
    return () => this.#loopListeners.delete(listener);
  }

  #setLoopRegion(loop: LoopRegion | null): void {
    const same = loop === this.#loop || (loop && this.#loop && loop.start === this.#loop.start && loop.end === this.#loop.end);
    this.#loop = loop;
    if (!same) for (const l of this.#loopListeners) l(loop);
  }

  /** Repeats [start, end) while playing; null plays straight through. */
  setLoop(region: LoopRegion | null): void {
    let valid: LoopRegion | null = null;
    if (region) {
      const start = Math.max(0, region.start);
      const end = Math.min(region.end, this.duration || region.end);
      if (end - start > 0.01) valid = { start, end }; // checked after clamping: never inverted
    }
    const position = this.position;
    this.#reanchor(this.#rate);
    this.#setLoopRegion(valid);
    const source = this.#source;
    if (!source) return;
    if (valid && (position < valid.start || position >= valid.end)) {
      void this.play(valid.start).catch(() => undefined);
      return;
    }
    source.loop = valid !== null;
    if (valid) {
      source.loopStart = valid.start;
      source.loopEnd = valid.end;
    }
  }

  /** Starts a new anchor at "now" with the given rate (before rate/loop changes). */
  #reanchor(rate: number): void {
    const context = this.#context;
    if (this.#state !== "playing" || !context) return;
    const now = context.currentTime;
    const anchors = this.#anchors;
    anchors.push({ at: now, raw: this.position, rate });
    // keep only what a heard position (≤ 2 s of latency) can still need
    while (anchors.length > 2 && anchors[1].at < now - 2) anchors.shift();
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Call synchronously inside a click/key handler, before any `await`.
   * Browsers only let audio start from a user gesture (autoplay policy); a context resumed
   * here stays running for audio that is ready later. `unlockAudio` also handles iOS's
   * silent switch.
   */
  unlock(): void {
    const context = this.#ensureContext();
    unlockAudio(context);
    if (context.state === "suspended") void context.resume();
  }

  /** Replaces the loaded audio (stops whatever is playing). */
  load(audio: Float32Array, sampleRate: number): void {
    this.stop(); // also invalidates a pending play()
    this.#setLoopRegion(null); // a region of the previous audio means nothing for the new one
    const context = this.#ensureContext();
    // A buffer at the engine's rate; the source node resamples to the device rate if needed.
    const buffer = context.createBuffer(1, audio.length, sampleRate);
    buffer.getChannelData(0).set(audio);
    this.#buffer = buffer;
  }

  clear(): void {
    this.stop();
    this.#buffer = null;
    this.#setLoopRegion(null);
  }

  /** Plays from `from` seconds (defaults to the paused position, or the start). */
  async play(from?: number): Promise<void> {
    if (!this.#buffer) return;
    const token = ++this.#token;
    const context = this.#ensureContext();

    if (context.state !== "running") {
      // Some browsers never settle resume() without a gesture: don't wait forever.
      await Promise.race([context.resume(), new Promise((r) => setTimeout(r, 1000))]);
      if (token !== this.#token) return; // stop/pause/load/dispose happened meanwhile
      if ((context.state as AudioContextState) !== "running") throw new AutoplayBlockedError();
    }
    const buffer = this.#buffer;
    const analyser = this.#analyser;
    if (!buffer || !analyser || context !== this.#context) return;

    let start = from ?? (this.#state === "paused" ? this.#offset : 0);
    if (start >= buffer.duration) start = 0;
    const loop = this.#loop;
    if (loop && (start < loop.start || start >= loop.end)) start = loop.start;
    this.#stopSource();

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = this.#rate;
    if (loop) {
      source.loop = true;
      source.loopStart = loop.start;
      source.loopEnd = loop.end;
    }
    source.connect(analyser);
    source.onended = () => {
      // Only a source that finished on its own ends playback; stopped sources are detached first.
      if (this.#source !== source) return;
      this.#source = null;
      this.#offset = 0;
      this.#setState("stopped");
    };
    source.start(0, start);
    this.#source = source;
    this.#anchors = [{ at: context.currentTime, raw: start, rate: this.#rate }];
    this.#offset = start;
    this.#setState("playing");
  }

  pause(): void {
    if (this.#state !== "playing") return;
    this.#token++;
    this.#offset = this.position;
    this.#stopSource();
    this.#setState("paused");
  }

  stop(): void {
    this.#token++;
    this.#stopSource();
    this.#offset = 0;
    this.#setState("stopped");
  }

  /** Moves the playhead; keeps playing if it was playing. */
  seek(seconds: number): void {
    const target = Math.max(0, Math.min(seconds, this.duration));
    const loop = this.#loop;
    // a seek outside the repeated region ends the repeat (else play() would snap back into it)
    if (loop && (target < loop.start || target >= loop.end)) this.setLoop(null);
    if (target >= this.duration) {
      this.stop(); // the very end: nothing left to play (play() would wrap to 0)
    } else if (this.#state === "playing") {
      this.play(target).catch(() => {
        // Audio was blocked: keep the new position, paused.
        this.#offset = target;
        this.#setState("paused");
      });
    } else {
      this.#offset = target;
      this.#setState(target > 0 ? "paused" : "stopped");
    }
  }

  /** Closes the AudioContext. The player can still be used: a new context is created on demand. */
  dispose(): void {
    this.#token++;
    this.#stopSource();
    this.#offset = 0;
    this.#buffer = null;
    this.#setLoopRegion(null);
    this.#setState("stopped");
    void this.#context?.close();
    this.#context = null;
    this.#analyser = null;
  }

  /** The shared context and the node to connect a sound into (it feeds the visualizers). */
  output(): { context: AudioContext; input: AudioNode } {
    const context = this.#ensureContext();
    return { context, input: this.#analyser! };
  }

  #ensureContext(): AudioContext {
    if (!this.#context || this.#context.state === "closed") {
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 4096; // 2048 frequency bins: ~11.7 Hz per bin at 48 kHz
      analyser.smoothingTimeConstant = 0.6;
      analyser.connect(context.destination);
      this.#context = context;
      this.#analyser = analyser;
    }
    return this.#context;
  }

  #stopSource(): void {
    const source = this.#source;
    if (!source) return;
    this.#source = null; // detach first so its onended is ignored
    try {
      source.stop();
    } catch {
      // already stopped
    }
    source.disconnect();
  }

  #setState(state: PlaybackState): void {
    if (state === this.#state) return;
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }
}
