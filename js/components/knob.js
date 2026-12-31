/* ==========================================================================
   高精度交互旋钮组件 (支持拖动 / 滚轮 / 点击微调 / 双击归中 / 离散档位 / 无限编码器)
   ========================================================================== */
(function (global) {
  'use strict';

  class RotaryKnob {
    constructor(el, options) {
      this.el = el;
      this.opts = Object.assign({
        mode: 'continuous', // 'continuous' | 'discrete' | 'endless'
        min: 0,
        max: 1,
        value: 0.5,
        centerValue: 0.5,
        step: 0.02,
        steps: null, // array of { label, value } for discrete
        minAngle: -135,
        maxAngle: 135,
        dragSensitivity: 150, // pixels for full range
        wheelStep: 1,
        onChange: () => {},
        onDelta: () => {}, // for endless mode
        formatTooltip: null,
        drawTicks: false
      }, options || {});

      this.cap = el.querySelector('.knob-cap');
      this.pointer = el.querySelector('.knob-pointer');
      this.readoutEl = el.querySelector('.knob-readout-pill');
      this.angle = 0;
      this._dragging = false;
      this._startY = 0;
      this._startX = 0;
      this._startVal = 0;
      this._accum = 0;

      if (this.opts.drawTicks && this.opts.mode === 'discrete' && Array.isArray(this.opts.steps)) {
        this._renderTicks();
      }

      this._bindEvents();
      this.setValue(this.opts.value, true);
    }

    _renderTicks() {
      const ring = this.el.querySelector('.knob-ring');
      if (!ring) return;
      const count = this.opts.steps.length;
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', 'knob-ticks');
      svg.setAttribute('viewBox', '0 0 100 100');

      const minA = this.opts.minAngle;
      const maxA = this.opts.maxAngle;
      for (let i = 0; i < count; i++) {
        const frac = count > 1 ? i / (count - 1) : 0.5;
        const deg = minA + frac * (maxA - minA);
        const rad = (deg - 90) * (Math.PI / 180);
        const r1 = 42;
        const r2 = (i === 0 || i === count - 1 || i % 3 === 0) ? 49 : 46.5;
        const line = document.createElementNS(svgNS, 'line');
        line.setAttribute('x1', (50 + r1 * Math.cos(rad)).toFixed(1));
        line.setAttribute('y1', (50 + r1 * Math.sin(rad)).toFixed(1));
        line.setAttribute('x2', (50 + r2 * Math.cos(rad)).toFixed(1));
        line.setAttribute('y2', (50 + r2 * Math.sin(rad)).toFixed(1));
        line.setAttribute('stroke', (i === 0 || i === count - 1) ? '#1f2427' : '#4a5054');
        line.setAttribute('stroke-width', (i === 0 || i === count - 1) ? '2.2' : '1.4');
        line.setAttribute('stroke-linecap', 'round');
        svg.appendChild(line);
      }
      ring.insertBefore(svg, ring.firstChild);
    }

    _bindEvents() {
      const cap = this.cap;
      if (!cap) return;

      // Pointer drag (vertical up = clockwise/increase, horizontal right = clockwise/increase)
      cap.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        cap.setPointerCapture(e.pointerId);
        this._dragging = true;
        this._startY = e.clientY;
        this._startX = e.clientX;
        this._startVal = this.opts.value;
        this._accum = 0;
        cap.classList.add('dragging');
      });

      cap.addEventListener('pointermove', (e) => {
        if (!this._dragging) return;
        const dy = this._startY - e.clientY;
        const dx = (e.clientX - this._startX) * 0.65;
        const deltaPx = dy + dx;

        if (this.opts.mode === 'endless') {
          const stepPx = 6;
          const diff = deltaPx - this._accum;
          if (Math.abs(diff) >= stepPx) {
            const ticks = Math.trunc(diff / stepPx);
            this._accum += ticks * stepPx;
            this.angle = (this.angle + ticks * 12) % 360;
            this._applyRotation();
            this.opts.onDelta(ticks);
          }
        } else if (this.opts.mode === 'discrete') {
          const maxIdx = this.opts.steps.length - 1;
          const pxPerStep = Math.max(12, Math.min(22, 220 / Math.max(1, maxIdx)));
          const stepShift = Math.round(deltaPx / pxPerStep);
          const nextIdx = Math.max(0, Math.min(maxIdx, this._startVal + stepShift));
          if (nextIdx !== this.opts.value) {
            this.setValue(nextIdx, false);
            if (global.SudaLab) global.SudaLab.playClick('detent');
          }
        } else {
          const range = this.opts.max - this.opts.min;
          const fineFactor = e.shiftKey ? 0.25 : 1;
          let nextVal = this._startVal + (deltaPx / this.opts.dragSensitivity) * range * fineFactor;
          nextVal = Math.max(this.opts.min, Math.min(this.opts.max, nextVal));
          if (Math.abs(nextVal - this.opts.value) > 1e-6) {
            this.setValue(nextVal, false);
          }
        }
      });

      const endDrag = () => {
        if (!this._dragging) return;
        this._dragging = false;
        cap.classList.remove('dragging');
      };
      cap.addEventListener('pointerup', endDrag);
      cap.addEventListener('pointercancel', endDrag);

      // Mouse wheel scrolling directly on knob
      cap.addEventListener('wheel', (e) => {
        e.preventDefault();
        const dir = e.deltaY < 0 ? 1 : -1;
        this.nudge(dir, e.shiftKey);
      }, { passive: false });

      // Double-click to center continuous knob (convenient for "旋钮置中")
      cap.addEventListener('dblclick', (e) => {
        e.preventDefault();
        if (this.opts.mode === 'continuous') {
          this.setValue(this.opts.centerValue, false);
          if (global.SudaLab) global.SudaLab.playClick('key');
        }
      });

      // Optional +/- nudge micro-buttons
      const minusBtn = this.el.querySelector('.knob-nudge[data-dir="-1"]');
      const plusBtn = this.el.querySelector('.knob-nudge[data-dir="1"]');
      if (minusBtn) {
        minusBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.nudge(-1, e.shiftKey);
        });
      }
      if (plusBtn) {
        plusBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.nudge(1, e.shiftKey);
        });
      }
    }

    nudge(dir, fine) {
      if (this.opts.mode === 'endless') {
        this.angle = (this.angle + dir * 15) % 360;
        this._applyRotation();
        this.opts.onDelta(dir * (fine ? 0.25 : 1));
        if (global.SudaLab) global.SudaLab.playClick('detent');
        return;
      }
      if (this.opts.mode === 'discrete') {
        const maxIdx = this.opts.steps.length - 1;
        const nextIdx = Math.max(0, Math.min(maxIdx, this.opts.value + dir));
        if (nextIdx !== this.opts.value) {
          this.setValue(nextIdx, false);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        }
        return;
      }
      const step = this.opts.step * (fine ? 0.25 : 1);
      const nextVal = Math.max(this.opts.min, Math.min(this.opts.max, this.opts.value + dir * step));
      this.setValue(nextVal, false);
    }

    setValue(val, silent) {
      if (this.opts.mode === 'discrete') {
        const maxIdx = this.opts.steps.length - 1;
        const idx = Math.max(0, Math.min(maxIdx, Math.round(val)));
        this.opts.value = idx;
        const frac = maxIdx > 0 ? idx / maxIdx : 0.5;
        this.angle = this.opts.minAngle + frac * (this.opts.maxAngle - this.opts.minAngle);
        this._applyRotation();
        const item = this.opts.steps[idx];
        if (this.readoutEl && item) this.readoutEl.textContent = item.label;
        if (this.cap && item) {
          this.cap.setAttribute('data-tip-val', `当前档位：${item.label}`);
        }
        if (!silent) this.opts.onChange(idx, item);
      } else if (this.opts.mode === 'continuous') {
        const clamped = Math.max(this.opts.min, Math.min(this.opts.max, val));
        this.opts.value = clamped;
        const frac = (clamped - this.opts.min) / (this.opts.max - this.opts.min);
        this.angle = this.opts.minAngle + frac * (this.opts.maxAngle - this.opts.minAngle);
        this._applyRotation();
        const label = this.opts.formatTooltip
          ? this.opts.formatTooltip(clamped)
          : `${Math.round(frac * 100)}%`;
        if (this.readoutEl) this.readoutEl.textContent = label;
        if (this.cap) {
          this.cap.setAttribute('data-tip-val', `当前：${label}（双击可归中）`);
        }
        if (!silent) this.opts.onChange(clamped);
      }
    }

    getValue() {
      return this.opts.value;
    }

    _applyRotation() {
      if (this.cap) {
        this.cap.style.transform = `rotate(${this.angle.toFixed(1)}deg)`;
      }
    }
  }

  global.RotaryKnob = RotaryKnob;
})(window);
