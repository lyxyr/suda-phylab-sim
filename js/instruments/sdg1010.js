/* ==========================================================================
   SIGLENT SDG1010 (10MHz 函数/任意波形信号发生器) 1:1 仿真器
   对照苏州大学《示波器（二）》课件第 1、11、13、14、17 页真机前面板
   ========================================================================== */
(function (global) {
  'use strict';

  const QUICK_FREQS = [25, 50, 100, 150, 200, 500, 1000];

  class SDG1010Generator {
    constructor(onChange) {
      this.onChange = onChange || (() => {});
      this.power = false;
      this.outputCh1 = false;
      this.waveform = 'Sine'; // 'Sine' | 'Square' | 'Ramp'
      this.freqHz = 500.0;
      this.vpp = 4.0;
      this.offsetV = 0.0;
      this.activeParam = 'freq'; // 'freq' | 'ampl'
      this.stepUnitHz = 10; // controlled by left/right d-pad arrows
      this._keypadBuf = '';

      this.waveCanvas = document.getElementById('sdg-wave-canvas');
      this.dialKnob = null;

      this._bindControls();
      this._renderUI();
    }

    reset() {
      this.power = false;
      this.outputCh1 = false;
      this.waveform = 'Sine';
      this.freqHz = 1000.0;
      this.vpp = 4.0;
      this.offsetV = 0.0;
      this.activeParam = 'freq';
      this._keypadBuf = '';
      this._renderUI();
      this.onChange();
    }

    setPower(on) {
      this.power = !!on;
      if (!this.power) this.outputCh1 = false;
      this._renderUI();
      this.onChange();
    }

    setOutput(on) {
      if (!this.power && on) this.power = true;
      this.outputCh1 = !!on;
      this._renderUI();
      this.onChange();
    }

    setFrequency(hz) {
      const clamped = Math.max(1, Math.min(100000, +Number(hz).toFixed(2)));
      this.freqHz = clamped;
      this._keypadBuf = '';
      this._renderUI();
      this.onChange();
    }

    setAmplitude(vpp) {
      this.vpp = Math.max(0.2, Math.min(10.0, +Number(vpp).toFixed(2)));
      this._renderUI();
      this.onChange();
    }

    setWaveform(wf) {
      this.waveform = wf;
      this._renderUI();
      this.onChange();
    }

    isActiveOutput() {
      return this.power && this.outputCh1;
    }

    sampleAt(tSec) {
      if (!this.isActiveOutput()) return 0;
      const amp = this.vpp / 2;
      if (this.waveform === 'Square') {
        const ph = (tSec * this.freqHz) % 1;
        return ((ph >= 0 ? ph : ph + 1) < 0.5 ? amp : -amp) + this.offsetV;
      }
      if (this.waveform === 'Ramp') {
        const ph = (tSec * this.freqHz) % 1;
        const p = ph >= 0 ? ph : ph + 1;
        return (amp * (4 * Math.abs(p - 0.5) - 1)) + this.offsetV;
      }
      return amp * Math.sin(2 * Math.PI * this.freqHz * tSec) + this.offsetV;
    }

    _bindControls() {
      const pwrBtn = document.getElementById('sdg-power-btn');
      if (pwrBtn) {
        pwrBtn.addEventListener('click', () => {
          this.setPower(!this.power);
          if (global.SudaLab) global.SudaLab.playClick('toggle');
        });
      }

      const outBtn = document.getElementById('sdg-out-ch1');
      if (outBtn) {
        outBtn.addEventListener('click', () => {
          if (!this.power) {
            if (global.SudaLab) global.SudaLab.showToast('请先按下左下角电源键开启 SDG1010');
            return;
          }
          this.setOutput(!this.outputCh1);
          if (global.SudaLab) global.SudaLab.playClick('toggle');
        });
      }

      const waveBtn = document.getElementById('sdg-btn-sine');
      if (waveBtn) {
        waveBtn.addEventListener('click', () => {
          if (!this.power) return;
          const order = ['Sine', 'Square', 'Ramp'];
          this.setWaveform(order[(order.indexOf(this.waveform) + 1) % order.length]);
          if (global.SudaLab) global.SudaLab.playClick('key');
        });
      }

      // Softkeys & Parameter rows
      const rowFreq = document.getElementById('sdg-row-freq');
      const rowAmpl = document.getElementById('sdg-row-ampl');
      if (rowFreq) rowFreq.addEventListener('click', () => { this.activeParam = 'freq'; this._renderUI(); });
      if (rowAmpl) rowAmpl.addEventListener('click', () => { this.activeParam = 'ampl'; this._renderUI(); });

      document.querySelectorAll('[data-sdg-soft]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!this.power) return;
          const act = btn.getAttribute('data-sdg-soft');
          if (act === 'freq') this.activeParam = 'freq';
          else if (act === 'ampl') this.activeParam = 'ampl';
          else if (act === 'sine') this.waveform = 'Sine';
          else if (act === 'hz' && this._keypadBuf) {
            const v = parseFloat(this._keypadBuf);
            if (!isNaN(v) && v > 0) this.setFrequency(v);
            return;
          } else if (act === 'khz' && this._keypadBuf) {
            const v = parseFloat(this._keypadBuf);
            if (!isNaN(v) && v > 0) this.setFrequency(v * 1000);
            return;
          }
          if (global.SudaLab) global.SudaLab.playClick('key');
          this._renderUI();
          this.onChange();
        });
      });

      // Numeric keypad
      document.querySelectorAll('[data-sdg-num]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!this.power) return;
          const k = btn.getAttribute('data-sdg-num');
          if (global.SudaLab) global.SudaLab.playClick('key');
          if (k === 'CLR') {
            this._keypadBuf = '';
          } else if (k === 'OK') {
            const v = parseFloat(this._keypadBuf);
            if (!isNaN(v) && v > 0) {
              if (this.activeParam === 'freq') this.setFrequency(v);
              else this.setAmplitude(v);
              return;
            }
          } else {
            if (this._keypadBuf.length < 7) this._keypadBuf += k;
          }
          this._renderUI();
        });
      });

      // Quick frequency preset buttons (25 / 50 / 100 / 150 / 200 / 500 / 1000 Hz)
      document.querySelectorAll('[data-sdg-freq]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!this.power) this.power = true;
          const hz = parseFloat(btn.getAttribute('data-sdg-freq'));
          this.setFrequency(hz);
          if (global.SudaLab) {
            global.SudaLab.playClick('detent');
            global.SudaLab.showToast(`SDG1010 输出频率已设为 ${hz} Hz`);
          }
        });
      });

      // D-pad arrows
      const dUp = document.getElementById('sdg-dpad-up');
      const dDown = document.getElementById('sdg-dpad-down');
      const dLeft = document.getElementById('sdg-dpad-left');
      const dRight = document.getElementById('sdg-dpad-right');
      const dOk = document.getElementById('sdg-dpad-ok');

      const stepParam = (dir) => {
        if (!this.power) return;
        if (this.activeParam === 'freq') {
          this.setFrequency(this.freqHz + dir * this.stepUnitHz);
        } else {
          this.setAmplitude(this.vpp + dir * 0.5);
        }
        if (global.SudaLab) global.SudaLab.playClick('detent');
      };

      if (dUp) dUp.addEventListener('click', () => stepParam(1));
      if (dDown) dDown.addEventListener('click', () => stepParam(-1));
      if (dLeft) dLeft.addEventListener('click', () => {
        const steps = [0.5, 1, 5, 10, 50, 100];
        const i = steps.indexOf(this.stepUnitHz);
        this.stepUnitHz = steps[Math.min(steps.length - 1, (i < 0 ? 3 : i) + 1)];
        this._renderUI();
      });
      if (dRight) dRight.addEventListener('click', () => {
        const steps = [0.5, 1, 5, 10, 50, 100];
        const i = steps.indexOf(this.stepUnitHz);
        this.stepUnitHz = steps[Math.max(0, (i < 0 ? 3 : i) - 1)];
        this._renderUI();
      });
      if (dOk) dOk.addEventListener('click', () => {
        if (this._keypadBuf) {
          const v = parseFloat(this._keypadBuf);
          if (!isNaN(v) && v > 0) {
            if (this.activeParam === 'freq') this.setFrequency(v);
            else this.setAmplitude(v);
          }
        }
      });

      // Large rotary dial
      const dialEl = document.getElementById('knob-sdg-dial');
      if (dialEl && global.RotaryKnob) {
        this.dialKnob = new global.RotaryKnob(dialEl, {
          mode: 'endless',
          onDelta: (ticks) => {
            if (!this.power) return;
            if (this.activeParam === 'freq') {
              this.setFrequency(this.freqHz + ticks * this.stepUnitHz);
            } else {
              this.setAmplitude(this.vpp + ticks * 0.2);
            }
          }
        });
      }
    }

    _renderUI() {
      const tft = document.getElementById('sdg-tft');
      const pwrBtn = document.getElementById('sdg-power-btn');
      const outBtn = document.getElementById('sdg-out-ch1');
      const waveBtn = document.getElementById('sdg-btn-sine');
      const freqVal = document.getElementById('sdg-val-freq');
      const amplVal = document.getElementById('sdg-val-ampl');
      const stepEl = document.getElementById('sdg-tft-step');
      const headerEl = document.getElementById('sdg-tft-mode');
      const rowFreq = document.getElementById('sdg-row-freq');
      const rowAmpl = document.getElementById('sdg-row-ampl');

      if (tft) tft.classList.toggle('off', !this.power);
      if (pwrBtn) pwrBtn.classList.toggle('on', this.power);
      if (outBtn) outBtn.classList.toggle('on', this.power && this.outputCh1);
      if (waveBtn) waveBtn.classList.toggle('lit-green', this.power);

      if (headerEl) {
        const outTxt = this.outputCh1 ? 'ON' : 'OFF';
        headerEl.textContent = `CH1: ${this.waveform} [${outTxt}]`;
      }
      if (freqVal) {
        if (this._keypadBuf && this.activeParam === 'freq') {
          freqVal.textContent = `${this._keypadBuf}_ Hz`;
        } else {
          freqVal.textContent = this.freqHz >= 1000
            ? `${(this.freqHz / 1000).toFixed(3)} kHz`
            : `${this.freqHz.toFixed(2)} Hz`;
        }
      }
      if (amplVal) {
        amplVal.textContent = `${this.vpp.toFixed(2)} Vpp`;
      }
      if (stepEl) {
        stepEl.textContent = `步进: ${this.stepUnitHz}Hz`;
      }
      if (rowFreq) rowFreq.classList.toggle('active', this.activeParam === 'freq');
      if (rowAmpl) rowAmpl.classList.toggle('active', this.activeParam === 'ampl');

      document.querySelectorAll('[data-sdg-freq]').forEach((btn) => {
        const hz = parseFloat(btn.getAttribute('data-sdg-freq'));
        btn.classList.toggle('active', this.power && Math.abs(this.freqHz - hz) < 0.05);
      });

      this._drawWavePreview();
    }

    _drawWavePreview() {
      const c = this.waveCanvas;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = c.getBoundingClientRect();
      const W = rect.width || 110;
      const H = rect.height || 66;
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);

      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#08101a';
      ctx.fillRect(0, 0, W, H);

      // Subtle dashed center crosshair
      ctx.strokeStyle = 'rgba(130, 180, 230, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
      ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H);
      ctx.stroke();
      ctx.setLineDash([]);

      if (this.power) {
        ctx.strokeStyle = this.outputCh1 ? '#ffe033' : '#7b8a9e';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        const padY = H * 0.2;
        const ampY = H / 2 - padY;
        const cycles = 2;
        for (let i = 0; i <= 100; i++) {
          const x = (i / 100) * W;
          const ph = (i / 100) * cycles;
          let yNorm = 0;
          if (this.waveform === 'Square') yNorm = (ph % 1) < 0.5 ? 1 : -1;
          else if (this.waveform === 'Ramp') yNorm = 4 * Math.abs((ph % 1) - 0.5) - 1;
          else yNorm = Math.sin(ph * 2 * Math.PI);
          const y = H / 2 - yNorm * ampY;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  global.SDG1010Generator = SDG1010Generator;
  global.SDG_QUICK_FREQS = QUICK_FREQS;
})(window);
