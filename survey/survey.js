/* Boxco enclosure selector, survey version of design C (one question per screen), v2.
   Plain vanilla JS. Data: ../data/boxco_snapshot.json (group == "main"); pictures: ../data/v2_media.json.
   Everything that decides the recommended box (data prepare, normalize, chosenBox, setSeries,
   setClosure, chooseScene, the lid / material fallbacks) is copied unchanged from design C's app.js,
   so the same choices give the same SKU. v2 only changes what is shown and how. */
(function () {
  "use strict";

  // Online order link. Empty = not connected: no Order link at all on the end screen.
  // Fill in a real URL later and a quiet "Order online" link appears (opens in a new tab).
  var ORDER_URL = "";

  var CONTACT_SALES_URL = "https://wellforces.co.nz/pages/contact";
  var PHONE_TEL = "tel:0800888786";
  var PHONE_TEXT = "0800 88 87 86";

  var ROOT = document.getElementById("boxco-selector");
  var BASE = "../";                       // the survey lives in /survey/, data and assets one level up
  var DATA_URL = BASE + "data/boxco_snapshot.json";
  var MEDIA_URL = BASE + "data/v2_media.json";
  var CONTACT = "contact@wellforces.co.nz";
  var AUTO_ADVANCE_MS = 250;
  var Q2_MIN_SHARE = 0.18;                // Q2: smallest box at least 18% of the card width, else sqrt

  var SERIES_ORDER = ["boxco_s", "boxco_m", "boxco_p", "boxco_q"];
  var BANDS = ["small", "medium", "large"];
  var BAND_LABEL = { small: "Small", medium: "Medium", large: "Large" };
  var LID_LABEL = { grey: "Grey lid", transparent: "Clear lid" };
  var MATERIAL_LABEL = { abs: "ABS", pc: "Polycarbonate" };
  var CLOSURE_LABEL = { screw: "Screw lid", hinge: "Hinged lid" };

  // Series cards: one pictogram + one short line each (Mackenzie approved, survey v2)
  var SERIES_CARD = {
    boxco_s: { icon: "l-screw", line: "Screw lid" },
    boxco_m: { icon: "l-keypad", line: "Keypad lid" },
    boxco_p: { icon: "l-metal", line: "Opens by hand + metal latches" },
    boxco_q: { icon: "l-plastic", line: "Opens by hand + plastic latches" }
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
    pickedSku: null    // kept for parity with design C's chosenBox(); the survey never sets it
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
    step: 0,             // 0..3 = questions, 4 = Your box
    token: 0,            // bumps on every screen change; a pending auto-advance only runs if it still matches
    timer: null,         // the one pending auto-advance (null when idle)
    seriesChosen: false, // question 2 has an answer (a series card was picked, or a scene suggested one)
    seriesPicked: false  // a series was picked on question 2 itself (card or Not sure yet)
  };

  var boxes = [], bySku = {}, seriesInfo = {}, MEDIA = {};

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function qsa(sel, el) { return [].slice.call((el || document).querySelectorAll(sel)); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function icon(id, cls) { return '<svg class="bx-i' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function dimsKey(d) { return d.join("x"); }
  function dimsText(d) { return d[0] + " × " + d[1] + " × " + d[2]; }
  function skuRank(a, b) { return a.sku.length - b.sku.length || (a.sku < b.sku ? -1 : 1); }
  function longSide(d) { return Math.max(d[0], d[1]); }   // longer footprint side: the width a picture is drawn at
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  /* ---------- data (design C; the photo-only parts are gone, v2 pictures come from v2_media.json) ---------- */
  function prepare(all) {
    boxes = all.filter(function (b) { return b.group === "main" && SERIES_ORDER.indexOf(b.series) !== -1; });
    boxes.forEach(function (b) { bySku[b.sku] = b; });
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
      seriesInfo[s] = {
        id: s,
        label: list[0].series_label,
        boxes: list,
        sizes: sizes,
        closure: Object.keys(closures)[0],
        minLong: Math.min.apply(null, longest),
        maxLong: Math.max.apply(null, longest)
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

  /* ---------- v2 pictures ---------- */
  // One picture per series size: the photo with the wanted lid, else the photo with the other lid
  // (with a small pill), else the front-view drawing (labelled "Drawing").
  function mediaEntry(series, dims) { return MEDIA[series + "|" + dimsKey(dims)] || {}; }
  function pack(e, kind, note, lid) {
    return { src: BASE + e.file, w: e.w, h: e.h, ar: e.h / e.w, kind: kind, note: note, lid: lid, sku: e.sku };
  }
  function mediaFor(series, dims, lid) {
    var m = mediaEntry(series, dims), other = lid === "transparent" ? "grey" : "transparent";
    if (m[lid]) return pack(m[lid], "photo", "", lid);
    if (m[other]) return pack(m[other], "photo", other === "transparent" ? "Shown with clear lid" : "Shown with grey lid", other);
    if (m.drawing) return pack(m.drawing, "drawing", "Drawing", null);
    return null;
  }
  function hasPhoto(series, dims) { var m = mediaEntry(series, dims); return !!(m.grey || m.transparent); }
  // tallest picture of a size (any lid), so a fixed scale leaves room for whichever picture is shown
  function maxAr(series, dims) {
    var m = mediaEntry(series, dims), a = 0;
    ["grey", "transparent", "drawing"].forEach(function (k) { if (m[k]) a = Math.max(a, m[k].h / m[k].w); });
    return a || 1;
  }
  function altFor(series, dims, md) {
    return "Boxco " + seriesInfo[series].label + " enclosure, " + dimsText(dims) + " mm" + (md.kind === "drawing" ? ", drawing" : md.note ? ", " + md.note.toLowerCase() : "");
  }
  // a product picture; its size in px is set by the layout functions (data-mm = longer footprint side)
  function prodHtml(series, dims, md, extra) {
    if (!md) return "";
    return '<span class="sv-prod' + (md.kind === "drawing" ? " is-drawing" : "") + '" data-mm="' + longSide(dims) + '" data-ar="' + md.ar.toFixed(4) + '"' + (extra || "") + '>' +
      '<img src="' + esc(md.src) + '" alt="' + esc(altFor(series, dims, md)) + '" width="' + md.w + '" height="' + md.h + '" decoding="async" draggable="false"></span>';
  }
  function tagHtml(md) {
    if (!md || !md.note) return "";
    return '<span class="sv-tag' + (md.kind === "drawing" ? " sv-tag-drawing" : "") + '">' + esc(md.note) + '</span>';
  }

  /* ---------- render: Q1 scenes ---------- */
  function renderScenes() {
    $("bx-scenes").innerHTML = Object.keys(SCENE_SUGGESTIONS).map(function (k) {
      var s = SCENE_SUGGESTIONS[k];
      return '<button type="button" class="sv-scene" role="radio" aria-checked="' + (state.scene === k) + '" data-scene="' + k + '">' +
        '<span class="sv-scene-img"><img src="' + BASE + s.img + '" alt="" decoding="async"></span>' +
        '<span class="sv-tick">' + icon("i-check") + '</span>' +
        '<span class="sv-scene-label">' + esc(s.label) + '</span></button>';
    }).join("");
  }

  /* ---------- render: Q2 series ---------- */
  function seriesAllowed(s) { return state.closure === "any" || seriesInfo[s].closure === state.closure; }
  function renderClosure() {
    var opts = [["screw", "Screw lid"], ["hinge", "Hinged lid"], ["any", "Any"]];
    $("bx-closure").innerHTML = opts.map(function (o) {
      return '<button type="button" role="radio" aria-checked="' + (state.closure === o[0]) + '" data-closure="' + o[0] + '">' + o[1] + '</button>';
    }).join("");
  }
  // the size shown on a series card: the scene's band if a scene was picked, else the median-volume size with a photo
  function cardSize(s) {
    var si = seriesInfo[s];
    if (state.scene) return si.sizes[bandIndex(SCENE_SUGGESTIONS[state.scene].band, si.sizes.length)];
    var withPhoto = si.sizes.filter(function (z) { return hasPhoto(s, z.dims); });
    return withPhoto[Math.floor(withPhoto.length / 2)] || si.sizes[Math.floor(si.sizes.length / 2)];
  }
  var seriesKey = "";
  function renderSeries() {
    var suggested = state.scene ? SCENE_SUGGESTIONS[state.scene].series : null;
    var key = [state.scene, state.closure].join("|");
    if (key !== seriesKey) {
      seriesKey = key;
      $("bx-series-list").innerHTML = SERIES_ORDER.map(function (s) {
        var si = seriesInfo[s], sz = cardSize(s), md = mediaFor(s, sz.dims, "grey"), c = SERIES_CARD[s];
        var off = !seriesAllowed(s);
        return '<button type="button" class="sv-sc bx-sc" role="radio" aria-checked="false" data-series="' + s + '"' +
          (off ? ' disabled aria-disabled="true"' : "") + ' aria-label="' + esc(si.label + ", " + c.line) + '">' +
          (suggested === s ? '<span class="sv-badge">Suggested</span>' : "") +
          '<span class="sv-tick">' + icon("i-check") + '</span>' +
          '<span class="sv-stage sv-stage-card">' + (md && md.kind === "drawing" ? tagHtml(md) : "") +
          '<span class="sv-row"><span class="sv-item">' + prodHtml(s, sz.dims, md, ' data-size="' + sz.key + '"') + '</span></span></span>' +
          '<span class="sv-sc-text"><span class="sv-sc-name">' + icon(c.icon, "sv-lidicon") + '<span>' + esc(si.label) + '</span></span>' +
          '<span class="sv-sc-line">' + esc(c.line) + '</span></span></button>';
      }).join("");
    }
    qsa("#bx-series-list .sv-sc").forEach(function (b) {
      // before a series is picked nothing shows as chosen (the default S is not an answer yet)
      b.setAttribute("aria-checked", String(flow.seriesChosen && state.series === b.dataset.series));
    });
  }

  /* ---------- render: Q3 size ---------- */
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

  /* Everyday object drawing (design C, front view) */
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

  var bandsKey = "";
  function renderBands() {
    var si = info(), n = si.sizes.length, band = bandOf(state.sizeIndex, n);
    var key = state.series + "|" + state.lid;
    if (key !== bandsKey) {
      bandsKey = key;
      $("bx-bands").innerHTML = BANDS.map(function (b) {
        var sz = si.sizes[bandIndex(b, n)], md = mediaFor(state.series, sz.dims, state.lid);
        return '<button type="button" class="sv-band" role="radio" aria-checked="false" data-band="' + b + '">' +
          '<span class="sv-stage sv-thumb"><span class="sv-row"><span class="sv-item">' + prodHtml(state.series, sz.dims, md, ' data-size="' + sz.key + '"') + '</span></span></span>' +
          '<span class="sv-band-l">' + BAND_LABEL[b] + (md && md.kind === "drawing" ? ' <span class="sv-band-d">· Drawing</span>' : "") + '</span></button>';
      }).join("");
    }
    qsa("#bx-bands .sv-band").forEach(function (b) { b.setAttribute("aria-checked", String(b.dataset.band === band)); });
  }

  function renderSize() {
    var si = info(), n = si.sizes.length, sz = currentSize(), b = chosenBox();
    var range = $("bx-size-range");
    range.max = n - 1; range.value = state.sizeIndex;
    range.style.setProperty("--fill", (n > 1 ? state.sizeIndex / (n - 1) * 100 : 0) + "%");
    range.setAttribute("aria-valuetext", dimsText(sz.dims) + " millimetres");
    $("bx-size-prev").disabled = state.sizeIndex <= 0;
    $("bx-size-next").disabled = state.sizeIndex >= n - 1;
    $("bx-size-series").textContent = si.label + " · Size " + (state.sizeIndex + 1) + " of " + n;
    var d = sz.dims;
    $("bx-dims").innerHTML =
      '<li>' + icon("i-width") + '<span class="sv-dim-k">Width</span><span class="sv-dim-v">' + d[0] + ' mm</span></li>' +
      '<li>' + icon("i-length") + '<span class="sv-dim-k">Length</span><span class="sv-dim-v">' + d[1] + ' mm</span></li>' +
      '<li>' + icon("i-height") + '<span class="sv-dim-k">Height</span><span class="sv-dim-v">' + d[2] + ' mm</span></li>';
    var e = everyday(d), o = e.obj;
    $("bx-like-text").textContent = e.text;
    $("bx-suits").textContent = suits(d);
    renderBands();

    // stage: the box at true scale next to the everyday object, on one baseline
    var md = mediaFor(state.series, d, state.lid), ow = o.front[0], oh = o.front[1];
    var stage = $("sv-q3-stage");
    stage.setAttribute("data-chosen", b.sku);
    stage.setAttribute("data-media", md ? md.src : "");
    stage.setAttribute("data-kind", md ? md.kind : "");
    stage.setAttribute("data-pill", md ? md.note : "");
    stage.setAttribute("aria-label", "This box, " + dimsText(d) + " millimetres, next to " + article(o.name) + o.name + ", shown to scale");
    stage.innerHTML = tagHtml(md) + '<span class="sv-scale">Shown to scale<span class="sv-scalebar"><i></i><b></b></span></span>' +
      '<span class="sv-row">' +
      '<span class="sv-item sv-item-box">' + prodHtml(state.series, d, md, ' id="bx-size-prod"').replace("<img ", '<img id="bx-size-img" ') +
      '<span class="sv-cap sv-cap-box">This box</span></span>' +
      '<span class="sv-item sv-item-obj"><span class="sv-obj" data-mm="' + ow + '" data-ar="' + (oh / ow).toFixed(4) + '">' +
      '<svg viewBox="0 0 ' + ow + " " + oh + '" preserveAspectRatio="none" aria-hidden="true">' + objectSvg(o, 0, oh, ow, oh) + '</svg></span>' +
      '<span class="sv-cap">' + esc(o.label) + '</span></span></span>';
  }

  /* ---------- render: Q4 lid colour + material (design C controls) ---------- */
  function onePicture(id, b) {
    var md = mediaFor(b.series, b.dims, b.cover);
    return '<div class="sv-stage-in" id="' + id + '" data-chosen="' + esc(b.sku) + '" data-lid="' + esc(b.cover) + '" data-media="' + esc(md ? md.src : "") +
      '" data-kind="' + (md ? md.kind : "") + '" data-pill="' + esc(md ? md.note : "") + '">' + tagHtml(md) +
      '<span class="sv-row"><span class="sv-item">' + prodHtml(b.series, b.dims, md) + '</span></span></div>';
  }
  function renderOptions() {
    var list = currentSize().boxes;
    $("bx-lid").innerHTML = ["grey", "transparent"].map(function (l) {
      var ok = has(list, "cover", l);
      return '<button type="button" role="radio" aria-checked="' + (state.lid === l) + '" data-lid="' + l + '"' + (ok ? "" : ' disabled aria-disabled="true" title="Not made in this size"') + '>' +
        '<span class="sv-swatch ' + (l === "grey" ? "sv-swatch-grey" : "sv-swatch-clear") + '" aria-hidden="true"></span>' + LID_LABEL[l] + '</button>';
    }).join("");
    $("bx-material").innerHTML = ["abs", "pc"].map(function (m) {
      var ok = has(list, "material", m);
      return '<button type="button" role="radio" aria-checked="' + (state.material === m) + '" data-material="' + m + '"' + (ok ? "" : ' disabled aria-disabled="true" title="Not made in this size"') + '>' + MATERIAL_LABEL[m] + '</button>';
    }).join("");
    $("bx-material-facts").innerHTML = MATERIAL_FACTS[state.material].map(function (f) {
      return '<li>' + icon(f[0]) + '<span>' + f[1] + '</span></li>';
    }).join("");
    var b = chosenBox();
    $("sv-q4-stage").innerHTML = onePicture("sv-q4-img", b);
    $("sv-q4-cap").innerHTML = '<span class="sv-q4-dims">' + dimsText(b.dims) + ' mm</span><span class="sv-q4-sku">' + esc(b.sku) + '</span>';
  }

  /* ---------- render: Your box ---------- */
  // "Ask for a quote": same recipient, quote subject and an order-ready body (v1)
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
    $("sv-res-stage").innerHTML = onePicture("sv-end-img", b);
    $("bx-hero-card").innerHTML =
      '<p class="sv-hero-sku bx-hero-sku">' + esc(b.sku) + '</p>' +
      '<p class="sv-hero-line"><span class="sv-hero-k">Outside size</span> <span class="bx-hero-dims">' + dimsText(b.dims) + ' mm</span></p>' +
      '<ul class="sv-tags">' +
      '<li>' + icon(SERIES_CARD[b.series].icon, "sv-lidicon") + esc(b.series_label) + '</li>' +
      '<li>' + icon(b.closure === "hinge" ? "i-hinge" : "i-screw") + lidType(b) + '</li>' +
      '<li><span class="sv-swatch ' + (b.cover === "grey" ? "sv-swatch-grey" : "sv-swatch-clear") + '" aria-hidden="true"></span>' + LID_LABEL[b.cover] + '</li>' +
      '<li>' + icon("i-material") + MATERIAL_LABEL[b.material] + '</li>' +
      (hasPlate(b) ? '<li>' + icon("i-plate") + 'Mounting plate included</li>' : "") +
      '</ul>';

    // one filled button (quote); everything else is a quiet text link. No Order element while ORDER_URL is empty.
    $("sv-actions").innerHTML =
      '<a class="sv-btn sv-quote" id="sv-quote" href="' + esc(quoteMailto(b)) + '">' + icon("i-mail") + '<span>Ask for a quote</span></a>' +
      '<p class="sv-quiet">' +
      (b.datasheet ? '<a class="sv-link" id="bx-datasheet" href="' + esc(b.datasheet) + '" target="_blank" rel="noopener">' + icon("i-download") + 'Datasheet</a>' : "") +
      '<a class="sv-link" id="sv-sales" href="' + CONTACT_SALES_URL + '" target="_blank" rel="noopener">' + icon("i-chat") + 'Contact sales</a>' +
      '<span class="sv-call">Or call <a id="sv-call" href="' + PHONE_TEL + '">' + PHONE_TEXT + '</a></span>' +
      (ORDER_URL ? '<a class="sv-link" id="sv-order" href="' + esc(ORDER_URL) + '" target="_blank" rel="noopener">Order online</a>' : "") +
      '</p>';

    var rows = [
      ["Use", state.scene ? SCENE_SUGGESTIONS[state.scene].label : "Not chosen", 0],
      ["Series", b.series_label, 1],
      ["Size", dimsText(b.dims) + " mm", 2],
      ["Lid colour", LID_LABEL[b.cover], 3],
      ["Material", MATERIAL_LABEL[b.material], 3]
    ];
    $("sv-recap").innerHTML = rows.map(function (r) {
      return '<li><span class="sv-recap-k">' + r[0] + '</span><span class="sv-recap-v">' + esc(r[1]) + '</span>' +
        '<button type="button" class="sv-recap-edit" data-goto="' + r[2] + '" aria-label="' + esc("Change " + r[0].toLowerCase() + ": " + r[1]) + '">Change</button></li>';
    }).join("");
  }

  /* ---------- Your pick so far ---------- */
  function renderStrip() {
    var step = flow.step, chips = [], b = chosenBox();
    if (step > 0 && state.scene) chips.push(SCENE_SUGGESTIONS[state.scene].label);
    if (step > 1 && flow.seriesChosen) chips.push(info().label);
    if (step > 2) chips.push(dimsText(currentSize().dims) + " mm");
    if (step > 3) { chips.push(LID_LABEL[state.lid]); chips.push(MATERIAL_LABEL[state.material]); }
    $("sv-chips").innerHTML = chips.length ? chips.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join("")
      : '<li class="sv-chip-none">Nothing picked yet</li>';
    var count;
    if (step <= 1 && !(step === 1 && flow.seriesChosen)) {
      var n = 0; SERIES_ORDER.forEach(function (s) { if (seriesAllowed(s)) n += seriesInfo[s].sizes.length; });
      count = plural(n, "size matches", "sizes match");
    } else if (step <= 2) count = plural(info().sizes.length, "size matches", "sizes match");
    else if (step === 3) count = plural(currentSize().boxes.length, "box matches", "boxes match");
    else count = plural(currentSize().boxes.filter(function (x) { return x.cover === b.cover && x.material === b.material; }).length, "box matches", "boxes match");
    $("sv-count").textContent = count;
  }

  /* ---------- layout: true relative scale on a common baseline ---------- */
  function pf(v) { return parseFloat(v) || 0; }
  function innerSize(el) {
    var cs = getComputedStyle(el);
    return { w: el.clientWidth - pf(cs.paddingLeft) - pf(cs.paddingRight), h: el.clientHeight - pf(cs.paddingTop) - pf(cs.paddingBottom), gap: pf(cs.columnGap) };
  }
  function setPx(el, w, ar) { el.style.width = w.toFixed(2) + "px"; el.style.height = (w * ar).toFixed(2) + "px"; }
  function capSpace(row) { var c = row.querySelector(".sv-cap"); return c ? c.offsetHeight + pf(getComputedStyle(c).marginTop) : 0; }

  // Q2: one shared k for the four cards (linear), or sqrt if the smallest would go under 18% of the card
  function layoutQ2() {
    var prods = qsa("#bx-series-list .sv-prod"); if (!prods.length) return;
    var a = innerSize(prods[0].closest(".sv-row")); if (a.w <= 0 || a.h <= 0) return;
    var it = prods.map(function (p) { return { el: p, L: +p.dataset.mm, ar: +p.dataset.ar }; });
    var k = Infinity;
    it.forEach(function (x) { k = Math.min(k, a.w / x.L, a.h / (x.L * x.ar)); });
    var minW = Math.min.apply(null, it.map(function (x) { return k * x.L; }));
    var linear = minW / a.w >= Q2_MIN_SHARE;
    if (linear) it.forEach(function (x) { setPx(x.el, k * x.L, x.ar); });
    else {
      var c = Infinity;
      it.forEach(function (x) { var s = Math.sqrt(x.L); c = Math.min(c, a.w / s, a.h / (s * x.ar)); });
      it.forEach(function (x) { setPx(x.el, c * Math.sqrt(x.L), x.ar); });
    }
    $("sv-q2-note").textContent = linear ? "Shown to scale" : "Shown in size order";
    $("bx-series-list").setAttribute("data-scale", linear ? "linear" : "sqrt");
  }
  // Q3 band tiles: one shared k for the three thumbnails
  function layoutBands() {
    var prods = qsa("#bx-bands .sv-prod"); if (!prods.length) return;
    var a = innerSize(prods[0].closest(".sv-row")); if (a.w <= 0 || a.h <= 0) return;
    var k = Infinity;
    prods.forEach(function (p) { var L = +p.dataset.mm; k = Math.min(k, a.w / L, a.h / (L * +p.dataset.ar)); });
    prods.forEach(function (p) { setPx(p, k * +p.dataset.mm, +p.dataset.ar); });
  }
  // text width for captions (so a tiny box still gets room for its label)
  var measurer = null;
  function textW(text, ref) {
    if (!measurer) { measurer = document.createElement("span"); measurer.className = "sv-cap sv-measure"; measurer.setAttribute("aria-hidden", "true"); }
    ref.appendChild(measurer);
    measurer.textContent = text;
    var w = measurer.offsetWidth;
    measurer.remove();
    return w;
  }
  // Q3: k is fixed per series (from the size that needs the most room, so the largest still fits
  // next to its everyday object) and does not change while the slider moves inside the series.
  function q3Scale(row) {
    var a = innerSize(row), h = a.h - capSpace(row), si = info();
    if (a.w <= 0 || h <= 0) return 0;
    var capBox = textW("This box", row), k = Infinity;
    si.sizes.forEach(function (sz) {
      var L = longSide(sz.dims), o = everyday(sz.dims).obj, capO = textW(o.label, row);
      var kk = Math.min(h / (L * maxAr(state.series, sz.dims)), h / o.front[1]);
      // widths: each item is as wide as its picture or its caption, whichever is wider
      var fits = function (k) { return Math.max(k * L, capBox) + Math.max(k * o.front[0], capO) + a.gap <= a.w; };
      if (!fits(kk)) { var lo = 0, hi = kk; for (var i = 0; i < 40; i++) { var mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; } kk = lo; }
      k = Math.min(k, kk);
    });
    return k;
  }
  function layoutQ3() {
    layoutBands();
    var stage = $("sv-q3-stage"), row = stage.querySelector(".sv-row"); if (!row) return;
    stage.style.height = ""; stage.classList.remove("is-fit");
    var k = q3Scale(row); if (!k) return;
    var p = row.querySelector(".sv-prod"), o = row.querySelector(".sv-obj");
    if (p) setPx(p, k * +p.dataset.mm, +p.dataset.ar);
    if (o) setPx(o, k * +o.dataset.mm, +o.dataset.ar);
    stage.setAttribute("data-k", k.toFixed(5));
    // scale bar: a round length that draws at most 70 px
    var units = [10, 20, 50, 100, 200, 500, 1000], u = units[0];
    units.forEach(function (x) { if (k * x <= 70) u = x; });
    var bar = stage.querySelector(".sv-scalebar");
    if (bar) { bar.querySelector("i").style.width = (k * u).toFixed(1) + "px"; bar.querySelector("b").textContent = u + " mm"; }
    // phones: when the width sets the scale, the stage only needs the height of the tallest size
    if (window.innerWidth <= 640) {
      var cs = getComputedStyle(row), need = 0;
      info().sizes.forEach(function (sz) { need = Math.max(need, longSide(sz.dims) * maxAr(state.series, sz.dims), everyday(sz.dims).obj.front[1]); });
      var h = need * k + capSpace(row) + pf(cs.paddingTop) + pf(cs.paddingBottom) + 4;
      if (h < stage.clientHeight - 8) { stage.style.height = Math.ceil(h) + "px"; stage.classList.add("is-fit"); }
    }
  }
  // Q4 + end screen: one product, as large as fits (capped so it does not get huge on big screens)
  function layoutOne(stageId) {
    var row = qsa("#" + stageId + " .sv-row")[0]; if (!row) return;
    var p = row.querySelector(".sv-prod"); if (!p) return;
    var a = innerSize(row); if (a.w <= 0 || a.h <= 0) return;
    var ar = +p.dataset.ar, w = Math.min(a.w, a.h / ar, 560);
    setPx(p, w, ar);
  }
  function layout() {
    var s = flow.step;
    if (s === 1) layoutQ2();
    else if (s === 2) layoutQ3();
    else if (s === 3) layoutOne("sv-q4-stage");
    else if (s === RESULT) layoutOne("sv-res-stage");
  }
  var layoutRaf = 0;
  function layoutSoon() { cancelAnimationFrame(layoutRaf); layoutRaf = requestAnimationFrame(layout); }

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
    layout();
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
  // the same two clicks as on question 4 (lid, then material), so "Not sure yet" = picking them by hand
  function clickLid(l) {
    state.lid = l;
    if (!currentSize().boxes.some(function (b) { return b.cover === state.lid && b.material === state.material; })) state.material = state.material === "abs" ? "pc" : "abs";
  }
  function clickMaterial(m) {
    state.material = m;
    if (!currentSize().boxes.some(function (b) { return b.cover === state.lid && b.material === state.material; })) state.lid = state.lid === "grey" ? "transparent" : "grey";
  }
  function restart() {
    state.scene = null; state.series = "boxco_s"; state.closure = "any"; state.lid = "grey"; state.material = "abs"; state.pickedSku = null;
    state.sizeIndex = bandIndex("medium", seriesInfo.boxco_s.sizes.length);
    flow.seriesChosen = false; flow.seriesPicked = false;
    renderAll();
    go(0);
  }
  // "Not sure yet": apply the suggested default for this question and move on
  function notSure(q) {
    if (now() < navLockUntil || flow.step !== q) return;
    cancelAuto();
    if (q === 0) {
      state.scene = null;
      if (!flow.seriesPicked) {   // nothing picked on question 2 yet: back to the untouched start (no suggestion)
        state.series = "boxco_s"; state.closure = "any";
        state.sizeIndex = bandIndex("medium", seriesInfo.boxco_s.sizes.length);
        flow.seriesChosen = false;
      }
    } else if (q === 1) {
      var sug = state.scene ? SCENE_SUGGESTIONS[state.scene].series : "boxco_s";
      var s = seriesAllowed(sug) ? sug : seriesAllowed("boxco_s") ? "boxco_s" : SERIES_ORDER.filter(seriesAllowed)[0];
      setSeries(s, true);          // the same as clicking that series card
      flow.seriesChosen = flow.seriesPicked = true;
    } else if (q === 2) {
      state.sizeIndex = bandIndex(state.scene ? SCENE_SUGGESTIONS[state.scene].band : "medium", info().sizes.length);
    } else if (q === 3) {
      var list = currentSize().boxes;
      if (has(list, "cover", "grey")) clickLid("grey");
      if (has(list, "material", "abs")) clickMaterial("abs");
    }
    renderAll();
    go(q + 1);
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
  // userGo(target): navigation from the user. Ignored for NAV_LOCK_MS after any screen change,
  // so a double click or a fast second press can never land two screens away.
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
    layout();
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
    renderStrip();
  }

  /* ---------- events ---------- */
  function bind() {
    ROOT.addEventListener("click", function (e) {
      var t = e.target.closest("button, a"); if (!t || !ROOT.contains(t)) return;
      if (t.disabled || t.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
      var d = t.dataset;
      if (d.unsure !== undefined) return notSure(+d.unsure);
      if (d.goto !== undefined) return userGo(+d.goto);
      if (d.scene) {
        if (flow.step !== 0) return;
        chooseScene(d.scene);
        return autoAdvance(0);
      }
      if (d.series) {
        if (flow.step !== 1) return;
        setSeries(d.series, true);
        flow.seriesChosen = flow.seriesPicked = true;
        renderAll();
        return autoAdvance(1);
      }
      if (d.closure) { cancelAuto(); return setClosure(d.closure); }
      if (d.band) { state.sizeIndex = bandIndex(d.band, info().sizes.length); return renderAll(); }
      if (d.lid) { clickLid(d.lid); return renderAll(); }
      if (d.material) { clickMaterial(d.material); return renderAll(); }
      if (t.id === "sv-prev") return userGo(flow.step - 1);
      if (t.id === "sv-next" || t.id === "sv-see") return userGo(flow.step + 1);
      if (t.id === "bx-restart") return restart();
      if (t.id === "bx-size-prev" || t.id === "bx-size-next") {
        state.sizeIndex = Math.max(0, Math.min(info().sizes.length - 1, state.sizeIndex + (t.id === "bx-size-next" ? 1 : -1)));
        return renderAll();
      }
    });
    $("bx-size-range").addEventListener("input", function () { state.sizeIndex = +this.value; renderAll(); });
    window.addEventListener("resize", layoutSoon);
    if (window.ResizeObserver) new ResizeObserver(layoutSoon).observe(document.querySelector(".sv-main"));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutSoon);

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

  function getJson(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }); }
  Promise.all([getJson(DATA_URL), getJson(MEDIA_URL)])
    .then(function (res) {
      MEDIA = res[1].media || {};
      prepare(res[0].boxes || []);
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
