/* ==========================================================================
   高精度模拟指针表头通用渲染引擎 (AnalogMeterCanvas)
   支持：
   - AC5/1 零中检流计 (-10 ~ 0 ~ +10 格，带电磁阻尼与机械调零)
   - QJ44 零中检流计 (-20 ~ 0 ~ +20 格)
   - C31-A / C31-V 0.5级镜面电表 (0 ~ 150 格，每大格10小格，精准估读)
   ========================================================================== */
(function (global) {
  'use strict';

  class AnalogMeterCanvas {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = Object.assign({
        minVal: -10,
        maxVal: 10,
        majorStep: 5,
        minorStep: 1,
        zeroCenter: true,
        mirror: true,
        title: 'AC5/1',
        subtitle: 'G',
        unitLabel: 'div',
        needleColor: '#c81e1e',
        stiffness: 65,
        damping: 9.5
      }, opts || {});

      this.targetVal = this.opts.zeroCenter ? 0 : this.opts.minVal;
      this.curVal = this.targetVal;
      this.vel = 0;
      this.locked = false;
    }

    setTarget(val) {
      const span = this.opts.maxVal - this.opts.minVal;
      const lo = this.opts.minVal - span * 0.04;
      const hi = this.opts.maxVal + span * 0.04;
      this.targetVal = Math.max(lo, Math.min(hi, val));
    }

    setDamping(d) {
      this.opts.damping = d;
    }

    step(dt) {
      if (this.locked) {
        this.vel = 0;
        this.curVal += ((this.opts.zeroCenter ? 0 : this.opts.minVal) - this.curVal) * Math.min(1, dt * 14);
        return;
      }
      const acc = (this.targetVal - this.curVal) * this.opts.stiffness - this.vel * this.opts.damping;
      this.vel += acc * dt;
      this.curVal += this.vel * dt;
      const span = this.opts.maxVal - this.opts.minVal;
      if (this.curVal < this.opts.minVal - span * 0.05) {
        this.curVal = this.opts.minVal - span * 0.05;
        this.vel = Math.max(0, this.vel);
      }
      if (this.curVal > this.opts.maxVal + span * 0.05) {
        this.curVal = this.opts.maxVal + span * 0.05;
        this.vel = Math.min(0, this.vel);
      }
    }

    render() {
      const c = this.canvas;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = c.getBoundingClientRect();
      const W = rect.width || c.clientWidth || 260;
      const H = rect.height || c.clientHeight || 140;
      if (W < 20 || H < 20) return;

      const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }

      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // Cream dial background
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#fcfaf2');
      bg.addColorStop(1, '#ede7d8');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.5;
      const cy = H * 1.18;
      const R = H * 0.96;
      const startA = -Math.PI * 0.74;
      const endA = -Math.PI * 0.26;
      const spanA = endA - startA;
      const minV = this.opts.minVal;
      const maxV = this.opts.maxVal;
      const angOf = (v) => startA + ((v - minV) / (maxV - minV)) * spanA;

      // Mirror anti-parallax arc
      if (this.opts.mirror) {
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.87, startA - 0.02, endA + 0.02);
        ctx.arc(cx, cy, R * 0.79, endA + 0.02, startA - 0.02, true);
        ctx.closePath();
        const mg = ctx.createLinearGradient(W * 0.1, 0, W * 0.9, 0);
        mg.addColorStop(0, '#adb6bf');
        mg.addColorStop(0.3, '#eef4f8');
        mg.addColorStop(0.55, '#9aa4ae');
        mg.addColorStop(0.8, '#f0f6fa');
        mg.addColorStop(1, '#a9b2bb');
        ctx.fillStyle = mg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(60,70,80,0.4)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }

      // Main scale arc
      ctx.strokeStyle = '#181c20';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, R, startA, endA);
      ctx.stroke();

      // Ticks & Numbers
      const sf = W / 280;
      const totalSteps = Math.round((maxV - minV) / this.opts.minorStep);
      ctx.fillStyle = '#161a1d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i <= totalSteps; i++) {
        const v = minV + i * this.opts.minorStep;
        const a = angOf(v);
        const isZero = Math.abs(v) < 1e-6 && this.opts.zeroCenter;
        const isMajor = Math.abs(v / this.opts.majorStep - Math.round(v / this.opts.majorStep)) < 1e-4;
        const isMid = !isMajor && Math.abs(v / (this.opts.majorStep / 2) - Math.round(v / (this.opts.majorStep / 2))) < 1e-4;

        const len = isMajor ? 10 * sf : (isMid ? 7 * sf : 4 * sf);
        ctx.strokeStyle = isZero ? '#c81e1e' : '#181c20';
        ctx.lineWidth = isZero ? 2.0 : (isMajor ? 1.4 : 0.75);
        ctx.beginPath();
        ctx.moveTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
        ctx.lineTo(cx + (R + len) * Math.cos(a), cy + (R + len) * Math.sin(a));
        ctx.stroke();

        if (isMajor) {
          const lr = R + 17 * sf;
          ctx.fillStyle = isZero ? '#c81e1e' : '#161a1d';
          ctx.font = `700 ${Math.max(8.5, 10 * sf)}px "JetBrains Mono", Consolas, monospace`;
          const disp = this.opts.zeroCenter ? Math.abs(Math.round(v)) : Math.round(v);
          ctx.fillText(String(disp), cx + lr * Math.cos(a), cy + lr * Math.sin(a));
        }
      }

      // Labels on dial face
      ctx.fillStyle = '#20262b';
      ctx.font = `800 ${Math.max(10, 12 * sf)}px "Segoe UI", sans-serif`;
      ctx.fillText(this.opts.title, cx, H * 0.68);
      ctx.fillStyle = '#4f575f';
      ctx.font = `600 ${Math.max(8.5, 9.5 * sf)}px "JetBrains Mono", monospace`;
      ctx.fillText(this.opts.subtitle, cx, H * 0.81);

      // Needle & reflection
      const nA = angOf(this.curVal);
      const tipR = R + 7 * sf;
      const tailR = R * 0.5;

      if (this.opts.mirror) {
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.lineWidth = 2.0 * sf;
        ctx.beginPath();
        ctx.moveTo(cx + tailR * Math.cos(nA + 0.008), cy + tailR * Math.sin(nA + 0.008));
        ctx.lineTo(cx + tipR * Math.cos(nA + 0.008), cy + tipR * Math.sin(nA + 0.008));
        ctx.stroke();
      }

      ctx.strokeStyle = this.opts.needleColor;
      ctx.lineWidth = Math.max(1.5, 1.8 * sf);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + tailR * Math.cos(nA), cy + tailR * Math.sin(nA));
      ctx.lineTo(cx + tipR * Math.cos(nA), cy + tipR * Math.sin(nA));
      ctx.stroke();

      ctx.strokeStyle = '#111';
      ctx.lineWidth = Math.max(1.0, 1.2 * sf);
      ctx.beginPath();
      ctx.moveTo(cx + R * 0.82 * Math.cos(nA), cy + R * 0.82 * Math.sin(nA));
      ctx.lineTo(cx + tipR * Math.cos(nA), cy + tipR * Math.sin(nA));
      ctx.stroke();

      // Pivot cover
      ctx.fillStyle = '#262a2e';
      ctx.beginPath();
      ctx.arc(cx, H + 6, 18 * sf, Math.PI, 0);
      ctx.fill();

      ctx.restore();
    }
  }

  global.AnalogMeterCanvas = AnalogMeterCanvas;
})(window);
