/* Boxco enclosure selector, design C ("Start from your job").
   Plain vanilla JS. Only data source: data/boxco_snapshot.json (group == "main"). */
(function () {
  "use strict";

  var ROOT = document.getElementById("boxco-selector");
  var DATA_URL = "data/boxco_snapshot.json";
  var CONTACT = "contact@wellforces.co.nz";

  var SERIES_ORDER = ["boxco_s", "boxco_m", "boxco_p", "boxco_q"];
  var BANDS = ["small", "medium", "large"];
  var BAND_LABEL = { small: "Small", medium: "Medium", large: "Large" };
  var LID_LABEL = { grey: "Grey lid", transparent: "Clear lid" };
  var MATERIAL_LABEL = { abs: "ABS", pc: "Polycarbonate" };
  var CLOSURE_LABEL = { screw: "Screw lid", hinge: "Hinged lid" };

  // Series facts (verified, Mackenzie approved 2026-12-17). Max 3 per card.
  // "range" = long-side size range, computed from the data.
  var SERIES_FACTS = {
    boxco_s: [["i-screws", "4 corner screws"], ["i-ruler", "range"]],
    boxco_m: [["i-keypad", "Recessed lid for membrane keypad"], ["i-screw", "Screw lid"], ["i-ruler", "range"]],
    boxco_p: [["i-latch", "Hinge, stainless steel latches"], ["i-roof", "Rain roof"], ["i-ruler", "range"]],
    boxco_q: [["i-latch", "Plastic hinge and latch"], ["i-plate", "Mounting plate with grey lid"], ["i-material", "ABS only"]]
  };
  // Screw lid vs hinged lid explanation (no sealing, security or rating claims).
  var LID_EXPLAIN = [
    { v: "screw", title: "Screw lid", icon: "i-screws", use: ["i-cal", "For boxes opened rarely"],
      points: [["i-screw", "Fixed by 4 screws"], ["i-lid", "No moving parts"]] },
    { v: "hinge", title: "Hinged lid", icon: "i-hinge", use: ["i-repeat", "For boxes opened often"],
      points: [["i-lid-open", "Opens without tools"], ["i-link", "Lid stays attached"]] }
  ];
  // Material facts (match temp_max in the data: ABS 70, Polycarbonate 110).
  var MATERIAL_FACTS = {
    abs: [["i-thermo", "Up to 70&nbsp;°C"]],
    pc: [["i-thermo", "Up to 110&nbsp;°C"], ["i-flame", "Flame-retardant"]]
  };
  // Lid description: one label per mechanism, never the raw closure_detail strings
  // (grey and clear Q boxes have the same hinge and latch).
  function lidType(b) { return CLOSURE_LABEL[b.closure]; }
  function hasPlate(b) { return b.series === "boxco_q" && b.cover === "grey"; }

  // Wellforces starting suggestions, to confirm.
  // A scene only SUGGESTS a series and a size band; it never hides products
  // and makes no indoor/outdoor or rating claim.
  var SCENE_SUGGESTIONS = {
    solar:    { label: "Solar",           img: "assets/scenes/scene_solar.jpg",    series: "boxco_p", band: "large"  },
    farm:     { label: "Farm and pumps",  img: "assets/scenes/scene_farm.jpg",     series: "boxco_p", band: "medium" },
    security: { label: "Security",        img: "assets/scenes/scene_security.jpg", series: "boxco_s", band: "small"  },
    pool:     { label: "Pool",            img: "assets/scenes/scene_pool.jpg",     series: "boxco_m", band: "medium" },
    machines: { label: "Machines",        img: "assets/scenes/scene_factory.jpg",  series: "boxco_p", band: "large"  },
    garden:   { label: "Garden lighting", img: "assets/scenes/scene_garden.jpg",   series: "boxco_s", band: "small"  },
    indoors:  { label: "Indoors",         img: "assets/scenes/scene_indoor.jpg",   series: "boxco_s", band: "medium" },
    outdoors: { label: "Outdoors",        img: "assets/scenes/scene_outdoor.jpg",  series: "boxco_p", band: "medium" }
  };

  // Wellforces reasoning, to confirm.
  // a) contents -> size band; b) how often opened -> lid type -> series (picked by size band);
  // c) lid colour; d) material. "any" keeps the current choice.
  var GUIDED = {
    contentsToBand: { parts: "small", din: "medium", panel: "large" },
    seriesFor: {
      screw: { small: "boxco_s", medium: "boxco_m", large: "boxco_s" },  // M tops out at 255 mm, S goes to 560 mm
      hinge: { small: "boxco_p", medium: "boxco_q", large: "boxco_p" }   // Q is ABS only: Polycarbonate falls back to P
    },
    polycarbonateFallback: { boxco_q: "boxco_p" }
  };

  var state = {
    scene: null,
    series: "boxco_s",
    sizeIndex: 0,
    lid: "grey",
    material: "abs",
    closure: "any",
    pickedSku: null,   // SKU chosen in "Matching boxes"; kept while it matches series + size + lid + material
    compare: []
  };

  var boxes = [], bySku = {}, seriesInfo = {};

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function icon(id, cls) { return '<svg class="bx-i' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function dimsKey(d) { return d.join("x"); }
  function dimsText(d) { return d[0] + " × " + d[1] + " × " + d[2]; }
  function photo(box, alt, eager, noPill) {
    var range = !noPill && isRangePhoto(box);
    return '<div class="bx-photo"><img src="' + esc(box.image) + '" alt="' + esc(alt || ("Boxco " + box.sku)) + (range ? " (range photo)" : "") + '"' +
      (eager ? "" : ' loading="lazy"') + ' decoding="async">' +
      (range ? '<span class="bx-range-pill" aria-hidden="true">Range photo</span>' : "") + '</div>';
  }
  function scrollToId(id) {
    var el = $(id); if (!el) return;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }
  function skuRank(a, b) { return a.sku.length - b.sku.length || (a.sku < b.sku ? -1 : 1); }

  /* Generic PIM photos (same rule as data_issues_design_c.csv): the PIM stores each
     upload as <40-char hash>_<file name>. If SKUs that differ in size or lid colour
     share the same file name (e.g. p_series.jpg), that photo is a range/group shot,
     not a photo of the SKU itself. Pairs differing only by -K or material are fine. */
  var rangePhotoSkus = {};
  function photoFile(url) { var m = /\/[0-9a-f]{40}_([^\/?#]+)$/i.exec(url || ""); return m ? m[1].toLowerCase() : null; }
  function markRangePhotos(list) {
    var groups = {};
    list.forEach(function (b) { var f = photoFile(b.image); if (f) (groups[f] = groups[f] || []).push(b); });
    Object.keys(groups).forEach(function (f) {
      var g = groups[f], dims = {}, lids = {};
      g.forEach(function (b) { dims[dimsKey(b.dims)] = 1; lids[b.cover] = 1; });
      if (Object.keys(dims).length > 1 || Object.keys(lids).length > 1) g.forEach(function (b) { rangePhotoSkus[b.sku] = true; });
    });
  }
  function isRangePhoto(b) { return !!(b && rangePhotoSkus[b.sku]); }

  /* ---------- data ---------- */
  function prepare(all) {
    boxes = all.filter(function (b) { return b.group === "main" && SERIES_ORDER.indexOf(b.series) !== -1; });
    boxes.forEach(function (b) { bySku[b.sku] = b; });
    markRangePhotos(boxes);
    SERIES_ORDER.forEach(function (s) {
      var list = boxes.filter(function (b) { return b.series === s; });
      var sizeMap = {};
      list.forEach(function (b) {
        var k = dimsKey(b.dims);
        (sizeMap[k] = sizeMap[k] || { key: k, dims: b.dims, volume: b.dims[0] * b.dims[1] * b.dims[2], boxes: [] }).boxes.push(b);
      });
      var sizes = Object.keys(sizeMap).map(function (k) { return sizeMap[k]; })
        .sort(function (a, b) { return a.volume - b.volume || (a.key < b.key ? -1 : 1); });
      var longest = list.map(function (b) { return Math.max.apply(null, b.dims); });
      var closures = {}; list.forEach(function (b) { closures[b.closure] = true; });
      // representative photo: grey ABS box whose photo is its own (not a range photo), closest to the median size
      var mid = sizes[Math.floor(sizes.length / 2)].volume;
      var reps = list.filter(function (b) { return b.cover === "grey" && b.material === "abs" && b.image && !isRangePhoto(b); });
      if (!reps.length) reps = list.filter(function (b) { return b.image && !isRangePhoto(b); });
      if (!reps.length) reps = list.filter(function (b) { return b.cover === "grey"; });
      reps.sort(function (a, b) {
        return Math.abs(Math.log(a.volume / mid)) - Math.abs(Math.log(b.volume / mid));
      });
      seriesInfo[s] = {
        id: s,
        label: list[0].series_label,
        boxes: list,
        sizes: sizes,
        closure: Object.keys(closures)[0],
        minLong: Math.min.apply(null, longest),
        maxLong: Math.max.apply(null, longest),
        rep: reps[0]
      };
    });
  }

  function info() { return seriesInfo[state.series]; }
  function currentSize() { var s = info().sizes; return s[Math.max(0, Math.min(state.sizeIndex, s.length - 1))]; }
  function bandOf(i, n) { return BANDS[Math.min(2, Math.floor(i * 3 / n))]; }
  function bandIndex(band, n) {
    var b = BANDS.indexOf(band), start = Math.floor(b * n / 3), end = Math.floor((b + 1) * n / 3) - 1;
    return Math.max(0, Math.floor((start + Math.max(start, end)) / 2));
  }
  function closestSizeIndex(seriesId, volume) {
    var sizes = seriesInfo[seriesId].sizes, best = 0;
    sizes.forEach(function (s, i) { if (Math.abs(Math.log(s.volume / volume)) < Math.abs(Math.log(sizes[best].volume / volume))) best = i; });
    return best;
  }
  function has(list, key, val) { return list.some(function (b) { return b[key] === val; }); }

  // keep lid + material valid for the chosen size (never show an empty result)
  function normalize() {
    var list = currentSize().boxes;
    if (!has(list, "cover", state.lid)) state.lid = has(list, "cover", "grey") ? "grey" : list[0].cover;
    var withLid = list.filter(function (b) { return b.cover === state.lid; });
    if (!has(withLid, "material", state.material)) state.material = withLid[0].material;
    if (state.pickedSku && !pickedMatches()) state.pickedSku = null;
  }
  function pickedMatches() {
    var p = state.pickedSku && bySku[state.pickedSku];
    return !!p && p.series === state.series && p.cover === state.lid && p.material === state.material &&
      currentSize().boxes.indexOf(p) !== -1;
  }
  function chosenBox() {
    if (pickedMatches()) return bySku[state.pickedSku];
    return currentSize().boxes.filter(function (b) { return b.cover === state.lid && b.material === state.material; }).sort(skuRank)[0];
  }

  /* ---------- render: scenes ---------- */
  function renderScenes() {
    var html = Object.keys(SCENE_SUGGESTIONS).map(function (k, i) {
      var s = SCENE_SUGGESTIONS[k];
      return '<button type="button" class="bx-scene" role="radio" aria-checked="' + (state.scene === k) + '" data-scene="' + k + '">' +
        '<span class="bx-scene-img"><img src="' + s.img + '" alt="' + esc(s.label) + '"' + (i > 3 ? ' loading="lazy"' : "") + '>' +
        '<span class="bx-tick">' + icon("i-check") + '</span></span>' +
        '<span class="bx-scene-label">' + esc(s.label) + '</span></button>';
    }).join("");
    $("bx-scenes").innerHTML = html;
  }

  /* ---------- render: series ---------- */
  function renderClosure() {
    var opts = [["screw", "Screw lid"], ["hinge", "Hinged lid"], ["any", "Any"]];
    $("bx-closure").innerHTML = opts.map(function (o) {
      return '<button type="button" role="radio" aria-checked="' + (state.closure === o[0]) + '" data-closure="' + o[0] + '">' + o[1] + '</button>';
    }).join("");
  }
  function renderSeries() {
    var suggested = state.scene ? SCENE_SUGGESTIONS[state.scene].series : null;
    $("bx-series-list").innerHTML = SERIES_ORDER.map(function (s) {
      var si = seriesInfo[s];
      var hidden = state.closure !== "any" && si.closure !== state.closure;
      return '<button type="button" class="bx-sc" role="radio" aria-checked="' + (state.series === s) + '" data-series="' + s + '"' + (hidden ? " hidden" : "") + '>' +
        (suggested === s ? '<span class="bx-badge">Suggested</span>' : "") +
        '<span class="bx-tick">' + icon("i-check") + '</span>' +
        photo(si.rep, "Boxco " + si.label + " enclosure", true) +
        '<h3>' + esc(si.label) + '</h3>' +
        '<ul class="bx-facts">' +
        SERIES_FACTS[s].map(function (f) {
          return '<li>' + icon(f[0]) + '<span>' + (f[1] === "range" ? si.minLong + '–' + si.maxLong + ' mm' : esc(f[1])) + '</span></li>';
        }).join("") +
        '</ul></button>';
    }).join("");
  }
  function renderLidExplain() {
    $("bx-lid-explain").innerHTML = LID_EXPLAIN.map(function (c) {
      return '<button type="button" class="bx-lx" data-closure-card="' + c.v + '" aria-pressed="' + (state.closure === c.v) + '">' +
        '<span class="bx-lx-icon">' + icon(c.icon) + '</span>' +
        '<span class="bx-lx-body">' +
        '<span class="bx-lx-title">' + c.title + '</span>' +
        '<span class="bx-lx-use">' + icon(c.use[0]) + c.use[1] + '</span>' +
        '<span class="bx-lx-points">' + c.points.map(function (p) {
          return '<span>' + icon(p[0]) + p[1] + '</span>';
        }).join("") + '</span></span></button>';
    }).join("");
  }

  /* ---------- render: size ---------- */
  function isoBox(d, scale) {
    // l along the right axis, w along the left axis, h up
    var c = Math.cos(Math.PI / 6), s = 0.5;
    var L = d[1] * scale, W = d[0] * scale, H = d[2] * scale;
    function P(x, y, z) { return [(x - y) * c, (x + y) * s - z]; }
    var pts = {
      a: P(0, 0, 0), b: P(L, 0, 0), cc: P(L, W, 0), dd: P(0, W, 0),
      e: P(0, 0, H), f: P(L, 0, H), g: P(L, W, H), h: P(0, W, H)
    };
    return pts;
  }
  function extent(p) {
    var all = [p.a, p.b, p.cc, p.dd, p.e, p.f, p.g, p.h];
    var xs = all.map(function (q) { return q[0]; }), ys = all.map(function (q) { return q[1]; });
    return { minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs), minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys) };
  }
  function renderBoxSvg() {
    // Shape is drawn to scale (real w:l:h). Overall size grows with the stop on the rail
    // (log scale between the smallest and largest box of the series) so every stop stays visible.
    var si = info(), sz = currentSize();
    var vMin = si.sizes[0].volume, vMax = si.sizes[si.sizes.length - 1].volume;
    var t = vMax > vMin ? Math.log(sz.volume / vMin) / Math.log(vMax / vMin) : 1;
    var unit = extent(isoBox(sz.dims, 1));
    var fit = Math.min(400 / (unit.maxX - unit.minX), 270 / (unit.maxY - unit.minY));
    var k = fit * (0.38 + 0.62 * t);
    var p = isoBox(sz.dims, k), ex = extent(p);
    var ox = 210 - (ex.minX + ex.maxX) / 2, oy = 288 - ex.maxY;
    function pt(q) { return (q[0] + ox).toFixed(1) + "," + (q[1] + oy).toFixed(1); }
    function poly(list, fill) { return '<polygon class="bx-box-face" fill="' + fill + '" points="' + list.map(pt).join(" ") + '"/>'; }
    var clear = state.lid === "transparent";
    var svg =
      '<ellipse cx="210" cy="291" rx="' + ((ex.maxX - ex.minX) * 0.46).toFixed(1) + '" ry="6" fill="#E6E6EB"/>' +
      poly([p.b, p.cc, p.g, p.f], "#ECEDF0") +              // right face (front corner cc)
      poly([p.dd, p.cc, p.g, p.h], "#E1E3E8") +             // left face
      poly([p.e, p.f, p.g, p.h], clear ? "#EAF2FA" : "#FAFAFB"); // lid
    $("bx-box-svg").innerHTML = svg;
    $("bx-box-svg").setAttribute("aria-label", "Box outline to scale, " + dimsText(sz.dims) + " mm");
  }
  function renderSize() {
    var si = info(), n = si.sizes.length, sz = currentSize();
    var range = $("bx-size-range");
    range.max = n - 1; range.value = state.sizeIndex;
    range.style.setProperty("--fill", (n > 1 ? state.sizeIndex / (n - 1) * 100 : 0) + "%");
    range.setAttribute("aria-valuetext", dimsText(sz.dims) + " millimetres");
    $("bx-size-prev").disabled = state.sizeIndex <= 0;
    $("bx-size-next").disabled = state.sizeIndex >= n - 1;
    $("bx-size-series").textContent = si.label;
    $("bx-dims").innerHTML = dimsText(sz.dims) + "<small>mm</small>";
    $("bx-dims-sub").textContent = "Size " + (state.sizeIndex + 1) + " of " + n;
    var band = bandOf(state.sizeIndex, n);
    $("bx-bands").innerHTML = BANDS.map(function (b) {
      return '<button type="button" role="radio" aria-checked="' + (band === b) + '" data-band="' + b + '">' + BAND_LABEL[b] + '</button>';
    }).join("");
    var list = sz.boxes;
    $("bx-lid").innerHTML = ["grey", "transparent"].map(function (l) {
      var ok = has(list, "cover", l);
      return '<button type="button" role="radio" aria-checked="' + (state.lid === l) + '" data-lid="' + l + '"' + (ok ? "" : " disabled") + '>' +
        '<span class="bx-swatch ' + (l === "grey" ? "bx-swatch-grey" : "bx-swatch-clear") + '" aria-hidden="true"></span>' + LID_LABEL[l] + '</button>';
    }).join("");
    $("bx-material").innerHTML = ["abs", "pc"].map(function (m) {
      var ok = has(list, "material", m);
      return '<button type="button" role="radio" aria-checked="' + (state.material === m) + '" data-material="' + m + '"' + (ok ? "" : " disabled") + '>' + MATERIAL_LABEL[m] + '</button>';
    }).join("");
    $("bx-material-facts").innerHTML = MATERIAL_FACTS[state.material].map(function (f) {
      return '<li>' + icon(f[0]) + '<span>' + f[1] + '</span></li>';
    }).join("");
    renderBoxSvg();
  }

  /* ---------- render: result ---------- */
  function mailto(b) {
    var body = "Hello Wellforces,\n\nI'd like to ask about this Boxco enclosure:\n\n" +
      "SKU: " + b.sku + "\n" +
      "Series: " + b.series_label + "\n" +
      "Size: " + dimsText(b.dims) + " mm\n" +
      "Lid: " + LID_LABEL[b.cover] + ", " + lidType(b) + "\n" +
      (hasPlate(b) ? "Mounting plate included\n" : "") +
      "Material: " + MATERIAL_LABEL[b.material] + "\n\n";
    return "mailto:" + CONTACT + "?subject=" + encodeURIComponent("Boxco enquiry: " + b.sku) + "&body=" + encodeURIComponent(body);
  }
  function compareBtn(b, cls) {
    var on = state.compare.indexOf(b.sku) !== -1;
    var full = !on && state.compare.length >= 3;
    return '<button type="button" class="bx-cmp-toggle' + (cls ? " " + cls : "") + '" data-compare="' + esc(b.sku) + '" aria-pressed="' + on + '"' +
      (full ? ' disabled title="Compare up to 3"' : "") + ' aria-label="Compare ' + esc(b.sku) + '">' +
      icon(on ? "i-check" : "i-compare") + (on ? "Comparing" : "Compare") + '</button>';
  }
  function renderResult() {
    var b = chosenBox();
    $("bx-hero-card").innerHTML =
      photo(b, "Boxco " + b.series_label + " " + b.sku, true) +
      '<div class="bx-hero-info">' +
      '<p class="bx-hero-series">' + esc(b.series_label) + '</p>' +
      '<p class="bx-hero-dims">' + dimsText(b.dims) + ' <small>mm</small></p>' +
      '<p class="bx-hero-sku">' + esc(b.sku) + '</p>' +
      '<div class="bx-tags">' +
      '<span class="bx-tag">' + icon(b.closure === "hinge" ? "i-hinge" : "i-screw") + lidType(b) + '</span>' +
      '<span class="bx-tag"><span class="bx-swatch ' + (b.cover === "grey" ? "bx-swatch-grey" : "bx-swatch-clear") + '" aria-hidden="true"></span>' + LID_LABEL[b.cover] + '</span>' +
      '<span class="bx-tag">' + icon("i-material") + MATERIAL_LABEL[b.material] + '</span>' +
      (hasPlate(b) ? '<span class="bx-tag">' + icon("i-plate") + 'Mounting plate included</span>' : "") +
      '</div>' +
      '<div class="bx-actions">' +
      (b.datasheet ? '<a class="bx-btn" id="bx-datasheet" href="' + esc(b.datasheet) + '" target="_blank" rel="noopener">' + icon("i-download") + 'Datasheet</a>' : "") +
      '<a class="bx-btn bx-btn-soft" id="bx-ask" href="' + esc(mailto(b)) + '">' + icon("i-chat") + 'Ask us</a>' +
      compareBtn(b) +
      '</div></div>';
    $("bx-header-ask").href = mailto(b);

    var list = currentSize().boxes.slice().sort(function (x, y) {
      return (x.cover === y.cover ? 0 : x.cover === "grey" ? -1 : 1) || (x.material === y.material ? 0 : x.material === "abs" ? -1 : 1) || skuRank(x, y);
    });
    $("bx-matches").innerHTML = list.map(function (m) {
      var cur = m.sku === b.sku;
      return '<article class="bx-mc' + (cur ? " is-current" : "") + '">' +
        '<button type="button" class="bx-mc-pick" data-pick="' + esc(m.sku) + '" aria-pressed="' + cur + '" aria-label="Choose ' + esc(m.sku) + '">' +
        photo(m, "Boxco " + m.sku) +
        '<span class="bx-tick">' + icon("i-check") + '</span>' +
        '<p class="bx-mc-sku">' + esc(m.sku) + '</p>' +
        '<p class="bx-mc-line">' + LID_LABEL[m.cover] + ' · ' + MATERIAL_LABEL[m.material] + '</p>' +
        '</button>' +
        '<div class="bx-mc-foot">' + compareBtn(m) +
        (m.datasheet ? '<a class="bx-icon-link" href="' + esc(m.datasheet) + '" target="_blank" rel="noopener" aria-label="Datasheet ' + esc(m.sku) + '" title="Datasheet">' + icon("i-doc") + '</a>' : "") +
        '</div></article>';
    }).join("");
  }

  /* ---------- compare ---------- */
  function renderTray() {
    var n = state.compare.length;
    $("bx-tray").hidden = n === 0;
    $("bx-tray-thumbs").innerHTML = state.compare.map(function (s) { return photo(bySku[s], s, false, true); }).join("");
    $("bx-tray-count").textContent = n === 1 ? "Add one more" : n + " of 3";
    $("bx-tray-open").disabled = n < 2;
    $("bx-tray-open").style.opacity = n < 2 ? ".45" : "";
  }
  function toggleCompare(sku) {
    var i = state.compare.indexOf(sku);
    if (i !== -1) state.compare.splice(i, 1);
    else if (state.compare.length < 3) state.compare.push(sku);
    renderResult(); renderTray();
    if (!$("bx-compare").hidden) { if (state.compare.length) renderCompare(); else closeOverlay("bx-compare"); }
  }
  function renderCompare() {
    var items = state.compare.map(function (s) { return bySku[s]; });
    var rows = [
      ["Series", function (b) { return b.series_label; }],
      ["Size", function (b) { return dimsText(b.dims) + " mm"; }],
      ["Lid colour", function (b) { return LID_LABEL[b.cover]; }],
      ["Material", function (b) { return MATERIAL_LABEL[b.material]; }],
      ["Lid type", function (b) { return lidType(b); }]
    ];
    // only when a grey Q box is compared, so the table stays short otherwise
    if (items.some(hasPlate)) rows.push(["Mounting plate", function (b) { return hasPlate(b) ? "Included" : "–"; }]);
    var html = '<div class="bx-cmp-grid" style="grid-template-columns:repeat(' + items.length + ',minmax(0,1fr))">';
    items.forEach(function (b) {
      html += '<div class="bx-cmp-col-head">' + photo(b, "Boxco " + b.sku, true) +
        '<p class="bx-cmp-sku">' + esc(b.sku) + '</p>' +
        '<button type="button" class="bx-link bx-cmp-remove" data-compare="' + esc(b.sku) + '">Remove</button></div>';
    });
    rows.forEach(function (r) {
      var vals = items.map(r[1]);
      var diff = vals.some(function (v) { return v !== vals[0]; });
      html += '<div class="bx-cmp-row' + (diff ? " is-diff" : "") + '"><div class="bx-cmp-label">' + r[0] + '</div>' +
        vals.map(function (v) { return '<div class="bx-cmp-val">' + esc(v) + '</div>'; }).join("") + '</div>';
    });
    $("bx-compare-body").innerHTML = html + "</div>";
  }

  /* ---------- overlays ---------- */
  var lastFocus = null;
  function openOverlay(id) {
    lastFocus = document.activeElement;
    $(id).hidden = false;
    document.documentElement.style.overflow = "hidden";
    var f = $(id).querySelector("[aria-checked='true'], .bx-hc, button");
    if (f) f.focus({ preventScroll: true });
  }
  function closeOverlay(id) {
    $(id).hidden = true;
    document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function trapFocus(e, id) {
    var f = [].slice.call($(id).querySelectorAll("button:not([disabled]), a[href]")).filter(function (el) { return el.offsetParent !== null; });
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }

  /* ---------- guided help ---------- */
  var help = { step: 0, answers: {} };
  var helpTimer = null;   // the one pending guided-flow transition (null when idle)
  function cancelHelpTimer() {
    if (helpTimer) { clearTimeout(helpTimer); helpTimer = null; }
    var c = $("bx-help-cards"); if (c) c.removeAttribute("aria-busy");
  }
  function helpQuestions() {
    var screwRep = seriesInfo.boxco_m.rep, hingeRep = seriesInfo.boxco_p.rep;
    var clearRep = boxes.filter(function (b) { return b.series === "boxco_p" && b.cover === "transparent" && b.image && !isRangePhoto(b); })[0] || hingeRep;
    return [
      { key: "contents", q: "What goes inside?", options: [
        { v: "parts", label: "A few small parts", visual: icon("i-parts") },
        { v: "din", label: "A DIN rail of devices", visual: icon("i-din") },
        { v: "panel", label: "A large control panel", visual: icon("i-panel") } ] },
      { key: "open", q: "How often will you open it?", options: [
        { v: "screw", label: "Rarely", sub: "Screw lid", photo: screwRep },
        { v: "hinge", label: "Often", sub: "Hinged lid", photo: hingeRep } ] },
      { key: "see", q: "See inside without opening?", options: [
        { v: "transparent", label: "Clear lid", photo: clearRep },
        { v: "grey", label: "Grey lid", photo: hingeRep },
        { v: "any", label: "No preference", visual: icon("i-any") } ] },
      { key: "material", q: "Material?", options: [
        { v: "abs", label: "ABS", visual: icon("i-material") },
        { v: "pc", label: "Polycarbonate", visual: icon("i-material") },
        { v: "any", label: "No preference", visual: icon("i-any") } ] }
    ];
  }
  function renderHelp() {
    var qs = helpQuestions(), q = qs[help.step];
    $("bx-help-q").textContent = q.q;
    $("bx-help-dots").innerHTML = qs.map(function (_, i) { return '<span class="' + (i === help.step ? "on" : "") + '"></span>'; }).join("");
    $("bx-help-back").disabled = help.step === 0;
    var cards = $("bx-help-cards");
    cards.className = "bx-help-cards" + (q.options.length === 2 ? " bx-two" : "");
    cards.innerHTML = q.options.map(function (o) {
      var sel = help.answers[q.key] === o.v;
      return '<button type="button" class="bx-hc" role="radio" aria-checked="' + sel + '" data-answer="' + o.v + '">' +
        '<span class="bx-tick">' + icon("i-check") + '</span>' +
        (o.photo ? photo(o.photo, o.label, true) : '<span class="bx-hc-visual">' + o.visual + '</span>') +
        '<span class="bx-hc-text"><span class="bx-hc-label">' + esc(o.label) + '</span>' +
        (o.sub ? '<span class="bx-hc-sub">' + esc(o.sub) + '</span>' : "") + '</span></button>';
    }).join("");
  }
  function openHelp() { cancelHelpTimer(); help = { step: 0, answers: {} }; renderHelp(); openOverlay("bx-help"); }
  function closeHelp() { cancelHelpTimer(); closeOverlay("bx-help"); }
  function answerHelp(v) {
    if (helpTimer || $("bx-help").hidden) return;   // one transition at a time; ignore extra clicks
    var qs = helpQuestions();
    help.answers[qs[help.step].key] = v;
    renderHelp();
    $("bx-help-cards").setAttribute("aria-busy", "true");
    helpTimer = setTimeout(function () {
      helpTimer = null;
      $("bx-help-cards").removeAttribute("aria-busy");
      if ($("bx-help").hidden) return;
      if (help.step < qs.length - 1) { help.step++; renderHelp(); var f = $("bx-help-cards").querySelector("button"); if (f) f.focus({ preventScroll: true }); }
      else finishHelp();
    }, 220);
  }
  function finishHelp() {
    var a = help.answers, band = GUIDED.contentsToBand[a.contents] || "medium";
    var series = GUIDED.seriesFor[a.open || "screw"][band];
    if (a.material === "pc" && GUIDED.polycarbonateFallback[series]) series = GUIDED.polycarbonateFallback[series];
    state.series = series;
    if (state.closure !== "any" && seriesInfo[series].closure !== state.closure) state.closure = "any";
    state.sizeIndex = bandIndex(band, seriesInfo[series].sizes.length);
    if (a.see && a.see !== "any") state.lid = a.see;
    if (a.material && a.material !== "any") state.material = a.material;
    // prefer the nearest size in the band that has the requested lid + material
    preferAvailable(a.see !== "any" ? a.see : null, a.material !== "any" ? a.material : null);
    state.pickedSku = null;
    closeHelp();
    renderAll();
    setTimeout(function () { scrollToId("bx-result"); }, 60);
  }
  function preferAvailable(lid, material) {
    if (!lid && !material) return;
    var sizes = info().sizes, start = state.sizeIndex, best = -1;
    for (var d = 0; d < sizes.length && best < 0; d++) {
      [start - d, start + d].forEach(function (i) {
        if (best >= 0 || i < 0 || i >= sizes.length) return;
        if (sizes[i].boxes.some(function (b) { return (!lid || b.cover === lid) && (!material || b.material === material); })) best = i;
      });
    }
    if (best >= 0) state.sizeIndex = best;
  }

  /* ---------- actions ---------- */
  function renderAll() {
    normalize();
    renderScenes(); renderClosure(); renderLidExplain(); renderSeries(); renderSize(); renderResult(); renderTray();
  }
  function setSeries(s, keepVolume) {
    var vol = currentSize().volume;
    state.series = s;
    state.sizeIndex = keepVolume ? closestSizeIndex(s, vol) : bandIndex("medium", seriesInfo[s].sizes.length);
  }
  function setClosure(v) {
    state.closure = v;
    if (v !== "any" && info().closure !== v) {
      var first = SERIES_ORDER.filter(function (s) { return seriesInfo[s].closure === v; })[0];
      setSeries(first, true);
    }
    renderAll();
  }
  function chooseScene(k) {
    var sug = SCENE_SUGGESTIONS[k];
    state.scene = k;
    state.series = sug.series;
    if (state.closure !== "any" && seriesInfo[sug.series].closure !== state.closure) state.closure = "any";
    state.sizeIndex = bandIndex(sug.band, seriesInfo[sug.series].sizes.length);
    renderAll();
    setTimeout(function () { scrollToId("bx-series"); }, 120);
  }
  function restart() {
    state.scene = null; state.series = "boxco_s"; state.closure = "any"; state.lid = "grey"; state.material = "abs"; state.pickedSku = null;
    state.sizeIndex = bandIndex("medium", seriesInfo.boxco_s.sizes.length);
    renderAll();
    scrollToId("bx-use");
  }

  function bind() {
    ROOT.addEventListener("click", function (e) {
      var t = e.target.closest("button, a"); if (!t || !ROOT.contains(t)) return;
      var d = t.dataset;
      if (d.scene) return chooseScene(d.scene);
      if (d.series) {
        var again = state.series === d.series;
        setSeries(d.series, true); renderAll();
        if (!again) setTimeout(function () { scrollToId("bx-size"); }, 120);
        return;
      }
      if (d.closure) return setClosure(d.closure);
      // explanation card: same as the segmented control; clicking the active card again shows all
      if (d.closureCard) {
        var card = d.closureCard, hadFocus = document.activeElement === t;
        setClosure(state.closure === card ? "any" : card);
        // renderAll() rebuilt the cards via innerHTML: put keyboard focus back on the same card
        if (hadFocus) { var nc = ROOT.querySelector('[data-closure-card="' + card + '"]'); if (nc) nc.focus({ preventScroll: true }); }
        return;
      }
      if (d.band) { state.sizeIndex = bandIndex(d.band, info().sizes.length); return renderAll(); }
      if (d.lid) {
        state.lid = d.lid;
        if (!currentSize().boxes.some(function (b) { return b.cover === state.lid && b.material === state.material; })) state.material = state.material === "abs" ? "pc" : "abs";
        return renderAll();
      }
      if (d.material) {
        state.material = d.material;
        if (!currentSize().boxes.some(function (b) { return b.cover === state.lid && b.material === state.material; })) state.lid = state.lid === "grey" ? "transparent" : "grey";
        return renderAll();
      }
      if (d.pick) { var b = bySku[d.pick]; state.lid = b.cover; state.material = b.material; state.pickedSku = b.sku; renderAll(); return scrollToId("bx-result"); }
      if (d.compare) return toggleCompare(d.compare);
      if (d.answer) return answerHelp(d.answer);
      if (t.hasAttribute("data-close")) { var ov = t.closest(".bx-overlay").id; return ov === "bx-help" ? closeHelp() : closeOverlay(ov); }
      if (t.id === "bx-help-open") return openHelp();
      if (t.id === "bx-help-back") { cancelHelpTimer(); if (help.step > 0) { help.step--; renderHelp(); } return; }
      if (t.id === "bx-restart") return restart();
      if (t.id === "bx-size-prev" || t.id === "bx-size-next") {
        state.sizeIndex = Math.max(0, Math.min(info().sizes.length - 1, state.sizeIndex + (t.id === "bx-size-next" ? 1 : -1)));
        return renderAll();
      }
      if (t.id === "bx-tray-clear") { state.compare = []; renderResult(); return renderTray(); }
      if (t.id === "bx-tray-open") { if (state.compare.length >= 2) { renderCompare(); openOverlay("bx-compare"); } return; }
      var href = t.getAttribute("href");
      if (href && href.charAt(0) === "#" && href.length > 1) { e.preventDefault(); scrollToId(href.slice(1)); }
    });
    $("bx-size-range").addEventListener("input", function () { state.sizeIndex = +this.value; renderAll(); });
    ["bx-help", "bx-compare"].forEach(function (id) {
      $(id).addEventListener("click", function (e) { if (e.target === $(id)) { if (id === "bx-help") closeHelp(); else closeOverlay(id); } });
    });
    document.addEventListener("keydown", function (e) {
      var open = !$("bx-help").hidden ? "bx-help" : !$("bx-compare").hidden ? "bx-compare" : null;
      if (!open) return;
      if (e.key === "Escape") { if (open === "bx-help") closeHelp(); else closeOverlay(open); }
      if (e.key === "Tab") trapFocus(e, open);
    });
    // radio groups: arrow keys move between options
    ROOT.addEventListener("keydown", function (e) {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].indexOf(e.key) === -1) return;
      var t = e.target; if (!t.matches || !t.matches("[role=radio]")) return;
      var group = [].slice.call(t.parentElement.querySelectorAll("[role=radio]:not([disabled]):not([hidden])"));
      var i = group.indexOf(t) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
      if (i < 0 || i >= group.length) return;
      e.preventDefault(); group[i].focus();
    });
    // light progress hint
    if ("IntersectionObserver" in window) {
      var links = [].slice.call(ROOT.querySelectorAll(".bx-steps a"));
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          links.forEach(function (a) { a.classList.toggle("is-active", a.getAttribute("href") === "#" + en.target.id); });
        });
      }, { rootMargin: "-45% 0px -50% 0px" });
      ["bx-use", "bx-series", "bx-size", "bx-result"].forEach(function (id) { io.observe($(id)); });
    }
  }

  fetch(DATA_URL).then(function (r) { if (!r.ok) throw new Error("data " + r.status); return r.json(); })
    .then(function (json) {
      prepare(json.boxes || []);
      state.sizeIndex = bandIndex("medium", seriesInfo.boxco_s.sizes.length);
      bind();
      renderAll();
      ROOT.setAttribute("data-ready", "1");
    })
    .catch(function (err) {
      console.error(err);
      $("bx-hero-card").textContent = "Could not load the box list.";
    });
})();
