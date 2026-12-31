/* ==========================================================================
   ZX21a 旋转式六盘电阻箱 + 旋转式四盘电容箱 + RC 串联电路交流物理求解器
   严格对照苏州大学《示波器（二）》课件第 6、11、13~16 页
   ========================================================================== */
(function (global) {
  'use strict';

  const R_DECADES = [
    { id: 'r-d0', mult: 10000, label: '×10kΩ' },
    { id: 'r-d1', mult: 1000,  label: '×1000Ω' },
    { id: 'r-d2', mult: 100,   label: '×100Ω' },
    { id: 'r-d3', mult: 10,    label: '×10Ω' },
    { id: 'r-d4', mult: 1,     label: '×1Ω' },
    { id: 'r-d5', mult: 0.1,   label: '×0.1Ω' }
  ];

  const C_DECADES = [
    { id: 'c-d0', mult: 1,     label: '×1μF' },
    { id: 'c-d1', mult: 0.1,   label: '×0.1μF' },
    { id: 'c-d2', mult: 0.01,  label: '×0.01μF' },
    { id: 'c-d3', mult: 0.001, label: '×0.001μF' }
  ];

  class DecadeBox {
    constructor(containerEl, decades, initialDigits, formatFn, onChange) {
      this.containerEl = containerEl;
      this.decades = decades;
      this.digits = initialDigits.slice();
      this.formatFn = formatFn;
      this.onChange = onChange || (() => {});
      this._build();
      this._syncUI();
    }

    getValue() {
      let sum = 0;
      for (let i = 0; i < this.decades.length; i++) {
        sum += this.digits[i] * this.decades[i].mult;
      }
      return +sum.toFixed(4);
    }

    setDigit(idx, val, silent) {
      this.digits[idx] = ((val % 10) + 10) % 10;
      this._syncUI();
      if (!silent) this.onChange(this.getValue());
    }

    setDigits(arr, silent) {
      for (let i = 0; i < this.digits.length; i++) {
        this.digits[i] = Math.max(0, Math.min(9, Math.round(arr[i] || 0)));
      }
      this._syncUI();
      if (!silent) this.onChange(this.getValue());
    }

    _build() {
      if (!this.containerEl) return;
      this.containerEl.innerHTML = this.decades.map((d, idx) => {
        // 10 digits (0..9) arranged around 300° arc (-150°..+150°)
        const nums = [];
        for (let n = 0; n <= 9; n++) {
          const deg = -150 + (n / 9) * 300;
          const rad = (deg - 90) * (Math.PI / 180);
          const x = 31 + 24.5 * Math.cos(rad);
          const y = 31 + 24.5 * Math.sin(rad);
          nums.push(`<span class="decade-num" data-n="${n}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;">${n}</span>`);
        }
        return `
          <div class="decade-unit" id="${d.id}">
            <div class="decade-dial">
              ${nums.join('')}
              <div class="decade-knob" data-decade-idx="${idx}" data-tip-title="${d.label} 旋钮" data-tip="左键点击 +1，右键点击 -1，或滚动鼠标滚轮调节档位 (0~9)"></div>
            </div>
            <span class="decade-mult">${d.label}</span>
          </div>
        `;
      }).join('');

      this.containerEl.querySelectorAll('.decade-knob').forEach((knob) => {
        const idx = parseInt(knob.getAttribute('data-decade-idx'), 10);
        knob.addEventListener('click', (e) => {
          e.stopPropagation();
          this.setDigit(idx, this.digits[idx] + 1, false);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        });
        knob.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.setDigit(idx, this.digits[idx] - 1, false);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        });
        knob.addEventListener('wheel', (e) => {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          this.setDigit(idx, this.digits[idx] + dir, false);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        }, { passive: false });
      });
    }

    _syncUI() {
      if (!this.containerEl) return;
      this.decades.forEach((d, idx) => {
        const unit = document.getElementById(d.id);
        if (!unit) return;
        const val = this.digits[idx];
        const deg = -150 + (val / 9) * 300;
        const knob = unit.querySelector('.decade-knob');
        if (knob) {
          knob.style.transform = `rotate(${deg.toFixed(1)}deg)`;
          knob.setAttribute('data-tip-val', `当前指向：${val}（${d.label}）`);
        }
        unit.querySelectorAll('.decade-num').forEach((el) => {
          const n = parseInt(el.getAttribute('data-n'), 10);
          el.classList.toggle('active', n === val);
        });
      });
      if (this.formatFn) this.formatFn(this.getValue());
    }
  }

  class RCExperimentBench {
    constructor(onChange) {
      this.onChange = onChange || (() => {});

      // Start slightly off so Step 2 teaches setting C=0.500μF and R=200.0Ω!
      this.rBox = new DecadeBox(
        document.getElementById('r-dials-grid'),
        R_DECADES,
        [0, 0, 0, 0, 0, 0], // Starts at 0.0 Ω (also highlights Slide 20 Caution #3 if untouched!)
        (rVal) => {
          const el = document.getElementById('r-live-val');
          if (el) el.textContent = `R = ${rVal.toFixed(1)} Ω`;
          this._syncPresetButtons();
        },
        () => this.onChange()
      );

      this.cBox = new DecadeBox(
        document.getElementById('c-dials-grid'),
        C_DECADES,
        [0, 1, 0, 0], // Starts at 0.100 μF (Step 2 sets to 0.500 μF)
        (cVal) => {
          const el = document.getElementById('c-live-val');
          if (el) el.textContent = `C = ${cVal.toFixed(3)} μF`;
          this._syncPresetButtons();
        },
        () => this.onChange()
      );

      this._bindPresets();
      this._syncPresetButtons();
    }

    reset() {
      this.rBox.setDigits([0, 0, 0, 0, 0, 0], true);
      this.cBox.setDigits([0, 1, 0, 0], true);
      this._syncPresetButtons();
      this.onChange();
    }

    getR() { return this.rBox ? this.rBox.getValue() : 0; }     // Ohms
    getC_uF() { return this.cBox ? this.cBox.getValue() : 0; }  // microFarads

    setResistancePreset(ohms) {
      // Encode into 6 decades: 10k, 1k, 100, 10, 1, 0.1
      const tenths = Math.round(ohms * 10);
      const d5 = tenths % 10;
      const d4 = Math.floor(tenths / 10) % 10;
      const d3 = Math.floor(tenths / 100) % 10;
      const d2 = Math.floor(tenths / 1000) % 10;
      const d1 = Math.floor(tenths / 10000) % 10;
      const d0 = Math.floor(tenths / 100000) % 10;
      this.rBox.setDigits([d0, d1, d2, d3, d4, d5], false);
    }

    setCapacitancePreset(uF) {
      // Encode into 4 decades: 1, 0.1, 0.01, 0.001 uF
      const nf = Math.round(uF * 1000);
      const d3 = nf % 10;
      const d2 = Math.floor(nf / 10) % 10;
      const d1 = Math.floor(nf / 100) % 10;
      const d0 = Math.floor(nf / 1000) % 10;
      this.cBox.setDigits([d0, d1, d2, d3], false);
    }

    /**
     * Exact series RC transfer function from total source voltage U to resistor voltage U_R:
     * H(jω) = R / (R + 1/(jωC)) = (R / √(R² + Xc²)) * exp(+j φ0), where φ0 = atan(1 / (ω R C)) > 0.
     * Thus U lags U_R by φ = -φ0 (matching Slide 6 formula: φ = -arctg(1 / (2πfRC))).
     */
    getRCPhysics(freqHz) {
      const R = this.getR();
      const C = this.getC_uF() * 1e-6;
      if (freqHz <= 0 || C <= 0) {
        return { gain: 0, phaseLeadRad: 0, phaseDeg: 0, dtMs: 0, openCircuit: true };
      }
      if (R <= 0) {
        return { gain: 0, phaseLeadRad: Math.PI / 2, phaseDeg: -90, dtMs: 0, zeroR: true };
      }
      const xc = 1 / (2 * Math.PI * freqHz * C);
      const z = Math.sqrt(R * R + xc * xc);
      const gain = R / z;
      const phaseLeadRad = Math.atan(xc / R); // U_R leads U by phaseLeadRad
      const phaseDeg = -(phaseLeadRad * 180) / Math.PI; // Slide 6 convention: φ = -arctg(...)
      const Tms = 1000 / freqHz;
      const dtMs = (phaseLeadRad / (2 * Math.PI)) * Tms;
      return { gain, phaseLeadRad, phaseDeg, dtMs, Tms, openCircuit: false, zeroR: false };
    }

    _bindPresets() {
      document.querySelectorAll('[data-r-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = parseFloat(btn.getAttribute('data-r-preset'));
          this.setResistancePreset(val);
          if (global.SudaLab) {
            global.SudaLab.playClick('detent');
            global.SudaLab.showToast(`电阻箱已设为 R = ${val.toFixed(1)} Ω`);
          }
        });
      });

      document.querySelectorAll('[data-c-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = parseFloat(btn.getAttribute('data-c-preset'));
          this.setCapacitancePreset(val);
          if (global.SudaLab) {
            global.SudaLab.playClick('detent');
            global.SudaLab.showToast(`电容箱已设为 C = ${val.toFixed(3)} μF`);
          }
        });
      });
    }

    _syncPresetButtons() {
      const r = this.getR();
      const c = this.getC_uF();
      document.querySelectorAll('[data-r-preset]').forEach((btn) => {
        const val = parseFloat(btn.getAttribute('data-r-preset'));
        btn.classList.toggle('active', Math.abs(r - val) < 0.05);
      });
      document.querySelectorAll('[data-c-preset]').forEach((btn) => {
        const val = parseFloat(btn.getAttribute('data-c-preset'));
        btn.classList.toggle('active', Math.abs(c - val) < 0.0005);
      });
    }
  }

  global.RCExperimentBench = RCExperimentBench;
})(window);
