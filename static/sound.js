class SoundFX {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this._ensureCtx();
  }

  _tone(freq, dur, type = "sine", vol = 0.16, delay = 0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playFlick() {
    this._tone(780, 0.05, "triangle", 0.12);
  }

  playStack(total = 2) {
    const tier = total >= 14 ? 4 : total >= 9 ? 3 : total >= 5 ? 2 : 1;
    const bassFreq = 140 + tier * 24;
    const stingFreq = 380 + tier * 95;
    const vol = Math.min(0.24, 0.14 + tier * 0.025);
    this._tone(bassFreq, 0.18 + tier * 0.03, "sawtooth", vol);
    this._tone(stingFreq, 0.14 + tier * 0.03, "triangle", vol * 0.78, 0.03);
    if (tier >= 3) {
      this._tone(stingFreq * 1.25, 0.18, "sawtooth", 0.13, 0.07);
    }
    if (tier >= 4) {
      this._tone(92, 0.28, "triangle", 0.24, 0);
      this._tone(stingFreq * 1.5, 0.22, "triangle", 0.14, 0.11);
    }
  }

  playTurnAlert() {
    this._tone(587.33, 0.13, "sine", 0.12, 0);
    this._tone(880.0, 0.18, "sine", 0.14, 0.09);
  }

  playTick() {
    this._tone(980, 0.035, "triangle", 0.085, 0);
  }

  playPop() {
    this._tone(420, 0.06, "sine", 0.11, 0);
    this._tone(660, 0.08, "sine", 0.1, 0.04);
  }

  playCombo() {
    this._tone(240, 0.1, "triangle", 0.18, 0);
    this._tone(520, 0.12, "triangle", 0.14, 0.04);
    this._tone(780, 0.14, "sine", 0.12, 0.08);
  }

  playPower() {
    this._tone(440, 0.12, "sine", 0.13, 0);
    this._tone(659.25, 0.14, "triangle", 0.14, 0.07);
    this._tone(987.77, 0.22, "sine", 0.15, 0.14);
  }

  playShield() {
    this._tone(360, 0.14, "triangle", 0.17, 0);
    this._tone(720, 0.18, "sine", 0.15, 0.05);
  }

  playFreeze() {
    this._tone(1046.5, 0.12, "sine", 0.12, 0);
    this._tone(1318.5, 0.16, "triangle", 0.11, 0.06);
  }

  playCancel() {
    this._tone(523.25, 0.2, "sine", 0.14, 0);
    this._tone(659.25, 0.2, "sine", 0.14, 0.06);
    this._tone(783.99, 0.24, "sine", 0.15, 0.12);
  }

  playSkip() {
    this._tone(330, 0.1, "square", 0.1, 0);
    this._tone(247, 0.13, "square", 0.1, 0.11);
  }

  playReverse() {
    this._tone(340, 0.1, "sine", 0.12, 0);
    this._tone(540, 0.12, "sine", 0.12, 0.07);
  }

  playKnock() {
    this._tone(190, 0.09, "triangle", 0.25, 0);
    this._tone(215, 0.11, "triangle", 0.26, 0.14);
  }

  playPenalty() {
    this._tone(290, 0.15, "sawtooth", 0.15, 0);
    this._tone(200, 0.22, "sawtooth", 0.15, 0.16);
  }

  playWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._tone(f, 0.22, "triangle", 0.15, i * 0.1);
    });
  }

  playForPopup(type, pendingDrawCount = 0) {
    switch (type) {
      case "PICK_UP_STACK": this.playStack(pendingDrawCount || 2); break;
      case "CANCELLED":
      case "SAFE": this.playCancel(); break;
      case "MISS_A_GO": this.playSkip(); break;
      case "REVERSE": this.playReverse(); break;
      case "KNOCKING": this.playKnock(); break;
      case "KNOCKING_PENALTY":
      case "WRONG_CARD_PENALTY": this.playPenalty(); break;
      case "WIN": this.playWin(); break;
      case "SHIELD_BLOCK":
      case "POWER_SHIELD": this.playShield(); break;
      case "POWER_FREEZE": this.playFreeze(); break;
      case "POWER_USED":
      case "POWER_XRAY":
      case "MIRROR_BOUNCE": this.playPower(); break;
      default: this.playFlick(); break;
    }
  }
}

window.soundFX = new SoundFX();
