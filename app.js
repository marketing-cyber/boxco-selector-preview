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
  // Lid type is told by SERIES_LINE, so the facts do not repeat it.
  var SERIES_FACTS = {
    boxco_s: [["i-screws", "4 corner screws"], ["i-ruler", "range"]],
    boxco_m: [["i-ruler", "range"]],   // the keypad top is already in SERIES_LINE
    boxco_p: [["i-latch", "Hinge, stainless steel latches"], ["i-roof", "Rain roof"], ["i-ruler", "range"]],
    boxco_q: [["i-plate", "Mounting plate with grey lid"], ["i-material", "ABS only"], ["i-ruler", "range"]]
  };
  // One plain-English line per series, how the lid opens (Mackenzie, 2026-12-17).
  // No sealing, security or rating claims.
  var SERIES_LINE = {
    boxco_s: "Opens with a screwdriver. Good if you hardly ever open it.",
    boxco_m: "Screw lid, with a sunken top made for a keypad or buttons.",
    boxco_p: "Flips open by hand, no tools. Good if you open it often.",
    boxco_q: "Opens by hand like the P Series, with plastic hinges and latches."
  };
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
    hintOpen: false,   // "Compare size" drawing; stays open or closed while sliding sizes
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
        '<p class="bx-sc-line">' + esc(SERIES_LINE[s]) + '</p>' +
        '<ul class="bx-facts">' +
        SERIES_FACTS[s].map(function (f) {
          return '<li>' + icon(f[0]) + '<span>' + (f[1] === "range" ? si.minLong + '–' + si.maxLong + ' mm' : esc(f[1])) + '</span></li>';
        }).join("") +
        '</ul></button>';
    }).join("");
  }
  /* ---------- render: size ---------- */
  /* Size photo: the real PIM photo of the selected series + size. Only photos of the box itself
     (never range photos). Order:
     1) exact size + selected lid colour + selected material ("exact");
     2) exact size + selected lid colour, any material ("exact-lid", material does not show in a photo);
     3) exact size, other lid colour ("other-lid", pill "Clear lid shown" / "Grey lid shown");
     4) nearest size of the same series with the selected lid colour ("near", pill "Similar size shown");
     5) nearest size of the same series, any lid ("near-any", pill "Similar box shown");
     6) a range photo of this size (pill "Range photo"). */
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
    pick = sz.boxes.filter(function (b) { return b.image; }).sort(skuRank)[0];
    return { box: pick || info().rep, how: "range" };
  }
  // Pill text for a shown photo against the current selection ("" = exact, no pill)
  function photoPill(b) {
    if (b.series !== state.series) return "Similar box shown";   // never shown on purpose; safety net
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
  // neutral light tile, no text, while the photo of another series loads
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
    fig.setAttribute("data-want", b.image);
    var shown = bySku[fig.getAttribute("data-sku")];
    if (fig.getAttribute("data-sku") === b.sku && $("bx-size-img").getAttribute("src") === b.image) { sizeImgWant = b.image; return showSizePhoto(b, p.how); }
    // the previous photo stays on screen (with its pill re-checked) until the new one has loaded,
    // but only if it is of the same series; otherwise a neutral tile until the new photo is there
    if (shown && shown.series === state.series && !fig.classList.contains("is-none")) showSizePhoto(shown, fig.getAttribute("data-how"));
    else showLoadingPhoto();
    sizeImgWant = b.image;
    var pre = new Image();
    pre.decoding = "async";
    pre.onload = function () {
      if (sizeImgWant !== b.image) return;          // the slider has moved on
      showSizePhoto(b, p.how);
    };
    pre.onerror = function () {
      if (sizeImgWant !== b.image) return;
      // keep the previous photo if it is of the same series (its pill says how it differs)
      var prev = bySku[fig.getAttribute("data-sku")];
      if (prev && prev.series === state.series && !fig.classList.contains("is-none")) showSizePhoto(prev, fig.getAttribute("data-how"));
      else showNoPhoto();
      fig.setAttribute("data-error", b.image);   // last failed URL (read by tools/shots.cjs)
    };
    pre.src = b.image;
  }

  /* Everyday size line. Generic objects, approximate external mm [w, l, h].
     front = [width, height] of the drawn front view. Cards, phone and book lie flat as on a table
     (width = long side, height = thickness); suitcases stand upright. */
  var EVERYDAY = [
    { id: "cards",    name: "deck of cards",     label: "Deck of cards",     mm: [63, 88, 20],    front: [88, 20] },
    { id: "phone",    name: "phone",             label: "Phone",             mm: [75, 150, 8],    front: [150, 8], flat: true },
    { id: "book",     name: "paperback book",    label: "Paperback book",    mm: [110, 178, 25],  front: [178, 25] },
    { id: "lunch",    name: "lunch box",         label: "Lunch box",         mm: [170, 230, 70],  front: [230, 70] },
    { id: "shoebox",  name: "shoebox",           label: "Shoebox",           mm: [190, 330, 120], front: [330, 120] },
    { id: "a4",       name: "A4 sheet of paper", label: "A4 sheet of paper", mm: [210, 297, 1],   front: [210, 297], flat: true },
    { id: "laptop",   name: "laptop",            label: "Laptop",            mm: [240, 340, 20],  front: [340, 240], flat: true },
    { id: "microwave",name: "microwave oven",    label: "Microwave oven",    mm: [340, 480, 280], front: [480, 280] },
    // suitcases stand upright: front = width x height
    { id: "carryon",  name: "carry-on suitcase", label: "Carry-on suitcase", mm: [360, 550, 230], front: [360, 550] },
    { id: "checked",  name: "checked suitcase",  label: "Checked suitcase",  mm: [480, 750, 300], front: [480, 750] }
  ];
  function sorted3(d) { return d.slice().sort(function (a, b) { return a - b; }); }
  // A4, laptop and phone only for flat boxes: height under 90 mm and a footprint near the object's (each side within 0.7–1.4×)
  function flatOk(dims, o) {
    var fp = sorted3([dims[0], dims[1]]), of = sorted3([o.mm[0], o.mm[1]]);
    return dims[2] < 90 && fp.every(function (v, i) { var r = v / of[i]; return r > 0.7 && r < 1.4; });
  }
  function article(name) { return /^[aeiou]/i.test(name) ? "an " : "a "; }
  // Wording by volume ratio r = box / object
  function sizeWords(r) {
    if (r >= 0.67 && r <= 1.5) return "About the size of ";
    if (r >= 0.4 && r < 0.67) return "A bit smaller than ";
    if (r > 1.5 && r <= 2.5) return "A bit bigger than ";
    return r < 0.4 ? "Smaller than " : "Bigger than ";
  }
  // object with the smallest |ln(volume ratio)| + 0.5 × |ln(longest side ratio)|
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
  // What it suits: ONE absolute classifier from the external dims, shared by the size line and
  // Help me choose (keys = the "What goes inside?" answers). A suggestion, no technical claim.
  var SUITS_TEXT = { parts: "Suits a few small parts", din: "Suits a DIN rail of devices", panel: "Suits a large control panel" };
  function suitsKey(dims) {
    var longest = Math.max.apply(null, dims), h = dims[2];
    if (longest >= 400) return "panel";
    if (longest >= 150 && h >= 75) return "din";
    return "parts";
  }
  function suits(dims) { return SUITS_TEXT[suitsKey(dims)]; }

  /* Compare size drawing: front views on one baseline, both from real mm (same px per mm). */
  var HINT_ASPECT = [2, 4];
  function objectSvg(o, x, y0, w, h) {
    // x = left, y0 = baseline (SVG y grows down); w/h in mm of the front view
    var t = y0 - h, cx = x + w / 2, r = function (a, b, c, d, rx, cls) {
      return '<rect x="' + a.toFixed(1) + '" y="' + b.toFixed(1) + '" width="' + c.toFixed(1) + '" height="' + d.toFixed(1) + '" rx="' + (rx || 0).toFixed(1) + '"' + (cls ? ' class="' + cls + '"' : "") + '/>';
    }, ln = function (a, b, c, d) {
      return '<path d="M' + a.toFixed(1) + " " + b.toFixed(1) + "L" + c.toFixed(1) + " " + d.toFixed(1) + '"/>';
    };
    switch (o.id) {
      case "cards":   // lying flat: a thin stack of cards, top card slightly shifted
        return r(x, t + h * 0.18, w * 0.97, h * 0.82, h * 0.14, "f") + r(x + w * 0.03, t, w * 0.97, h * 0.36, h * 0.12, "f") +
          ln(x + h * 0.15, t + h * 0.6, x + w * 0.97 - h * 0.15, t + h * 0.6);
      case "phone":   // lying flat: a thin slab with rounded ends, screen glass line, side button
        return r(x, t, w, h, h * 0.5, "f") + ln(x + h * 0.7, t + h * 0.38, x + w - h * 0.7, t + h * 0.38) +
          ln(x + w * 0.62, y0 - h * 0.12, x + w * 0.72, y0 - h * 0.12);
      case "book":    // lying flat: rounded spine on the left, covers top and bottom, page lines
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
      default:   // suitcases, standing upright: pull handle on top, body with two ribs, two wheels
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
  // labels sit centred under their drawing; when a narrow drawing (e.g. an upright suitcase at the edge)
  // would push a label out of the panel, or the two labels would touch, slide them apart / inside
  function placeHintLabels(panel) {
    var fig = panel.querySelector(".bx-hint-fig"); if (!fig || panel.hidden) return;
    var W = fig.clientWidth, gap = 12;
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
    // natural width:height of the pair, kept between 2:1 and 4:1 (padding only; px per mm stays the same for both)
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
    $("bx-dims").classList.toggle("bx-dims-long", dimsText(sz.dims).length > 15);   // e.g. 1010 × 1210 × 350
    $("bx-like-text").textContent = everyday(sz.dims).text;
    $("bx-suits").textContent = suits(sz.dims);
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
    renderSizePhoto();
    renderHint();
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
  /* Guided pick, pure (also used by tools/shots.cjs to check every answer combination).
     Series: GUIDED.seriesFor + Polycarbonate fallback (unchanged). Size: the sizes whose suitsKey()
     equals the "What goes inside?" answer, so the Suits line always agrees with the answer; the one
     nearest the middle of that list, then the nearest in the list with the asked lid + material
     (then lid only, then material only). If the series has no size with that suits key, the
     nearest size by volume to the band's typical size. */
  function guidedPick(a) {
    var contents = a.contents || "din", band = GUIDED.contentsToBand[contents] || "medium";
    var series = GUIDED.seriesFor[a.open || "screw"][band];
    if (a.material === "pc" && GUIDED.polycarbonateFallback[series]) series = GUIDED.polycarbonateFallback[series];
    var sizes = seriesInfo[series].sizes;
    var idx = sizes.map(function (s, i) { return i; }).filter(function (i) { return suitsKey(sizes[i].dims) === contents; });
    var lid = a.see && a.see !== "any" ? a.see : null, mat = a.material && a.material !== "any" ? a.material : null;
    var sizeIndex;
    if (idx.length) {
      var mid = Math.floor((idx.length - 1) / 2);
      // list positions ordered by distance from the middle (smaller first on ties)
      var order = idx.map(function (v, p) { return p; }).sort(function (p, q) { return Math.abs(p - mid) - Math.abs(q - mid) || p - q; });
      var ok = function (l, m) { return order.filter(function (p) { return sizes[idx[p]].boxes.some(function (b) { return (!l || b.cover === l) && (!m || b.material === m); }); })[0]; };
      var p = ok(lid, mat);
      if (p === undefined) p = ok(lid, null);
      if (p === undefined) p = ok(null, mat);
      sizeIndex = idx[p === undefined ? mid : p];
    } else {
      sizeIndex = bandIndex(band, sizes.length);
    }
    return { series: series, sizeIndex: sizeIndex, lid: lid, material: mat };
  }
  function finishHelp() {
    var g = guidedPick(help.answers);
    state.series = g.series;
    if (state.closure !== "any" && seriesInfo[g.series].closure !== state.closure) state.closure = "any";
    state.sizeIndex = g.sizeIndex;
    if (g.lid) state.lid = g.lid;
    if (g.material) state.material = g.material;
    state.pickedSku = null;
    closeHelp();
    renderAll();
    setTimeout(function () { scrollToId("bx-result"); }, 60);
  }

  /* ---------- actions ---------- */
  function renderAll() {
    normalize();
    renderScenes(); renderClosure(); renderSeries(); renderSize(); renderResult(); renderTray();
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
      if (t.id === "bx-hint-btn") { state.hintOpen = !state.hintOpen; return renderHint(); }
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
    window.addEventListener("resize", function () { if (state.hintOpen) placeHintLabels($("bx-hint")); });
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
      // read-only hook for tools/shots.cjs (size mapping for REPORT.md); not used by the page
      ROOT._bxSizeTable = function () {
        return SERIES_ORDER.map(function (s) {
          return seriesInfo[s].sizes.map(function (sz) {
            var e = everyday(sz.dims);
            return { series: seriesInfo[s].label, dims: sz.dims, line: e.text, object: e.obj.name, score: +e.score.toFixed(2),
              volRatio: +e.volRatio.toFixed(2), longRatio: +e.longRatio.toFixed(2), suits: suits(sz.dims),
              ownPhotos: sz.boxes.filter(ownPhoto).length };
          });
        }).reduce(function (a, b) { return a.concat(b); }, []);
      };
      // read-only hooks for tools/shots.cjs: the guided pick for one answer set, and one object drawing
      ROOT._bxGuided = function (a) {
        var g = guidedPick(a), sz = seriesInfo[g.series].sizes[g.sizeIndex];
        return { series: seriesInfo[g.series].label, dims: sz.dims, suitsKey: suitsKey(sz.dims), suits: suits(sz.dims) };
      };
      // every selectable series / size / lid / material: which photo and which pill (state restored after)
      ROOT._bxPhotoAudit = function () {
        var keep = { series: state.series, sizeIndex: state.sizeIndex, lid: state.lid, material: state.material, pickedSku: state.pickedSku }, out = [];
        SERIES_ORDER.forEach(function (s) {
          seriesInfo[s].sizes.forEach(function (sz, i) {
            var combos = {};
            sz.boxes.forEach(function (b) { combos[b.cover + "|" + b.material] = 1; });
            Object.keys(combos).forEach(function (c) {
              state.series = s; state.sizeIndex = i; state.lid = c.split("|")[0]; state.material = c.split("|")[1]; state.pickedSku = null;
              var p = sizePhoto(sz);
              out.push({ series: seriesInfo[s].label, dims: sz.dims, lid: state.lid, material: state.material, sku: p.box.sku, how: p.how, pill: photoPill(p.box),
                boxDims: p.box.dims, boxLid: p.box.cover, boxMaterial: p.box.material });
            });
          });
        });
        for (var k in keep) state[k] = keep[k];
        return out;
      };
      ROOT._bxSizePhotoNow = function () {   // read by tools/shots.cjs: the photo the current selection wants + its pill
        var p = sizePhoto(currentSize()); return { sku: p.box.sku, series: p.box.series, how: p.how, pill: photoPill(p.box) };
      };
      ROOT._bxObjects = function () {
        return EVERYDAY.map(function (o) { return { id: o.id, label: o.label, front: o.front, svg: objectSvg(o, 0, o.front[1], o.front[0], o.front[1]) }; });
      };
    })
    .catch(function (err) {
      console.error(err);
      $("bx-hero-card").textContent = "Could not load the box list.";
    });
})();
