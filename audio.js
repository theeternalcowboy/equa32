(function () {
  'use strict';

  class SoundFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    _tone({ freq, endFreq, duration = 0.08, type = 'sine', gain = 0.08, delay = 0 }) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(env);
      env.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    pick() {
      this.unlock();
      this._tone({ freq: 520, endFreq: 680, duration: 0.055, type: 'triangle', gain: 0.05 });
    }

    snap() {
      this.unlock();
      this._tone({ freq: 340, endFreq: 560, duration: 0.06, type: 'sine', gain: 0.075 });
      this._tone({ freq: 880, endFreq: 1020, duration: 0.035, type: 'triangle', gain: 0.03, delay: 0.01 });
    }

    remove() {
      this.unlock();
      this._tone({ freq: 420, endFreq: 210, duration: 0.07, type: 'sine', gain: 0.045 });
    }

    rise(isDanger) {
      this.unlock();
      if (isDanger) {
        this._tone({ freq: 240, endFreq: 210, duration: 0.09, type: 'triangle', gain: 0.06 });
        this._tone({ freq: 190, endFreq: 170, duration: 0.08, type: 'triangle', gain: 0.05, delay: 0.08 });
      } else {
        this._tone({ freq: 160, endFreq: 205, duration: 0.045, type: 'sine', gain: 0.03 });
      }
    }

    invalid() {
      this.unlock();
      this._tone({ freq: 210, endFreq: 165, duration: 0.11, type: 'sawtooth', gain: 0.03 });
      this._tone({ freq: 175, endFreq: 140, duration: 0.12, type: 'sawtooth', gain: 0.028, delay: 0.08 });
    }

    clear(combo = 1) {
      this.unlock();
      const semitone = Math.min(8, Math.max(0, combo - 1));
      const mult = Math.pow(2, semitone / 12);
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        this._tone({
          freq: f * mult,
          duration: idx === notes.length - 1 ? 0.24 : 0.13,
          type: 'triangle',
          gain: 0.065,
          delay: idx * 0.042
        });
      });
    }

    gameOver() {
      this.unlock();
      const notes = [392, 349.23, 311.13, 261.63];
      notes.forEach((f, idx) => {
        this._tone({
          freq: f,
          endFreq: f * 0.96,
          duration: 0.26,
          type: 'triangle',
          gain: 0.065,
          delay: idx * 0.1
        });
      });
    }
  }

  window.SoundFX = SoundFX;
})();
