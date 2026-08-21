/* ============================================================================
   ORB RENDERER — GPU-like Particle Orb for AI Core
   Canvas-based volumetric orb with breathing, particles, neural energy
   Supports Kookie (blue) and Kenpachi (purple) modes
   ============================================================================ */

class OrbRenderer {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.particles = [];
    this.neuralParticles = [];
    this.orbitalParticles = [];
    this.trailParticles = [];
    this.running = false;
    this.time = 0;

    // Mode: 'kookie' | 'kenpachi' | 'transition'
    this.mode = 'kookie';
    this.breathAmount = 0;
    this.coreIntensity = 1;
    this.compression = 1; // 1 = normal, 0 = fully compressed
    this.flashIntensity = 0;
    this.shockwaveScale = 0;
    this.distortionAmount = 0;

    // Color schemes
    this.colors = {
      kookie: {
        core: [79, 195, 247],     // #4fc3f7
        glow: [2, 136, 209],      // #0288d1
        inner: [129, 212, 250],   // #81d4fa
        particle: [179, 229, 252],
        neural: [41, 182, 246],
      },
      kenpachi: {
        core: [156, 39, 176],     // #9c27b0
        glow: [123, 31, 162],     // #7b1fa2
        inner: [234, 128, 252],   // #ea80fc
        particle: [206, 147, 216],
        neural: [149, 117, 205],
      }
    };

    this.currentColors = { ...this.colors.kookie };
    this.targetColors = { ...this.colors.kookie };

    this._initParticles();
    this._resize();
  }

  _resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.scale(dpr, dpr);
    this.w = rect.width;
    this.h = rect.height;
    this.cx = this.w / 2;
    this.cy = this.h / 2;
  }

  _initParticles() {
    // Ambient floating particles
    for (let i = 0; i < 40; i++) {
      this.particles.push(this._createParticle());
    }
    // Neural energy particles (move toward/away from core)
    for (let i = 0; i < 12; i++) {
      this.neuralParticles.push(this._createNeuralParticle());
    }
    // Orbital particles
    for (let i = 0; i < 6; i++) {
      this.orbitalParticles.push({
        angle: (Math.PI * 2 * i) / 6,
        radius: 35 + Math.random() * 20,
        speed: 0.008 + Math.random() * 0.012,
        size: 1.5 + Math.random() * 2,
        opacity: 0.4 + Math.random() * 0.4,
      });
    }
    // Light trail particles
    for (let i = 0; i < 8; i++) {
      this.trailParticles.push({
        angle: Math.random() * Math.PI * 2,
        radius: 20 + Math.random() * 30,
        speed: 0.015 + Math.random() * 0.02,
        length: 8 + Math.random() * 15,
        opacity: 0.2 + Math.random() * 0.3,
      });
    }
  }

  _createParticle() {
    return {
      x: Math.random() * 200 - 100,
      y: Math.random() * 200 - 100,
      vx: (Math.random() - 0.5) * 0.3,
      vy: (Math.random() - 0.5) * 0.3,
      size: 0.8 + Math.random() * 2.5,
      opacity: 0.15 + Math.random() * 0.5,
      life: Math.random(),
      speed: 0.003 + Math.random() * 0.008,
    };
  }

  _createNeuralParticle() {
    const angle = Math.random() * Math.PI * 2;
    const dist = 40 + Math.random() * 50;
    return {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      targetDist: dist,
      angle: angle,
      size: 1 + Math.random() * 2,
      opacity: 0.3 + Math.random() * 0.4,
      pulse: Math.random() * Math.PI * 2,
      pulseSpeed: 0.02 + Math.random() * 0.03,
    };
  }

  setMode(mode, animated = true) {
    this.mode = mode;
    this.targetColors = { ...this.colors[mode] };
    if (!animated) {
      this.currentColors = { ...this.colors[mode] };
    }
  }

  _lerpColor(a, b, t) {
    return a.map((v, i) => Math.round(v + (b[i] - v) * t));
  }

  _colorStr(arr, alpha = 1) {
    return `rgba(${arr[0]},${arr[1]},${arr[2]},${alpha})`;
  }

  start() {
    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
  }

  _loop() {
    if (!this.running) return;
    this.time += 0.016;
    this._update();
    this._draw();
    requestAnimationFrame(() => this._loop());
  }

  _update() {
    // Smooth color transition
    const lerpSpeed = 0.02;
    for (const key of Object.keys(this.currentColors)) {
      this.currentColors[key] = this._lerpColor(
        this.currentColors[key],
        this.targetColors[key],
        lerpSpeed
      );
    }

    // Breathing animation
    this.breathAmount = Math.sin(this.time * 1.8) * 0.5 + 0.5;

    // Update particles
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.life += p.speed;
      if (p.life > 1) {
        p.life = 0;
        p.x = Math.random() * 200 - 100;
        p.y = Math.random() * 200 - 100;
      }
      // Gentle pull toward center
      const dist = Math.sqrt(p.x * p.x + p.y * p.y);
      if (dist > 70) {
        p.vx -= p.x * 0.0003;
        p.vy -= p.y * 0.0003;
      }
    }

    // Neural particles
    for (const n of this.neuralParticles) {
      n.pulse += n.pulseSpeed;
      const wave = Math.sin(n.pulse) * 15;
      const targetR = n.targetDist * this.compression + wave;
      n.x = Math.cos(n.angle) * targetR;
      n.y = Math.sin(n.angle) * targetR;
      n.angle += 0.003;
    }

    // Orbital particles
    for (const o of this.orbitalParticles) {
      o.angle += o.speed * this.coreIntensity;
    }

    // Trail particles
    for (const t of this.trailParticles) {
      t.angle += t.speed * this.coreIntensity;
    }
  }

  _draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.cx, this.cy);

    // Compression effect
    const compScale = 0.5 + this.compression * 0.5;
    ctx.scale(compScale, compScale);

    // Volumetric outer glow
    const outerGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, 80);
    const glowAlpha = 0.08 + this.breathAmount * 0.06;
    outerGlow.addColorStop(0, this._colorStr(this.currentColors.glow, glowAlpha));
    outerGlow.addColorStop(0.5, this._colorStr(this.currentColors.glow, glowAlpha * 0.3));
    outerGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = outerGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 80, 0, Math.PI * 2);
    ctx.fill();

    // Mid glow ring
    const midGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, 50);
    const midAlpha = 0.15 + this.breathAmount * 0.1;
    midGlow.addColorStop(0, this._colorStr(this.currentColors.inner, midAlpha));
    midGlow.addColorStop(0.6, this._colorStr(this.currentColors.core, midAlpha * 0.4));
    midGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = midGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 50, 0, Math.PI * 2);
    ctx.fill();

    // Neural particles (lines toward core)
    ctx.strokeStyle = this._colorStr(this.currentColors.neural, 0.15);
    ctx.lineWidth = 0.5;
    for (const n of this.neuralParticles) {
      ctx.beginPath();
      ctx.moveTo(n.x * 0.3, n.y * 0.3);
      ctx.lineTo(n.x, n.y);
      ctx.stroke();
    }

    // Neural particles (dots)
    for (const n of this.neuralParticles) {
      const alpha = n.opacity * (0.5 + Math.sin(n.pulse) * 0.5);
      ctx.fillStyle = this._colorStr(this.currentColors.neural, alpha);
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Orbital particles with trails
    for (const o of this.orbitalParticles) {
      const ox = Math.cos(o.angle) * o.radius;
      const oy = Math.sin(o.angle) * o.radius;
      ctx.fillStyle = this._colorStr(this.currentColors.particle, o.opacity);
      ctx.beginPath();
      ctx.arc(ox, oy, o.size, 0, Math.PI * 2);
      ctx.fill();

      // Trail
      ctx.strokeStyle = this._colorStr(this.currentColors.particle, o.opacity * 0.3);
      ctx.lineWidth = o.size * 0.6;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      const trailLen = 6;
      ctx.lineTo(
        Math.cos(o.angle - o.speed * trailLen) * o.radius,
        Math.sin(o.angle - o.speed * trailLen) * o.radius
      );
      ctx.stroke();
    }

    // Light trail particles
    for (const t of this.trailParticles) {
      const tx = Math.cos(t.angle) * t.radius;
      const ty = Math.sin(t.angle) * t.radius;
      const gradient = ctx.createLinearGradient(
        tx, ty,
        Math.cos(t.angle - 0.3) * (t.radius + t.length),
        Math.sin(t.angle - 0.3) * (t.radius + t.length)
      );
      gradient.addColorStop(0, this._colorStr(this.currentColors.core, t.opacity));
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(
        Math.cos(t.angle - 0.3) * (t.radius + t.length),
        Math.sin(t.angle - 0.3) * (t.radius + t.length)
      );
      ctx.stroke();
    }

    // Inner core (bright center)
    const coreRadius = 10 + this.breathAmount * 3;
    const coreGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadius);
    coreGlow.addColorStop(0, this._colorStr([255, 255, 255], 0.9 * this.coreIntensity));
    coreGlow.addColorStop(0.3, this._colorStr(this.currentColors.inner, 0.7 * this.coreIntensity));
    coreGlow.addColorStop(0.7, this._colorStr(this.currentColors.core, 0.4 * this.coreIntensity));
    coreGlow.addColorStop(1, this._colorStr(this.currentColors.glow, 0));
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, coreRadius, 0, Math.PI * 2);
    ctx.fill();

    // Floating particles (ambient)
    for (const p of this.particles) {
      const alpha = p.opacity * (1 - p.life) * this.coreIntensity;
      if (alpha > 0.01) {
        ctx.fillStyle = this._colorStr(this.currentColors.particle, alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Procedural shader-like movement (subtle noise on core edge)
    const noisePoints = 24;
    ctx.strokeStyle = this._colorStr(this.currentColors.core, 0.12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= noisePoints; i++) {
      const angle = (Math.PI * 2 * i) / noisePoints;
      const noise = Math.sin(angle * 3 + this.time * 2) * 3 +
                    Math.cos(angle * 5 - this.time * 1.5) * 2;
      const r = coreRadius + 8 + noise;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.restore();
  }

  // ── Flash effect ──────────────────────────────────────────────────────
  triggerFlash(intensity = 1, color = 'blue') {
    this.flashIntensity = intensity;
    const flashEl = document.getElementById('transition-flash');
    if (color === 'purple') {
      flashEl.style.background = `radial-gradient(circle at 50% 50%, rgba(156,39,176,${intensity * 0.9}), rgba(0,0,0,0) 70%)`;
    } else {
      flashEl.style.background = `radial-gradient(circle at 50% 50%, rgba(79,195,247,${intensity * 0.9}), rgba(0,0,0,0) 70%)`;
    }
    flashEl.style.opacity = '1';
    setTimeout(() => { flashEl.style.opacity = '0'; }, 200);
  }

  triggerShockwave(color = 'blue') {
    const sw = document.getElementById('transition-shockwave');
    if (color === 'purple') {
      sw.style.borderColor = 'rgba(156,39,176,0.8)';
    } else {
      sw.style.borderColor = 'rgba(79,195,247,0.8)';
    }
    sw.style.transition = 'transform 0.6s ease-out, opacity 0.6s ease-out';
    sw.style.transform = 'translate(-50%,-50%) scale(0)';
    sw.style.opacity = '1';
    requestAnimationFrame(() => {
      sw.style.transform = 'translate(-50%,-50%) scale(80)';
      sw.style.opacity = '0';
    });
  }

  destroy() {
    this.running = false;
  }
}

window.OrbRenderer = OrbRenderer;
