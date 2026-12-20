'use strict';
// A bundle of closed, deforming light filaments. The envelope, small scale
// folds and orbit move independently. Voice energy drives their amplitudes.
class Orb {
  constructor(canvas, mini = false) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mini = mini;
    this.level = this.target = 0;
    this.phase = 'idle';
    this.motion = true;
    this.enabled = true;
    this.time = 1.7;
    this.last = 0;
    this.frame = (t) => {
      if (!this.enabled || document.hidden) return;
      if (t - this.last >= (this.phase === 'idle' ? 100 : 15) || !this.last) {
        this.time += Math.min(0.055, (t - this.last) / 1000);
        this.last = t;
        this.level += (this.target - this.level) * 0.4;
        this.target *= 0.88;
        this.draw(this.motion ? this.time : 1.7);
      }
      if (this.motion && !['idle', 'compact'].includes(this.phase))
        this.raf = requestAnimationFrame(this.frame);
    };
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    document.addEventListener('visibilitychange', () => this.start());
    this.resize();
  }
  resize() {
    const size = this.canvas.offsetWidth;
    if (!size) return;
    const pixels = Math.floor(size * Math.max(1.25, Math.min(devicePixelRatio, 2)));
    this.canvas.width = this.canvas.height = pixels;
    this.ctx.setTransform(pixels / 400, 0, 0, pixels / 400, pixels / 2, pixels / 2);
    this.start();
  }
  start() {
    cancelAnimationFrame(this.raf);
    this.last = 0;
    if (this.enabled && !document.hidden) this.raf = requestAnimationFrame(this.frame);
  }
  update(phase, motion = true, enabled = true) {
    if (phase === this.phase && this.motion === motion && this.enabled === enabled) return;
    this.phase = phase;
    this.enabled = enabled;
    this.motion = motion;
    this.start();
  }
  draw(t) {
    const g = this.ctx,
      { sin, cos, PI } = Math,
      full = PI * 2;
    const talking = this.phase === 'speaking',
      hearing = this.phase === 'listening';
    const a = hearing ? this.level : talking ? 0.3 + 0.15 * sin(t * 12) + 0.13 * cos(t * 18) : 0.035;
    const turn = this.phase === 'working' ? t * 0.98 : t * 0.18;
    g.clearRect(-202, -202, 404, 404);
    g.save();
    const s = (this.mini ? 1.13 : 1.02) + 0.016 * sin(2 * t) + a * 0.06;
    g.scale(s, s);
    g.globalCompositeOperation = 'lighter';
    const glow = (x, y, r, color, alpha) => {
      const wash = g.createRadialGradient(x, y, 0, x, y, r);
      wash.addColorStop(0, color);
      wash.addColorStop(0.48, color + '66');
      wash.addColorStop(1, color + '00');
      g.fillStyle = wash;
      g.globalAlpha = alpha;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    };
    glow(
      -48,
      -52,
      146,
      this.phase === 'error' ? '#ff922d' : this.phase === 'done' ? '#42e7b0' : '#167dff',
      0.19 + a * 0.1,
    );
    glow(54, 41, 154, '#7835fd', 0.23);
    glow(8, 18, 115, '#213ec7', 0.24);
    g.rotate(-0.32 + 0.13 * sin(0.7 * t));
    const colors = [
      '#75fff8',
      '#4c96ff',
      '#857aff',
      '#e8a4ff',
      '#f474fb',
      '#6764ff',
      '#4d98ff',
      '#4cfcfe',
      '#75fff8',
    ];
    const gradient = g.createConicGradient(-2.38 + 0.3 * sin(t * 0.4), 0, 0);
    colors.forEach((c, i) => gradient.addColorStop(i / 8, c));
    const count = this.mini ? 36 : 76,
      n = this.mini ? 86 : 182;
    for (let l = 0; l < 3; l++) {
      const seed = (l * full) / 3;
      const first = l === 0;
      for (let i = 0; i <= count; i++) {
        const u = i / count,
          q = u * 2 - 1;
        g.beginPath();
        for (let j = 0; j <= n; j++) {
          const th = (full * j) / n;
          const phi = th + turn + seed;
          const k = sin(2 * phi + t * 0.37 + 1.3 * u);
          const b = sin(3 * phi - t * 0.56 + q + 0.4);
          const side = sin(phi + q * 1.8 + t * 0.83);
          let radius =
            115 +
            q * 17 +
            (16 + a * 14) * k +
            9 * b +
            side * 9 +
            3.5 * cos(5 * phi - t * 0.75 + q) +
            a * 8 * sin(8 * phi + t * 4 + u * 2);
          let x = cos(th) * radius,
            y = sin(th) * radius;
          if (!first) {
            const twist = (l === 1 ? 1 : -1) * (0.7 + 0.47 * sin(t * 0.72 + seed));
            const sweep = sin(th + seed * 0.44 + 0.3 * cos(t * 0.69)) * (1 - q * q * 0.32);
            x += sweep * (22 + 10 * q) * twist;
            y += sweep * (41 + 18 * sin(t * 0.5 + q) + q * 18);
            x *= 0.91;
            y *= 0.88;
          }
          if (j) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.closePath();
        const edge = i === 0 || i === count;
        g.globalAlpha =
          (edge ? 0.76 : 0.1 + 0.085 * (0.5 + 0.5 * cos(u * 13 + t * 0.68))) * (this.mini ? 1.3 : 1);
        g.strokeStyle = gradient;
        g.lineWidth = edge ? 1.08 : this.mini ? 1.75 : 0.74;
        g.stroke();
      }
    }
    for (let j = 0; j < 5; j++) {
      const phi = (full * j) / 5 + turn - 0.24;
      const r = 109 + 12 * sin(phi * 3 + t);
      glow(
        r * cos(phi),
        r * sin(phi),
        55,
        ['#dd55ff', '#7154ff', '#3385ff', '#25ceff', '#736dff'][j],
        0.24 + a * 0.15,
      );
    }
    if (!this.mini) {
      g.fillStyle = gradient;
      for (let j = 1; j < 410; j++) {
        const phi = j * 2.39996 + t * 0.06;
        const r = 135 + 34 * sin(j * 47.43 + t * 0.4) + 14 * cos(3 * phi + t * 0.35);
        g.globalAlpha = 0.36 + 0.34 * cos(j * 13 + t);
        const size = 0.42 + 0.94 * (0.5 + 0.5 * sin(j * 2.3));
        g.fillRect(r * cos(phi), r * sin(phi), size, size);
      }
    }
    g.restore();
  }
}
