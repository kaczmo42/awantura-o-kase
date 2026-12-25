'use strict';
/** Efekty wizualne: konfetti, napisy na cały ekran, liczniki punktów. */
const FX = (() => {
  // ---------- konfetti ----------
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  let parts = [];
  let running = false;
  const COLORS = ['#ffd23f', '#ff3b4e', '#3ddc84', '#5ce1e6', '#c3a6ff', '#ffffff'];

  function resize() { canvas.width = innerWidth * devicePixelRatio; canvas.height = innerHeight * devicePixelRatio; }
  addEventListener('resize', resize); resize();

  function confetti(amount = 140) {
    const W = canvas.width, H = canvas.height, s = devicePixelRatio;
    for (let i = 0; i < amount; i++) {
      const fromLeft = i % 2 === 0;
      parts.push({
        x: fromLeft ? 0 : W, y: H * 0.75,
        vx: (fromLeft ? 1 : -1) * (6 + Math.random() * 10) * s,
        vy: -(14 + Math.random() * 12) * s,
        w: (6 + Math.random() * 6) * s, h: (8 + Math.random() * 8) * s,
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
        c: COLORS[i % COLORS.length], life: 0,
      });
    }
    if (!running) { running = true; requestAnimationFrame(step); }
  }
  function step() {
    g.clearRect(0, 0, canvas.width, canvas.height);
    const s = devicePixelRatio;
    parts = parts.filter(p => p.y < canvas.height + 40 && p.life < 400);
    for (const p of parts) {
      p.life++; p.vy += 0.45 * s; p.vx *= 0.985; p.vy *= 0.99;
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r);
      g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.life * 0.1)));
      g.restore();
    }
    if (parts.length) requestAnimationFrame(step);
    else { running = false; g.clearRect(0, 0, canvas.width, canvas.height); }
  }

  // ---------- duży napis na środku ----------
  const flashEl = document.createElement('div');
  flashEl.className = 'flash';
  document.body.appendChild(flashEl);
  function flash(text, kind = 'gold') {
    flashEl.textContent = text;
    flashEl.className = 'flash ' + kind;
    void flashEl.offsetWidth;
    flashEl.classList.add('show');
  }

  // ---------- licznik, który „nabija” punkty ----------
  const shown = new WeakMap();
  function count(el, to, ms = 700) {
    const from = shown.has(el) ? shown.get(el) : to;
    shown.set(el, to);
    if (from === to) { el.textContent = to; return; }
    const t0 = performance.now();
    el.classList.add('counting');
    (function frame(now) {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(frame);
      else el.classList.remove('counting');
    })(t0);
  }

  // ---------- „+25” wylatujące nad elementem ----------
  function floatText(target, text) {
    if (!target) return;
    const r = target.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'float-plus';
    el.textContent = text;
    el.style.left = (r.right - 40) + 'px';
    el.style.top = (r.top + r.height / 2 - 12) + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }

  return { confetti, flash, count, floatText };
})();
