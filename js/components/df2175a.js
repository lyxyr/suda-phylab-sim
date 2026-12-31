/* ==========================================================================
   DF2175A AC MILLIVOLTMETER 有效值电压表仿真器
   (双刻度 0-10 / 0-3 + 红色 dB 刻度 + 镜面防视差弧 + 弹簧阻尼指针 + 12档量程)
   ========================================================================== */
(function (global) {
  'use strict';

  const DF_RANGES = [
    { label: '1mV',   volts: 0.001, scaleType: 10, dbOffset: -60 },
    { label: '3mV',   volts: 0.003, scaleType: 3,  dbOffset: -50 },
    { label: '10mV',  volts: 0.01,  scaleType: 10, dbOffset: -40 },
    { label: '30mV',  volts: 0.03,  scaleType: 3,  dbOffset: -30 },
    { label: '100mV', volts: 0.1,   scaleType: 10, dbOffset: -20 },
    { label: '300mV', volts: 0.3,   scaleType: 3,  dbOffset: -10 },
    { label: '1V',    volts: 1,     scaleType: 10, dbOffset: 0   },
    { label: '3V',    volts: 3,     scaleType: 3,  dbOffset: 10  },
    { label: '10V',   volts: 10,    scaleType: 10, dbOffset: 20  },
    { label: '30V',   volts: 30,    scaleType: 3,  dbOffset: 30  },
    { label: '100V',  volts: 100,   scaleType: 10, dbOffset: 40  },
    { label: '300V',  volts: 300,   scaleType: 3,  dbOffset: 50  }
  ];

  class DF2175AMeter {
    constructor(canvas, zoomCanvas, onChange) {
      this.canvas = canvas;
      this.zoomCanvas = zoomCanvas;
      this.onChange = onChange || (() => {});

      this.power = false;
      this.rangeIdx = 11; // 300V max range default (Slide 30)
      this.inputVrms = 0;
      this.overload = false;

      // Needle damped harmonic physics (fraction 0..1.08)
      this.needleFrac = 0;
      this.needleVel = 0;
      this.kickImpulse = 0;

      this.rangeKnob = null;
      this._buildRangeStrip();
      this._buildRadialDial();
      this._bindControls();
      this._updateUI();
    }

    getRange() {
      return DF_RANGES[this.rangeIdx];
    }

    setPower(on) {
      const wasOff = !this.power;
      this.power = !!on;
      if (this.power && wasOff) {
        // Slide 30: 按下有效值电压表电源开关，电压量程自动置于最大档 (300V)
        this.rangeIdx = 11;
        if (this.rangeKnob) this.rangeKnob.setValue(11, true);
        this.kickImpulse = 0.06; // subtle turn-on needle twitch
      }
      this._updateUI();
      this.onChange();
    }

    setRangeIdx(idx) {
      this.rangeIdx = Math.max(0, Math.min(DF_RANGES.length - 1, idx));
      if (this.rangeKnob) this.rangeKnob.setValue(this.rangeIdx, true);
      this._updateUI();
      this.onChange();
    }

    triggerDcKick() {
      if (this.power) this.kickImpulse = 0.14;
    }

    updateInput(vrms) {
      this.inputVrms = Math.max(0, vrms || 0);
      const range = this.getRange();
      this.overload = this.power && (this.inputVrms > range.volts * 1.03);
      const olTag = document.getElementById('df-overload-tag');
      if (olTag) olTag.classList.toggle('visible', this.overload);
    }

    /**
     * Returns current reading status for guidance & report checking.
     */
    getStatus() {
      const range = this.getRange();
      const frac = this.power ? (this.inputVrms / range.volts) : 0;
      return {
        power: this.power,
        rangeIdx: this.rangeIdx,
        rangeLabel: range.label,
        rangeVolts: range.volts,
        scaleType: range.scaleType,
        inputVrms: this.inputVrms,
        fraction: Math.min(1.08, frac),
        overload: this.overload,
        inGoodZone: this.power && !this.overload && frac >= 0.5 && frac <= 1.02
      };
    }

    stepPhysics(dt) {
      const range = this.getRange();
      let target = 0;
      if (this.power) {
        const raw = this.inputVrms / range.volts;
        // Tiny realistic analog thermal fluctuation (~0.0015)
        const jitter = this.inputVrms > 0 ? Math.sin(performance.now() * 0.011) * 0.0018 : 0;
        target = Math.min(1.06, Math.max(0, raw + jitter));
      }

      if (this.kickImpulse > 0.001) {
        target = Math.min(1.05, target + this.kickImpulse);
        this.kickImpulse *= Math.exp(-dt * 5.5);
      } else {
        this.kickImpulse = 0;
      }

      // Critically-slightly-underdamped galvanometer movement
      const stiffness = 68;
      const damping = 12.2;
      const acc = (target - this.needleFrac) * stiffness - this.needleVel * damping;
      this.needleVel += acc * dt;
      this.needleFrac += this.needleVel * dt;
      if (this.needleFrac < -0.01) {
        this.needleFrac = -0.01;
        this.needleVel = Math.max(0, this.needleVel);
      }
      if (this.needleFrac > 1.07) {
        this.needleFrac = 1.07;
        this.needleVel = Math.min(0, this.needleVel);
      }
    }

    _buildRangeStrip() {
      const strip = document.getElementById('df-range-strip');
      if (!strip) return;
      strip.innerHTML = DF_RANGES.map((r, i) => `
        <div class="df-range-cell" data-range-idx="${i}" title="切换到 ${r.label} 量程 (${r.scaleType === 10 ? '读 0-10 刻度' : '读 0-3 刻度'})">
          <span>${r.label.replace('mV', 'm')}</span>
          <span class="db-val">${r.dbOffset > 0 ? '+' + r.dbOffset : r.dbOffset}</span>
        </div>
      `).join('');

      strip.querySelectorAll('.df-range-cell').forEach((cell) => {
        cell.addEventListener('click', () => {
          const idx = parseInt(cell.getAttribute('data-range-idx'), 10);
          this.setRangeIdx(idx);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        });
      });
    }

    _buildRadialDial() {
      const dial = document.getElementById('df-radial-dial');
      if (!dial) return;
      const cx = 87;
      const cy = 74;
      const rLabel = 63;
      const minA = -138;
      const maxA = 138;
      const n = DF_RANGES.length;

      DF_RANGES.forEach((r, i) => {
        const deg = minA + (i / (n - 1)) * (maxA - minA);
        const rad = (deg - 90) * (Math.PI / 180);
        const lx = cx + rLabel * Math.cos(rad);
        const ly = cy + rLabel * Math.sin(rad);

        const lbl = document.createElement('span');
        lbl.className = 'df-dial-label';
        lbl.setAttribute('data-dial-idx', i);
        lbl.style.left = `${lx.toFixed(1)}px`;
        lbl.style.top = `${ly.toFixed(1)}px`;
        lbl.textContent = r.label.replace('mV', 'm');
        lbl.title = `切换到 ${r.label} 量程`;
        lbl.addEventListener('click', (e) => {
          e.stopPropagation();
          this.setRangeIdx(i);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        });
        dial.appendChild(lbl);
      });
    }

    _bindControls() {
      const powerBtn = document.getElementById('df-power-btn');
      if (powerBtn) {
        powerBtn.addEventListener('click', () => {
          this.setPower(!this.power);
          if (global.SudaLab) {
            global.SudaLab.playClick('toggle');
            if (this.power) {
              global.SudaLab.showToast('DF2175A 已开机，量程自动置于最大档 (300V)');
            }
          }
        });
      }

      const knobEl = document.getElementById('knob-df-range');
      if (knobEl && global.RotaryKnob) {
        this.rangeKnob = new global.RotaryKnob(knobEl, {
          mode: 'discrete',
          steps: DF_RANGES.map((r) => ({ label: r.label, value: r.volts })),
          value: this.rangeIdx,
          minAngle: -138,
          maxAngle: 138,
          drawTicks: true,
          onChange: (idx) => {
            this.rangeIdx = idx;
            this._updateUI();
            this.onChange();
          }
        });
      }
    }

    _updateUI() {
      const powerBtn = document.getElementById('df-power-btn');
      const powerLed = document.getElementById('df-power-led');
      const meta = document.getElementById('df-range-meta');
      if (powerBtn) powerBtn.classList.toggle('on', this.power);
      if (powerLed) powerLed.classList.toggle('on-red', this.power);

      document.querySelectorAll('.df-range-cell').forEach((cell) => {
        const i = parseInt(cell.getAttribute('data-range-idx'), 10);
        cell.classList.toggle('active', i === this.rangeIdx);
      });

      document.querySelectorAll('.df-dial-label').forEach((lbl) => {
        const i = parseInt(lbl.getAttribute('data-dial-idx'), 10);
        lbl.classList.toggle('active', i === this.rangeIdx);
      });

      if (meta) {
        const r = this.getRange();
        const scaleHint = r.scaleType === 10 ? '请读上排 0–10 刻度' : '请读中排 0–3 刻度';
        meta.innerHTML = `量程 <strong>${r.label}</strong> · ${scaleHint}`;
      }
    }

    render(targetCanvas) {
      const c = targetCanvas || this.canvas;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = c.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const w = Math.round(rect.width * dpr);
      const h = Math.round(rect.height * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }

      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      const W = rect.width;
      const H = rect.height;

      // Cream dial background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#fcf9ef');
      bgGrad.addColorStop(1, '#f0ead8');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Geometry: pivot below bottom center
      const cx = W * 0.5;
      const cy = H * 1.18;
      const R_outer = H * 0.99;
      const R_mid = H * 0.855;
      const R_mirror_in = H * 0.725;
      const R_mirror_out = H * 0.79;
      const R_db = H * 0.675;

      const startAngle = -Math.PI * 0.735; // -132.3 deg (left)
      const endAngle = -Math.PI * 0.265;   // -47.7 deg (right)
      const span = endAngle - startAngle;
      const angFor = (f) => startAngle + f * span;

      // 1. Anti-parallax mirror arc
      ctx.beginPath();
      ctx.arc(cx, cy, R_mirror_out, startAngle - 0.02, endAngle + 0.02);
      ctx.arc(cx, cy, R_mirror_in, endAngle + 0.02, startAngle - 0.02, true);
      ctx.closePath();
      const mirGrad = ctx.createLinearGradient(W * 0.12, 0, W * 0.88, 0);
      mirGrad.addColorStop(0, '#b5bdc4');
      mirGrad.addColorStop(0.28, '#e8eef2');
      mirGrad.addColorStop(0.5, '#9ea7b0');
      mirGrad.addColorStop(0.76, '#eef4f7');
      mirGrad.addColorStop(1, '#aeb6be');
      ctx.fillStyle = mirGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,80,90,0.45)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Highlight > 1/2 recommended reading zone subtly on outer edge
      ctx.beginPath();
      ctx.arc(cx, cy, R_outer + 3.5, angFor(0.5), angFor(1.0));
      ctx.strokeStyle = 'rgba(22, 163, 74, 0.22)';
      ctx.lineWidth = 4;
      ctx.stroke();

      // 2. Outer black arc: 0 - 10 scale (50 subdivisions = 0.2 per minor tick)
      ctx.strokeStyle = '#14171a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, R_outer, startAngle, endAngle);
      ctx.stroke();

      const scaleFactor = W / 360;
      ctx.fillStyle = '#14171a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i <= 50; i++) {
        const frac = i / 50;
        const a = angFor(frac);
        const isMajor = (i % 10 === 0); // 0, 2, 4, 6, 8, 10
        const isMid = (i % 5 === 0) && !isMajor; // 1, 3, 5, 7, 9
        const len = isMajor ? 11 * scaleFactor : (isMid ? 7.5 * scaleFactor : 4.5 * scaleFactor);
        ctx.beginPath();
        ctx.moveTo(cx + R_outer * Math.cos(a), cy + R_outer * Math.sin(a));
        ctx.lineTo(cx + (R_outer + len) * Math.cos(a), cy + (R_outer + len) * Math.sin(a));
        ctx.lineWidth = isMajor ? 1.5 : (isMid ? 1.15 : 0.75);
        ctx.stroke();

        if (isMajor || (W > 460 && isMid)) {
          const val = (i / 5).toFixed(0);
          const lr = R_outer + 19 * scaleFactor;
          ctx.font = `700 ${Math.max(9.5, 11.5 * scaleFactor)}px "JetBrains Mono", Consolas, monospace`;
          ctx.fillText(val, cx + lr * Math.cos(a), cy + lr * Math.sin(a));
        }
      }

      // 3. Middle black arc: 0 - 3 scale (30 major/sub subdivisions = 0.1 per tick, plus 0.05 on zoom)
      ctx.strokeStyle = '#1a1e22';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, R_mid, startAngle, endAngle);
      ctx.stroke();

      const ticks3 = W > 460 ? 60 : 30;
      for (let i = 0; i <= ticks3; i++) {
        const val3 = (i / ticks3) * 3;
        const frac = val3 / 3;
        const a = angFor(frac);
        const isInt = Math.abs(val3 - Math.round(val3)) < 1e-4;
        const isHalf = Math.abs(val3 * 2 - Math.round(val3 * 2)) < 1e-4 && !isInt;
        const isTenth = Math.abs(val3 * 10 - Math.round(val3 * 10)) < 1e-4;
        const len = isInt ? 10 * scaleFactor : (isHalf ? 7.5 * scaleFactor : (isTenth ? 5 * scaleFactor : 3 * scaleFactor));

        ctx.beginPath();
        ctx.moveTo(cx + R_mid * Math.cos(a), cy + R_mid * Math.sin(a));
        ctx.lineTo(cx + (R_mid - len) * Math.cos(a), cy + (R_mid - len) * Math.sin(a));
        ctx.lineWidth = isInt ? 1.45 : (isHalf ? 1.1 : 0.7);
        ctx.stroke();

        if (isInt || (W > 460 && isHalf)) {
          const lr = R_mid - 16 * scaleFactor;
          ctx.font = `700 ${Math.max(9, 10.5 * scaleFactor)}px "JetBrains Mono", Consolas, monospace`;
          ctx.fillText(isInt ? val3.toFixed(0) : val3.toFixed(1), cx + lr * Math.cos(a), cy + lr * Math.sin(a));
        }
      }

      // 4. Inner red dB arc (-10 dB to +2 dB roughly mapped: 0 dB ≈ 0.775V on 1V scale -> 0.775)
      ctx.strokeStyle = '#c1272d';
      ctx.fillStyle = '#c1272d';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy, R_db, angFor(0.18), endAngle);
      ctx.stroke();

      const dbMarks = [-10, -5, -3, -1, 0, 1, 2];
      dbMarks.forEach((db) => {
        // 0 dB = 0.775 of full scale (10 scale)
        const frac = 0.775 * Math.pow(10, db / 20);
        if (frac < 0.15 || frac > 1.01) return;
        const a = angFor(frac);
        ctx.beginPath();
        ctx.moveTo(cx + R_db * Math.cos(a), cy + R_db * Math.sin(a));
        ctx.lineTo(cx + (R_db - 6 * scaleFactor) * Math.cos(a), cy + (R_db - 6 * scaleFactor) * Math.sin(a));
        ctx.stroke();
        const lr = R_db - 13 * scaleFactor;
        ctx.font = `700 ${Math.max(8, 9 * scaleFactor)}px "JetBrains Mono", Consolas, monospace`;
        ctx.fillText(db > 0 ? `+${db}` : `${db}`, cx + lr * Math.cos(a), cy + lr * Math.sin(a));
      });
      ctx.font = `700 ${Math.max(8, 9 * scaleFactor)}px sans-serif`;
      ctx.fillText('dB', cx + (R_db - 5 * scaleFactor) * Math.cos(endAngle + 0.06), cy + (R_db - 5 * scaleFactor) * Math.sin(endAngle + 0.06));

      // Dial text labels
      ctx.fillStyle = '#22262a';
      ctx.font = `800 ${Math.max(10, 12 * scaleFactor)}px "Segoe UI", sans-serif`;
      ctx.fillText('AC VOLTS', cx, H * 0.76);
      ctx.fillStyle = '#555c63';
      ctx.font = `600 ${Math.max(8, 9 * scaleFactor)}px var(--font-mono, monospace)`;
      ctx.fillText('DF2175A  ~  2.5级', cx, H * 0.87);

      // 5. Needle + mirror shadow
      const nAngle = angFor(this.needleFrac);
      const tipR = R_outer + 7 * scaleFactor;
      const tailR = R_db * 0.55;

      // Subtle mirror reflection behind needle
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 2.2 * scaleFactor;
      ctx.beginPath();
      ctx.moveTo(cx + tailR * Math.cos(nAngle + 0.008), cy + tailR * Math.sin(nAngle + 0.008));
      ctx.lineTo(cx + tipR * Math.cos(nAngle + 0.008), cy + tipR * Math.sin(nAngle + 0.008));
      ctx.stroke();
      ctx.restore();

      // Actual sharp crimson-black needle
      ctx.save();
      ctx.strokeStyle = '#c81e1e';
      ctx.lineWidth = Math.max(1.5, 2.0 * scaleFactor);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + tailR * Math.cos(nAngle), cy + tailR * Math.sin(nAngle));
      ctx.lineTo(cx + tipR * Math.cos(nAngle), cy + tipR * Math.sin(nAngle));
      ctx.stroke();

      // Needle tip fine black hairline for accurate reading
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = Math.max(1.1, 1.3 * scaleFactor);
      ctx.beginPath();
      ctx.moveTo(cx + R_mid * Math.cos(nAngle), cy + R_mid * Math.sin(nAngle));
      ctx.lineTo(cx + tipR * Math.cos(nAngle), cy + tipR * Math.sin(nAngle));
      ctx.stroke();
      ctx.restore();

      // Bottom pivot cap cover
      ctx.fillStyle = '#25292d';
      ctx.beginPath();
      ctx.arc(cx, H + 8, 22 * scaleFactor, Math.PI, 0);
      ctx.fill();

      ctx.restore();
    }
  }

  global.DF2175AMeter = DF2175AMeter;
  global.DF_RANGES = DF_RANGES;
})(window);
