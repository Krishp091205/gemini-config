/* ============================================================================
   KOOKIE — MOVEMENT ENGINE
   Physics-based smooth desktop movement: acceleration, deceleration, boundaries
   ============================================================================ */

class KookieMovement {
  constructor() {
    this.screenW = window.screen.width;
    this.screenH = window.screen.height;
    this.workH   = window.screen.availHeight;

    // Current actual screen position (top-left of the window)
    this.currentX = this.screenW - 220;
    this.currentY = this.workH   - 240;

    // Physics state
    this.targetX  = this.currentX;
    this.targetY  = this.currentY;
    this.velX     = 0;
    this.velY     = 0;

    // Configuration
    this.WINDOW_W = 200;
    this.WINDOW_H = 220;
    this.MARGIN   = 20;          // Stay this far from screen edges
    this.SPEED    = 0.08;        // Lerp factor (0.04 = slow, 0.15 = snappy)
    this.IDLE_MIN_WAIT = 12000;  // ms minimum between idle wanders
    this.IDLE_MAX_WAIT = 45000;  // ms maximum between idle wanders

    this.isMoving     = false;
    this.isFacing     = 'right'; // 'left' | 'right'
    this._idleTimer   = null;
    this._raf         = null;
    this._onArrived   = null;
    this._onFaceChange = null;

    // Get real screen size from main
    if (window.kookieAPI) {
      window.kookieAPI.getScreen().then(({ width, height }) => {
        this.screenW = width;
        this.screenH = height;
        this.workH   = height;
        this.currentX = width - 220;
        this.currentY = height - 240;
        this.targetX  = this.currentX;
        this.targetY  = this.currentY;
      });

      window.kookieAPI.onScreenSize(({ width, height }) => {
        this.screenW = width;
        this.screenH = height;
        this.workH   = height;
      });
    }
  }

  // ── Register callbacks ────────────────────────────────────────────────────
  onArrived(cb)    { this._onArrived    = cb; }
  onFaceChange(cb) { this._onFaceChange = cb; }

  // ── Start movement loop ───────────────────────────────────────────────────
  start() {
    this._loop();
    this._scheduleIdleWander();
  }

  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._idleTimer) clearTimeout(this._idleTimer);
  }

  // ── Move to a specific screen position ───────────────────────────────────
  moveTo(x, y, onArrived = null) {
    // Clamp within screen bounds
    x = Math.max(this.MARGIN, Math.min(x, this.screenW - this.WINDOW_W - this.MARGIN));
    y = Math.max(this.MARGIN, Math.min(y, this.workH   - this.WINDOW_H - this.MARGIN));

    // Determine facing direction based on horizontal movement
    const dx = x - this.currentX;
    if (Math.abs(dx) > 10) {
      const newFace = dx > 0 ? 'right' : 'left';
      if (newFace !== this.isFacing) {
        this.isFacing = newFace;
        if (this._onFaceChange) this._onFaceChange(newFace);
      }
    }

    this.targetX   = x;
    this.targetY   = y;
    this.isMoving  = true;
    this._onArrived = onArrived;
  }

  // ── Move toward an offset from current position ───────────────────────────
  nudge(dx, dy, onArrived = null) {
    this.moveTo(this.currentX + dx, this.currentY + dy, onArrived);
  }

  // ── Return to home (bottom-right corner) ─────────────────────────────────
  goHome() {
    const hx = this.screenW - this.WINDOW_W - this.MARGIN;
    const hy = this.workH   - this.WINDOW_H - this.MARGIN;
    this.moveTo(hx, hy);
  }

  // ── Walk to bottom edge center (greeting position) ────────────────────────
  goToCenter() {
    const cx = (this.screenW / 2) - (this.WINDOW_W / 2);
    const cy = this.workH - this.WINDOW_H - this.MARGIN;
    this.moveTo(cx, cy);
  }

  // ── Idle random wander ────────────────────────────────────────────────────
  idleWander() {
    // Pick a random position along the bottom third of the screen
    const bottomZoneH = this.workH * 0.35;
    const rx = this.MARGIN + Math.random() * (this.screenW - this.WINDOW_W - this.MARGIN * 2);
    const ry = this.workH - bottomZoneH + Math.random() * (bottomZoneH - this.WINDOW_H - this.MARGIN);

    this.moveTo(rx, ry);
    this._scheduleIdleWander();
  }

  _scheduleIdleWander() {
    if (this._idleTimer) clearTimeout(this._idleTimer);
    const wait = this.IDLE_MIN_WAIT + Math.random() * (this.IDLE_MAX_WAIT - this.IDLE_MIN_WAIT);
    this._idleTimer = setTimeout(() => {
      if (!this.isPaused) this.idleWander();
    }, wait);
  }

  // ── Pause / resume idle wander ────────────────────────────────────────────
  pauseWander()  { this.isPaused = true; if (this._idleTimer) clearTimeout(this._idleTimer); }
  resumeWander() { this.isPaused = false; this._scheduleIdleWander(); }

  // ── Physics update loop ───────────────────────────────────────────────────
  _loop() {
    const dx = this.targetX - this.currentX;
    const dy = this.targetY - this.currentY;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > 0.8) {
      // Smooth lerp with slight spring
      this.currentX += dx * this.SPEED;
      this.currentY += dy * this.SPEED;
      this.isMoving = true;

      // Push window position to main process
      if (window.kookieAPI) {
        window.kookieAPI.moveWindow(
          Math.round(this.currentX),
          Math.round(this.currentY)
        );
      }
    } else {
      // Arrived
      if (this.isMoving) {
        this.isMoving = false;
        if (this._onArrived) {
          this._onArrived();
          this._onArrived = null;
        }
      }
    }

    this._raf = requestAnimationFrame(() => this._loop());
  }

  // ── Get current position ──────────────────────────────────────────────────
  get position() {
    return { x: this.currentX, y: this.currentY };
  }
}

// Export for use in kookie-engine.js
window.KookieMovement = KookieMovement;
