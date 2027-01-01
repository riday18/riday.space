/* The home page tiles' float, cursor push and halo for the pictures on the campaign pages. Same numbers as show() in /app.js. */
{
  const tiles = [...document.querySelectorAll("main figure")].map(el => {
    const pic = el.querySelector("img, video"), glow = new Image();
    glow.className = "glow";
    glow.alt = "";
    glow.loading = "lazy";
    glow.src = pic.poster || pic.src;
    el.prepend(glow);
    const r = Math.random;
    return { el, p1: r() * 6.283, p2: r() * 6.283, s1: 0.00045 + r() * 0.00035, s2: 0.0004 + r() * 0.0003, amp: 0.6 + r() * 0.6, rot: r() - 0.5, x: 0, y: 0 };
  });
  const mouse = { x: 0, y: 0, active: false };
  addEventListener("pointermove", e => { if (e.pointerType === "mouse") { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; } }, { passive: true });
  document.addEventListener("pointerleave", () => { mouse.active = false; });
  addEventListener("blur", () => { mouse.active = false; });

  let last = 0;
  const frame = now => {
    const dt = last ? Math.min(Math.max((now - last) / 16.667, 0.25), 3) : 1, W = innerWidth, H = innerHeight;
    last = now;
    const rects = tiles.map(t => t.el.getBoundingClientRect());
    tiles.forEach((t, i) => {
      const r = rects[i];
      // A slider holds still under the cursor, so its handle doesn't slip while it's dragged.
      if (r.bottom < -100 || r.top > H + 100 || t.el.matches(":hover:has(input)")) return;
      let tx = 0, ty = 0;
      if (mouse.active) {
        const dx = r.left + r.width / 2 - mouse.x, dy = r.top + r.height / 2 - mouse.y, d = Math.max(Math.hypot(dx, dy), 1);
        const push = 18 * Math.exp(-(d * d) / (2 * 300 * 300));
        tx = dx / d * push - (mouse.x / W - 0.5) * 10;
        ty = dy / d * push - (mouse.y / H - 0.5) * 8;
      }
      const k = 1 - Math.pow(0.93, dt);
      t.x += (tx - t.x) * k;
      t.y += (ty - t.y) * k;
      t.el.style.translate = `${(t.x + Math.sin(now * t.s1 + t.p1) * 5 * t.amp).toFixed(2)}px ${(t.y + Math.cos(now * t.s2 + t.p2) * 6 * t.amp).toFixed(2)}px`;
      t.el.style.rotate = `${(Math.sin(now * t.s2 * 0.8 + t.p1) * 0.35 * t.rot).toFixed(3)}deg`;
    });
    requestAnimationFrame(frame);
  };
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(frame);
}
