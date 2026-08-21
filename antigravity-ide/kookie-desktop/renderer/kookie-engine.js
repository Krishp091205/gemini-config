/* ============================================================================
   KOOKIE — DUAL-MODE CHARACTER ENGINE
   Kookie (Pikachu) ↔ Kenpachi mode switching + 18-state state machine
   ============================================================================ */

class KookieEngine {
  constructor() {
    this.svg          = document.getElementById('kookie-svg');
    this.eyeLeft      = document.getElementById('eye-left');
    this.eyeRight     = document.getElementById('eye-right');
    this.eyelidL      = document.getElementById('eyelid-left');
    this.eyelidR      = document.getElementById('eyelid-right');
    this.earLeft      = document.getElementById('ear-left');
    this.earRight     = document.getElementById('ear-right');
    this.mouthSmile   = document.getElementById('mouth-smile');
    this.mouthOpen    = document.getElementById('mouth-open');
    this.mouthTongue  = document.getElementById('mouth-tongue');
    this.cheekL       = document.getElementById('cheek-left');
    this.cheekR       = document.getElementById('cheek-right');
    this.footL        = document.getElementById('foot-left');
    this.footR        = document.getElementById('foot-right');
    this.armL         = document.getElementById('arm-left');
    this.armR         = document.getElementById('arm-right');
    this.tail         = document.getElementById('tail');
    this.shadow       = document.getElementById('ground-shadow');
    this.speechBubble = document.getElementById('speech-bubble');
    this.particles    = document.getElementById('particles');
    this.stage        = document.getElementById('kookie-stage');

    this.movement = new KookieMovement();
    this.voice    = new KookieVoice();
    this.orb      = new OrbRenderer('orb-canvas');

    this.state      = 'idle';
    this.facing     = 'right';
    this.isBlinking = false;
    this.blinkTimer = null;
    this.zzzTimer   = null;
    this.bubbleTimer = null;
    this.isAwake    = false;
    this.currentMode = 'kookie';

    this.modeSwitcher = new ModeSwitcher(this.orb, this.voice, this);

    this.init();
  }

  init() {
    this.movement.onFaceChange(dir => this.setFacing(dir));
    this.movement.onArrived(() => this._onMovementComplete());

    if (window.kookieAPI) {
      window.kookieAPI.onActivate((data) => this.activate(data));
      window.kookieAPI.onSetState((s) => this.setState(s));
      window.kookieAPI.onChatClosed(() => this._onChatClosed());
    }

    this.svg.addEventListener('click', () => {
      if (window.kookieAPI) window.kookieAPI.notifyClicked();
    });

    this.voice.onCommand = (text) => this._onVoiceCommand(text);

    this.movement.start();
    this.orb.start();
    this.setState('idle');
    this._startBlinkLoop();
    setTimeout(() => this._quietWake(), 800);
  }

  _quietWake() {
    this.setState('waking');
    this.voice.pikachu();
    this._showSpeech('Pikachu!');
    setTimeout(() => {
      this.setState('idle');
      this._hideSpeech();
    }, 2200);
  }

  activate(data = {}) {
    if (this.isAwake) return;
    this.isAwake = true;
    this.movement.pauseWander();
    this.movement.goToCenter();
    this.setState('waking');
    this.voice.playActivation();

    setTimeout(() => {
      this.setState('listening');
      this._setEarsPerked(true);
      this._setFacingCamera();
      this._showSpeech('PikaPi!');
      setTimeout(() => {
        this.voice.pikaPi();
        setTimeout(() => {
          this._hideSpeech();
          this.setState('standing');
        }, 1500);
      }, 400);
    }, 600);
  }

  // ── Mode Switching ───────────────────────────────────────────────────
  async switchMode() {
    if (this.modeSwitcher.isActive) return;
    const target = this.currentMode === 'kookie' ? 'kenpachi' : 'kookie';
    await this.modeSwitcher.switchTo(target);
    this.currentMode = target;
  }

  // ── State Machine ────────────────────────────────────────────────────
  setState(newState) {
    this.state = newState;
    this.svg.style.animation = '';
    this._setCheekSparks(false);

    switch (newState) {
      case 'idle':
        this.svg.style.animation = 'breathe 3.2s ease-in-out infinite';
        this._setMouth('smile');
        this._setEarsPerked(false);
        this._setShadowSize('normal');
        break;
      case 'walking':
        this.svg.style.animation = 'walk-bounce 0.45s ease-in-out infinite';
        this._setMouth('smile');
        this._setShadowSize('normal');
        break;
      case 'running':
        this.svg.style.animation = 'walk-bounce 0.22s ease-in-out infinite';
        this._setShadowSize('normal');
        break;
      case 'sitting':
        this.svg.style.animation = '';
        this._setShadowSize('wide');
        this.svg.style.transform = 'translateX(-50%) scaleY(0.88) translateY(8px)';
        break;
      case 'standing':
        this.svg.style.animation = 'breathe 2.8s ease-in-out infinite';
        this.svg.style.transform = '';
        this._setMouth('smile');
        break;
      case 'looking':
        this.svg.style.animation = '';
        this._lookAround();
        break;
      case 'blinking':
        this._doBlink();
        break;
      case 'sleeping':
        this.svg.style.animation = 'sleep-float 4s ease-in-out infinite';
        this._setMouth('closed');
        this._setShadowSize('small');
        this._startZzz();
        this.svg.style.transform = 'translateX(-50%) rotate(-10deg)';
        break;
      case 'waking':
        if (this.zzzTimer) { clearInterval(this.zzzTimer); this.zzzTimer = null; }
        this.svg.style.animation = 'breathe 1s ease-in-out 2';
        this.svg.style.transform = '';
        this._setMouth('smile');
        this._setShadowSize('normal');
        break;
      case 'listening':
        this.svg.style.animation = 'breathe 2s ease-in-out infinite';
        this._setEarsPerked(true);
        this._setCheekSparks(true);
        this._setMouth('smile');
        break;
      case 'thinking':
        this.svg.style.animation = 'think-tilt 2.5s ease-in-out infinite';
        this._setMouth('smile');
        this._setEarsPerked(false);
        break;
      case 'working':
        this.svg.style.animation = 'work-spin 0.8s ease-in-out infinite';
        this._setCheekSparks(true);
        this._setMouth('open');
        break;
      case 'excited':
        this.svg.style.animation = 'excited-jump 0.6s ease-in-out 3';
        this._setCheekSparks(true);
        this._setMouth('open');
        this._burstSparks(12);
        this._setShadowSize('dynamic');
        break;
      case 'happy':
        this.svg.style.animation = 'excited-jump 0.8s ease-in-out 2';
        this._setCheekSparks(true);
        this._setMouth('open');
        this._burstSparks(8);
        break;
      case 'confused':
        this.svg.style.animation = 'think-tilt 1.2s ease-in-out 2';
        this._setMouth('smile');
        break;
      case 'sad':
        this.svg.style.animation = 'breathe 4s ease-in-out infinite';
        this._setMouth('sad');
        this._setEarsPerked(false);
        this.earLeft.style.transform  = 'rotate(10deg)';
        this.earRight.style.transform = 'rotate(-10deg)';
        break;
      case 'error':
        this.svg.style.animation = 'error-shake 0.5s ease-in-out 2';
        this._setMouth('sad');
        break;
      case 'speaking':
        this.svg.style.animation = 'breathe 1.5s ease-in-out infinite';
        this._setMouth('open');
        this._setCheekSparks(true);
        this._startMouthFlap();
        break;
      case 'transitioning':
        this.svg.style.animation = '';
        break;
    }

    if (newState !== 'sad') {
      this.earLeft.style.transform  = '';
      this.earRight.style.transform = '';
    }
  }

  setFacing(dir) {
    this.facing = dir;
    this.svg.style.transform = dir === 'left'
      ? 'translateX(-50%) scaleX(-1)' : 'translateX(-50%) scaleX(1)';
  }

  _setFacingCamera() {
    this.svg.style.transform = 'translateX(-50%) scaleX(1)';
  }

  _setMouth(type) {
    this.mouthSmile.setAttribute('opacity', '1');
    this.mouthOpen.setAttribute('opacity', '0');
    this.mouthTongue.setAttribute('opacity', '0');
    if (type === 'open') {
      this.mouthSmile.setAttribute('opacity', '0');
      this.mouthOpen.setAttribute('opacity', '1');
      this.mouthTongue.setAttribute('opacity', '1');
    } else if (type === 'sad') {
      this.mouthSmile.setAttribute('d', 'M 52 94 Q 60 88 68 94');
    } else if (type === 'closed') {
      this.mouthSmile.setAttribute('opacity', '0');
    } else {
      this.mouthSmile.setAttribute('d', 'M 52 88 Q 60 96 68 88');
    }
  }

  _mouthFlapInterval = null;
  _startMouthFlap() {
    if (this._mouthFlapInterval) clearInterval(this._mouthFlapInterval);
    let open = true;
    this._mouthFlapInterval = setInterval(() => {
      if (this.state !== 'speaking') {
        clearInterval(this._mouthFlapInterval);
        this._mouthFlapInterval = null;
        return;
      }
      open = !open;
      this._setMouth(open ? 'open' : 'smile');
    }, 120);
  }

  _setEarsPerked(perked) {
    this.earLeft.style.transform  = perked ? 'rotate(-20deg) translateY(-4px)' : '';
    this.earRight.style.transform = perked ? 'rotate(20deg) translateY(-4px)' : '';
  }

  _cheekSparkInterval = null;
  _setCheekSparks(on) {
    if (this._cheekSparkInterval) { clearInterval(this._cheekSparkInterval); this._cheekSparkInterval = null; }
    const allLines = [...this.cheekL.querySelectorAll('line'), ...this.cheekR.querySelectorAll('line')];
    if (!on) { allLines.forEach(l => l.setAttribute('opacity', '0')); return; }
    this._cheekSparkInterval = setInterval(() => {
      allLines.forEach(l => l.setAttribute('opacity', Math.random() > 0.4 ? '0.85' : '0'));
      this.voice.playSpark();
    }, 180);
  }

  _burstSparks(count = 8) {
    const isKenpachi = this.currentMode === 'kenpachi';
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('div');
      spark.className = 'spark' + (isKenpachi ? ' kenpachi' : '');
      const angle = (Math.PI * 2 * i) / count;
      const dist  = 30 + Math.random() * 40;
      spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      spark.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
      spark.style.left = `${80 + Math.random() * 40}px`;
      spark.style.top  = `${60 + Math.random() * 60}px`;
      this.particles.appendChild(spark);
      setTimeout(() => spark.remove(), 800);
    }
  }

  _startZzz() {
    if (this.zzzTimer) clearInterval(this.zzzTimer);
    this.zzzTimer = setInterval(() => {
      if (this.state !== 'sleeping') { clearInterval(this.zzzTimer); return; }
      const z = document.createElement('div');
      z.className = 'zzz';
      z.textContent = ['z', 'z', 'Z'][Math.floor(Math.random() * 3)];
      z.style.left = `${90 + Math.random() * 20}px`;
      z.style.top  = `${30 + Math.random() * 20}px`;
      z.style.fontSize = `${10 + Math.random() * 8}px`;
      this.particles.appendChild(z);
      setTimeout(() => z.remove(), 2200);
    }, 1800);
  }

  _setShadowSize(mode) {
    switch (mode) {
      case 'wide':    this.shadow.style.cssText = 'width:90px;height:14px;opacity:0.22;'; break;
      case 'small':   this.shadow.style.cssText = 'width:50px;height:8px;opacity:0.12;';  break;
      case 'dynamic': this.shadow.style.cssText = 'width:60px;height:10px;opacity:0.16;'; break;
      default:        this.shadow.style.cssText = 'width:70px;height:12px;opacity:0.18;'; break;
    }
  }

  _startBlinkLoop() {
    const schedBlink = () => {
      const wait = 2500 + Math.random() * 4000;
      this.blinkTimer = setTimeout(() => { this._doBlink(); schedBlink(); }, wait);
    };
    schedBlink();
  }

  _doBlink() {
    if (this.state === 'sleeping') return;
    this.eyelidL.setAttribute('ry', '12');
    this.eyelidR.setAttribute('ry', '12');
    this.eyelidL.style.transition = 'all 0.06s';
    this.eyelidR.style.transition = 'all 0.06s';
    setTimeout(() => {
      this.eyelidL.setAttribute('ry', '0');
      this.eyelidR.setAttribute('ry', '0');
    }, 120);
  }

  _lookAround() {
    const shifts = [0, -8, 8, -5, 0];
    let i = 0;
    const step = () => {
      if (i >= shifts.length) { this.setState('idle'); return; }
      this._shiftEyes(shifts[i]);
      i++;
      setTimeout(step, 600);
    };
    step();
  }

  _shiftEyes(dx) {
    const pupilL = this.eyeLeft.querySelector('circle');
    const pupilR = this.eyeRight.querySelector('circle');
    if (pupilL) pupilL.setAttribute('cx', 45 + dx);
    if (pupilR) pupilR.setAttribute('cx', 75 + dx);
  }

  _showSpeech(text, durationMs = 2500) {
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer);
    this.speechBubble.textContent = text;
    this.speechBubble.classList.add('visible');
    this.bubbleTimer = setTimeout(() => this._hideSpeech(), durationMs);
  }

  _hideSpeech() {
    this.speechBubble.classList.remove('visible');
  }

  _onMovementComplete() {
    if (['walking', 'running'].includes(this.state)) {
      const next = Math.random() > 0.5 ? 'sitting' : 'looking';
      this.setState(next);
      setTimeout(() => {
        if (['sitting', 'looking'].includes(this.state)) this.setState('idle');
      }, 3000 + Math.random() * 3000);
    }
  }

  _onChatClosed() {
    this.isAwake = false;
    this.setState('happy');
    setTimeout(() => { this.movement.goHome(); this.setState('walking'); }, 800);
    setTimeout(() => { this.movement.resumeWander(); this.setState('idle'); }, 3000);
  }

  _onVoiceCommand(text) {
    const lower = text.toLowerCase().trim();

    // Check for mode switch commands
    if (lower === 'kenpachi' || lower.includes('kenpachi mode')) {
      if (this.currentMode === 'kookie') {
        this.switchMode();
        return;
      }
    }
    if (lower === 'kookie' || lower.includes('kookie mode') || lower.includes('pikachu')) {
      if (this.currentMode === 'kenpachi') {
        this.switchMode();
        return;
      }
    }

    this.setState('thinking');
    this.voice.playThinking();

    setTimeout(async () => {
      this.setState('working');
      if (window.kookieAPI) {
        const result = await window.kookieAPI.sendCommand(text);
        this._handleResult(result);
      }
    }, 800);
  }

  _handleResult(result) {
    if (!result) return;
    if (result.success) {
      this.setState('excited');
      this._showSpeech(result.pikaResponse || 'PikaPi!');
      this.voice.speak(result.pikaResponse || 'Pikachu! Done!');
      setTimeout(() => this.setState('idle'), 2500);
    } else {
      this.setState('error');
      this._showSpeech(result.pikaResponse || 'Pika...');
      this.voice.speak(result.pikaResponse || 'Pika... something went wrong.');
      setTimeout(() => this.setState('idle'), 2000);
    }
  }

  say(text, state = 'speaking') {
    this.setState(state);
    this._showSpeech(text);
    this.voice.speak(text, () => {
      if (this._mouthFlapInterval) {
        clearInterval(this._mouthFlapInterval);
        this._mouthFlapInterval = null;
      }
      setTimeout(() => this.setState('idle'), 400);
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.kookie = new KookieEngine();
  console.log('⚡ KOOKIE — Character engine active.');
});
