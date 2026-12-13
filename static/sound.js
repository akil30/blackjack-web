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

  playStack() {
    this._tone(160, 0.18, "sawtooth", 0.18);
    this._tone(480, 0.14, "triangle", 0.12, 0.03);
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

  playForPopup(type) {
    switch (type) {
      case "PICK_UP_STACK": this.playStack(); break;
      case "CANCELLED":
      case "SAFE": this.playCancel(); break;
      case "MISS_A_GO": this.playSkip(); break;
      case "REVERSE": this.playReverse(); break;
      case "KNOCKING": this.playKnock(); break;
      case "KNOCKING_PENALTY":
      case "WRONG_CARD_PENALTY": this.playPenalty(); break;
      case "WIN": this.playWin(); break;
      default: this.playFlick(); break;
    }
  }
}

window.soundFX = new SoundFX();
