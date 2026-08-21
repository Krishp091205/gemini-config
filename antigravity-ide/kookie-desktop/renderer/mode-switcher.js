/* ============================================================================
   MODE SWITCHER — Cinematic 8-Phase Transition System
   Handles Kookie <-> Kenpachi identity transformations
   ============================================================================ */

class ModeSwitcher {
  constructor(orbRenderer, voice, engine) {
    this.orb = orbRenderer;
    this.voice = voice;
    this.engine = engine;
    this.currentMode = 'kookie';
    this.isTransitioning = false;
    this.overlay = document.getElementById('transition-overlay');
    this.core = document.getElementById('transition-core');
    this.kenpachiUI = document.getElementById('kenpachi-ui');
    this.modeLabel = document.getElementById('mode-label');
    this.svg = document.getElementById('kookie-svg');
    this.speechBubble = document.getElementById('speech-bubble');

    this._queue = [];
  }

  get isActive() { return this.isTransitioning; }

  // ── Public API ──────────────────────────────────────────────────────
  async switchTo(targetMode) {
    if (this.isTransitioning) return;
    if (this.currentMode === targetMode) return;

    this.isTransitioning = true;

    if (targetMode === 'kenpachi') {
      await this._kookieToKenpachi();
    } else {
      await this._kenpachiToKookie();
    }

    this.currentMode = targetMode;
    this.isTransitioning = false;
  }

  // ──────────────────────────────────────────────────────────────────────
  // KOOKIE → KENPACHI  (8 phases)
  // ──────────────────────────────────────────────────────────────────────
  async _kookieToKenpachi() {
    // PHASE 1: Freeze
    await this._phase1_Freeze();

    // PHASE 2: Energy Concentration
    await this._phase2_Concentrate('blue');

    // PHASE 3: Voice Transformation (mid-transition)
    this.voice.startTransition('to-kenpachi');

    // PHASE 4: Blue Core Blast
    await this._phase4_CoreBlast('blue');

    // PHASE 5: Total Black
    await this._phase5_Blackout();

    // PHASE 6: Kenpachi Awakens
    await this._phase6_Awaken('purple');

    // PHASE 7: Kenpachi Voice
    await this._phase7_VoiceReveal('kenpachi');

    // PHASE 8: Kenpachi UI
    await this._phase8_RebuildUI('kenpachi');
  }

  // ──────────────────────────────────────────────────────────────────────
  // KENPACHI → KOOKIE  (reverse)
  // ──────────────────────────────────────────────────────────────────────
  async _kenpachiToKookie() {
    // PHASE 1: Freeze
    await this._phase1_Freeze();

    // PHASE 2: Energy Concentration (purple)
    await this._phase2_Concentrate('purple');

    // PHASE 3: Voice Transformation
    this.voice.startTransition('to-kookie');

    // PHASE 4: Purple Core Blast
    await this._phase4_CoreBlast('purple');

    // PHASE 5: Total Black
    await this._phase5_Blackout();

    // PHASE 6: Kookie Awakens (blue point)
    await this._phase6_Awaken('blue');

    // PHASE 7: Kookie Voice
    await this._phase7_VoiceReveal('kookie');

    // PHASE 8: Kookie UI
    await this._phase8_RebuildUI('kookie');
  }

  // ──────────────────────────────────────────────────────────────────────
  // INDIVIDUAL PHASES
  // ──────────────────────────────────────────────────────────────────────

  // PHASE 1 — Freeze: orb stops, particles slow, interface dims
  async _phase1_Freeze() {
    this.engine.setState('transitioning');
    this.orb.coreIntensity = 0.3;
    this.orb.compression = 1;

    // Slow down all particle motion
    for (const p of this.orb.particles) {
      p.vx *= 0.1;
      p.vy *= 0.1;
    }

    // Say "Switching."
    this.voice.sayTransition('Switching.');
    this._showBubble('Switching.');

    await this._wait(1200);
  }

  // PHASE 2 — Energy Concentration: particles converge, core compresses
  async _phase2_Concentrate(color) {
    // Particles rush toward core
    for (const p of this.orb.particles) {
      const angle = Math.atan2(p.y, p.x);
      const speed = 2 + Math.random() * 3;
      p.vx = -Math.cos(angle) * speed;
      p.vy = -Math.sin(angle) * speed;
    }
    for (const n of this.orb.neuralParticles) {
      n.targetDist = 5;
    }

    // Compression animation
    const startTime = Date.now();
    const duration = 1400;
    const animate = () => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(elapsed / duration, 1);
      // Ease-in compression
      this.orb.compression = 1 - t * 0.7;
      this.orb.coreIntensity = 0.3 + t * 2.5;
      if (t < 1) requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);

    // Energy rings visual effect
    this._spawnEnergyRings(color, 4);

    await this._wait(duration + 200);
  }

  // PHASE 4 — Core Blast: explosion + shockwave + flash
  async _phase4_CoreBlast(color) {
    // Max energy right before blast
    this.orb.coreIntensity = 4;
    this.orb.compression = 0.2;

    await this._wait(150);

    // BURST
    this.orb.triggerFlash(1, color);
    this.orb.triggerShockwave(color);
    this.orb.coreIntensity = 0;

    // Screen shake effect
    this._screenShake();

    await this._wait(400);

    // Full screen flash
    this.overlay.classList.add('active');
    this.overlay.style.opacity = '1';
    this.core.style.background = color === 'purple'
      ? 'radial-gradient(circle, rgba(156,39,176,1), rgba(79,195,247,0.3) 40%, transparent 70%)'
      : 'radial-gradient(circle, rgba(79,195,247,1), rgba(156,39,176,0.3) 40%, transparent 70%)';
    this.core.style.width = '400vmax';
    this.core.style.height = '400vmax';
    this.core.style.boxShadow = color === 'purple'
      ? '0 0 120px 60px rgba(156,39,176,0.8)'
      : '0 0 120px 60px rgba(79,195,247,0.8)';

    await this._wait(350);
  }

  // PHASE 5 — Total Black
  async _phase5_Blackout() {
    // Everything fades to pure black
    this.overlay.style.background = '#000';
    this.core.style.opacity = '0';
    this.core.style.width = '4px';
    this.core.style.height = '4px';

    await this._wait(400);
  }

  // PHASE 6 — Awaken: tiny point expands into full orb
  async _phase6_Awaken(color) {
    const targetColor = color === 'purple' ? 'kenpachi' : 'kookie';
    this.orb.setMode(targetColor, false);
    this.orb.compression = 0;
    this.orb.coreIntensity = 0;

    // Tiny point appears
    this.core.style.opacity = '1';
    this.core.style.transition = 'none';
    this.core.style.width = '2px';
    this.core.style.height = '2px';
    this.core.style.background = color === 'purple'
      ? 'radial-gradient(circle, #ea80fc, #7b1fa2 60%, transparent)'
      : 'radial-gradient(circle, #81d4fa, #0288d1 60%, transparent)';
    this.core.style.boxShadow = color === 'purple'
      ? '0 0 20px #9c27b0'
      : '0 0 20px #4fc3f7';

    await this._wait(200);

    // Expand to full core
    const expandDuration = 1200;
    this.core.style.transition = `width ${expandDuration}ms cubic-bezier(0.16,1,0.3,1), height ${expandDuration}ms cubic-bezier(0.16,1,0.3,1), box-shadow ${expandDuration}ms ease`;
    this.core.style.width = '200px';
    this.core.style.height = '200px';
    this.core.style.boxShadow = color === 'purple'
      ? '0 0 80px 20px rgba(156,39,176,0.6), 0 0 160px 40px rgba(123,31,162,0.3)'
      : '0 0 80px 20px rgba(79,195,247,0.6), 0 0 160px 40px rgba(2,136,209,0.3)';

    // Fade orb renderer back in
    const orbStart = Date.now();
    const orbAnimate = () => {
      const t = Math.min((Date.now() - orbStart) / expandDuration, 1);
      this.orb.compression = t;
      this.orb.coreIntensity = t * 1.2;
      if (t < 1) requestAnimationFrame(orbAnimate);
    };
    requestAnimationFrame(orbAnimate);

    await this._wait(expandDuration + 100);

    // Fade out overlay core, let orb renderer take over
    this.core.style.transition = 'opacity 0.5s';
    this.core.style.opacity = '0';

    this.orb.compression = 1;
    this.orb.coreIntensity = 1;
    this.orb.setMode(targetColor, true);
  }

  // PHASE 7 — Voice Reveal
  async _phase7_VoiceReveal(targetMode) {
    this.voice.finishTransition(targetMode);
    await this._wait(300);
  }

  // PHASE 8 — Rebuild UI
  async _phase8_RebuildUI(targetMode) {
    // Fade out overlay
    this.overlay.style.transition = 'opacity 0.6s';
    this.overlay.style.opacity = '0';
    await this._wait(600);
    this.overlay.classList.remove('active');
    this.overlay.style.transition = 'opacity 0.1s';

    if (targetMode === 'kenpachi') {
      // Show Kenpachi UI
      this.kenpachiUI.classList.add('active');
      this.svg.classList.add('hidden');
      this.modeLabel.textContent = 'K E N P A C H I';
      this.modeLabel.classList.add('kenpachi');
      this.speechBubble.classList.add('kenpachi-bubble');

      // Say lines
      await this._wait(400);
      this._showBubble('Hehehe...');
      this.voice.sayKenpachi('Hehehe...');
      await this._wait(1800);

      this._showBubble('Finally... my turn.');
      this.voice.sayKenpachi('Finally... my turn.');
      await this._wait(2000);
      this._hideBubble();

    } else {
      // Show Kookie UI
      this.kenpachiUI.classList.remove('active');
      this.svg.classList.remove('hidden');
      this.modeLabel.textContent = 'K O O K I E';
      this.modeLabel.classList.remove('kenpachi');
      this.speechBubble.classList.remove('kenpachi-bubble');

      await this._wait(400);
      this._showBubble('Welcome back.');
      this.voice.sayKookie('Welcome back.');
      await this._wait(2000);
      this._hideBubble();
    }

    this.engine.setState('idle');
  }

  // ── Utility ──────────────────────────────────────────────────────────
  _wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  _showBubble(text) {
    this.speechBubble.textContent = text;
    this.speechBubble.classList.add('visible');
  }

  _hideBubble() {
    this.speechBubble.classList.remove('visible');
  }

  _screenShake() {
    const stage = document.getElementById('kookie-stage');
    stage.style.transition = 'none';
    let shakes = 0;
    const interval = setInterval(() => {
      const x = (Math.random() - 0.5) * 8;
      const y = (Math.random() - 0.5) * 6;
      stage.style.transform = `translate(${x}px, ${y}px)`;
      shakes++;
      if (shakes > 8) {
        clearInterval(interval);
        stage.style.transform = '';
      }
    }, 50);
  }

  _spawnEnergyRings(color, count) {
    const container = document.getElementById('particles');
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        const ring = document.createElement('div');
        ring.style.cssText = `
          position: absolute; left: 50%; top: 50%;
          width: 10px; height: 10px; border-radius: 50%;
          border: 2px solid ${color === 'purple' ? 'rgba(156,39,176,0.6)' : 'rgba(79,195,247,0.6)'};
          transform: translate(-50%, -50%) scale(0);
          pointer-events: none;
          transition: transform 0.6s ease-out, opacity 0.6s ease-out;
        `;
        container.appendChild(ring);
        requestAnimationFrame(() => {
          ring.style.transform = 'translate(-50%, -50%) scale(20)';
          ring.style.opacity = '0';
        });
        setTimeout(() => ring.remove(), 700);
      }, i * 150);
    }
  }
}

window.ModeSwitcher = ModeSwitcher;
