/* Boxco enclosure selector, survey version of design C (one question per screen).
   Plain vanilla JS. Only data source: ../data/boxco_snapshot.json (group == "main").
   Everything that decides the recommended box (data prepare, normalize, chosenBox, setSeries,
   setClosure, chooseScene, the lid / material fallbacks) is copied unchanged from design C's app.js,
   so the same choices give the same SKU. */
(function () {
  "use strict";

  // Online order link. Empty = not connected: the "Order" button is a marked placeholder.
  // Fill in a real URL later and the button becomes a normal link (opens in a new tab).
  var ORDER_URL = "";

  var CONTACT_SALES_URL = "https://wellforces.co.nz/pages/contact";
  var PHONE_TEL = "tel:0800888786";
  var PHONE_TEXT = "0800 88 87 86";

  var ROOT = document.getElementById("boxco-selector");
  var BASE = "../";                       // the survey lives in /survey/, data and assets one level up
  var DATA_URL = BASE + "data/boxco_snapshot.json";
  var CONTACT = "contact@wellforces.co.nz";
  var AUTO_ADVANCE_MS = 250;

  var SERIES_ORDER = ["boxco_s", "boxco_m", "boxco_p", "boxco_q"];
  var BANDS = ["small", "medium", "large"];
  var BAND_LABEL = { small: "Small", medium: "Medium", large: "Large" };
  var LID_LABEL = { grey: "Grey lid", transparent: "Clear lid" };
  var MATERIAL_LABEL = { abs: "ABS", pc: "Polycarbonate" };
  var CLOSURE_LABEL = { screw: "Screw lid", hinge: "Hinged lid" };

  // Series facts (verified, Mackenzie approved 2026-12-17). Max 3 per card. (same as design C)
  var SERIES_FACTS = {
    boxco_s: [["i-screws", "4 corner screws"], ["i-ruler", "range"]],
    boxco_m: [["i-ruler", "range"]],
    boxco_p: [["i-latch", "Hinge, stainless steel latches"], ["i-roof", "Rain roof"], ["i-ruler", "range"]],
    boxco_q: [["i-plate", "Mounting plate with grey lid"], ["i-material", "ABS only"], ["i-ruler", "range"]]
  };
  // One plain-English line per series (same as design C)
  var SERIES_LINE = {
    boxco_s: "Opens with a screwdriver. Good if you hardly ever open it.",
    boxco_m: "Screw lid, with a sunken top made for a keypad or buttons.",
    boxco_p: "Flips open by hand, no tools. Good if you open it often.",
    boxco_q: "Opens by hand like the P Series, with plastic hinges and latches."
  };
  var MATERIAL_FACTS = {
    abs: [["i-thermo", "Up to 70&nbsp;°C"]],
    pc: [["i-thermo", "Up to 110&nbsp;°C"], ["i-flame", "Flame-retardant"]]
  };
  function lidType(b) { return CLOSURE_LABEL[b.closure]; }
  function hasPlate(b) { return b.series === "boxco_q" && b.cover === "grey"; }

  // Same suggestions as design C (a scene only suggests a series and a size band)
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

  var state = {
    scene: null,
    series: "boxco_s",
    sizeIndex: 0,
    lid: "grey",
    material: "abs",
    closure: "any",
    pickedSku: null,   // kept for parity with design C's chosenBox(); the survey never sets it
    hintOpen: false
  };

  /* ---------- survey flow ---------- */
  var STEPS = [
    { id: "sv-q1", hash: "q1", title: "What is the box for?" },
    { id: "sv-q2", hash: "q2", title: "Pick a series" },
    { id: "sv-q3", hash: "q3", title: "Pick a size" },
    { id: "sv-q4", hash: "q4", title: "Lid colour and material" },
    { id: "sv-result", hash: "result", title: "Your box" }
  ];
  var RESULT = 4;
  var flow = {
    step: 0,            // 0..3 = questions, 4 = Your box
    token: 0,           // bumps on every screen change; a pending auto-advance only runs if it still matches
    timer: null,        // the one pending auto-advance (null when idle)
    seriesChosen: false // question 2 has an answer (a series card was picked, or a scene suggested one)
  };

  var boxes = [], bySku = {}, seriesInfo = {};

  /* ---------- helpers (design C) ---------- */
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
  function skuRank(a, b) { return a.sku.length - b.sku.length || (a.sku < b.sku ? -1 : 1); }

  // Generic PIM photos (same rule as design C)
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

  /* ---------- data (design C) ---------- */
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

  // keep lid + material valid for the chosen size (design C)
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

  /* ---------- render: Q1 scenes ---------- */
  function renderScenes() {
    $("bx-scenes").innerHTML = Object.keys(SCENE_SUGGESTIONS).map(function (k) {
      var s = SCENE_SUGGESTIONS[k];
      return '<button type="button" class="bx-scene" role="radio" aria-checked="' + (state.scene === k) + '" data-scene="' + k + '">' +
        '<span class="bx-scene-img"><img src="' + BASE + s.img + '" alt="' + esc(s.label) + '">' +
        '<span class="bx-tick">' + icon("i-check") + '</span></span>' +
        '<span class="bx-scene-label">' + esc(s.label) + '</span></button>';
    }).join("");
  }

  /* ---------- render: Q2 series (design C) ---------- */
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
      // before a series is picked nothing shows as chosen (the default S is not an answer yet)
      var checked = flow.seriesChosen && state.series === s;
      return '<button type="button" class="bx-sc" role="radio" aria-checked="' + checked + '" data-series="' + s + '"' + (hidden ? " hidden" : "") + '>' +
        (suggested === s ? '<span class="bx-badge">Suggested</span>' : "") +
        '<span class="bx-tick">' + icon("i-check") + '</span>' +
        (isRangePhoto(si.rep) ? '<div class="bx-photo bx-photo-none"><p class="bx-size-none">Photo coming soon</p></div>'
          : photo(si.rep, "Boxco " + si.label + " enclosure", true)) +
        '<h3>' + esc(si.label) + '</h3>' +
        '<p class="bx-sc-line">' + esc(SERIES_LINE[s]) + '</p>' +
        '<ul class="bx-facts">' +
        SERIES_FACTS[s].map(function (f) {
          return '<li>' + icon(f[0]) + '<span>' + (f[1] === "range" ? si.minLong + '–' + si.maxLong + ' mm' : esc(f[1])) + '</span></li>';
        }).join("") +
        '</ul></button>';
    }).join("");
  }

  /* ---------- render: Q3 size (design C) ---------- */
  function ownPhoto(b) { return !!(b && b.image && !isRangePhoto(b)); }
  function sizePhoto(sz) {
    var own = sz.boxes.filter(ownPhoto).sort(skuRank);
    var cb = chosenBox();
    if (ownPhoto(cb)) return { box: cb, how: "exact" };
    var pick = own.filter(function (b) { return b.cover === state.lid && b.material === state.material; })[0];
    if (pick) return { box: pick, how: "exact" };
    pick = own.filter(function (b) { return b.cover === state.lid; })[0];
    if (pick) return { box: pick, how: "exact-lid" };
    pick = own.filter(function (b) { return b.material === state.material; })[0] || own[0];
    if (pick) return { box: pick, how: "other-lid" };
    var near = function (lid) {
      var best = null;
      info().sizes.forEach(function (s) {
        if (s === sz) return;
        var c = s.boxes.filter(function (b) { return ownPhoto(b) && (!lid || b.cover === lid); })
          .sort(function (x, y) { return (x.material === state.material ? 0 : 1) - (y.material === state.material ? 0 : 1) || skuRank(x, y); })[0];
        if (!c) return;
        var d = Math.abs(Math.log(s.volume / sz.volume));
        if (!best || d < best.d) best = { box: c, d: d };
      });
      return best && best.box;
    };
    pick = near(state.lid);
    if (pick) return { box: pick, how: "near" };
    pick = near(null);
    if (pick) return { box: pick, how: "near-any" };
    // survey: never fall back to a multi-box range photo; show "Photo coming soon" instead
    return { box: null, how: "none" };
  }
  // Q4 + end screen: the same photo choice and pill as question 3 (sizePhoto + photoPill),
  // so all three screens show the same single-box photo for the same answers.
  function surveyPhoto(id, eager) {
    var p = sizePhoto(currentSize()), b = p.box, cb = chosenBox();
    var attrs = ' id="' + id + '" data-how="' + p.how + '" data-chosen="' + esc(cb.sku) + '" data-lid="' + esc(cb.cover) + '"';
    if (!b) return '<div class="bx-photo bx-photo-none"' + attrs + ' data-sku="" data-pill=""><p class="bx-size-none">Photo coming soon</p></div>';
    var pill = photoPill(b);
    return '<div class="bx-photo"' + attrs + ' data-sku="' + esc(b.sku) + '" data-pill="' + esc(pill) + '">' +
      '<img src="' + esc(b.image) + '" alt="' + esc("Boxco " + b.series_label + " " + b.sku + (pill ? " (" + pill.toLowerCase() + ")" : "")) + '"' +
      (eager ? "" : ' loading="lazy"') + ' decoding="async">' +
      (pill ? '<span class="bx-range-pill" aria-hidden="true">' + esc(pill) + '</span>' : "") + '</div>';
  }
  function photoPill(b) {
    if (b.series !== state.series) return "Similar box shown";
    if (isRangePhoto(b)) return "Range photo";
    var sameSize = dimsKey(b.dims) === currentSize().key, sameLid = b.cover === state.lid;
    if (sameSize && sameLid) return "";
    if (!sameSize && !sameLid) return "Similar box shown";
    return sameSize ? (b.cover === "transparent" ? "Clear lid shown" : "Grey lid shown") : "Similar size shown";
  }
  var sizeImgWant = null;
  function showSizePhoto(b, how) {
    var img = $("bx-size-img"), fig = $("bx-size-photo"), pill = photoPill(b);
    img.src = b.image;
    img.alt = "Boxco " + b.series_label + " " + b.sku + (pill ? " (" + pill.toLowerCase() + ")" : "");
    img.hidden = false;
    $("bx-size-none").hidden = true;
    $("bx-size-pill").textContent = pill;
    $("bx-size-pill").hidden = !pill;
    fig.setAttribute("data-how", how);
    fig.setAttribute("data-sku", b.sku);
    fig.setAttribute("data-series", b.series);
    fig.setAttribute("data-pill", pill);
    fig.classList.remove("is-none", "is-loading");
    fig.removeAttribute("data-error");
  }
  function showLoadingPhoto() {
    var img = $("bx-size-img"), fig = $("bx-size-photo");
    img.removeAttribute("src"); img.alt = ""; img.hidden = true;
    $("bx-size-none").hidden = true;
    $("bx-size-pill").hidden = true; $("bx-size-pill").textContent = "";
    fig.setAttribute("data-how", "loading");
    fig.setAttribute("data-sku", ""); fig.setAttribute("data-series", ""); fig.setAttribute("data-pill", "");
    fig.classList.add("is-none", "is-loading");
  }
  function showNoPhoto() {
    var img = $("bx-size-img"), fig = $("bx-size-photo");
    img.removeAttribute("src"); img.alt = ""; img.hidden = true;
    $("bx-size-none").hidden = false;
    $("bx-size-pill").hidden = true;
    fig.setAttribute("data-how", "none");
    fig.setAttribute("data-sku", ""); fig.setAttribute("data-series", ""); fig.setAttribute("data-pill", "");
    fig.classList.add("is-none"); fig.classList.remove("is-loading");
  }
  function renderSizePhoto() {
    var sz = currentSize(), p = sizePhoto(sz), b = p.box, fig = $("bx-size-photo");
    fig.setAttribute("data-chosen", chosenBox().sku);
    if (!b) { sizeImgWant = null; fig.setAttribute("data-want", ""); fig.setAttribute("data-want-sku", ""); return showNoPhoto(); }
    fig.setAttribute("data-want", b.image);
    fig.setAttribute("data-want-sku", b.sku);
    fig.setAttribute("data-want-how", p.how);
    var shown = bySku[fig.getAttribute("data-sku")];
    if (fig.getAttribute("data-sku") === b.sku && $("bx-size-img").getAttribute("src") === b.image) { sizeImgWant = b.image; return showSizePhoto(b, p.how); }
    if (shown && shown.series === state.series && !fig.classList.contains("is-none")) showSizePhoto(shown, fig.getAttribute("data-how"));
    else showLoadingPhoto();
    sizeImgWant = b.image;
    var pre = new Image();
    pre.decoding = "async";
    pre.onload = function () {
      if (sizeImgWant !== b.image) return;
      showSizePhoto(b, p.how);
    };
    pre.onerror = function () {
      if (sizeImgWant !== b.image) return;
      var prev = bySku[fig.getAttribute("data-sku")];
      if (prev && prev.series === state.series && !fig.classList.contains("is-none")) showSizePhoto(prev, fig.getAttribute("data-how"));
      else showNoPhoto();
      fig.setAttribute("data-error", b.image);
    };
    pre.src = b.image;
  }

  /* Everyday size line (design C) */
  var EVERYDAY = [
    { id: "cards",    name: "deck of cards",     label: "Deck of cards",     mm: [63, 88, 20],    front: [88, 20] },
    { id: "phone",    name: "phone",             label: "Phone",             mm: [75, 150, 8],    front: [150, 8], flat: true },
    { id: "book",     name: "paperback book",    label: "Paperback book",    mm: [110, 178, 25],  front: [178, 25] },
    { id: "lunch",    name: "lunch box",         label: "Lunch box",         mm: [170, 230, 70],  front: [230, 70] },
    { id: "shoebox",  name: "shoebox",           label: "Shoebox",           mm: [190, 330, 120], front: [330, 120] },
    { id: "a4",       name: "A4 sheet of paper", label: "A4 sheet of paper", mm: [210, 297, 1],   front: [210, 297], flat: true },
    { id: "laptop",   name: "laptop",            label: "Laptop",            mm: [240, 340, 20],  front: [340, 240], flat: true },
    { id: "microwave",name: "microwave oven",    label: "Microwave oven",    mm: [340, 480, 280], front: [480, 280] },
    { id: "carryon",  name: "carry-on suitcase", label: "Carry-on suitcase", mm: [360, 550, 230], front: [360, 550] },
    { id: "checked",  name: "checked suitcase",  label: "Checked suitcase",  mm: [480, 750, 300], front: [480, 750] }
  ];
  function sorted3(d) { return d.slice().sort(function (a, b) { return a - b; }); }
  function flatOk(dims, o) {
    var fp = sorted3([dims[0], dims[1]]), of = sorted3([o.mm[0], o.mm[1]]);
    return dims[2] < 90 && fp.every(function (v, i) { var r = v / of[i]; return r > 0.7 && r < 1.4; });
  }
  function article(name) { return /^[aeiou]/i.test(name) ? "an " : "a "; }
  function sizeWords(r) {
    if (r >= 0.67 && r <= 1.5) return "About the size of ";
    if (r >= 0.4 && r < 0.67) return "A bit smaller than ";
    if (r > 1.5 && r <= 2.5) return "A bit bigger than ";
    return r < 0.4 ? "Smaller than " : "Bigger than ";
  }
  function everyday(dims) {
    var vol = dims[0] * dims[1] * dims[2], longest = Math.max.apply(null, dims), best = null;
    EVERYDAY.forEach(function (o) {
      if (o.flat && !flatOk(dims, o)) return;
      var r = vol / (o.mm[0] * o.mm[1] * o.mm[2]), lr = longest / Math.max.apply(null, o.mm);
      var score = Math.abs(Math.log(r)) + 0.5 * Math.abs(Math.log(lr));
      if (!best || score < best.score) best = { obj: o, score: score, volRatio: r, longRatio: lr };
    });
    best.text = sizeWords(best.volRatio) + article(best.obj.name) + best.obj.name;
    return best;
  }
  // What it suits (design C)
  var SUITS_TEXT = { parts: "Suits a few small parts", din: "Suits a DIN rail of devices", panel: "Suits a large control panel" };
  function suitsKey(dims) {
    var longest = Math.max.apply(null, dims), h = dims[2];
    if (longest >= 400) return "panel";
    if (longest >= 150 && h >= 75) return "din";
    return "parts";
  }
  function suits(dims) { return SUITS_TEXT[suitsKey(dims)]; }

  /* Compare size drawing (design C) */
  var HINT_ASPECT = [2, 4];
  function objectSvg(o, x, y0, w, h) {
    var t = y0 - h, cx = x + w / 2, r = function (a, b, c, d, rx, cls) {
      return '<rect x="' + a.toFixed(1) + '" y="' + b.toFixed(1) + '" width="' + c.toFixed(1) + '" height="' + d.toFixed(1) + '" rx="' + (rx || 0).toFixed(1) + '"' + (cls ? ' class="' + cls + '"' : "") + '/>';
    }, ln = function (a, b, c, d) {
      return '<path d="M' + a.toFixed(1) + " " + b.toFixed(1) + "L" + c.toFixed(1) + " " + d.toFixed(1) + '"/>';
    };
    switch (o.id) {
      case "cards":
        return r(x, t + h * 0.18, w * 0.97, h * 0.82, h * 0.14, "f") + r(x + w * 0.03, t, w * 0.97, h * 0.36, h * 0.12, "f") +
          ln(x + h * 0.15, t + h * 0.6, x + w * 0.97 - h * 0.15, t + h * 0.6);
      case "phone":
        return r(x, t, w, h, h * 0.5, "f") + ln(x + h * 0.7, t + h * 0.38, x + w - h * 0.7, t + h * 0.38) +
          ln(x + w * 0.62, y0 - h * 0.12, x + w * 0.72, y0 - h * 0.12);
      case "book":
        var sp = Math.min(h * 0.5, w * 0.06);
        return '<path class="f" d="M' + (x + sp) + " " + t + "H" + (x + w) + "V" + y0 + "H" + (x + sp) + "Q" + x + " " + y0 + " " + x + " " + (y0 - sp) +
          "V" + (t + sp) + "Q" + x + " " + t + " " + (x + sp) + " " + t + 'Z"/>' +
          ln(x + sp, t, x + sp, y0) +
          ln(x + sp, t + h * 0.38, x + w * 0.985, t + h * 0.38) + ln(x + sp, t + h * 0.64, x + w * 0.985, t + h * 0.64);
      case "lunch":
        return r(x, t + h * 0.22, w, h * 0.78, h * 0.14, "f") + r(x - 0, t, w, h * 0.3, h * 0.12, "f") +
          r(x + w * 0.16, t + h * 0.12, w * 0.07, h * 0.3, w * 0.02) + r(x + w * 0.77, t + h * 0.12, w * 0.07, h * 0.3, w * 0.02);
      case "shoebox":
        return r(x + w * 0.015, t + h * 0.2, w * 0.97, h * 0.8, 0, "f") + r(x, t, w, h * 0.26, h * 0.03, "f");
      case "a4":
        var f = w * 0.16;
        return '<path class="f" d="M' + x + " " + t + "H" + (x + w - f) + "L" + (x + w) + " " + (t + f) + "V" + y0 + "H" + x + 'Z"/>' +
          '<path d="M' + (x + w - f) + " " + t + "V" + (t + f) + "H" + (x + w) + '"/>' +
          [0.22, 0.3, 0.38, 0.46].map(function (k, i) { return ln(x + w * 0.14, t + h * k, x + w * (i === 3 ? 0.56 : 0.8), t + h * k); }).join("");
      case "laptop":
        var bh = h * 0.075;
        return r(x + w * 0.04, t, w * 0.92, h - bh, w * 0.025, "f") + r(x + w * 0.09, t + h * 0.06, w * 0.82, h * 0.78, w * 0.01) +
          r(x, y0 - bh, w, bh, bh * 0.4, "f");
      case "microwave":
        return r(x, t, w, h, h * 0.06, "f") + r(x + w * 0.06, t + h * 0.14, w * 0.6, h * 0.72, h * 0.04) +
          ln(x + w * 0.74, t + h * 0.08, x + w * 0.74, y0 - h * 0.08) +
          '<circle cx="' + (x + w * 0.87) + '" cy="' + (t + h * 0.3) + '" r="' + (h * 0.06) + '"/>' +
          '<circle cx="' + (x + w * 0.87) + '" cy="' + (t + h * 0.55) + '" r="' + (h * 0.06) + '"/>';
      default:
        var wr = w * 0.055, bodyTop = t + h * 0.13, bodyBot = y0 - wr * 1.5, a = w * 0.2, rr = w * 0.04;
        return '<circle class="f" cx="' + (x + w * 0.2).toFixed(1) + '" cy="' + (y0 - wr).toFixed(1) + '" r="' + wr.toFixed(1) + '"/>' +
          '<circle class="f" cx="' + (x + w * 0.8).toFixed(1) + '" cy="' + (y0 - wr).toFixed(1) + '" r="' + wr.toFixed(1) + '"/>' +
          r(x, bodyTop, w, bodyBot - bodyTop, w * 0.09, "f") +
          '<path d="M' + (cx - a).toFixed(1) + " " + bodyTop.toFixed(1) + "V" + (t + rr).toFixed(1) + "Q" + (cx - a).toFixed(1) + " " + t.toFixed(1) + " " + (cx - a + rr).toFixed(1) + " " + t.toFixed(1) +
          "H" + (cx + a - rr).toFixed(1) + "Q" + (cx + a).toFixed(1) + " " + t.toFixed(1) + " " + (cx + a).toFixed(1) + " " + (t + rr).toFixed(1) + "V" + bodyTop.toFixed(1) + '"/>' +
          ln(x + w * 0.33, bodyTop + h * 0.07, x + w * 0.33, bodyBot - h * 0.07) +
          ln(x + w * 0.67, bodyTop + h * 0.07, x + w * 0.67, bodyBot - h * 0.07);
    }
  }
  function placeHintLabels(panel) {
    var fig = panel.querySelector(".bx-hint-fig"); if (!fig || panel.hidden) return;
    var W = fig.clientWidth, gap = 12;
    if (!W) return;   // screen not shown yet; placed again when question 3 opens
    var it = [].slice.call(fig.querySelectorAll(".bx-hint-label")).map(function (l) {
      var w = l.offsetWidth; return { l: l, w: w, left: parseFloat(l.getAttribute("data-c")) / 100 * W - w / 2 };
    });
    var a = it[0], b = it[1];
    var over = a.left + a.w + gap - b.left;
    if (over > 0) { a.left -= over / 2; b.left += over / 2; }
    if (a.left < 0) { b.left = Math.max(b.left, a.w + gap); a.left = 0; }
    if (b.left + b.w > W) { a.left = Math.min(a.left, W - b.w - gap - a.w); b.left = W - b.w; }
    a.left = Math.max(0, a.left);
    it.forEach(function (x) { x.l.style.left = x.left.toFixed(1) + "px"; x.l.style.transform = "none"; });
  }
  function renderHint() {
    var panel = $("bx-hint"), btn = $("bx-hint-btn");
    btn.setAttribute("aria-expanded", String(state.hintOpen));
    panel.hidden = !state.hintOpen;
    if (!state.hintOpen) return;
    var dims = currentSize().dims, e = everyday(dims), o = e.obj;
    var bw = Math.max(dims[0], dims[1]), bh = dims[2], ow = o.front[0], oh = o.front[1];
    var gap = Math.max(bw, ow) * 0.32, cw = bw + gap + ow, ch = Math.max(bh, oh);
    var vw = cw * 1.12, vh = ch * 1.15;
    if (vw / vh < HINT_ASPECT[0]) vw = vh * HINT_ASPECT[0];
    if (vw / vh > HINT_ASPECT[1]) vh = vw / HINT_ASPECT[1];
    var x0 = (vw - cw) / 2, base = vh - vh * 0.015, ox = x0 + bw + gap;
    var lid = Math.min(bh * 0.18, bw * 0.08);
    var svg = '<svg class="bx-hint-svg" viewBox="0 0 ' + vw.toFixed(1) + " " + vh.toFixed(1) + '" aria-hidden="true">' +
      '<path class="bx-hint-base" d="M0 ' + base.toFixed(1) + "H" + vw.toFixed(1) + '"/>' +
      '<g class="bx-hint-box"><rect data-part="box" x="' + x0.toFixed(1) + '" y="' + (base - bh).toFixed(1) + '" width="' + bw + '" height="' + bh + '" rx="' + Math.min(bw, bh) * 0.04 + '"/>' +
      '<path d="M' + x0.toFixed(1) + " " + (base - bh + lid).toFixed(1) + "H" + (x0 + bw).toFixed(1) + '"/></g>' +
      '<g class="bx-hint-obj">' + objectSvg(o, ox, base, ow, oh) +
      '<rect data-part="obj" x="' + ox.toFixed(1) + '" y="' + (base - oh).toFixed(1) + '" width="' + ow + '" height="' + oh + '" fill="none" stroke="none"/></g></svg>';
    var pct = function (v) { return (v / vw * 100).toFixed(2); };
    panel.innerHTML = '<div class="bx-hint-fig">' + svg +
      '<span class="bx-hint-label bx-hint-label-box" data-c="' + pct(x0 + bw / 2) + '" style="left:' + pct(x0 + bw / 2) + '%">This box</span>' +
      '<span class="bx-hint-label" data-c="' + pct(ox + ow / 2) + '" style="left:' + pct(ox + ow / 2) + '%">' + esc(o.label) + '</span></div>' +
      '<p class="bx-hint-note">Front view, drawn to scale</p>';
    placeHintLabels(panel);
    panel.setAttribute("aria-label", "This box, " + bw + " by " + bh + " millimetres from the front, next to a " + o.name + ", drawn to scale");
  }

  function renderSize() {
    var si = info(), n = si.sizes.length, sz = currentSize();
    var range = $("bx-size-range");
    range.max = n - 1; range.value = state.sizeIndex;
    range.style.setProperty("--fill", (n > 1 ? state.sizeIndex / (n - 1) * 100 : 0) + "%");
    range.setAttribute("aria-valuetext", dimsText(sz.dims) + " millimetres");
    $("bx-size-prev").disabled = state.sizeIndex <= 0;
    $("bx-size-next").disabled = state.sizeIndex >= n - 1;
    $("bx-size-series").textContent = si.label + " · Size " + (state.sizeIndex + 1) + " of " + n;
    $("bx-dims").innerHTML = dimsText(sz.dims) + "<small>mm</small>";
    $("bx-dims").classList.toggle("bx-dims-long", dimsText(sz.dims).length > 15);
    $("bx-like-text").textContent = everyday(sz.dims).text;
    $("bx-suits").textContent = suits(sz.dims);
    var band = bandOf(state.sizeIndex, n);
    $("bx-bands").innerHTML = BANDS.map(function (b) {
      return '<button type="button" role="radio" aria-checked="' + (band === b) + '" data-band="' + b + '">' + BAND_LABEL[b] + '</button>';
    }).join("");
    renderSizePhoto();
    renderHint();
  }

  /* ---------- render: Q4 lid colour + material (design C controls) ---------- */
  function renderOptions() {
    var list = currentSize().boxes;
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
    var b = chosenBox();
    $("sv-q4-photo").innerHTML = surveyPhoto("sv-q4-img", true);
    $("sv-q4-cap").innerHTML = '<span class="sv-q4-dims">' + dimsText(b.dims) + ' <small>mm</small></span><span class="sv-q4-sku">' + esc(b.sku) + '</span>';
  }

  /* ---------- render: Your box ---------- */
  // Header "Ask us": the same mailto as design C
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
  // "Ask for a quote": same recipient, quote subject and an order-ready body
  function quoteMailto(b) {
    var body = "Hello Wellforces,\n\nI'd like a quote for this Boxco enclosure:\n\n" +
      "SKU: " + b.sku + "\n" +
      "Product: " + b.display_name + "\n" +
      "Size: " + dimsText(b.dims) + " mm\n" +
      "Series: " + b.series_label + "\n" +
      "Lid: " + LID_LABEL[b.cover] + ", " + lidType(b) + "\n" +
      (hasPlate(b) ? "Mounting plate included\n" : "") +
      "Material: " + MATERIAL_LABEL[b.material] + "\n\n" +
      "Quantity:\n\n" +
      "Name and company:\n\n";
    return "mailto:" + CONTACT + "?subject=" + encodeURIComponent("Boxco quote request: " + b.sku) + "&body=" + encodeURIComponent(body);
  }
  function renderResult() {
    var b = chosenBox();
    $("bx-hero-card").innerHTML =
      surveyPhoto("sv-end-img", true) +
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
      (b.datasheet ? '<div class="bx-actions"><a class="bx-btn bx-btn-soft" id="bx-datasheet" href="' + esc(b.datasheet) + '" target="_blank" rel="noopener">' + icon("i-download") + 'Datasheet</a></div>' : "") +
      '</div>';
    $("bx-header-ask").href = mailto(b);

    // three equal actions: quote, order, contact sales
    var order = ORDER_URL
      ? '<a class="sv-act" id="sv-order" href="' + esc(ORDER_URL) + '" target="_blank" rel="noopener">' + icon("i-cart") + '<span>Order</span></a>'
      : '<button type="button" class="sv-act sv-act-placeholder" id="sv-order" aria-disabled="true" aria-describedby="sv-order-msg">' +
        icon("i-cart") + '<span>Order</span><span class="sv-tag">Placeholder</span></button>';
    $("sv-actions").innerHTML =
      '<a class="sv-act" id="sv-quote" href="' + esc(quoteMailto(b)) + '">' + icon("i-mail") + '<span>Ask for a quote</span></a>' +
      order +
      '<div class="sv-act-cell"><a class="sv-act" id="sv-sales" href="' + CONTACT_SALES_URL + '" target="_blank" rel="noopener">' + icon("i-chat") + '<span>Contact sales</span></a>' +
      '<p class="sv-call">Or call <a id="sv-call" href="' + PHONE_TEL + '">' + PHONE_TEXT + '</a></p></div>';

    var rows = [
      ["Use", state.scene ? SCENE_SUGGESTIONS[state.scene].label : "Not chosen", 0],
      ["Series", b.series_label, 1],
      ["Size", dimsText(b.dims) + " mm", 2],
      ["Lid colour", LID_LABEL[b.cover], 3],
      ["Material", MATERIAL_LABEL[b.material], 3]
    ];
    $("sv-recap").innerHTML = rows.map(function (r) {
      return '<li><button type="button" class="sv-recap-item" data-goto="' + r[2] + '" aria-label="' + esc(r[0] + ": " + r[1] + ". Change") + '">' +
        '<span class="sv-recap-k">' + r[0] + '</span><span class="sv-recap-v">' + esc(r[1]) + '</span>' +
        '<span class="sv-recap-edit" aria-hidden="true">Change</span></button></li>';
    }).join("");
  }

  /* ---------- actions (design C rules) ---------- */
  // Option groups whose buttons are rebuilt via innerHTML on every renderAll(). If the focused
  // element is one of their buttons, focus moves to its replacement (same data-* value) afterwards,
  // so keyboard users stay inside the group and ArrowLeft/Right keep moving between options.
  var REBUILT_GROUPS = { "bx-scenes": "scene", "bx-closure": "closure", "bx-series-list": "series", "bx-bands": "band", "bx-lid": "lid", "bx-material": "material" };
  function focusedOption() {
    var a = document.activeElement;
    if (!a || !a.parentElement || !a.dataset) return null;
    var gid = a.parentElement.id, key = REBUILT_GROUPS[gid];
    if (!key || a.dataset[key] === undefined) return null;
    return { group: gid, key: key, value: a.dataset[key] };
  }
  function restoreFocus(f) {
    if (!f) return;
    var g = $(f.group); if (!g) return;
    var btn = [].filter.call(g.querySelectorAll("button"), function (b) { return b.dataset[f.key] === f.value; })[0];
    if (btn && !btn.disabled && !btn.hidden && document.activeElement !== btn) btn.focus({ preventScroll: true });
  }
  function renderAll() {
    var f = focusedOption();
    normalize();
    renderScenes(); renderClosure(); renderSeries(); renderSize(); renderOptions(); renderResult();
    renderNav();
    restoreFocus(f);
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
    flow.seriesChosen = true;   // the suggested series is shown as chosen; the user can keep it or pick another
    renderAll();
  }
  function restart() {
    state.scene = null; state.series = "boxco_s"; state.closure = "any"; state.lid = "grey"; state.material = "abs"; state.pickedSku = null;
    state.sizeIndex = bandIndex("medium", seriesInfo.boxco_s.sizes.length);
    flow.seriesChosen = false;
    renderAll();
    go(0);
  }

  /* ---------- navigation: one function, one step token ---------- */
  function valid(i) { return i === 1 ? flow.seriesChosen : true; }   // Q1 may be skipped; Q3 + Q4 have defaults
  function maxReachable() { for (var i = 0; i < RESULT; i++) if (!valid(i)) return i; return RESULT; }
  var NAV_LOCK_MS = 350, navLockUntil = 0;
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function cancelAuto() { if (flow.timer) { clearTimeout(flow.timer); flow.timer = null; } }
  function reduceMotion() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }

  // go(target): the only way the screen changes. Cancels any pending auto-advance, clamps the target to
  // what is reachable (never past an unanswered question), bumps the token, shows the screen.
  function go(target, opts) {
    opts = opts || {};
    cancelAuto();
    target = Math.max(0, Math.min(RESULT, maxReachable(), target | 0));
    var from = flow.step;
    if (target !== from || opts.force) {
      flow.step = target;
      flow.token++;
      if (!opts.initial) navLockUntil = now() + NAV_LOCK_MS;
      show(target > from ? 1 : target < from ? -1 : 0, opts.initial);
    }
    var hash = "#" + STEPS[flow.step].hash;
    if (location.hash !== hash) {
      if (opts.fromHistory || opts.initial) history.replaceState({ step: flow.step }, "", hash);
      else history.pushState({ step: flow.step }, "", hash);
    }
  }
  // userGo(target): navigation from the user (arrows, Skip, See my box, arrow keys, progress bar,
  // recap "Change"). Ignored for NAV_LOCK_MS after any screen change, so a double click or a fast
  // second press can never land two screens away.
  function userGo(target) {
    if (now() < navLockUntil) return;
    go(target);
  }
  // Auto-advance after a pick on question `from`; only if nothing else moved the survey in between
  function autoAdvance(from) {
    cancelAuto();
    var tok = flow.token;
    flow.timer = setTimeout(function () {
      flow.timer = null;
      if (flow.token !== tok || flow.step !== from) return;
      go(from + 1);
    }, AUTO_ADVANCE_MS);
  }

  function show(dir, initial) {
    var step = flow.step;
    STEPS.forEach(function (s, i) {
      var el = $(s.id);
      el.hidden = i !== step;
      el.classList.remove("sv-in-fwd", "sv-in-back");
    });
    var cur = $(STEPS[step].id);
    if (dir && !reduceMotion()) { void cur.offsetWidth; cur.classList.add(dir > 0 ? "sv-in-fwd" : "sv-in-back"); }
    ROOT.setAttribute("data-step", String(step));
    renderNav();
    if (step === 2 && state.hintOpen) placeHintLabels($("bx-hint"));
    window.scrollTo(0, 0);
    if (!initial) {
      var h = cur.querySelector("[data-heading]");
      if (h) h.focus({ preventScroll: true });
      $("sv-live").textContent = step === RESULT ? "Your box" : "Question " + (step + 1) + " of 4: " + STEPS[step].title;
    }
  }

  function renderNav() {
    var step = flow.step, reach = maxReachable();
    $("sv-progress-label").textContent = step === RESULT ? "Your box" : "Question " + (step + 1) + " of 4";
    $("sv-bar").innerHTML = [0, 1, 2, 3].map(function (i) {
      var done = step === RESULT || i < step, curr = i === step;
      var cls = "sv-bar-seg" + (done ? " is-done" : "") + (curr ? " is-current" : "");
      var label = "Question " + (i + 1) + ": " + STEPS[i].title;
      return done
        ? '<button type="button" class="' + cls + '" data-goto="' + i + '" aria-label="Back to ' + esc(label) + '"><span></span></button>'
        : '<span class="' + cls + '" aria-hidden="true"><span></span></span>';
    }).join("");
    $("sv-bar").setAttribute("aria-label", step === RESULT ? "All 4 questions answered" : "Question " + (step + 1) + " of 4");
    $("sv-prev").disabled = step === 0;
    $("sv-next").disabled = step >= RESULT || step + 1 > reach;
    $("sv-next").hidden = step === RESULT;   // end screen: no Next arrow, only Previous
    ROOT.setAttribute("data-next", $("sv-next").disabled ? "0" : "1");
  }

  /* ---------- events ---------- */
  var orderMsgTimer = null;
  function bind() {
    ROOT.addEventListener("click", function (e) {
      var t = e.target.closest("button, a"); if (!t || !ROOT.contains(t)) return;
      var d = t.dataset;
      if (t.id === "sv-order" && t.getAttribute("aria-disabled") === "true") {
        e.preventDefault();
        var m = $("sv-order-msg");
        m.textContent = "";
        clearTimeout(orderMsgTimer);
        orderMsgTimer = setTimeout(function () { m.textContent = "Online ordering is not connected in this preview yet. Please ask for a quote or contact sales."; }, 30);
        m.hidden = false;
        return;
      }
      if (d.goto !== undefined) return userGo(+d.goto);
      if (d.scene) {
        if (flow.step !== 0) return;
        chooseScene(d.scene);
        return autoAdvance(0);
      }
      if (d.series) {
        if (flow.step !== 1) return;
        setSeries(d.series, true);
        flow.seriesChosen = true;
        renderAll();
        return autoAdvance(1);
      }
      if (d.closure) { cancelAuto(); return setClosure(d.closure); }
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
      if (t.id === "sv-prev") return userGo(flow.step - 1);
      if (t.id === "sv-next" || t.id === "sv-skip" || t.id === "sv-see") return userGo(flow.step + 1);
      if (t.id === "bx-restart") return restart();
      if (t.id === "bx-hint-btn") { state.hintOpen = !state.hintOpen; return renderHint(); }
      if (t.id === "bx-size-prev" || t.id === "bx-size-next") {
        state.sizeIndex = Math.max(0, Math.min(info().sizes.length - 1, state.sizeIndex + (t.id === "bx-size-next" ? 1 : -1)));
        return renderAll();
      }
    });
    $("bx-size-range").addEventListener("input", function () { state.sizeIndex = +this.value; renderAll(); });
    window.addEventListener("resize", function () { if (state.hintOpen) placeHintLabels($("bx-hint")); });

    // radio groups: arrow keys move between options (design C)
    ROOT.addEventListener("keydown", function (e) {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].indexOf(e.key) === -1) return;
      var t = e.target; if (!t.matches || !t.matches("[role=radio]")) return;
      var group = [].slice.call(t.parentElement.querySelectorAll("[role=radio]:not([disabled]):not([hidden])"));
      var i = group.indexOf(t) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
      if (i < 0 || i >= group.length) return;
      e.preventDefault(); group[i].focus();
    });
    // ArrowLeft / ArrowRight = previous / next question, except where arrows already have a job
    document.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var t = e.target;
      if (t && t.closest && t.closest("input, textarea, select, [contenteditable], [role=radio], [role=radiogroup], [role=group], [role=slider]")) return;
      if (e.repeat) { e.preventDefault(); return; }   // a held-down arrow key never flips through questions
      if (e.key === "ArrowLeft") { if (flow.step > 0) { e.preventDefault(); userGo(flow.step - 1); } }
      else if (!$("sv-next").disabled) { e.preventDefault(); userGo(flow.step + 1); }
    });
    window.addEventListener("popstate", function () { go(stepFromHash(), { fromHistory: true }); });
  }
  function stepFromHash() {
    var h = location.hash.replace("#", "");
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].hash === h) return i;
    return 0;
  }

  fetch(DATA_URL).then(function (r) { if (!r.ok) throw new Error("data " + r.status); return r.json(); })
    .then(function (json) {
      prepare(json.boxes || []);
      state.sizeIndex = bandIndex("medium", seriesInfo.boxco_s.sizes.length);
      bind();
      renderAll();
      go(stepFromHash(), { initial: true, force: true });
      ROOT.setAttribute("data-ready", "1");
    })
    .catch(function (err) {
      console.error(err);
      $("sv-live").textContent = "Could not load the box list.";
      $("bx-hero-card").textContent = "Could not load the box list.";
    });
})();
