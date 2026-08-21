/* ==========================================================================
   CINEMATIC MODE-SWITCH ENGINE — KOOKIE/PIKACHU <-> KENPACHI
   8-Phase Transformation · Orb · Particles · Voice · UI
   ========================================================================== */

'use strict';

const ModeSwitch = (() => {
  let currentMode = 'kookie';
  let isTransitioning = false;
  let particleCanvas, particleCtx;
  let particles = [];
  let animFrame = null;

  // Audio context for sound effects
  let audioCtx = null;

  function getAudioCtx() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioCtx;
  }

  // ── Tone Generator ─────────────────────────────────────────────────────
  function playTone(freq, type, duration, gainVal) {
    try {
      const ctx = getAudioCtx();
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch (e) {}
  }

  // ── Sound Effects ──────────────────────────────────────────────────────
  const SFX = {
    kookieChirp() {
      playTone(1200, 'triangle', 0.08, 0.15);
      setTimeout(() => playTone(1600, 'sine', 0.14, 0.18), 70);
    },
    freeze() {
      playTone(600, 'sine', 0.3, 0.12);
      setTimeout(() => playTone(400, 'sine', 0.4, 0.1), 150);
    },
    compress() {
      for (let i = 0; i < 6; i++) {
        setTimeout(() => playTone(300 + i * 150, 'sine', 0.08, 0.08), i * 60);
      }
    },
    blast() {
      playTone(150, 'sawtooth', 0.5, 0.2);
      playTone(100, 'square', 0.6, 0.1);
    },
    awaken() {
      playTone(200, 'sine', 0.6, 0.15);
      setTimeout(() => playTone(300, 'sine', 0.5, 0.18), 200);
      setTimeout(() => playTone(400, 'sine', 0.4, 0.2), 400);
    },
    kenpachiVoice() {
      playTone(80, 'sawtooth', 0.8, 0.15);
      setTimeout(() => playTone(100, 'sawtooth', 0.6, 0.12), 400);
    },
    kookieReturn() {
      playTone(880, 'sine', 0.1, 0.15);
      setTimeout(() => playTone(1100, 'sine', 0.1, 0.18), 80);
      setTimeout(() => playTone(1320, 'sine', 0.2, 0.2), 160);
    },
    reverseCompress() {
      for (let i = 5; i >= 0; i--) {
        setTimeout(() => playTone(300 + i * 150, 'sine', 0.08, 0.08), (5 - i) * 60);
      }
    }
  };

  // ── Voice Synthesis ────────────────────────────────────────────────────
  function speak(text, pitch, rate, callback) {
    if (!window.speechSynthesis) { if (callback) callback(); return; }
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/[*_#`]/g, '');
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.pitch = pitch;
    utter.rate = rate;
    utter.volume = 0.9;
    utter.lang = 'en-US';

    // Try to pick a deep male voice for Kenpachi
    if (pitch < 0.8) {
      const voices = window.speechSynthesis.getVoices();
      const deep = voices.find(v => /male|deep|daniel|google uk english male|david/i.test(v.name));
      if (deep) utter.voice = deep;
    }

    utter.onend = () => { if (callback) callback(); };
    utter.onerror = () => { if (callback) callback(); };
    window.speechSynthesis.speak(utter);
  }

  function speakGradual(text, startPitch, endPitch, rate, callback) {
    // Split text into words and gradually change pitch
    const words = text.split(' ');
    let i = 0;
    function speakNext() {
      if (i >= words.length) { if (callback) callback(); return; }
      const progress = i / words.length;
      const pitch = startPitch + (endPitch - startPitch) * progress;
      const word = words[i];
      i++;
      speak(word, pitch, rate, speakNext);
    }
    speakNext();
  }

  // ── Particle System ────────────────────────────────────────────────────
  class Particle {
    constructor(x, y, color, vx, vy, size, life) {
      this.x = x;
      this.y = y;
      this.color = color;
      this.vx = vx;
      this.vy = vy;
      this.size = size;
      this.life = life;
      this.maxLife = life;
      this.alpha = 1;
    }

    update(dt) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.life -= dt;
      this.alpha = Math.max(0, this.life / this.maxLife);
    }

    draw(ctx) {
      ctx.save();
      ctx.globalAlpha = this.alpha;
      ctx.fillStyle = this.color;
      ctx.shadowBlur = 10;
      ctx.shadowColor = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function initParticles() {
    particleCanvas = document.getElementById('cinema-particles');
    if (!particleCanvas) return;
    particleCtx = particleCanvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
  }

  function resizeCanvas() {
    if (!particleCanvas) return;
    particleCanvas.width = window.innerWidth;
    particleCanvas.height = window.innerHeight;
  }

  function spawnParticles(cx, cy, count, color, speed, sizeRange, life) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speedVal = speed * (0.3 + Math.random() * 0.7);
      const vx = Math.cos(angle) * speedVal;
      const vy = Math.sin(angle) * speedVal;
      const size = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
      particles.push(new Particle(cx, cy, color, vx, vy, size, life));
    }
  }

  function spawnOrbitalParticles(cx, cy, count, color, radius, life) {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const r = radius + (Math.random() - 0.5) * 20;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      const speed = 30 + Math.random() * 40;
      const vx = Math.cos(angle + Math.PI / 2) * speed;
      const vy = Math.sin(angle + Math.PI / 2) * speed;
      particles.push(new Particle(x, y, color, vx, vy, 1.5 + Math.random() * 2, life));
    }
  }

  function spawnConvergingParticles(cx, cy, count, color, life) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 200 + Math.random() * 300;
      const x = cx + Math.cos(angle) * dist;
      const y = cy + Math.sin(angle) * dist;
      const dx = cx - x;
      const dy = cy - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const speed = 150 + Math.random() * 100;
      particles.push(new Particle(x, y, color, (dx / d) * speed, (dy / d) * speed, 2 + Math.random() * 2, life));
    }
  }

  function spawnShockwave(cx, cy, color) {
    const el = document.createElement('div');
    el.className = 'cinema-shockwave';
    if (color === 'purple') el.classList.add('kenpachi');
    el.style.left = cx + 'px';
    el.style.top = cy + 'px';
    el.style.transform = 'translate(-50%, -50%)';
    const overlay = document.getElementById('cinema-overlay');
    if (overlay) overlay.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  function spawnFlash(color) {
    const el = document.createElement('div');
    el.className = 'cinema-flash';
    if (color === 'purple') el.classList.add('kenpachi');
    const overlay = document.getElementById('cinema-overlay');
    if (overlay) overlay.appendChild(el);
    setTimeout(() => el.remove(), 600);
  }

  function renderParticles() {
    if (!particleCtx) return;
    particleCtx.clearRect(0, 0, particleCanvas.width, particleCanvas.height);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.update(0.016);
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.draw(particleCtx);
    }

    if (particles.length > 0 || isTransitioning) {
      animFrame = requestAnimationFrame(renderParticles);
    }
  }

  // ── DOM Helpers ────────────────────────────────────────────────────────
  function $(id) { return document.getElementById(id); }

  function setOverlayClass(cls) {
    const overlay = $('cinema-overlay');
    if (!overlay) return;
    overlay.className = 'cinema-overlay';
    if (cls) overlay.classList.add(cls);
  }

  function showText(text) {
    const el = $('cinema-text');
    if (!el) return;
    el.textContent = text;
    el.classList.add('visible');
  }

  function hideText() {
    const el = $('cinema-text');
    if (el) el.classList.remove('visible');
  }

  function setOrbState(cls) {
    const orb = $('cinema-orb');
    if (!orb) return;
    orb.className = 'cinema-orb';
    if (cls) orb.classList.add(cls);
  }

  function setModeLabel(text) {
    const label = $('mode-label');
    if (label) label.textContent = text;
  }

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // ── PHASE 1: FREEZE ───────────────────────────────────────────────────
  async function phase1_Freeze() {
    showText('Switching.');
    SFX.freeze();
    await delay(600);
  }

  // ── PHASE 2: ENERGY CONCENTRATION ─────────────────────────────────────
  async function phase2_Concentrate(isToKenpachi) {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const color = isToKenpachi ? '#00e5ff' : '#8a2be2';

    // Spawn converging particles
    spawnConvergingParticles(cx, cy, 60, color, 1.5);
    renderParticles();

    // Compress the orb
    setOrbState('compressing');
    SFX.compress();
    showText(isToKenpachi ? 'CONCENTRATING' : 'CONCENTRATING');

    await delay(800);
  }

  // ── PHASE 3: VOICE TRANSFORMATION ─────────────────────────────────────
  async function phase3_VoiceTransform(isToKenpachi) {
    if (isToKenpachi) {
      await new Promise(resolve => {
        speakGradual('Switching.', 1.4, 0.6, 0.9, resolve);
      });
    } else {
      await new Promise(resolve => {
        speakGradual('Switching.', 0.6, 1.4, 1.1, resolve);
      });
    }
  }

  // ── PHASE 4: CORE BLAST ──────────────────────────────────────────────
  async function phase4_Blast(isToKenpachi) {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    hideText();
    setOrbState('blast');
    SFX.blast();

    // Shockwave + flash
    spawnShockwave(cx, cy, isToKenpachi ? 'blue' : 'purple');
    await delay(100);
    spawnFlash(isToKenpachi ? 'blue' : 'purple');

    // Burst particles
    spawnParticles(cx, cy, 150, isToKenpachi ? '#00e5ff' : '#8a2be2', 300, [1, 4], 1.2);
    spawnParticles(cx, cy, 80, '#ffffff', 200, [0.5, 2], 0.8);

    await delay(400);
  }

  // ── PHASE 5: BLACK SCREEN ────────────────────────────────────────────
  async function phase5_Blackout() {
    particles = [];
    hideText();
    setOrbState('');
    await delay(400);
  }

  // ── PHASE 6: AWAKEN ──────────────────────────────────────────────────
  async function phase6_Awaken(isToKenpachi) {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    // Switch theme class
    if (isToKenpachi) {
      setOverlayClass('active kenpachi-cinema');
      setOrbState('kenpachi awakening');
    } else {
      setOverlayClass('active');
      setOrbState('awakening');
    }

    SFX.awaken();

    // Spawn awakening particles
    const color = isToKenpachi ? '#8a2be2' : '#00e5ff';
    spawnOrbitalParticles(cx, cy, 40, color, 100, 2);
    spawnParticles(cx, cy, 30, color, 80, [1, 3], 1.5);
    renderParticles();

    await delay(1000);
  }

  // ── PHASE 7: VOICE ───────────────────────────────────────────────────
  async function phase7_Voice(isToKenpachi) {
    if (isToKenpachi) {
      await new Promise(resolve => {
        speak('Hehehe...', 0.4, 0.7, () => {
          setTimeout(() => {
            speak('Finally... my turn.', 0.35, 0.75, resolve);
          }, 600);
        });
      });
      SFX.kenpachiVoice();
    } else {
      await new Promise(resolve => {
        speak('Welcome back.', 1.5, 1.0, resolve);
      });
      SFX.kookieReturn();
    }
    await delay(300);
  }

  // ── PHASE 8: UI REBUILD ──────────────────────────────────────────────
  async function phase8_UIRebuild(isToKenpachi) {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const color = isToKenpachi ? '#8a2be2' : '#00e5ff';

    // Final orbital ring burst
    spawnOrbitalParticles(cx, cy, 60, color, 120, 1.5);
    spawnParticles(cx, cy, 40, color, 60, [1, 2.5], 2);
    renderParticles();

    // Update body theme
    if (isToKenpachi) {
      document.body.classList.add('kenpachi-mode');
      setModeLabel('KENPACHI');
    } else {
      document.body.classList.remove('kenpachi-mode');
      setModeLabel('KOOKIE');
    }

    // Fade out overlay
    await delay(800);

    const overlay = $('cinema-overlay');
    if (overlay) {
      overlay.style.transition = 'opacity 0.6s ease';
      overlay.style.opacity = '0';
      await delay(600);
      overlay.classList.remove('active');
      overlay.style.opacity = '';
      overlay.style.transition = '';
    }

    // Clear particles
    particles = [];
    if (animFrame) cancelAnimationFrame(animFrame);

    // Update mode indicator
    const modeOrb = $('mode-orb-mini');
    if (modeOrb) {
      modeOrb.style.transform = 'scale(1.5)';
      setTimeout(() => { modeOrb.style.transform = ''; }, 300);
    }

    currentMode = isToKenpachi ? 'kenpachi' : 'kookie';
    isTransitioning = false;

    console.log(`[MODE-SWITCH] Mode changed to: ${currentMode.toUpperCase()}`);
  }

  // ── MAIN TRANSITION ENTRY ─────────────────────────────────────────────
  async function switchMode(targetMode) {
    if (isTransitioning) return;
    if (currentMode === targetMode) return;

    isTransitioning = true;
    const isToKenpachi = targetMode === 'kenpachi';

    // Show overlay
    const overlay = $('cinema-overlay');
    if (!overlay) { isTransitioning = false; return; }

    overlay.classList.add('active');
    overlay.style.opacity = '1';
    setOverlayClass('active');
    setOrbState('');
    resizeCanvas();
    initParticles();

    // Kick off particle render loop
    animFrame = requestAnimationFrame(renderParticles);

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    // Spawn initial particles
    const initColor = isToKenpachi ? '#00e5ff' : '#8a2be2';
    spawnOrbitalParticles(cx, cy, 30, initColor, 80, 2);
    renderParticles();

    try {
      // PHASE 1: FREEZE
      await phase1_Freeze();

      // PHASE 2: CONCENTRATE
      await phase2_Concentrate(isToKenpachi);

      // PHASE 3: VOICE TRANSFORM (parallel with phase 4 prep)
      const voicePromise = phase3_VoiceTransform(isToKenpachi);

      // PHASE 4: BLAST
      await delay(200);
      await phase4_Blast(isToKenpachi);

      // Wait for voice
      await voicePromise;

      // PHASE 5: BLACKOUT
      await phase5_Blackout();

      // PHASE 6: AWAKEN
      await phase6_Awaken(isToKenpachi);

      // PHASE 7: VOICE
      await phase7_Voice(isToKenpachi);

      // PHASE 8: UI REBUILD
      await phase8_UIRebuild(isToKenpachi);

    } catch (err) {
      console.error('[MODE-SWITCH] Error:', err);
      // Fallback: just switch
      if (isToKenpachi) {
        document.body.classList.add('kenpachi-mode');
        setModeLabel('KENPACHI');
      } else {
        document.body.classList.remove('kenpachi-mode');
        setModeLabel('KOOKIE');
      }
      overlay.classList.remove('active');
      currentMode = targetMode;
      isTransitioning = false;
      particles = [];
    }
  }

  // ── PUBLIC API ─────────────────────────────────────────────────────────
  return {
    init() {
      initParticles();

      // Mode switch button
      const btn = $('mode-switch-btn');
      if (btn) {
        btn.addEventListener('click', () => {
          const target = currentMode === 'kookie' ? 'kenpachi' : 'kookie';
          switchMode(target);
        });
      }

      // Keyboard shortcut: Ctrl+Shift+M
      document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
          e.preventDefault();
          const target = currentMode === 'kookie' ? 'kenpachi' : 'kookie';
          switchMode(target);
        }
      });

      // Listen for mode commands in chat
      window.addEventListener('kookie-mode-command', (e) => {
        const cmd = (e.detail || '').toLowerCase().trim();
        if (cmd === 'kenpachi') {
          switchMode('kenpachi');
        } else if (cmd === 'kookie') {
          switchMode('kookie');
        }
      });

      console.log('[MODE-SWITCH] Initialized. Say "Kenpachi" or "Kookie" to switch modes.');
    },

    switchTo: switchMode,
    getCurrentMode: () => currentMode,
    isTransitioning: () => isTransitioning,
  };
})();

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  ModeSwitch.init();
});
