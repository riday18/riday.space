(function () {
  "use strict";

  /* ================= helpers ================= */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var slugify = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var num = function (v, d) { v = Number(v); return isFinite(v) ? v : d; };
  var hashStr = function (s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  function rngFrom(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var ICONS = {
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>'
  };

  /* Stand-in desk drawn to match the Figma render's proportions, used until a desk animation is uploaded. */
  var PLACEHOLDER_SCENE =
    '<svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
    '<defs><linearGradient id="dk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d8a86"/><stop offset="1" stop-color="#5c5a57"/></linearGradient>' +
    '<linearGradient id="tw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b9b7b3"/><stop offset="1" stop-color="#77746f"/></linearGradient>' +
    '<radialGradient id="sc" cx="0.45" cy="0.4" r="0.8"><stop offset="0" stop-color="#1d2a33"/><stop offset="1" stop-color="#07090b"/></radialGradient>' +
    '<radialGradient id="lt" cx="0.5" cy="0.1" r="0.6"><stop offset="0" stop-color="#fff" stop-opacity="0.10"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>' +
    '<ellipse cx="500" cy="700" rx="470" ry="80" fill="url(#lt)"/>' +
    '<polygon points="110,678 890,678 935,722 65,722" fill="url(#dk)"/>' +
    '<rect x="65" y="722" width="870" height="24" fill="#2b2a28"/>' +
    '<rect x="151" y="508" width="68" height="199" fill="url(#tw)"/>' +
    '<rect x="203" y="508" width="16" height="199" fill="#4d4b48"/>' +
    '<rect x="472" y="697" width="343" height="33" fill="#0d0d0d"/>' +
    '<ellipse cx="623" cy="705" rx="17" ry="8" fill="#d8d6d2"/>' +
    '<rect x="286" y="688" width="158" height="22" rx="3" fill="#cfcdc9"/>' +
    '<rect x="286" y="707" width="158" height="6" rx="2" fill="#8b8985"/>' +
    '<rect x="486" y="661" width="28" height="22" fill="#1b1b1b"/>' +
    '<rect x="440" y="680" width="120" height="6" rx="2" fill="#202020"/>' +
    '<rect x="299" y="436" width="403" height="229" fill="#1a1a1a"/>' +
    '<rect x="303" y="440" width="395" height="221" fill="url(#sc)"/>' +
    "</svg>";

  var DEFAULT_COLLAGE = {
    base_size: 0.62, falloff: 0.9, falloff_curve: 1.4, min_scale: 0.28, relevance_weight: 0.75,
    randomness: 0.35, gap: 22, spread: 0.85, float: 1, cursor: 1, hover_scale: 1.06, mobile_scale: 1.5, seed: 7, reshuffle: false,
    grid_crop: 0.7, scroll_length: 1
  };
  var DEFAULT_SCENE = {
    animation: "", duration_ms: 2500, screen_image: "", width_desktop: 100, width_mobile: 170,
    monitor_left: 30.3, monitor_top: 44.0, monitor_width: 39.5, monitor_height: 22.1,
    clear_areas: [
      { left: 6.5, top: 66, width: 87, height: 9 },
      { left: 14.5, top: 50, width: 8.5, height: 18 }
    ]
  };
  var PLACEHOLDER_ASPECTS = [16 / 9, 4 / 3, 1, 3 / 4, 4 / 5, 21 / 9, 2 / 3, 3 / 2];

  /* ================= content ================= */
  function load(name) {
    if (window.__CONTENT__ && window.__CONTENT__[name]) return Promise.resolve(window.__CONTENT__[name]);
    return fetch("content/" + name + ".json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("Could not load content/" + name + ".json");
      return r.json();
    });
  }

  Promise.all([load("site"), load("projects"), load("experience")])
    .then(function (d) { start(d[0] || {}, (d[1] && d[1].projects) || [], (d[2] && d[2].entries) || []); })
    .catch(function (e) {
      document.body.insertAdjacentHTML("afterbegin",
        '<p style="padding:8rem 1.5rem 0">The site content could not load. If you opened this file directly, run a local server instead (see README). ' + esc(e.message) + "</p>");
    });

  function start(site, projects, entries) {
    var scene = Object.assign({}, DEFAULT_SCENE, site.scene || {});
    var opts = Object.assign({}, DEFAULT_COLLAGE, site.collage || {});
    var domain = site.domain || "riday.space";

    projects.forEach(function (p) {
      p.slug = p.slug || slugify(p.title);
      p.relevance = clamp(num(p.relevance, 5), 1, 10);
    });

    /* ---------- text, nav, about, contact ---------- */
    document.title = domain;
    $("#nav-logo").textContent = domain;

    var socials = [];
    if (site.instagram) socials.push({ k: "instagram", href: "https://instagram.com/" + encodeURIComponent(String(site.instagram).replace(/^@/, "")), label: "Instagram" });
    if (site.linkedin) socials.push({ k: "linkedin", href: site.linkedin, label: "LinkedIn" });
    if (site.email) socials.push({ k: "mail", href: "mailto:" + site.email, label: "Email" });
    var socialHTML = socials.map(function (s) {
      return '<a href="' + esc(s.href) + '" aria-label="' + s.label + '"' + (s.k === "mail" ? "" : ' rel="noopener" target="_blank"') + ">" + ICONS[s.k] + "</a>";
    }).join("");
    $("#nav-social").innerHTML = socialHTML;
    $("#contact-social").innerHTML = socialHTML;

    var photo = $("#intro-photo");
    if (site.photo) photo.innerHTML = '<img src="' + esc(site.photo) + '" alt="' + esc(site.name || "") + '">';
    $("#intro-text").textContent = site.intro || "";
    $("#screen-text").textContent = site.intro || "";
    if (site.photo) $("#screen-photo").innerHTML = '<img src="' + esc(site.photo) + '" alt="">';

    $("#about-lead").textContent = site.about || "";
    $("#ops-intro").textContent = site.operations_intro || "";
    $("#roles").innerHTML = entries.filter(function (e) { return e.group === "design"; }).map(function (e) {
      return "<li><strong>" + esc(e.org) + "</strong><span>" + esc(e.role) + "</span><span>" + esc(e.dates) + "</span></li>";
    }).join("");
    $("#ops-list").innerHTML = entries.filter(function (e) { return e.group === "operations"; }).map(function (e) {
      var meta = [e.place, e.dates, e.tag].filter(Boolean).map(esc).join(", ");
      return '<article class="op"><div><h4>' + esc(e.org) + '</h4><p class="op-role">' + esc(e.role) +
        '</p><p class="op-meta">' + meta + "</p></div><ul>" +
        (e.points || []).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul></article>";
    }).join("");

    var mail = $("#contact-mail");
    mail.href = "mailto:" + (site.email || "");
    mail.textContent = site.email || "";
    $("#contact-meta").textContent = site.location || "";

    /* active nav link: the section crossing the middle of the screen */
    var navLinks = Array.prototype.slice.call(document.querySelectorAll(".nav-links a, .screen-nav a"));
    function setActive(id) { navLinks.forEach(function (a) { a.setAttribute("aria-current", a.getAttribute("data-section") === id ? "true" : "false"); }); }
    setActive("work");
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (list) {
        list.forEach(function (en) { if (en.isIntersecting) setActive(en.target.id); });
      }, { rootMargin: "-50% 0px -50% 0px" });
      ["work", "about", "contact"].forEach(function (id) { io.observe(document.getElementById(id)); });
    }

    /* "let's work together" message bubble: built now so the grid can make room for it,
       then positioned by the scroll animation (see showBubble) */
    (function buildBubble() {
      var text = site.cta_text || "";
      var href = site.cta_link || (site.email ? "mailto:" + site.email : "");
      if (!text || !href) return;
      var el = document.createElement("a");
      el.className = "bubble";
      el.id = "bubble";
      el.href = href;
      if (!/^mailto:/.test(href)) { el.target = "_blank"; el.rel = "noopener"; }
      el.innerHTML = '<span class="bubble-body"><span class="bubble-text">' + esc(text) + '</span>' +
        '<svg class="bubble-tail" viewBox="0 0 30 22" aria-hidden="true"><path d="M21 0C21 9 17 16 0 22C10 22.5 20 20.5 27 15.5L30 0Z"/></svg>' +
        '<span class="bubble-btn" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></span></span>';
      $("#stage-pin").appendChild(el);
    })();

    /* ================= stage: scene + collage ================= */
    var stage = $("#work");
    var pin = $("#stage-pin");
    var intro = $("#intro");
    var sceneEl = $("#scene");
    var sceneArt = $("#scene-art");
    var screenEl = $("#scene-screen");
    var collageEl = $("#collage");
    var sceneAspect = 1;
    var revealed = false;
    var geom = null;
    var tiles = [];

    /* image sizes: real images use their natural aspect ratio, placeholders get a varied one */
    function measure(src) {
      return new Promise(function (res) {
        if (!src) return res(0);
        var im = new Image();
        var done = false;
        var finish = function (v) { if (!done) { done = true; res(v); } };
        im.onload = function () { finish(im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : 0); };
        im.onerror = function () { finish(0); };
        setTimeout(function () { finish(0); }, 6000);
        im.src = src;
      });
    }

    var items = projects.map(function (p) {
      return { p: p, aspect: PLACEHOLDER_ASPECTS[hashStr(p.title) % PLACEHOLDER_ASPECTS.length], real: false };
    });

    var sceneReady;
    var playScene = function () { return Promise.resolve(); };
    if (scene.animation) {
      /* Download the animation first, then start it from frame one only when the page is ready,
         so it never plays out while invisible. Each play gets its own object URL so it restarts. */
      var sceneBlob = null;
      var showImg = function (src) {
        return new Promise(function (res) {
          var im = new Image();
          im.alt = "";
          im.onload = im.onerror = function () { res(); };
          im.src = src;
          sceneArt.innerHTML = "";
          sceneArt.appendChild(im);
        });
      };
      sceneReady = fetch(scene.animation).then(function (r) {
        if (!r.ok) throw new Error("animation not found");
        return r.blob();
      }).then(function (b) {
        sceneBlob = b;
        return new Promise(function (res) {
          var u = URL.createObjectURL(b), m = new Image();
          m.onload = function () {
            if (m.naturalWidth) sceneAspect = m.naturalHeight / m.naturalWidth;
            URL.revokeObjectURL(u);
            res(num(scene.duration_ms, 2500));
          };
          m.onerror = function () { URL.revokeObjectURL(u); res(0); };
          m.src = u;
        });
      }).catch(function () {
        return showImg(scene.animation).then(function () {
          var m = sceneArt.firstChild;
          if (m && m.naturalWidth) sceneAspect = m.naturalHeight / m.naturalWidth;
          return num(scene.duration_ms, 2500);
        });
      });
      playScene = function () {
        return sceneBlob ? showImg(URL.createObjectURL(sceneBlob)) : Promise.resolve();
      };
    } else {
      sceneEl.classList.add("is-placeholder");
      sceneArt.innerHTML = PLACEHOLDER_SCENE;
      sceneReady = Promise.resolve(1100);
    }
    if (scene.screen_image) screenEl.innerHTML = '<img src="' + esc(scene.screen_image) + '" alt="">';

    function pct(v, d) { return num(v, d) / 100; }
    function sceneBox() {
      /* the part of the render that has something in it: the monitor plus every clear area */
      var l = pct(scene.monitor_left, 30), t = pct(scene.monitor_top, 40);
      var r = l + pct(scene.monitor_width, 30), b = t + pct(scene.monitor_height, 20);
      (Array.isArray(scene.clear_areas) ? scene.clear_areas : []).forEach(function (c) {
        l = Math.min(l, pct(c.left, 100)); t = Math.min(t, pct(c.top, 100));
        r = Math.max(r, pct(c.left, 0) + pct(c.width, 0)); b = Math.max(b, pct(c.top, 0) + pct(c.height, 0));
      });
      return { l: l, t: t, r: r, b: b };
    }

    function computeGeom() {
      var W = stage.clientWidth;
      var H = window.innerHeight;
      var mobile = W < 700;
      var navH = document.getElementById("nav").offsetHeight;
      var sw = W * num(mobile ? scene.width_mobile : scene.width_desktop, 100) / 100;
      var sh = sw * sceneAspect;
      var box = sceneBox();
      /* desk centred across the page and in the space under the navbar */
      var sx = W / 2 - sw * (box.l + box.r) / 2;
      var sy = navH + (H - navH) / 2 - sh * (box.t + box.b) / 2;
      var mon = {
        x: sx + sw * pct(scene.monitor_left, 30), y: sy + sh * pct(scene.monitor_top, 40),
        w: sw * pct(scene.monitor_width, 30), h: sh * pct(scene.monitor_height, 20)
      };
      var clear = (Array.isArray(scene.clear_areas) ? scene.clear_areas : []).map(function (c) {
        return { x: sx + sw * pct(c.left, 0), y: sy + sh * pct(c.top, 0), w: sw * pct(c.width, 0), h: sh * pct(c.height, 0) };
      }).filter(function (c) { return c.w > 0 && c.h > 0; });
      return { W: W, H: H, navH: navH, mobile: mobile, mon: mon, scene: { x: sx, y: sy, w: sw, h: sh }, bottom: sy + sh * box.b, clear: clear };
    }

    /* maps a flat w x h box onto four corner points (perspective), as a CSS matrix3d */
    function quadMatrix(w, h, q) {
      var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
      var dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
      var dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
      var a, b, c, d, e, f, g = 0, k = 0;
      if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
        a = x1 - x0; b = x3 - x0; d = y1 - y0; e = y3 - y0;
      } else {
        var det = dx1 * dy2 - dx2 * dy1;
        g = (dx3 * dy2 - dx2 * dy3) / det;
        k = (dx1 * dy3 - dx3 * dy1) / det;
        a = x1 - x0 + g * x1; b = x3 - x0 + k * x3; d = y1 - y0 + g * y1; e = y3 - y0 + k * y3;
      }
      c = x0; f = y0;
      var m = [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, c, f, 0, 1];
      return "matrix3d(" + m.map(function (v) { return +v.toFixed(8); }).join(",") + ")";
    }

    var scenePx = $("#scene-px"), screenMain = $("#screen-main"), screenNav = $("#screen-nav");
    function fitScreenText() {
      var t = $("#screen-text"), room = screenMain.clientHeight - 64, lo = 16, hi = 32;
      function set(px) { t.style.fontSize = px + "px"; t.style.lineHeight = Math.round(px * 1.28) + "px"; }
      for (var i = 0; i < 10; i++) {
        var mid = (lo + hi) / 2;
        set(mid);
        if (t.scrollHeight <= room) lo = mid; else hi = mid;
      }
      set(Math.floor(lo * 2) / 2);
    }
    (function setupScreens() {
      var P = 1920;
      screenMain.style.left = pct(scene.monitor_left, 30) * P + "px";
      screenMain.style.top = pct(scene.monitor_top, 40) * P + "px";
      screenMain.style.width = pct(scene.monitor_width, 30) * P + "px";
      screenMain.style.height = pct(scene.monitor_height, 20) * P + "px";
      /* no profile photo: the intro text takes the whole monitor, sized to fill it */
      if (!site.photo) {
        screenMain.classList.add("no-photo");
        fitScreenText();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitScreenText);
      }
      var q = Array.isArray(scene.nav_quad) && scene.nav_quad.length === 4 ? scene.nav_quad : null;
      if (q) {
        screenNav.style.transform = quadMatrix(246, 488, q.map(function (p) { return [num(p[0], 0) / 100 * P, num(p[1], 0) / 100 * P]; }));
      } else {
        screenNav.hidden = true;
      }
      /* hide the top bar's links while the desk menu is on screen */
      if (q && "IntersectionObserver" in window) {
        new IntersectionObserver(function (list) {
          document.body.classList.toggle("desk-menu-visible", list[0].isIntersecting && sceneEl.classList.contains("screens-on"));
        }, { threshold: 0.6 }).observe(screenNav);
      }
    })();

    function placeScene(g) {
      sceneEl.style.left = g.scene.x + "px";
      sceneEl.style.top = g.scene.y + "px";
      sceneEl.style.width = g.scene.w + "px";
      sceneEl.style.height = g.scene.h + "px";
      var s = g.scene;
      screenEl.style.left = (g.mon.x - s.x) + "px";
      screenEl.style.top = (g.mon.y - s.y) + "px";
      screenEl.style.width = g.mon.w + "px";
      screenEl.style.height = g.mon.h + "px";
      scenePx.style.transform = "scale(" + (g.scene.w / 1920) + ")";
    }

    /* ---------- the collage layout ----------
       Projects are placed most-relevant first. Each one takes the closest free spot to the monitor,
       searching outward along ellipses stretched to the screen shape (wide screens grow sideways,
       tall screens grow up and down). Size = base × relevance × falloff(distance), with jitter. */
    function sizeAt(o, dn) {
      return Math.max(o.min_scale, 1 / (1 + o.falloff * Math.pow(Math.max(dn, 0), o.falloff_curve)));
    }

    function layout(g, o, seed) {
      var rng = rngFrom(seed);
      var W = g.W, mon = g.mon;
      /* tile sizes follow the screen width, so resizing the desk scene doesn't resize the collage */
      var unit = W * 0.395 * (g.mobile ? 1.7 : 1);
      var scaleVW = clamp(W / 1920, 0.5, 1.4);
      var gap = Math.max(6, num(o.gap, 22) * scaleVW);
      var margin = Math.max(10, gap * 0.8);
      var cx = mon.x + mon.w / 2, cy = mon.y + mon.h / 2;
      var view = W / Math.max(g.H, 1);
      var spread = num(o.spread, 0.85);
      var ax = 1, ay = 1;
      if (view >= 1) ax = Math.pow(view, spread); else ay = Math.pow(1 / view, spread);
      var R = clamp(num(o.randomness, 0.35), 0, 1);
      var relW = clamp(num(o.relevance_weight, 0.75), 0, 1);
      var top = g.navH + gap;

      var blocked = [
        { x: mon.x, y: mon.y, w: mon.w, h: mon.h }
      ].concat(g.clear || []);

      var order = items.map(function (it, i) {
        return { it: it, key: it.p.relevance + (rng() - 0.5) * R * 6, jit: 1 + (rng() * 2 - 1) * R * 0.28, jx: (rng() - 0.5) * R, jy: (rng() - 0.5) * R, i: i };
      }).sort(function (a, b) { return b.key - a.key; });

      var placed = [];
      function hits(r) {
        if (r.x < margin || r.x + r.w > W - margin || r.y < top) return true;
        var all = blocked.concat(placed);
        for (var k = 0; k < all.length; k++) {
          var b = all[k];
          if (r.x < b.x + b.w + gap && r.x + r.w + gap > b.x && r.y < b.y + b.h + gap && r.y + r.h + gap > b.y) return true;
        }
        return false;
      }

      var out = [];
      var tMax = 6 * Math.max(W, g.H);
      order.forEach(function (o2) {
        var it = o2.it;
        var relN = (it.p.relevance - 1) / 9;
        var relF = (1 - relW) + relW * (0.32 + 0.68 * relN);
        var asp = it.aspect;
        var start = rng() * Math.PI * 2;
        var found = null;
        var t = unit * 0.3;
        while (!found && t < tMax) {
          var dn = t / unit;
          var s = relF * sizeAt(o, dn) * o2.jit;
          var w16 = unit * num(o.base_size, 0.62) * (g.mobile ? num(o.mobile_scale, 1.5) : 1) * s;
          var area = w16 * w16 * 9 / 16;
          var w = Math.sqrt(area * asp), h = Math.sqrt(area / asp);
          var minSide = Math.min(w, h);
          var dt = Math.max(3, minSide * 0.07);
          var circ = 2 * Math.PI * t * Math.max(ax, ay);
          var n = clamp(Math.ceil(circ / Math.max(4, minSide * 0.12)), 16, 240);
          for (var k = 0; k < n && !found; k++) {
            var a = start + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (2 * Math.PI / n);
            var px = cx + Math.cos(a) * t * ax + o2.jx * w * 0.3;
            var py = cy + Math.sin(a) * t * ay + o2.jy * h * 0.3;
            var r = { x: px - w / 2, y: py - h / 2, w: w, h: h };
            if (!hits(r)) found = r;
          }
          t += dt;
        }
        if (found) {
          placed.push(found);
          out.push({ it: it, r: found, d: Math.hypot((found.x + found.w / 2 - cx) / ax, (found.y + found.h / 2 - cy) / ay) });
        }
      });
      var bottom = out.reduce(function (m, e) { return Math.max(m, e.r.y + e.r.h); }, 0);
      return { tiles: out, bottom: bottom, gap: gap, unit: unit };
    }

    function tileHTML(e, idx) {
      var p = e.it.p, r = e.r;
      var blur = clamp(r.w * 0.032, 8, 24);
      var media = p.cover ? '<img src="' + esc(p.cover) + '" alt="" loading="lazy" decoding="async">' : '<span class="tile-label">' + esc(p.title) + "</span>";
      if (p.cover && p.preview) media += '<img class="tile-peek" src="' + esc(p.preview) + '" alt="" loading="lazy" decoding="async" style="position:absolute;inset:0;opacity:0;transition:opacity .35s">';
      var glow = p.cover ? '<span class="tile-glow"><img src="' + esc(p.cover) + '" alt="" loading="lazy" decoding="async"></span>' : '<span class="tile-glow is-blank"></span>';
      return '<li class="tile" data-i="' + idx + '" style="width:' + r.w.toFixed(1) + "px;height:" + r.h.toFixed(1) +
        "px;transform:translate3d(" + r.x.toFixed(1) + "px," + r.y.toFixed(1) + "px,0);--blur:" + blur.toFixed(1) + "px;--label:" + clamp(r.w * 0.045, 10, 15).toFixed(1) + "px;--hover:" + num(opts.hover_scale, 1.06) + '">' +
        '<div class="tile-pop"><a class="tile-a" href="#/work/' + esc(p.slug) + '" aria-label="' + esc(p.title) + (p.year ? ", " + esc(p.year) : "") + '">' +
        glow + '<span class="tile-media">' + media + "</span></a></div></li>";
    }

    var seed = num(opts.seed, 7);
    if (opts.reshuffle) seed = Math.floor(Math.random() * 1e9);

    /* ---------- scrolling: the desk rises, the collage flows into a grid ----------
       The stage stays pinned while you scroll. The desk moves up with the scroll and is gone at P_OFF.
       Every project's path is worked out once, up front ("baked"), by stepping through the scroll in
       small fixed steps: each project is pulled from its collage spot towards its grid cell, kept out of
       the desk's shape and out of its neighbours. Scrolling then just looks up a point on those paths,
       so the motion is the same every time and can't jam. Projects under the desk start growing first,
       when the first one beside the desk has dropped below it; the rest start as they drop below the
       desk and catch up, all finishing just after the desk has gone. */
    var P_OFF = 0.72;   /* desk gone */
    var P_SET = 0.9;    /* projects in their grid cells */
    var STEPS = 480;
    var plan = null;
    var shownP = null;
    function lerp(a, b, t) { return a + (b - a) * t; }
    function smooth(a, b, x) { var t = b > a ? clamp((x - a) / (b - a), 0, 1) : (x >= b ? 1 : 0); return t * t * (3 - 2 * t); }
    function easeIO(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
    function cropAspect(a, cellA, crop) { return Math.exp(lerp(Math.log(a), Math.log(cellA), crop)); }

    /* pairs items with places so the total distance travelled is as small as possible (Hungarian method).
       With straight-line moves, an assignment like this never has two paths crossing. cost[i][j] = distance. */
    function bestPairs(cost) {
      var n = cost.length, INF = 1e18;
      var u = new Array(n + 1).fill(0), v = new Array(n + 1).fill(0), pp = new Array(n + 1).fill(0), way = new Array(n + 1).fill(0);
      for (var i = 1; i <= n; i++) {
        pp[0] = i;
        var j0 = 0, minv = new Array(n + 1).fill(INF), used = new Array(n + 1).fill(false);
        do {
          used[j0] = true;
          var i0 = pp[j0], delta = INF, j1 = 0;
          for (var j = 1; j <= n; j++) {
            if (used[j]) continue;
            var cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
            if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
            if (minv[j] < delta) { delta = minv[j]; j1 = j; }
          }
          for (j = 0; j <= n; j++) {
            if (used[j]) { u[pp[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
          }
          j0 = j1;
        } while (pp[j0] !== 0);
        do { var jn = way[j0]; pp[j0] = pp[jn]; j0 = jn; } while (j0);
      }
      var out = new Array(n);
      for (var jj = 1; jj <= n; jj++) if (pp[jj]) out[pp[jj] - 1] = jj - 1;
      return out;
    }

    /* does the straight line from (x0,y0) to (x1,y1) pass through the box l,t,r,b? */
    function segHitsBox(x0, y0, x1, y1, l, t, r, b) {
      var u0 = 0, u1 = 1, dx = x1 - x0, dy = y1 - y0;
      var ps = [-dx, dx, -dy, dy], qs = [x0 - l, r - x0, y0 - t, b - y0];
      for (var i = 0; i < 4; i++) {
        if (ps[i] === 0) { if (qs[i] < 0) return false; continue; }
        var u = qs[i] / ps[i];
        if (ps[i] < 0) { if (u > u1) return false; if (u > u0) u0 = u; }
        else { if (u < u0) return false; if (u < u1) u1 = u; }
      }
      return u0 < u1;
    }

    /* the most even grid for this many images on this screen: tries every column count and keeps
       the one where the images (fitted into their cells) cover the most of the screen */
    function gridLayout(g, aspects, gap, crop) {
      var n = aspects.length;
      var m = gap * 1.2;
      var x0 = m, y0 = g.navH + m, AW = g.W - 2 * m, AH = g.H - g.navH - 2 * m;
      var best = null;
      for (var c = 1; c <= n; c++) {
        var r = Math.ceil(n / c);
        var cw = (AW - gap * (c - 1)) / c, ch = (AH - gap * (r - 1)) / r;
        if (cw <= 20 || ch <= 20) continue;
        var cover = 0;
        aspects.forEach(function (a) {
          var asp = cropAspect(a, cw / ch, crop), w = Math.min(cw, ch * asp);
          cover += w * (w / asp);
        });
        if (!best || cover > best.cover) best = { c: c, r: r, cw: cw, ch: ch, cover: cover };
      }
      if (!best) return null;
      var cells = [];
      for (var i = 0; i < n; i++) {
        var row = Math.floor(i / best.c), col = i % best.c;
        var inRow = row === best.r - 1 ? n - row * best.c : best.c;
        var off = (best.c - inRow) * (best.cw + gap) / 2;
        cells.push({ cx: x0 + off + col * (best.cw + gap) + best.cw / 2, cy: y0 + row * (best.ch + gap) + best.ch / 2, row: row, col: col });
      }
      return { cells: cells, cw: best.cw, ch: best.ch, c: best.c, r: best.r };
    }

    function render(animate) {
      geom = computeGeom();
      placeScene(geom);
      var res = layout(geom, opts, seed);
      res.tiles.sort(function (a, b) { return a.d - b.d; });
      collageEl.innerHTML = res.tiles.map(tileHTML).join("");
      var lis = collageEl.children;
      var stagger = clamp(1500 / Math.max(res.tiles.length, 1), 35, 90);
      var rng = rngFrom(seed + 1);
      var gap = res.gap;
      var crop = clamp(num(opts.grid_crop, 0.7), 0, 1);

      var box = sceneBox();
      var desk = { l: geom.scene.x + geom.scene.w * box.l, r: geom.scene.x + geom.scene.w * box.r, t: geom.scene.y + geom.scene.h * box.t, b: geom.bottom };
      var T = Math.max(1, desk.b - geom.navH + gap);
      var scrollLen = T / P_OFF * clamp(num(opts.scroll_length, 1), 0.3, 4);
      stage.style.height = Math.round(window.innerHeight + scrollLen) + "px";

      /* pair every project with a grid cell, closest pairs first, so nothing travels further than it has to */
      var bubbleEl = $("#bubble");
      var bw = bubbleEl ? bubbleEl.offsetWidth : 0, bh = bubbleEl ? bubbleEl.offsetHeight : 0;
      var aspects = res.tiles.map(function (e) { return e.it.aspect; });
      /* the bubble gets the right-hand end of the second row (first row if there's only one): as many
         cells as it needs to stay full size, so on a phone it can take the whole row */
      var k = bw && bh ? 1 : 0, grid = null, bubbleCell = null;
      for (var pass = 0; pass < 3; pass++) {
        var extra = [];
        for (var e2 = 0; e2 < k; e2++) extra.push(bw / bh);
        grid = gridLayout(geom, aspects.concat(extra), gap, crop);
        if (!grid || !k) break;
        var need = Math.min(grid.c, Math.max(1, Math.ceil(bw / (grid.cw + gap * 0.5))));
        if (need === k) break;
        k = need;
      }
      if (grid && k) {
        var brow = Math.min(1, grid.r - 1);
        var inRow = grid.cells.filter(function (c) { return c.row === brow; }).sort(function (a2, b2) { return b2.col - a2.col; }).slice(0, k);
        grid.cells = grid.cells.filter(function (c) { return inRow.indexOf(c) < 0; });
        bubbleCell = {
          cx: inRow.reduce(function (m2, c) { return m2 + c.cx; }, 0) / inRow.length,
          cy: inRow[0].cy,
          w: inRow.length * grid.cw + (inRow.length - 1) * gap
        };
      }
      var target = [];
      if (grid) {
        var pick = bestPairs(res.tiles.map(function (e) {
          var cx = e.r.x + e.r.w / 2, cy = e.r.y + e.r.h / 2;
          return grid.cells.map(function (c) { return Math.hypot(cx - c.cx, cy - c.cy); });
        }));
        res.tiles.forEach(function (e, i) { target[i] = grid.cells[pick[i]]; });
      }

      var g1 = P_OFF + 0.08;  /* growth done, just after the desk has gone */
      tiles = res.tiles.map(function (e, i) {
        var li = lis[i];
        if (animate) li.style.setProperty("--delay", Math.round(i * stagger) + "ms");
        if (revealed) li.classList.add(animate ? "is-in" : "is-static");
        var peek = li.querySelector(".tile-peek");
        if (peek) {
          var a = li.querySelector(".tile-a");
          a.addEventListener("mouseenter", function () { peek.style.opacity = "1"; });
          a.addEventListener("mouseleave", function () { peek.style.opacity = "0"; });
        }
        var A = { cx: e.r.x + e.r.w / 2, cy: e.r.y + e.r.h / 2, w: e.r.w, h: e.r.h };
        var B = A;
        if (target[i]) {
          var asp = cropAspect(e.it.aspect, grid.cw / grid.ch, crop);
          var bw = Math.min(grid.cw, grid.ch * asp);
          B = { cx: target[i].cx, cy: target[i].cy, w: bw, h: bw / asp };
        }
        return {
          el: li, A: A, B: B, s: P_SET * (0.04 + 0.3 * rng()),
          under: A.cy - A.h / 2 >= desk.b,
          side: A.cy > desk.t && A.cy < desk.b,
          path: null, x: A.cx, y: A.cy, w: A.w, h: A.h, dw: 0, dh: 0,
          p1: rng() * 6.283, p2: rng() * 6.283, s1: 0.00045 + rng() * 0.00035, s2: 0.0004 + rng() * 0.0003,
          amp: 0.6 + rng() * 0.6, rot: (rng() - 0.5), ox: 0, oy: 0
        };
      });

      plan = { T: T, g1: g1, desk: desk, bubble: null };
      if (bubbleCell) {
        var bs = Math.min(1, bubbleCell.w * 0.96 / bw, grid.ch * 0.96 / bh);
        plan.bubble = { el: bubbleEl, cx: bubbleCell.cx, cy: bubbleCell.cy, w: bw * bs, h: bh * bs, s: bs, rise: grid.ch * 0.5, shown: -1 };
      }
      bake(desk, T, g1, gap * 0.55, [geom.mon].concat(geom.clear || []), geom.navH, geom.W, geom.H);
      if (shownP === null) shownP = progress();
      show(shownP, 0, 0);
      return res;
    }

    /* work out every project's path through the whole scroll, once */
    function bake(desk, T, g1, pad, obstacles, navH, W, H) {
      var n = tiles.length, K = STEPS;
      var st = tiles.map(function (t) { return { x: t.A.cx, y: t.A.cy, w: t.A.w, h: t.A.h, vx: 0, vy: 0, gs: -1, dir: [], esc: [] }; });
      var rec = tiles.map(function () { return new Float32Array((K + 1) * 4); });
      var gStart = -1, nextPair = Math.ceil(P_OFF * K);
      for (var k = 0; k <= K; k++) {
        var p = k / K;
        /* once the desk has gone, keep re-pairing projects with cells from where they actually are,
           every few steps until they settle, so no two of them swap places */
        if (k === nextPair && p <= P_SET - 0.03) {
          nextPair += 3;
          var cells = tiles.map(function (t) { return { cx: t.B.cx, cy: t.B.cy }; });
          /* a route straight through the bubble's spot counts as much longer, so nobody has to pass through it */
          var bcell = plan.bubble;
          var pick2 = bestPairs(st.map(function (s2) { return cells.map(function (c2) {
            var d2 = Math.hypot(s2.x - c2.cx, s2.y - c2.cy);
            if (bcell && segHitsBox(s2.x, s2.y, c2.cx, c2.cy, bcell.cx - bcell.w / 2 - s2.w / 2, bcell.cy - bcell.h / 2 - s2.h / 2, bcell.cx + bcell.w / 2 + s2.w / 2, bcell.cy + bcell.h / 2 + s2.h / 2)) d2 += 4000;
            return d2;
          }); }));
          tiles.forEach(function (t2, i2) { t2.B = { cx: cells[pick2[i2]].cx, cy: cells[pick2[i2]].cy, w: t2.B.w, h: t2.B.h }; });
        }
        var dy = -T * Math.min(p / P_OFF, 1);
        var deskBottom = desk.b + dy;
        var obst = obstacles.map(function (o) { return { l: o.x - pad, r: o.x + o.w + pad, t: o.y + dy - pad, b: o.y + o.h + dy + pad }; });
        var i, s, t;
        /* move towards the guided target, steering it out of the rising desk's way */
        for (i = 0; i < n; i++) {
          t = tiles[i]; s = st[i];
          var m = easeIO(clamp((p - t.s) / (P_SET - t.s), 0, 1));
          var tx = lerp(t.A.cx, t.B.cx, m), ty = lerp(t.A.cy, t.B.cy, m);
          for (var q0 = 0; q0 < obst.length; q0++) {
            var o0 = obst[q0];
            /* free once that part is hidden behind the navbar, or once the project is below it */
            if (o0.b <= navH || s.y - s.h / 2 >= o0.b - 1) { s.esc[q0] = 0; continue; }
            if (!s.esc[q0]) {
              /* not committed yet: only react when it is getting close and in the way */
              if (o0.t - (s.y + s.h / 2) > s.h * 1.3 + 80) continue;
              if (tx <= o0.l - s.w / 2 || tx >= o0.r + s.w / 2) continue;
              /* go round the nearer side, as long as at least half the image stays on screen */
              var okL = o0.l - s.w * 0.5 >= 0, okR = o0.r + s.w * 0.5 <= W;
              s.esc[q0] = okL && (!okR || s.x - o0.l <= o0.r - s.x) ? 1 : okR ? 2 : -1;
            }
            /* committed: hold that side until the desk has passed, no changing its mind */
            if (s.esc[q0] === 1) tx = Math.min(tx, o0.l - s.w / 2 - 1);
            else if (s.esc[q0] === 2) tx = Math.max(tx, o0.r + s.w / 2 + 1);
            else ty = Math.min(ty, o0.t - s.h / 2); /* no room either side: it rides up on top */
          }
          s.vx = s.vx * 0.72 + (tx - s.x) * 0.05;
          s.vy = s.vy * 0.72 + (ty - s.y) * 0.05;
          var sp = Math.hypot(s.vx, s.vy), VMAX = p > P_OFF ? 13 : 9;
          if (sp > VMAX) { s.vx *= VMAX / sp; s.vy *= VMAX / sp; }
          s.x += s.vx; s.y += s.vy;
          var below = s.y - s.h / 2 >= deskBottom - 1 && s.x + s.w / 2 > desk.l && s.x - s.w / 2 < desk.r;
          if (gStart < 0 && t.side && below) gStart = p;
        }
        if (gStart < 0 && p >= P_OFF * 0.6) gStart = p;
        /* growth: projects under the desk start first, the rest as they drop below it, all finish at g1 */
        for (i = 0; i < n; i++) {
          t = tiles[i]; s = st[i];
          if (s.gs < 0 && gStart >= 0) {
            var isBelow = s.y - s.h / 2 >= deskBottom - 1 || p >= P_OFF;
            if (t.under || isBelow) s.gs = p;
          }
          var gr = s.gs < 0 ? 0 : easeIO(clamp((p - s.gs) / Math.max(g1 - s.gs, 0.05), 0, 1));
          s.w += (lerp(t.A.w, t.B.w, gr) - s.w) * 0.3;
          s.h += (lerp(t.A.h, t.B.h, gr) - s.h) * 0.3;
        }
        /* settle overlaps: neighbours make room, the desk is solid (each project keeps the side it chose) */
        var sepW = 0.6 * (1 - smooth(P_OFF - 0.06, P_OFF + 0.1, p)); /* neighbours give way softly, and stop pushing before the final settle */
        for (var it = 0; it < 10; it++) {
          var moved = false;
          for (i = 0; i < n; i++) {
            var a = st[i];
            for (var j = i + 1; j < n; j++) {
              var b = st[j];
              var ox = (a.w + b.w) / 2 + pad - Math.abs(a.x - b.x);
              var oy = (a.h + b.h) / 2 + pad - Math.abs(a.y - b.y);
              if (ox <= 0 || oy <= 0) continue;
              moved = true;
              if (ox < oy) { var sx = (a.x < b.x ? -1 : 1) * ox * 0.5 * sepW; a.x += sx; b.x -= sx; }
              else { var sy = (a.y < b.y ? -1 : 1) * oy * 0.5 * sepW; a.y += sy; b.y -= sy; }
            }
          }
          for (i = 0; i < n; i++) {
            s = st[i];
            for (var q = 0; q < obst.length; q++) {
              var o = obst[q];
              if (o.b <= navH) { s.dir[q] = 0; continue; }
              var pl = s.x + s.w / 2 - o.l, pr = o.r - (s.x - s.w / 2), pu = s.y + s.h / 2 - o.t, pd = o.b - (s.y - s.h / 2);
              if (pl <= 0 || pr <= 0 || pu <= 0 || pd <= 0) { s.dir[q] = 0; continue; }
              moved = true;
              if (!s.dir[q]) {
                var upCost = s.y - s.h / 2 - pu < navH + pad ? pu * 6 : pu * 1.6;
                var lCost = s.x - s.w / 2 - pl < 0 ? pl * 4 : pl;
                var rCost = s.x + s.w / 2 + pr > W ? pr * 4 : pr;
                var mn = Math.min(lCost, rCost, upCost, pd);
                s.dir[q] = mn === pd ? 4 : mn === lCost ? 1 : mn === rCost ? 2 : 3;
              }
              if (s.dir[q] === 1) { s.x -= pl; if (s.vx > 0) s.vx = 0; }
              else if (s.dir[q] === 2) { s.x += pr; if (s.vx < 0) s.vx = 0; }
              else if (s.dir[q] === 3) { s.y -= pu; if (s.vy > 0) s.vy = 0; }
              else { s.y += pd; if (s.vy < 0) s.vy = 0; }
            }
          }
          /* never more than half off the sides or the bottom of the screen */
          for (i = 0; i < n; i++) {
            s = st[i];
            if (s.x < 0) { s.x = 0; if (s.vx < 0) s.vx = 0; }
            if (s.x > W) { s.x = W; if (s.vx > 0) s.vx = 0; }
            if (s.y > H) { s.y = H; if (s.vy > 0) s.vy = 0; }
          }
          if (!moved) break;
        }
        for (i = 0; i < n; i++) {
          s = st[i];
          rec[i][k * 4] = s.x; rec[i][k * 4 + 1] = s.y; rec[i][k * 4 + 2] = s.w; rec[i][k * 4 + 3] = s.h;
        }
      }
      /* smooth each path, and make sure it lands exactly on its grid cell at the end */
      var R = 5;
      function boxBlur(src) {
        var out = new Float32Array(src.length);
        for (var k3 = 0; k3 <= K; k3++) {
          var lo = Math.max(0, k3 - R), hi = Math.min(K, k3 + R), cnt = hi - lo + 1;
          for (var c3 = 0; c3 < 4; c3++) {
            var sum = 0;
            for (var q3 = lo; q3 <= hi; q3++) sum += src[q3 * 4 + c3];
            out[k3 * 4 + c3] = sum / cnt;
          }
        }
        return out;
      }
      tiles.forEach(function (t, i) {
        var src = boxBlur(boxBlur(rec[i])), out = new Float32Array(src.length);
        for (var k2 = 0; k2 <= K; k2++) {
          var lo = Math.max(0, k2 - R), hi = Math.min(K, k2 + R), cnt = hi - lo + 1;
          for (var c = 0; c < 4; c++) {
            var sum = 0;
            for (var q2 = lo; q2 <= hi; q2++) sum += src[q2 * 4 + c];
            out[k2 * 4 + c] = sum / cnt;
          }
          var pk = k2 / K;
          var toA = 1 - smooth(0, 0.03, pk), toB = smooth(P_SET + 0.02, 0.99, pk);
          var ends = [[t.A.cx, t.B.cx], [t.A.cy, t.B.cy], [t.A.w, t.B.w], [t.A.h, t.B.h]];
          for (c = 0; c < 4; c++) {
            var v = out[k2 * 4 + c];
            v = lerp(v, ends[c][0], toA);
            v = lerp(v, ends[c][1], toB);
            out[k2 * 4 + c] = v;
          }
        }
        t.path = out;
        t.raw = rec[i];
      });
      if (/[?&]debug\b/.test(location.search)) window.__collage = { tiles: tiles, plan: plan, geom: geom, K: K };
    }

    /* where the bubble is at scroll position p: it pops in as the desk leaves and rises into its cell */
    function backOut(t) { var c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
    function bubbleAt(p) {
      var B = plan.bubble;
      var a = smooth(P_OFF - 0.02, P_OFF + 0.05, p);
      var m = easeIO(clamp((p - (P_OFF - 0.02)) / (P_SET - P_OFF + 0.02), 0, 1));
      return { a: a, x: B.cx, y: B.cy + B.rise * (1 - m), w: B.w, h: B.h };
    }
    function showBubble(p, now) {
      var B = plan && plan.bubble;
      if (!B) return;
      var st = bubbleAt(p);
      var fl = reduceMotion || !now ? 0 : num(opts.float, 1) * (1 - smooth(0.95, 0.995, p)); /* still once the scroll is done */
      var fx = Math.sin(now * 0.0007 + 1.3) * 4 * fl, fy = Math.cos(now * 0.0006) * 5 * fl;
      var sc = B.s * (st.a > 0 ? 0.55 + 0.45 * backOut(st.a) : 0.55);
      B.el.style.opacity = st.a.toFixed(3);
      B.el.style.transform = "translate3d(" + (st.x - B.w / B.s / 2 + fx).toFixed(2) + "px," + (st.y - B.h / B.s / 2 + fy).toFixed(2) + "px,0) scale(" + sc.toFixed(4) + ")";
      B.el.classList.toggle("is-on", st.a > 0.6);
    }

    function progress() {
      var max = stage.offsetHeight - window.innerHeight;
      return max > 0 ? clamp(-stage.getBoundingClientRect().top / max, 0, 1) : 0;
    }

    function draw(t, fx, fy, rot) {
      if (Math.abs(t.w - t.dw) > 0.25 || Math.abs(t.h - t.dh) > 0.25) {
        t.dw = t.w; t.dh = t.h;
        t.el.style.width = t.w.toFixed(1) + "px";
        t.el.style.height = t.h.toFixed(1) + "px";
      }
      t.el.style.transform = "translate3d(" + (t.x - t.w / 2 + fx).toFixed(2) + "px," + (t.y - t.h / 2 + fy).toFixed(2) + "px,0)" + (rot ? " rotate(" + rot.toFixed(3) + "deg)" : "");
    }

    /* put the desk and every project where its path says for this point in the scroll */
    function show(p, now, dtMouse) {
      if (!plan) return;
      var dy = -plan.T * clamp(p / P_OFF, 0, 1);
      sceneEl.style.transform = dy ? "translate3d(0," + dy.toFixed(2) + "px,0)" : "";
      var f = p * STEPS, k0 = Math.min(Math.floor(f), STEPS - 1), u = f - k0;
      var fl = reduceMotion ? 0 : num(opts.float, 1), cu = reduceMotion ? 0 : num(opts.cursor, 1);
      var rect = pin.getBoundingClientRect();
      var mx = mouse.x - rect.left, my = mouse.y - rect.top;
      var reach = geom ? Math.max(200, geom.mon.w * 0.55) : 300;
      for (var i = 0; i < tiles.length; i++) {
        var t = tiles[i], P = t.path, a = k0 * 4, b = a + 4;
        t.x = lerp(P[a], P[b], u); t.y = lerp(P[a + 1], P[b + 1], u);
        t.w = lerp(P[a + 2], P[b + 2], u); t.h = lerp(P[a + 3], P[b + 3], u);
        /* once a project starts moving it stiffens: float and cursor fade out so it holds its path */
        var free = 1 - smooth(0, 28, Math.hypot(t.x - t.A.cx, t.y - t.A.cy));
        var fx = 0, fy = 0, rot = 0, tx = 0, ty = 0;
        if (now && free > 0) {
          fx = Math.sin(now * t.s1 + t.p1) * 5 * fl * t.amp * free;
          fy = Math.cos(now * t.s2 + t.p2) * 6 * fl * t.amp * free;
          rot = Math.sin(now * t.s2 * 0.8 + t.p1) * 0.35 * fl * t.rot * free;
          if (mouse.active && cu > 0) {
            var dx = t.x - mx, dyy = t.y - my;
            var dist = Math.max(Math.hypot(dx, dyy), 1);
            var push = cu * 18 * Math.exp(-(dist * dist) / (2 * reach * reach));
            tx = (dx / dist * push - (mx - rect.width / 2) / rect.width * cu * 10) * free;
            ty = (dyy / dist * push - (my - rect.height / 2) / rect.height * cu * 8) * free;
          }
        }
        if (dtMouse) { t.ox += (tx - t.ox) * (1 - Math.pow(0.93, dtMouse)); t.oy += (ty - t.oy) * (1 - Math.pow(0.93, dtMouse)); }
        else { t.ox *= free; t.oy *= free; }
        draw(t, fx + t.ox, fy + t.oy, rot);
      }
      showBubble(p, now);
    }

    function settle() { shownP = progress(); show(shownP, 0, 0); }

    function reveal() {
      revealed = true;
      sceneEl.classList.add("is-in");
      return sceneReady.then(function (ms) {
        return playScene().then(function () { return ms; });
      }).then(function (ms) {
        setTimeout(function () {
          screenEl.classList.add("is-in");
          sceneEl.classList.add("screens-on");
          var r = screenNav.getBoundingClientRect();
          document.body.classList.toggle("desk-menu-visible", !screenNav.hidden && r.bottom > 0 && r.top < window.innerHeight);
          Array.prototype.forEach.call(collageEl.children, function (li) { li.classList.add(reduceMotion ? "is-static" : "is-in"); });
        }, reduceMotion ? 0 : ms);
      });
    }

    /* measure real images, then lay out and play */
    Promise.all(items.map(function (it) {
      return measure(it.p.cover).then(function (a) { if (a) { it.aspect = a; it.real = true; } });
    })).then(function () {
      return sceneReady;
    }).then(function () {
      render(true);
      /* the scroll track only gets its height now, so a direct link to a section lands here */
      if (/^#(about|contact)$/.test(location.hash)) $(location.hash).scrollIntoView({ behavior: "instant" });
      reveal();
      startLoop();
      if (/[?&]tune\b/.test(location.search)) buildTuner();
    });

    /* re-layout when the window changes shape (not on mobile URL-bar height jitter) */
    var lastW = window.innerWidth, lastAspect = window.innerWidth / window.innerHeight, rt = 0;
    window.addEventListener("resize", function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        var w = window.innerWidth, asp = w / window.innerHeight;
        if (Math.abs(w - lastW) > 30 || Math.abs(asp - lastAspect) > 0.12) {
          lastW = w; lastAspect = asp;
          render(false);
        }
      }, 180);
    });

    /* reduced motion: no simulation or float, the layout just follows the scroll */
    if (reduceMotion) {
      var queued = false;
      window.addEventListener("scroll", function () {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () { queued = false; settle(); });
      }, { passive: true });
    }

    /* ---------- the frame loop: eases the shown scroll position towards the real one ---------- */
    var mouse = { x: 0, y: 0, active: false };
    window.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") return;
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true;
    }, { passive: true });
    document.addEventListener("pointerleave", function () { mouse.active = false; });
    window.addEventListener("blur", function () { mouse.active = false; });

    var running = false, lastNow = 0;
    document.addEventListener("visibilitychange", function () { if (!document.hidden) startLoop(); });

    function startLoop() {
      if (running || reduceMotion) return;
      running = true;
      lastNow = 0;
      requestAnimationFrame(frame);
    }

    function frame(now) {
      if (document.hidden) { running = false; return; }
      var dt = lastNow ? clamp((now - lastNow) / 16.667, 0.25, 3) : 1;
      lastNow = now;
      if (plan) {
        var p = progress();
        if (shownP === null) shownP = p;
        shownP += (p - shownP) * (1 - Math.pow(0.86, dt));
        if (Math.abs(p - shownP) < 0.0004) shownP = p;
        show(shownP, now, dt);
      }
      requestAnimationFrame(frame);
    }

    /* ---------- tuning panel (?tune) ---------- */
    function buildTuner() {
      var defs = [
        ["base_size", "Base size", 0.2, 1.4, 0.01],
        ["falloff", "Falloff strength", 0, 3, 0.05],
        ["falloff_curve", "Falloff curve", 0.4, 3.5, 0.05],
        ["min_scale", "Smallest size", 0.05, 1, 0.01],
        ["relevance_weight", "Relevance effect", 0, 1, 0.05],
        ["randomness", "Randomness", 0, 1, 0.05],
        ["spread", "Follow screen shape", 0, 1.5, 0.05],
        ["gap", "Gap (px at 1920 wide)", 0, 80, 1],
        ["float", "Float amount", 0, 3, 0.05],
        ["cursor", "Cursor effect", 0, 3, 0.05],
        ["hover_scale", "Hover size", 1, 1.25, 0.01],
        ["mobile_scale", "Phone size boost", 0.5, 3, 0.05],
        ["grid_crop", "Grid evenness (crop)", 0, 1, 0.05],
        ["scroll_length", "Scroll length", 0.3, 3, 0.05]
      ];
      var box = document.createElement("aside");
      box.className = "tune";
      box.setAttribute("aria-label", "Collage tuning");
      box.innerHTML = "<h2>Collage tuning</h2><p>Changes only show on your screen. Copy the values into Site settings, Collage in the admin to keep them.</p>" +
        '<canvas class="tune-curve" width="560" height="180" aria-label="Size against distance from the monitor"></canvas>' +
        defs.map(function (d) {
          return '<label>' + d[1] + '<output data-o="' + d[0] + '"></output><input type="range" data-k="' + d[0] + '" min="' + d[2] + '" max="' + d[3] + '" step="' + d[4] + '"></label>';
        }).join("") +
        '<div class="tune-row"><button type="button" data-a="seed">New layout</button><button type="button" data-a="replay">Replay</button><button type="button" data-a="copy">Copy values</button></div><pre></pre>';
      document.body.appendChild(box);
      var pre = box.querySelector("pre"), cv = box.querySelector("canvas");

      function draw() {
        var c = cv.getContext("2d"), w = cv.width, h = cv.height;
        c.clearRect(0, 0, w, h);
        c.fillStyle = "#0a0a0a"; c.fillRect(0, 0, w, h);
        c.strokeStyle = "#222"; c.lineWidth = 1;
        for (var gx = 0; gx <= 4; gx++) { c.beginPath(); c.moveTo(gx / 4 * w, 0); c.lineTo(gx / 4 * w, h); c.stroke(); }
        c.strokeStyle = "#fff"; c.lineWidth = 3; c.shadowColor = "#fff"; c.shadowBlur = 8;
        c.beginPath();
        for (var x = 0; x <= w; x += 4) {
          var y = h - 10 - sizeAt(opts, x / w * 4) * (h - 20);
          if (x) c.lineTo(x, y); else c.moveTo(x, y);
        }
        c.stroke(); c.shadowBlur = 0;
        c.fillStyle = "#777"; c.font = "20px Inter, sans-serif";
        c.fillText("size", 10, 26); c.fillText("distance from monitor →", w - 260, h - 14);
      }
      function sync() {
        defs.forEach(function (d) {
          var v = num(opts[d[0]], 0);
          box.querySelector('[data-k="' + d[0] + '"]').value = v;
          box.querySelector('[data-o="' + d[0] + '"]').textContent = v;
        });
        var lines = defs.map(function (d) { return d[1] + ": " + num(opts[d[0]], 0); });
        lines.push("Seed: " + seed);
        pre.textContent = lines.join("\n");
        draw();
      }
      var t2 = 0;
      box.addEventListener("input", function (e) {
        var k = e.target.getAttribute("data-k");
        if (!k) return;
        opts[k] = Number(e.target.value);
        sync();
        clearTimeout(t2);
        t2 = setTimeout(function () { render(false); }, 60);
      });
      box.addEventListener("click", function (e) {
        var a = e.target.getAttribute("data-a");
        if (a === "seed") { seed = Math.floor(Math.random() * 100000); render(false); sync(); }
        if (a === "replay") { revealed = false; sceneEl.classList.remove("is-in", "screens-on"); screenEl.classList.remove("is-in"); render(true); requestAnimationFrame(function () { reveal(); }); }
        if (a === "copy" && navigator.clipboard) navigator.clipboard.writeText(pre.textContent).then(function () { e.target.textContent = "Copied"; setTimeout(function () { e.target.textContent = "Copy values"; }, 1400); });
      });
      sync();
    }

    /* ================= project viewer ================= */
    var dlg = $("#viewer");
    var inner = $("#viewer-inner");
    var opener = null;

    function embedURL(u) {
      var m = String(u).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/);
      if (m) return "https://www.youtube-nocookie.com/embed/" + m[1];
      m = String(u).match(/vimeo\.com\/(?:video\/)?(\d+)/);
      if (m) return "https://player.vimeo.com/video/" + m[1];
      return "";
    }
    function mediaHTML(m, title) {
      var cap = m.caption ? "<figcaption>" + esc(m.caption) + "</figcaption>" : "";
      var t = String(m.type || "").toLowerCase();
      if (t === "video file" && m.file) return '<figure><video src="' + esc(m.file) + '" controls playsinline preload="metadata"></video>' + cap + "</figure>";
      if (t === "video link" && m.url) {
        var e = embedURL(m.url);
        if (e) return '<figure><iframe src="' + esc(e) + '" title="' + esc(title) + ' video" loading="lazy" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>' + cap + "</figure>";
        return '<figure><a href="' + esc(m.url) + '">' + esc(m.url) + "</a>" + cap + "</figure>";
      }
      if (m.image) return '<figure><img src="' + esc(m.image) + '" alt="' + esc(m.caption || title) + '" loading="lazy" decoding="async">' + cap + "</figure>";
      return "";
    }
    function byRelevance() {
      return projects.slice().sort(function (a, b) { return b.relevance - a.relevance; });
    }
    function openProject(slug) {
      var list = byRelevance();
      var i = -1;
      list.forEach(function (p, k) { if (p.slug === slug) i = k; });
      if (i < 0) return;
      var p = list[i];
      var prev = list[(i - 1 + list.length) % list.length];
      var next = list[(i + 1) % list.length];
      var meta = [p.category, p.year, p.role, p.tools].filter(Boolean).map(esc).join(" | ");
      var desc = String(p.description || p.summary || "").split(/\n\s*\n/).filter(Boolean).map(function (t) { return "<p>" + esc(t) + "</p>"; }).join("");
      var media = (p.media || []).map(function (m) { return mediaHTML(m, p.title); }).join("");
      if (!media && p.cover) media = mediaHTML({ image: p.cover }, p.title);
      inner.innerHTML =
        '<div class="viewer-bar"><span>' + esc(domain) + '</span><button type="button" id="viewer-close">Close</button></div>' +
        '<h2 id="viewer-title">' + esc(p.title) + "</h2>" +
        '<p class="viewer-meta">' + meta + "</p>" +
        (desc ? '<div class="viewer-desc">' + desc + "</div>" : "") +
        (media ? '<div class="viewer-media">' + media + "</div>" : '<p class="viewer-empty">Images and video for this project are coming soon.</p>') +
        '<div class="viewer-nav"><a href="#/work/' + esc(prev.slug) + '">Previous: ' + esc(prev.title) + '</a><a href="#/work/' + esc(next.slug) + '">Next: ' + esc(next.title) + "</a></div>";
      if (!dlg.open) {
        opener = document.activeElement;
        if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
        document.body.classList.add("is-locked");
      }
      dlg.scrollTop = 0;
      document.title = p.title + " | " + domain;
    }
    function closeViewer() { if (dlg.open) dlg.close(); }
    dlg.addEventListener("click", function (e) { if (e.target === dlg || e.target.id === "viewer-close") closeViewer(); });
    dlg.addEventListener("close", function () {
      document.body.classList.remove("is-locked");
      document.title = domain;
      if (/^#\/work\//.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
      if (opener && opener.focus) opener.focus({ preventScroll: true });
    });
    function route() {
      var m = location.hash.match(/^#\/work\/(.+)$/);
      if (m) openProject(decodeURIComponent(m[1])); else closeViewer();
    }
    window.addEventListener("hashchange", route);
    route();
  }
})();
