/* ==========================================================================
   苏州大学 · 交直流信号源仿真器 (S1/S2/S3 交流正弦波 + S4 直流 + CAL 方波)
   ========================================================================== */
(function (global) {
  'use strict';

  class SignalSource {
    constructor(onChange) {
      this.onChange = onChange || (() => {});
      this.power = false;
      this.benchMode = 'standard'; // 'standard' (课件同款参数) | 'random' (随机自测台)

      // Default matches Ye Chao's lecture slides (Slides 27-30)
      this.signals = this._createStandardSignals();

      this._bindUI();
      this._renderUI();
    }

    _createStandardSignals() {
      return {
        S1: { type: 'ac', vpp: 7.92, freq: 49.97, dcOffset: 0, label: '交流正弦 S1' },
        S2: { type: 'ac', vpp: 4.20, freq: 1000.0, dcOffset: 0, label: '交流正弦 S2' },
        S3: { type: 'ac', vpp: 6.00, freq: 250.0, dcOffset: 0, label: '交流正弦 S3' },
        S4: { type: 'dc', vpp: 0, freq: 0, dcOffset: 5.28, label: '直流稳压 S4' },
        CAL: { type: 'square', vpp: 0.50, freq: 1000.0, dcOffset: 0.25, label: '示波器校准方波' }
      };
    }

    randomizeBench() {
      // Pick clean realistic values for lab practice (S1: 5.4..10.8 Vp-p, 48..120 Hz; S4: 2.6..8.4 V DC)
      const s1Vpp = +(5.4 + Math.random() * 5.2).toFixed(2);
      const freqChoices = [49.95, 50.02, 62.5, 80.0, 100.0, 125.0];
      const s1Freq = +(freqChoices[Math.floor(Math.random() * freqChoices.length)] + (Math.random() - 0.5) * 0.12).toFixed(2);
      const s4Dc = +(2.6 + Math.random() * 5.8).toFixed(2);

      this.benchMode = 'random';
      this.signals = {
        S1: { type: 'ac', vpp: s1Vpp, freq: s1Freq, dcOffset: 0, label: '交流正弦 S1' },
        S2: { type: 'ac', vpp: +(3.2 + Math.random() * 4.0).toFixed(2), freq: 1000.0, dcOffset: 0, label: '交流正弦 S2' },
        S3: { type: 'ac', vpp: 6.00, freq: 250.0, dcOffset: 0, label: '交流正弦 S3' },
        S4: { type: 'dc', vpp: 0, freq: 0, dcOffset: s4Dc, label: '直流稳压 S4' },
        CAL: { type: 'square', vpp: 0.50, freq: 1000.0, dcOffset: 0.25, label: '示波器校准方波' }
      };
      this._renderUI();
      this.onChange();
    }

    restoreStandardBench() {
      this.benchMode = 'standard';
      this.signals = this._createStandardSignals();
      this._renderUI();
      this.onChange();
    }

    setPower(on) {
      this.power = !!on;
      this._renderUI();
      this.onChange();
    }

    getSpec(port) {
      if (!port || !this.signals[port]) return null;
      if (port === 'CAL') return this.signals.CAL; // Powered by oscilloscope itself
      if (!this.power) return { type: 'off', vpp: 0, freq: 0, dcOffset: 0 };
      return this.signals[port];
    }

    /**
     * Evaluates instantaneous voltage V(t) for a connected port.
     */
    sampleAt(port, tSec, oscPowerOn, wireOpts) {
      const opts = wireOpts || { gnd: true, reversed: false };
      if (!port) return 0;

      if (port === 'CAL') {
        if (!oscPowerOn) return 0;
        const spec = this.signals.CAL;
        const phase = (tSec * spec.freq) % 1;
        const v = (phase >= 0 ? phase : phase + 1) < 0.5 ? spec.vpp : 0;
        return opts.reversed ? -v : v;
      }

      if (!this.power) return 0;
      const spec = this.signals[port];
      if (!spec) return 0;

      let v = 0;
      if (spec.type === 'ac') {
        v = (spec.vpp / 2) * Math.sin(2 * Math.PI * spec.freq * tSec) + spec.dcOffset;
      } else if (spec.type === 'dc') {
        v = spec.dcOffset;
      }

      if (opts.reversed) v = -v;

      // Floating ground distortion (Slide 32 Caution #2: 接地不良造成信号失真)
      if (!opts.gnd) {
        const hum50 = 1.65 * Math.sin(2 * Math.PI * 50 * tSec + 0.9);
        const hum150 = 0.65 * Math.sin(2 * Math.PI * 150 * tSec + 2.1);
        const hfNoise = 0.28 * Math.sin(2 * Math.PI * 1730 * tSec);
        v = v * 0.72 + hum50 + hum150 + hfNoise;
      }

      return v;
    }

    /**
     * True AC RMS value for DF2175A AC Millivoltmeter.
     */
    getAcRms(port, wireOpts) {
      const opts = wireOpts || { gnd: true, reversed: false };
      if (!port || port === 'CAL' || !this.power) return 0;
      const spec = this.signals[port];
      if (!spec) return 0;
      if (spec.type === 'ac') {
        let rms = spec.vpp / (2 * Math.SQRT2);
        if (!opts.gnd) {
          // Floating ground picks up stray 50Hz mains hum
          rms = Math.sqrt(rms * rms * 0.65 + 1.35 * 1.35);
        }
        return rms;
      }
      // Pure DC is blocked by AC millivoltmeter input capacitor
      return 0;
    }

    _bindUI() {
      const sw = document.getElementById('sig-power-switch');
      if (sw) {
        sw.addEventListener('click', () => {
          this.power = !this.power;
          if (global.SudaLab) global.SudaLab.playClick('toggle');
          this._renderUI();
          this.onChange();
        });
      }
    }

    _renderUI() {
      const sw = document.getElementById('sig-power-switch');
      const lamp = document.getElementById('sig-power-lamp');
      const tag = document.getElementById('sig-bench-tag');
      if (sw) sw.classList.toggle('on', this.power);
      if (lamp) lamp.classList.toggle('on', this.power);
      if (tag) {
        tag.textContent = this.benchMode === 'standard'
          ? '实验台：课件标准参数'
          : '实验台：随机自测参数';
      }
    }
  }

  global.SignalSource = SignalSource;
})(window);
