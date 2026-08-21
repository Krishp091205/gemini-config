/* ============================================================================
   KOOKIE — VOICE SYNTHESIZER (Dual-Mode: Kookie + Kenpachi)
   Web Audio API creature voice + SpeechSynthesis with pitch shifting
   ============================================================================ */

class KookieVoice {
  constructor() {
    this.audioCtx    = null;
    this.synth       = window.speechSynthesis;
    this.recognition = null;
    this.isListening = false;
    this.onCommand   = null;
    this.soundOn     = true;

    // Mode voice state
    this.currentVoiceMode = 'kookie'; // 'kookie' | 'kenpachi'
    this.transitionState = null;       // null | 'to-kenpachi' | 'to-kookie'
    this.transitionProgress = 0;

    // Pitch profiles
    this.pitchProfiles = {
      kookie:   { pitch: 1.6, rate: 0.95, volume: 0.85 },
      kenpachi: { pitch: 0.4, rate: 0.82, volume: 0.95 },
    };

    this._initAudio();
    this._initSTT();
  }

  // ── Audio Context ────────────────────────────────────────────────────
  _initAudio() {
    document.addEventListener('click', () => this._ensureAudio(), { once: true });
  }

  _ensureAudio() {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
  }

  // ── Core tone synthesizer ─────────────────────────────────────────────
  _tone(freq, type = 'sine', duration = 0.15, gain = 0.18, startDelay = 0) {
    if (!this.soundOn || !this.audioCtx) return;
    const ctx = this.audioCtx;
    const now = ctx.currentTime + startDelay;

    const osc  = ctx.createOscillator();
    const amp  = ctx.createGain();
    const filt = ctx.createBiquadFilter();

    filt.type = 'bandpass';
    filt.frequency.value = freq * 1.5;
    filt.Q.value = 0.8;

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.02);
    amp.gain.setValueAtTime(gain, now + duration * 0.7);
    amp.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filt);
    filt.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  _chord(freqs, type, duration, gain, startDelay = 0) {
    freqs.forEach(f => this._tone(f, type, duration, gain, startDelay));
  }

  // ── Kenpachi tones (deep, heavy) ──────────────────────────────────────
  _deepTone(freq, type = 'sawtooth', duration = 0.3, gain = 0.2, startDelay = 0) {
    if (!this.soundOn || !this.audioCtx) return;
    const ctx = this.audioCtx;
    const now = ctx.currentTime + startDelay;

    const osc  = ctx.createOscillator();
    const amp  = ctx.createGain();
    const filt = ctx.createBiquadFilter();

    filt.type = 'lowpass';
    filt.frequency.value = 800;
    filt.Q.value = 2;

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    // Slight detune for weight
    osc.detune.setValueAtTime(-15, now);

    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.04);
    amp.gain.setValueAtTime(gain, now + duration * 0.6);
    amp.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filt);
    filt.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  // ── Pikachu Vocal Phrases ─────────────────────────────────────────────

  pika() {
    this._ensureAudio();
    this._tone(1050, 'sine',   0.09, 0.22, 0);
    this._tone(1380, 'triangle', 0.12, 0.18, 0.07);
    this._tone(1600, 'sine',   0.08, 0.14, 0.15);
  }

  pikaPi() {
    this._ensureAudio();
    this._tone(1100, 'sine',     0.10, 0.22, 0);
    this._tone(1450, 'triangle', 0.12, 0.18, 0.06);
    this._tone(980,  'sine',     0.09, 0.20, 0.18);
    this._tone(1250, 'triangle', 0.10, 0.16, 0.23);
    this._tone(1700, 'sine',     0.20, 0.24, 0.32);
    this._tone(2100, 'sine',     0.12, 0.14, 0.38);
  }

  pikachu() {
    this._ensureAudio();
    this._tone(1100, 'sine',     0.09, 0.22, 0);
    this._tone(1400, 'triangle', 0.10, 0.18, 0.06);
    this._tone(950,  'sine',     0.09, 0.20, 0.18);
    this._tone(1200, 'triangle', 0.10, 0.16, 0.23);
    this._tone(800,  'sawtooth', 0.06, 0.12, 0.34);
    this._tone(1800, 'sine',     0.22, 0.26, 0.38);
    this._tone(2200, 'sine',     0.14, 0.16, 0.44);
  }

  pikaSoftQuestion() {
    this._ensureAudio();
    this._tone(950, 'sine',     0.10, 0.18, 0);
    this._tone(1200, 'triangle', 0.12, 0.14, 0.08);
    const ctx = this.audioCtx;
    const now = ctx.currentTime + 0.18;
    const osc  = ctx.createOscillator();
    const amp  = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 2000;
    filt.Q.value = 0.8;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1300, now);
    osc.frequency.linearRampToValueAtTime(1700, now + 0.20);
    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(0.16, now + 0.02);
    amp.gain.setValueAtTime(0.16, now + 0.14);
    amp.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(filt);
    filt.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  pikaMusing() {
    this._ensureAudio();
    this._tone(950, 'sine', 0.14, 0.18, 0);
    this._tone(1100, 'sine', 0.14, 0.12, 0.10);
    this._tone(850,  'sine', 0.20, 0.10, 0.22);
  }

  // ── Kenpachi Vocal Phrases (deep, heavy) ──────────────────────────────

  kenpachiLaugh() {
    this._ensureAudio();
    // Deep, controlled "hehehe"
    this._deepTone(120, 'sawtooth', 0.25, 0.18, 0);
    this._deepTone(135, 'sawtooth', 0.22, 0.16, 0.2);
    this._deepTone(115, 'sawtooth', 0.30, 0.20, 0.42);
    // Sub bass rumble
    this._tone(55, 'sine', 0.8, 0.12, 0);
    this._tone(65, 'sine', 0.6, 0.08, 0.2);
  }

  kenpachiGreeting() {
    this._ensureAudio();
    // Deep, powerful chord
    this._deepTone(90, 'sawtooth', 0.5, 0.20, 0);
    this._deepTone(112, 'triangle', 0.4, 0.15, 0.05);
    this._deepTone(135, 'sawtooth', 0.35, 0.18, 0.1);
    // Overtone shimmer
    this._tone(270, 'sine', 0.3, 0.06, 0.08);
    this._tone(360, 'sine', 0.25, 0.04, 0.15);
    // Sub bass
    this._tone(45, 'sine', 1.0, 0.15, 0);
  }

  kenpachiTransition() {
    this._ensureAudio();
    // Deep descending rumble
    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 600;
    filt.Q.value = 3;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(200, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 1.5);
    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(0.15, now + 0.1);
    amp.gain.setValueAtTime(0.15, now + 1.0);
    amp.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    osc.connect(filt);
    filt.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.6);
  }

  // ── Sound Effects ──────────────────────────────────────────────────────

  playActivation() {
    this._ensureAudio();
    [880, 1108, 1318, 1760, 2217].forEach((f, i) => {
      this._tone(f, 'sine', 0.18, 0.16, i * 0.06);
    });
    setTimeout(() => this.pikaPi(), 450);
  }

  playKenpachiActivation() {
    this._ensureAudio();
    // Deep ascending power chord
    [55, 82, 110, 165, 220].forEach((f, i) => {
      this._deepTone(f, 'sawtooth', 0.6, 0.15, i * 0.08);
    });
    setTimeout(() => this.kenpachiGreeting(), 600);
  }

  playSuccess() {
    this._ensureAudio();
    if (this.currentVoiceMode === 'kenpachi') {
      [130, 165, 196, 262].forEach((f, i) => {
        this._deepTone(f, 'triangle', 0.3, 0.18, i * 0.1);
      });
    } else {
      [1046, 1318, 1567, 2093].forEach((f, i) => {
        this._tone(f, 'sine', 0.15, 0.18, i * 0.08);
      });
      setTimeout(() => this.pikachu(), 500);
    }
  }

  playError() {
    this._ensureAudio();
    if (this.currentVoiceMode === 'kenpachi') {
      this._deepTone(80, 'sawtooth', 0.4, 0.20, 0);
      this._deepTone(60, 'sawtooth', 0.5, 0.18, 0.2);
    } else {
      this._tone(440, 'sawtooth', 0.20, 0.20, 0);
      this._tone(370, 'sawtooth', 0.25, 0.18, 0.15);
      setTimeout(() => this.pikaMusing(), 400);
    }
  }

  playSpark() {
    this._ensureAudio();
    for (let i = 0; i < 4; i++) {
      const f = 800 + Math.random() * 1200;
      this._tone(f, 'square', 0.05, 0.08, i * 0.04);
    }
  }

  playThinking() {
    this._ensureAudio();
    if (this.currentVoiceMode === 'kenpachi') {
      this._deepTone(80, 'triangle', 0.3, 0.14, 0);
      this._deepTone(95, 'triangle', 0.25, 0.10, 0.2);
    } else {
      this._tone(750, 'sine', 0.12, 0.14, 0);
      this._tone(900, 'sine', 0.10, 0.10, 0.15);
      this._tone(820, 'sine', 0.15, 0.12, 0.28);
    }
  }

  // ── Mode-specific speech ───────────────────────────────────────────────

  sayKookie(text) {
    this.currentVoiceMode = 'kookie';
    this._speakWithProfile(text, this.pitchProfiles.kookie);
  }

  sayKenpachi(text) {
    this.currentVoiceMode = 'kenpachi';
    this._speakWithProfile(text, this.pitchProfiles.kenpachi);
  }

  sayTransition(text) {
    // During transition, use a mid-range pitch
    const tProfile = { pitch: 1.0, rate: 0.85, volume: 0.8 };
    this._speakWithProfile(text, tProfile);
  }

  // ── Speech Synthesis ───────────────────────────────────────────────────
  speak(text, onDone = null) {
    if (!this.synth) { if (onDone) onDone(); return; }

    const profile = this.currentVoiceMode === 'kenpachi'
      ? this.pitchProfiles.kenpachi
      : this.pitchProfiles.kookie;

    // Pre-vocalize with creature sounds
    const lower = text.toLowerCase();
    if (this.currentVoiceMode === 'kenpachi') {
      // Kenpachi doesn't use pika sounds
    } else {
      if      (lower.startsWith('pikapi'))    this.pikaPi();
      else if (lower.startsWith('pikachu'))   this.pikachu();
      else if (lower.startsWith('pika?'))     this.pikaSoftQuestion();
      else if (lower.startsWith('pika...'))   this.pikaMusing();
      else if (lower.startsWith('pika'))      this.pika();
    }

    const cleaned = text
      .replace(/^PikaPi!?\s*/i, '')
      .replace(/^Pikachu!?\s*/i, '')
      .replace(/^Pika[.?!]?\s*/i, '')
      .replace(/^Chu!?\s*/i, '');

    if (!cleaned.trim()) { if (onDone) onDone(); return; }
    this._speakWithProfile(cleaned, profile, onDone);
  }

  _speakWithProfile(text, profile, onDone = null) {
    if (!this.synth) { if (onDone) onDone(); return; }
    this.synth.cancel();

    const utter = new SpeechSynthesisUtterance(text);
    utter.pitch  = profile.pitch;
    utter.rate   = profile.rate;
    utter.volume = this.soundOn ? profile.volume : 0;

    // Voice selection
    const voices = this.synth.getVoices();
    if (this.currentVoiceMode === 'kenpachi') {
      // Prefer deep male voices for Kenpachi
      const deep = voices.find(v =>
        v.lang.startsWith('en') && (
          v.name.toLowerCase().includes('male') ||
          v.name.includes('David') || v.name.includes('Mark') ||
          v.name.includes('James') || v.name.includes('Daniel')
        )
      ) || voices.find(v => v.lang.startsWith('en'));
      if (deep) utter.voice = deep;
    } else {
      // Prefer female voices for Kookie
      const pref = voices.find(v =>
        (v.lang.startsWith('en') && v.name.toLowerCase().includes('female')) ||
        v.name.includes('Zira') || v.name.includes('Susan') || v.name.includes('Hazel')
      ) || voices.find(v => v.lang.startsWith('en'));
      if (pref) utter.voice = pref;
    }

    utter.onend   = () => { if (onDone) onDone(); };
    utter.onerror = () => { if (onDone) onDone(); };

    this.synth.speak(utter);
  }

  // ── Voice Transition System ──────────────────────────────────────────
  startTransition(direction) {
    this.transitionState = direction;
    this.transitionProgress = 0;
    if (direction === 'to-kenpachi') {
      this.kenpachiTransition();
    }
  }

  finishTransition(targetMode) {
    this.currentVoiceMode = targetMode;
    this.transitionState = null;
    this.transitionProgress = 0;
  }

  // ── Speech Recognition (STT) ────────────────────────────────────────
  _initSTT() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    this.recognition = new SpeechRec();
    this.recognition.continuous    = false;
    this.recognition.interimResults = false;
    this.recognition.lang           = 'en-US';
    this.recognition.maxAlternatives = 1;

    this.recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript.trim();
      this.isListening = false;
      if (this.onCommand) this.onCommand(transcript);
    };

    this.recognition.onerror = () => { this.isListening = false; };
    this.recognition.onend   = () => { this.isListening = false; };
  }

  startListening() {
    if (!this.recognition || this.isListening) return;
    try { this.recognition.start(); this.isListening = true; } catch (_) {}
  }

  stopListening() {
    if (this.recognition && this.isListening) {
      this.recognition.stop();
      this.isListening = false;
    }
  }

  toggleSound() {
    this.soundOn = !this.soundOn;
    return this.soundOn;
  }
}

window.KookieVoice = KookieVoice;
