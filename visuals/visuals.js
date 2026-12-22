/* Draws campaigns from content/visuals.json. Used by /visuals and every /for/brand-name page. */
(function () {
  "use strict";

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  // Same icons as app.js, which can't be loaded here because it runs the whole home page.
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var INSTAGRAM = ICON + '<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>';
  var LINKEDIN = ICON + '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>';
  var MAIL = ICON + '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';

  function load(name) {
    return fetch("/content/" + name + ".json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("Could not load content/" + name + ".json");
      return r.json();
    });
  }

  var empty = function (label) { return '<div class="v-empty">' + label + "<br>Placeholder, image to come</div>"; };

  function image(c, key, label, cls) {
    return '<figure class="' + cls + '"><div class="v-box">' +
      (c[key] ? '<img src="' + esc(c[key]) + '" alt="' + esc(c.name + ", " + label.toLowerCase()) + '" loading="lazy" decoding="async">' : empty(label)) +
      "</div><figcaption>" + label + "</figcaption></figure>";
  }

  function clip(c) {
    return '<figure class="v-half v-wide"><div class="v-box">' +
      (c.clip ? '<video src="' + esc(c.clip) + '" aria-label="' + esc(c.name) + ', motion clip" controls loop muted playsinline preload="metadata"></video>' : empty("Motion clip")) +
      "</div><figcaption>Motion clip</figcaption></figure>";
  }

  function compare(c) {
    return '<figure class="v-half v-wide"><div class="v-box v-cmp">' +
      (c.source && c.final
        ? '<img src="' + esc(c.final) + '" alt="' + esc(c.name) + ', final image" loading="lazy" decoding="async">' +
          '<img class="v-src" src="' + esc(c.source) + '" alt="' + esc(c.name) + ', source product" loading="lazy" decoding="async">' +
          '<input type="range" min="0" max="100" value="50" aria-label="Compare source and final">' +
          '<span class="v-line" aria-hidden="true"></span><span class="v-tag">Source</span><span class="v-tag v-tag-r">Final</span>'
        : empty("Source and final comparison")) +
      "</div><figcaption>Source and final" + (c.source && c.final ? ", drag to compare" : "") + "</figcaption></figure>";
  }

  function campaign(c) {
    return '<section class="v-campaign" aria-label="' + esc(c.name) + '">' +
      '<div class="v-head"><h2>' + esc(c.name) + '</h2><div><p class="v-cat">' + esc(c.category) + ", invented brand</p><p>" + esc(c.text) + "</p></div></div>" +
      '<div class="v-grid">' +
      image(c, "hero", "Hero", "v-full v-wide") +
      compare(c) + clip(c) +
      image(c, "hero_tall", "Hero, 4:5 crop", "v-quarter") +
      image(c, "packshot_1", "Packshot 1", "v-quarter") +
      image(c, "packshot_2", "Packshot 2", "v-quarter") +
      image(c, "macro", "Macro", "v-quarter") +
      image(c, "lifestyle_1", "Lifestyle 1", "v-half") +
      image(c, "lifestyle_2", "Lifestyle 2", "v-half") +
      "</div></section>";
  }

  load("site").then(function (site) {
    var link = function (href, label, icon) { return '<a href="' + esc(href) + '" aria-label="' + label + '">' + icon + "</a>"; };
    document.getElementById("nav-social").innerHTML =
      (site.instagram ? link("https://instagram.com/" + encodeURIComponent(site.instagram.replace(/^@/, "")), "Instagram", INSTAGRAM) : "") +
      (site.linkedin ? link(site.linkedin, "LinkedIn", LINKEDIN) : "") +
      (site.email ? link("mailto:" + site.email, "Email", MAIL) : "");
  }).catch(console.error);

  var slot = document.querySelector("[data-campaign]");
  load("visuals").then(function (d) {
    var want = slot.dataset.campaign;
    var list = d.campaigns.filter(function (c) { return want === "all" || c.name.toLowerCase() === want.toLowerCase(); });
    if (!list.length) throw new Error("No campaign called " + want + " in content/visuals.json");
    slot.innerHTML = list.map(campaign).join("");
  }).catch(function (e) { slot.textContent = "The campaign could not load. " + e.message; });

  document.addEventListener("input", function (e) {
    var box = e.target.closest(".v-cmp");
    if (box) box.style.setProperty("--v", e.target.value / 100);
  });
})();
