/* Boxco Waterproof Enclosure Selector – DRAFT
   Plain vanilla JS, no build step, no external CDNs. Loads (relative paths):
     data/boxco_snapshot.json  (built by build_snapshot.py from the PIM, read-only)
     help_copy.json            (help text, each entry with source + needs_confirmation)
     guided_presets.json       (wizard answers/presets, each with source + needs_confirmation)
   Recommendation rule (also in README.md):
     1. among the current matches, pick the smallest external volume (L × W × H) – every match already
        meets every size the visitor entered;
     2. tie: prefer the closure that matches the visitor's closure answer (filter or wizard),
     3. then grey over transparent unless transparent was chosen,
     4. then SKU A–Z (deterministic).
*/
(function () {
  "use strict";

  // TODO (open question): confirm the enquiry target – email, a Shopify form or a quote cart.
  // Placeholder: mailto to contact@wellforces.co.nz, pre-filled with answers, sizes and ticked SKUs.
  var ENQUIRY_EMAIL = "contact@wellforces.co.nz";
  var PAGE_SIZE = 25;
  var MAX_COMPARE = 3;
  var DRAFT_TAG = "[DRAFT – to confirm]";

  var root = document.getElementById("boxco-selector");
  if (!root) return;
  var $ = function (sel) { return root.querySelector(sel); };
  var mqMobile = window.matchMedia("(max-width: 820px)");

  var DATA = null, HELP = {}, PRESETS = {};
  var MAIN = [], OTHER = [], BY_SKU = {};

  var state = {
    usage: null, closure: null, cover: null, material: null, hot: false,
    sizeMode: "plate", L: null, W: null, H: null,
    sort: { key: "volume", dir: 1 },
    shown: PAGE_SIZE,
    ticked: [],
    wizTicks: [],            // SKUs the wizard ticked itself (ticks the visitor made by hand are never in here)
    unticked: [],            // SKUs the visitor unticked by hand: wizard refreshes do not tick them again
    focusSku: null,          // box whose accessories are shown (last ticked), else the recommendation
    wiz: { where: null, inside: null, open: null, see: null, temp: null, step: 0, done: false }
  };

  // ------------------------------------------------------------------ helpers
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dash(v) { return v === null || v === undefined || v === "" ? "-" : v; }
  function fmtSize(b) { return b.footprint ? b.footprint[0] + " × " + b.footprint[1] + " × " + b.height + " mm" : "-"; }
  function fmtPlate(b) { return b.plate ? b.plate[0] + " × " + b.plate[1] + " mm" : "-"; }
  function fmtTemp(b) {
    if (b.temp_min == null || b.temp_max == null) return "-";
    return b.temp_min + " to +" + b.temp_max + " °C";
  }
  function closureLabel(b) { return b.closure === "screw" ? "Screw lid" : b.closure === "hinge" ? "Hinge and latch" : "-"; }
  function closureCell(b) {
    if (b.closure === "screw") return "Screw lid";
    if (b.closure === "hinge") return b.closure_detail && b.closure_detail.indexOf("plate included") !== -1
      ? "Hinged (plate included)" : "Hinge and latch";
    return "-";
  }
  function usageLabel(b) { return (b.usage && b.usage.length) ? b.usage.map(cap).join(", ") : "-"; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function num(v) { var n = parseFloat(v); return isFinite(n) && n > 0 ? Math.round(n) : null; }
  function photo(url, alt, cls) {
    if (!url) return '<span class="bs-photo bs-photo--none ' + (cls || "") + '" role="img" aria-label="No photo available">No photo</span>';
    return '<img class="bs-photo ' + (cls || "") + '" src="' + esc(url) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async">';
  }
  function draftTag(entry) { return entry && entry.needs_confirmation ? ' <span class="bs-draft">' + DRAFT_TAG + "</span>" : ""; }
  function helpHTML(keys) {
    return keys.map(function (k) {
      var h = HELP[k]; if (!h) return "";
      return "<h4>" + esc(h.title) + draftTag(h) + "</h4><p>" + esc(h.text) + "</p>";
    }).join("");
  }

  // ------------------------------------------------------------------ matching
  function sizeEntered(st) { return !!(st.L || st.W || st.H); }
  function fitsSize(b, st) {
    if (!sizeEntered(st)) return true;
    if (!b.size_ok) return false;                 // "size to confirm": never matched by size
    var fp = [st.L, st.W].filter(Boolean).sort(function (a, c) { return a - c; });
    if (fp.length) {
      var box = st.sizeMode === "plate" ? b.plate_sorted : b.footprint;
      if (!box) return false;
      if (fp.length === 2) { if (box[0] < fp[0] || box[1] < fp[1]) return false; }
      else if (box[1] < fp[0]) return false;      // one number: it must fit along the longer side
    }
    if (st.H && (b.height == null || b.height < st.H)) return false;  // height is always external height
    return true;
  }
  function matches(b, st, skip) {
    if (skip !== "usage" && st.usage && (b.usage || []).indexOf(st.usage) === -1) return false;
    if (skip !== "closure" && st.closure && b.closure !== st.closure) return false;
    if (skip !== "cover" && st.cover && b.cover !== st.cover) return false;
    if (skip !== "material" && st.material && b.material !== st.material) return false;
    if (skip !== "hot" && st.hot && !(b.temp_max > 70)) return false;
    if (skip !== "size" && !fitsSize(b, st)) return false;
    return true;
  }
  function results() { return MAIN.filter(function (b) { return matches(b, state); }); }

  function sortVal(b, key) {
    switch (key) {
      case "volume": return b.volume == null ? Infinity : b.volume;
      case "plate": return b.plate ? b.plate[0] * b.plate[1] : Infinity;
      case "sku": return b.sku;
      case "series": return b.series_label + " " + String(1e12 + (b.volume || 0));
      case "material": return b.material_label;
      case "cover": return b.cover_label;
      case "closure": return closureCell(b);
      case "temp": return b.temp_max == null ? -Infinity : b.temp_max;
      default: return 0;
    }
  }
  function sorted(list) {
    var k = state.sort.key, d = state.sort.dir;
    return list.slice().sort(function (a, b) {
      var x = sortVal(a, k), y = sortVal(b, k);
      if (x < y) return -d; if (x > y) return d;
      return (a.volume || 0) - (b.volume || 0) || (a.sku < b.sku ? -1 : 1);
    });
  }

  // ------------------------------------------------------------------ recommendation
  function wantedClosure() {
    if (state.closure) return state.closure;
    if (state.wiz.open === "often") return "hinge";
    if (state.wiz.open === "rarely") return "screw";
    return null;
  }
  // The recommendation ordering (rule above). Independent of the results-table sort, so the wizard's
  // top 3 and the recommended pick always follow it.
  function recoRanked(list) {
    var wc = wantedClosure();
    var pref = state.cover === "transparent" || state.wiz.see === "yes" ? "transparent" : "grey";
    function vol(b) { return b.volume == null ? Infinity : b.volume; }
    return list.slice().sort(function (a, b) {
      if (vol(a) !== vol(b)) return vol(a) < vol(b) ? -1 : 1;
      var ca = wc && a.closure === wc ? 0 : 1, cb = wc && b.closure === wc ? 0 : 1;
      if (ca !== cb) return ca - cb;
      var ga = a.cover === pref ? 0 : 1, gb = b.cover === pref ? 0 : 1;
      if (ga !== gb) return ga - gb;
      return a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
    });
  }
  function recommend(list) {
    if (!list.length || !sizeEntered(state)) return null;
    return recoRanked(list)[0];
  }
  function recoReason(b) {
    var fp = [state.L, state.W].filter(Boolean);
    var parts = [];
    if (fp.length) parts.push(fp.join(" × ") + " mm " + (state.sizeMode === "plate" ? "mounting area" : "outside size"));
    if (state.H) parts.push(state.H + " mm height");
    var s = "Smallest box that fits your " + parts.join(" and ");
    if (b.closure === "hinge" && state.wiz.open === "often") s += ", with a hinged lid for frequent access";
    else if (b.closure === "hinge" && state.closure === "hinge") s += ", with a hinge and latch lid";
    else if (b.closure === "screw" && (state.closure === "screw" || state.wiz.open === "rarely")) s += ", with a screw lid";
    if (state.hot) s += ", listed up to +" + b.temp_max + " °C";
    return s + ".";
  }
  function siblings(b) {
    var fam = MAIN.filter(function (x) {
      return x.size_ok && x.series === b.series && x.cover === b.cover && x.material === b.material &&
        x.closure_detail === b.closure_detail && x.volume != null;
    }).sort(function (x, y) { return x.volume - y.volume || (x.sku < y.sku ? -1 : 1); });
    // "up" = the smallest box that is at least as big in every direction; "down" = the largest that is
    // no bigger in any direction (so a box with more volume but a narrower footprint is not called "up").
    function geq(x, y) { return x.footprint[0] >= y.footprint[0] && x.footprint[1] >= y.footprint[1] && x.height >= y.height; }
    var up = null, down = null;
    fam.forEach(function (x) {
      if (x.volume > b.volume && geq(x, b) && !up) up = x;
      if (x.volume < b.volume && geq(b, x)) down = x;
    });
    return { up: up, down: down };
  }

  // ------------------------------------------------------------------ filters UI
  var FILTERS = [
    { key: "usage", q: "Where will it be installed?", help: ["usage"], draft: true,
      opts: [["indoor", "Indoor"], ["outdoor", "Outdoor"]] },
    { key: "size", q: "What size do you need?", help: ["size", "mounting_plate"] },
    { key: "closure", q: "How should the lid close?", help: ["closure", "closure_q", "m_series"],
      opts: [["screw", "Screw lid"], ["hinge", "Hinge and latch"]] },
    { key: "cover", q: "Cover", help: ["cover"], opts: [["grey", "Grey (solid)"], ["transparent", "Transparent"]] },
    { key: "material", q: "Material", help: ["material", "material_pc_usage", "temperature"],
      opts: [["abs", "ABS"], ["pc", "Polycarbonate (PC)"]] }
  ];

  function buildSteps() {
    var html = FILTERS.map(function (f, i) {
      var body;
      if (f.key === "size") {
        body =
          '<fieldset class="bs-mode"><legend>My numbers are:</legend>' +
          chip("bs-mode", "plate", "Space I need inside (mounting area)", state.sizeMode === "plate") +
          chip("bs-mode", "outside", "Outside size of box", state.sizeMode === "outside") +
          "</fieldset>" +
          '<div class="bs-dims">' +
          dimInput("L", "Length", "mm") + dimInput("W", "Width", "mm") + dimInput("H", "Height (outside)", "mm") +
          "</div>" +
          '<p class="bs-size-count" id="bs-size-count"></p>' +
          '<p class="bs-size-count">All three are optional. Length and width can be in any order.</p>';
      } else {
        body = '<fieldset class="bs-options"><legend>' + esc(f.q) + "</legend>" +
          chip("bs-f-" + f.key, "", "Any", true) +
          f.opts.map(function (o) { return chip("bs-f-" + f.key, o[0], o[1], false); }).join("") +
          "</fieldset>";
      }
      return '<details class="bs-step bs-step--' + f.key + '" data-key="' + f.key + '" open>' +
        '<summary><span class="bs-step-num" aria-hidden="true">' + (i + 1) + '</span>' +
        '<span class="bs-step-head"><span class="bs-step-q">' + esc(f.q) +
        (f.draft ? ' <span class="bs-draft">' + DRAFT_TAG + "</span>" : "") + "</span>" +
        '<span class="bs-step-val" data-val="' + f.key + '"></span></span></summary>' +
        '<div class="bs-step-body">' + body +
        '<button type="button" class="bs-link-btn bs-help-toggle" aria-expanded="false" aria-controls="bs-help-' + f.key + '">What\'s the difference?</button>' +
        '<div class="bs-help" id="bs-help-' + f.key + '" hidden>' + helpHTML(f.help) + "</div>" +
        "</div></details>";
    }).join("");
    $("#bs-steps").innerHTML = html;

    root.querySelectorAll(".bs-help-toggle").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = document.getElementById(btn.getAttribute("aria-controls"));
        var open = btn.getAttribute("aria-expanded") === "true";
        btn.setAttribute("aria-expanded", String(!open));
        p.hidden = open;
      });
    });
    FILTERS.forEach(function (f) {
      if (!f.opts) return;
      root.querySelectorAll('input[name="bs-f-' + f.key + '"]').forEach(function (inp) {
        inp.addEventListener("change", function () { state[f.key] = inp.value || null; state.shown = PAGE_SIZE; update(); });
      });
    });
    root.querySelectorAll('input[name="bs-mode"]').forEach(function (inp) {
      inp.addEventListener("change", function () { state.sizeMode = inp.value; update(); });
    });
    ["L", "W", "H"].forEach(function (k) {
      var inp = $("#bs-dim-" + k);
      inp.addEventListener("input", function () { state[k] = num(inp.value); state.shown = PAGE_SIZE; update(); });
    });
    // desktop: the strip is always open; mobile: accordion
    root.querySelectorAll(".bs-step > summary").forEach(function (s) {
      s.addEventListener("click", function (e) { if (!mqMobile.matches) e.preventDefault(); });
    });
    applyLayout();
  }
  function chip(name, value, label, checked) {
    return '<label class="bs-chip" data-value="' + esc(value) + '"><input type="radio" name="' + name + '" value="' + esc(value) + '"' +
      (checked ? " checked" : "") + '><span>' + esc(label) + ' <b class="bs-n"></b></span></label>';
  }
  function dimInput(k, label, unit) {
    return '<label for="bs-dim-' + k + '">' + esc(label) + " (" + unit + ')<input type="number" inputmode="numeric" min="1" step="1" id="bs-dim-' + k + '" placeholder="Any"></label>';
  }
  function applyLayout() {
    var steps = root.querySelectorAll(".bs-step");
    steps.forEach(function (d, i) { d.open = mqMobile.matches ? i === 0 : true; });
  }

  function syncFilterInputs() {
    FILTERS.forEach(function (f) {
      if (!f.opts) return;
      root.querySelectorAll('input[name="bs-f-' + f.key + '"]').forEach(function (inp) {
        inp.checked = (inp.value || null) === state[f.key];
      });
    });
    root.querySelectorAll('input[name="bs-mode"]').forEach(function (inp) { inp.checked = inp.value === state.sizeMode; });
    ["L", "W", "H"].forEach(function (k) {
      var inp = $("#bs-dim-" + k);
      if (document.activeElement !== inp) inp.value = state[k] || "";
    });
    var plate = state.sizeMode === "plate";
    $('label[for="bs-dim-L"]').firstChild.nodeValue = (plate ? "Mounting area length" : "Length") + " (mm)";
    $('label[for="bs-dim-W"]').firstChild.nodeValue = (plate ? "Mounting area width" : "Width") + " (mm)";
  }

  function updateCounts() {
    FILTERS.forEach(function (f) {
      if (!f.opts) return;
      root.querySelectorAll('input[name="bs-f-' + f.key + '"]').forEach(function (inp) {
        var st = Object.assign({}, state); st[f.key] = inp.value || null;
        var n = MAIN.filter(function (b) { return matches(b, st); }).length;
        var lab = inp.parentNode;
        lab.querySelector(".bs-n").textContent = "(" + n + ")";
        lab.classList.toggle("is-zero", n === 0 && !inp.checked);
        inp.setAttribute("aria-label", lab.querySelector("span").firstChild.nodeValue.trim() + ", " + n + " matches");
      });
    });
    var nSize = MAIN.filter(function (b) { return matches(b, state); }).length;
    var noPlate = MAIN.filter(function (b) { return matches(b, state, "size") && !b.plate; }).length;
    var txt = sizeEntered(state) ? nSize + " boxes fit these sizes with your other choices." : "Type a size to narrow the list.";
    if (sizeEntered(state) && state.sizeMode === "plate" && (state.L || state.W) && noPlate)
      txt += " " + noPlate + " boxes without a listed mounting plate size are left out.";
    $("#bs-size-count").textContent = txt;
    // summary values (shown on mobile accordion headers)
    var vals = {
      usage: state.usage ? cap(state.usage) : "Any",
      size: sizeEntered(state) ? [state.L, state.W].filter(Boolean).join(" × ") + (state.H ? (state.L || state.W ? " × " : "H ") + state.H : "") + " mm" : "Any",
      closure: state.closure === "screw" ? "Screw lid" : state.closure === "hinge" ? "Hinge and latch" : "Any",
      cover: state.cover ? cap(state.cover) : "Any",
      material: state.material === "pc" ? "Polycarbonate (PC)" : state.material === "abs" ? "ABS" : "Any"
    };
    Object.keys(vals).forEach(function (k) { var el = root.querySelector('[data-val="' + k + '"]'); if (el) el.textContent = vals[k]; });
  }

  function renderActive() {
    var pills = [];
    if (state.usage) pills.push(["usage", "Installed: " + cap(state.usage)]);
    if (sizeEntered(state)) pills.push(["size", (state.sizeMode === "plate" ? "Mounting area " : "Outside size ") +
      [state.L, state.W].filter(Boolean).join(" × ") + (state.H ? (state.L || state.W ? ", " : "") + "height " + state.H : "") + " mm"]);
    if (state.closure) pills.push(["closure", state.closure === "screw" ? "Screw lid" : "Hinge and latch"]);
    if (state.cover) pills.push(["cover", cap(state.cover) + " cover"]);
    if (state.material) pills.push(["material", state.material === "pc" ? "Polycarbonate (PC)" : "ABS"]);
    if (state.hot) pills.push(["hot", "Operating temperature above +70 °C"]);
    $("#bs-active").innerHTML = pills.map(function (p) {
      return '<span class="bs-pill">' + esc(p[1]) + '<button type="button" data-clear="' + p[0] + '" aria-label="Remove filter: ' + esc(p[1]) + '">×</button></span>';
    }).join("");
    root.querySelectorAll("[data-clear]").forEach(function (b) {
      b.addEventListener("click", function () { clearFilter(b.getAttribute("data-clear")); });
    });
  }
  function clearFilter(k) {
    if (k === "size") { state.L = state.W = state.H = null; }
    else if (k === "hot") { state.hot = false; }
    else state[k] = null;
    state.shown = PAGE_SIZE; update();
  }

  // ------------------------------------------------------------------ recommendation card
  function recoCardHTML(b, opts) {
    opts = opts || {};
    var sib = siblings(b);
    function alt(label, x) {
      if (!x) return '<div class="bs-alt"><div class="bs-alt-body"><div class="bs-alt-label">' + label + '</div><span class="bs-alt-empty">None in the same series, cover and material.</span></div></div>';
      var fits = matches(x, state);
      return '<div class="bs-alt">' + photo(x.image, x.display_name) + '<div class="bs-alt-body"><div class="bs-alt-label">' + label + "</div>" +
        "<b>" + esc(x.sku) + "</b> · " + esc(fmtSize(x)) + "<br>Mounting plate " + esc(fmtPlate(x)) +
        (fits ? "" : '<br><span class="bs-sub">Does not meet all your choices</span>') +
        '</div><button type="button" class="bs-btn bs-btn--ghost" data-tick="' + esc(x.sku) + '">Compare</button></div>';
    }
    return '<div class="bs-reco-card">' + photo(b.image, b.display_name) +
      '<div><span class="bs-badge">Recommended</span>' +
      '<div class="bs-reco-name">' + esc(b.display_name) + "</div>" +
      '<div class="bs-reco-sku">' + esc(b.sku) + "</div>" +
      '<p class="bs-reco-reason">' + esc(recoReason(b)) + "</p>" +
      '<ul class="bs-specs">' +
      "<li><b>External size:</b> " + esc(fmtSize(b)) + "</li>" +
      "<li><b>Mounting plate:</b> " + esc(fmtPlate(b)) + "</li>" +
      "<li><b>Material:</b> " + esc(b.material_label) + "</li>" +
      "<li><b>Cover:</b> " + esc(b.cover_label) + "</li>" +
      "<li><b>Lid:</b> " + esc(closureCell(b)) + "</li>" +
      "<li><b>Operating temperature:</b> " + esc(fmtTemp(b)) + "</li>" +
      "</ul></div>" +
      '<div class="bs-reco-actions">' +
      '<button type="button" class="bs-btn bs-btn--primary" data-tick="' + esc(b.sku) + '">' + (state.ticked.indexOf(b.sku) !== -1 ? "Added to compare ✓" : "Add to compare") + "</button>" +
      datasheetLink(b, "bs-btn") +
      '<a class="bs-btn bs-btn--ghost" href="' + esc(mailto([b.sku])) + '">Enquire about this box</a>' +
      "</div></div>" +
      (opts.noAlts ? "" : '<div class="bs-alts">' + alt("One size down", sib.down) + alt("One size up", sib.up) + "</div>");
  }
  function renderReco(list, reco) {
    var el = $("#bs-reco");
    if (!list.length) { el.innerHTML = ""; return; }
    if (!reco) {
      el.innerHTML = '<div class="bs-reco-empty"><b>Want a recommendation?</b> Type the size you need in step 2 and we\'ll pick the smallest box that fits. ' +
        'Not sure about the size? <button type="button" class="bs-link-btn" data-open-wizard>Help me choose</button></div>';
    } else {
      el.innerHTML = '<h2 class="bs-sr">Recommendation</h2>' + recoCardHTML(reco);
    }
  }
  function datasheetLink(b, cls) {
    if (b.datasheet) return '<a class="' + (cls || "") + '" href="' + esc(b.datasheet) + '" target="_blank" rel="noopener">Datasheet (PDF)<span class="bs-sr"> for ' + esc(b.sku) + "</span></a>";
    return '<a class="' + (cls || "") + '" href="' + esc(mailto([b.sku], "Datasheet request")) + '">Datasheet on request</a>';
  }

  // ------------------------------------------------------------------ results table
  var COLS = [
    ["tick", "Compare", null], ["photo", "Photo", null], ["sku", "SKU", "sku"], ["series", "Series", "series"],
    ["size", "External size (mm)", "volume"], ["plate", "Mounting plate M1 × M2 (mm)", "plate"],
    ["material", "Material", "material"], ["cover", "Cover", "cover"], ["closure", "Closure", "closure"],
    ["temp", "Operating temperature", "temp"], ["ds", "Datasheet", null]
  ];
  function buildHead() {
    $("#bs-thead-row").innerHTML = COLS.map(function (c) {
      if (!c[2]) return '<th scope="col"><span>' + esc(c[1]) + "</span></th>";
      return '<th scope="col" data-sort="' + c[2] + '" aria-sort="none"><button type="button">' + esc(c[1]) + "</button></th>";
    }).join("");
    root.querySelectorAll("th[data-sort] > button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var k = btn.parentNode.getAttribute("data-sort");
        if (state.sort.key === k) state.sort.dir *= -1; else state.sort = { key: k, dir: k === "temp" ? -1 : 1 };
        update();
      });
    });
  }
  function rowHTML(b, reco) {
    var ticked = state.ticked.indexOf(b.sku) !== -1;
    var full = state.ticked.length >= MAX_COMPARE && !ticked;
    var flag = b.size_flags && b.size_flags.length ? '<span class="bs-flag" title="' + esc(b.size_flags.join("; ")) + '">Size to confirm</span>' : "";
    return '<tr class="' + (reco && reco.sku === b.sku ? "is-reco " : "") + (ticked ? "is-ticked" : "") + '">' +
      '<td class="bs-c-tick"><label class="bs-tick" title="' + (full ? "Compare up to 3 boxes" : "Add to compare") + '"><input type="checkbox" data-sku="' + esc(b.sku) + '"' +
      (ticked ? " checked" : "") + (full ? " disabled" : "") + '><span class="bs-sr">Compare ' + esc(b.sku) + "</span></label></td>" +
      '<td class="bs-c-photo">' + photo(b.image, b.display_name) + "</td>" +
      '<td class="bs-c-sku">' + esc(b.sku) + (reco && reco.sku === b.sku ? '<br><span class="bs-tag-reco">Recommended</span>' : "") + (flag ? "<br>" + flag : "") + "</td>" +
      '<td class="bs-c-series">' + esc(b.series_label) + "</td>" +
      '<td class="bs-c-size" data-label="External size">' + esc(fmtSize(b)) + "</td>" +
      '<td class="bs-c-plate" data-label="Mounting plate">' + esc(fmtPlate(b)) + "</td>" +
      '<td data-label="Material">' + esc(b.material_label) + "</td>" +
      '<td data-label="Cover">' + esc(b.cover_label) + "</td>" +
      '<td data-label="Closure">' + esc(closureCell(b)) + "</td>" +
      '<td class="bs-c-temp" data-label="Operating temperature">' + esc(fmtTemp(b)) + "</td>" +
      '<td data-label="Datasheet">' + datasheetLink(b) + "</td></tr>";
  }
  function renderTable(list, reco) {
    var rows = sorted(list);
    if (reco) { // keep the recommended box on top when sorted by size
      if (state.sort.key === "volume" && state.sort.dir === 1) {
        rows = [reco].concat(rows.filter(function (x) { return x.sku !== reco.sku; }));
      }
    }
    var shown = rows.slice(0, state.shown);
    $("#bs-tbody").innerHTML = shown.length ? shown.map(function (b) { return rowHTML(b, reco); }).join("") :
      '<tr><td colspan="11" class="bs-empty"><b>No box matches all your choices.</b> Try “Any” on one of the filters, or ' +
      '<a href="#bs-ask">ask us</a> – we can advise.</td></tr>';
    $("#bs-count").textContent = "(" + list.length + " of " + MAIN.length + ")";
    root.querySelectorAll("th[data-sort]").forEach(function (th) {
      var k = th.getAttribute("data-sort");
      th.setAttribute("aria-sort", k === state.sort.key ? (state.sort.dir === 1 ? "ascending" : "descending") : "none");
    });
    $("#bs-sort-select").value = state.sort.key + ":" + state.sort.dir;
    var left = rows.length - shown.length;
    $("#bs-more").innerHTML = left > 0 ? '<button type="button" class="bs-btn" id="bs-more-btn">Show ' + Math.min(PAGE_SIZE, left) + " more (" + left + " not shown)</button>" : "";
    var mb = $("#bs-more-btn"); if (mb) mb.addEventListener("click", function () { state.shown += PAGE_SIZE; update(); });
  }

  // ------------------------------------------------------------------ compare
  function toggleTick(sku, on) {
    var i = state.ticked.indexOf(sku);
    if (on === undefined) on = i === -1;
    // a tick or untick by hand makes the choice the visitor's own: wizard refreshes leave it alone
    state.wizTicks = state.wizTicks.filter(function (s) { return s !== sku; });
    state.unticked = state.unticked.filter(function (s) { return s !== sku; });
    if (!on) state.unticked.push(sku);
    if (on && i === -1) {
      if (state.ticked.length >= MAX_COMPARE) return;
      state.ticked.push(sku); state.focusSku = sku;
    } else if (!on && i !== -1) {
      state.ticked.splice(i, 1);
      if (state.focusSku === sku) state.focusSku = state.ticked[state.ticked.length - 1] || null;
    }
    update();
  }
  function renderCompareBar() {
    var bar = $("#bs-comparebar");
    var n = state.ticked.length;
    bar.hidden = n === 0;
    if (!n) return;
    bar.innerHTML = '<div class="bs-cb-items">' + state.ticked.map(function (s) {
      return '<span class="bs-pill">' + esc(s) + '<button type="button" data-untick="' + esc(s) + '" aria-label="Remove ' + esc(s) + ' from compare">×</button></span>';
    }).join("") + '<span class="bs-cb-hint">' + (n < MAX_COMPARE ? "Tick up to " + MAX_COMPARE + " boxes" : "Maximum of 3 reached") + "</span></div>" +
      '<div class="bs-cb-actions">' +
      '<button type="button" class="bs-btn bs-btn--primary" id="bs-cb-compare"' + (n < 2 ? ' disabled title="Tick at least 2 boxes"' : "") + ">Compare (" + n + ")</button>" +
      '<a class="bs-btn" href="' + esc(mailto(state.ticked)) + '">Enquire about selected (' + n + ")</a>" +
      '<button type="button" class="bs-btn bs-btn--ghost" id="bs-cb-clear">Clear</button></div>';
    bar.querySelectorAll("[data-untick]").forEach(function (b) { b.addEventListener("click", function () { toggleTick(b.getAttribute("data-untick"), false); }); });
    $("#bs-cb-compare").addEventListener("click", openCompare);
    $("#bs-cb-clear").addEventListener("click", function () { state.unticked = state.unticked.concat(state.ticked); state.ticked = []; state.wizTicks = []; state.focusSku = null; update(); });
  }
  var CMP_ROWS = [
    ["Photo", function (b) { return photo(b.image, b.display_name); }, null],
    ["SKU", function (b) { return "<b>" + esc(b.sku) + "</b><br>" + esc(b.series_label); }, function (b) { return b.series; }],
    ["External size", function (b) { return esc(fmtSize(b)); }, function (b) { return fmtSize(b); }],
    ["Mounting plate M1 × M2", function (b) { return esc(fmtPlate(b)); }, function (b) { return fmtPlate(b); }],
    ["Material", function (b) { return esc(b.material_label); }, function (b) { return b.material; }],
    ["Cover", function (b) { return esc(b.cover_label); }, function (b) { return b.cover; }],
    ["Closure", function (b) { return esc(b.closure_detail); }, function (b) { return b.closure_detail; }],
    ["Operating temperature", function (b) { return esc(fmtTemp(b)); }, function (b) { return fmtTemp(b); }],
    ["Impact rating (IK)", function (b) { return esc(dash(b.ik)); }, function (b) { return b.ik || "-"; }],
    ["Weight", function (b) { return b.weight != null ? esc(b.weight + " kg") : "-"; }, function (b) { return b.weight; }],
    ["PIM use listing " + DRAFT_TAG, function (b) { return esc(usageLabel(b)); }, function (b) { return usageLabel(b); }],
    ["Datasheet", function (b) { return datasheetLink(b); }, null]
  ];
  // One sentence built from every compared specification field that differs (same fields as the
  // highlighted compare rows). Values are spelled out when only a few fields differ.
  var DIFF_FIELDS = [
    ["series", function (b) { return b.series_label; }],
    ["size", function (b) { return fmtSize(b); }],
    ["mounting plate", function (b) { return fmtPlate(b); }],
    ["material", function (b) { return b.material_label; }],
    ["cover", function (b) { return b.cover_label; }],
    ["how the lid closes", function (b) { return b.closure_detail || "-"; }],
    ["operating temperature", function (b) { return fmtTemp(b); }],
    ["impact rating", function (b) { return b.ik || "-"; }],
    ["weight", function (b) { return b.weight != null ? b.weight + " kg" : "-"; }],
    ["PIM indoor/outdoor listing", function (b) { return usageLabel(b); }]
  ];
  function mainDifference(boxes) {
    var differing = DIFF_FIELDS.filter(function (f) {
      var v = boxes.map(f[1]); return v.some(function (x) { return x !== v[0]; });
    });
    if (!differing.length) return "These boxes have the same listed specifications.";
    var withValues = differing.length <= 3;
    var parts = differing.map(function (f) {
      if (f[0] === "size") {
        var s = boxes.slice().sort(function (a, b) { return (a.volume || 0) - (b.volume || 0); });
        return "size (" + s[0].sku + " is the smallest" + (boxes.length > 2 ? ", " + s[s.length - 1].sku + " the largest" : "") + ")";
      }
      if (!withValues) return f[0];
      return f[0] + " (" + boxes.map(function (b) { var v = f[1](b); return b.sku + ": " + (v === "-" ? "not listed" : v); }).join("; ") + ")";
    });
    var last = parts.pop();
    return "Main difference: " + (parts.length ? parts.join(", ") + " and " + last : last) + ".";
  }
  var lastFocus = null;
  function openCompare(skus) {
    var boxes = (Array.isArray(skus) ? skus : state.ticked).map(function (s) { return BY_SKU[s]; }).filter(Boolean);
    if (boxes.length < 2) return;
    var rows = CMP_ROWS.map(function (r) {
      var diff = r[2] && boxes.some(function (b) { return String(r[2](b)) !== String(r[2](boxes[0])); });
      return '<tr class="' + (diff ? "is-diff" : "") + '"><th scope="row">' + esc(r[0]).replace(esc(DRAFT_TAG), '<span class="bs-draft">' + DRAFT_TAG + "</span>") + "</th>" +
        boxes.map(function (b) { return "<td>" + r[1](b) + "</td>"; }).join("") + "</tr>";
    }).join("");
    $("#bs-compare-body").innerHTML = '<p class="bs-cmp-summary">' + esc(mainDifference(boxes)) + "</p>" +
      '<div class="bs-cmp-wrap"><table class="bs-cmp' + (boxes.length > 2 ? " bs-cmp--3" : "") + '"><thead><tr><th scope="col"><span class="bs-sr">Field</span></th>' +
      boxes.map(function (b) { return '<th scope="col">' + esc(b.sku) + "</th>"; }).join("") + "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
      '<p class="bs-note">Highlighted rows differ. External dimensions with cover. Internal space is smaller – check the mounting plate size or the datasheet.</p>' +
      askInline(boxes.map(function (b) { return b.sku; }));
    lastFocus = document.activeElement;
    $("#bs-compare").hidden = false;
    $(".bs-modal-box").focus();
  }
  function closeCompare() { $("#bs-compare").hidden = true; if (lastFocus) lastFocus.focus(); }

  // ------------------------------------------------------------------ accessories
  function renderAccessories(reco) {
    var b = (state.focusSku && BY_SKU[state.focusSku]) || reco;
    var el = $("#bs-acc");
    var html = '<h2 id="bs-acc-title">Compatible accessories</h2>';
    if (!b) {
      html += '<p class="bs-note">Enter a size or tick a box to see mounting plates listed for it.</p>';
    } else {
      var plates = (b.plates || []).map(function (id) { return DATA.plates[id]; }).filter(Boolean);
      html += "<h3>Mounting plates for " + esc(b.sku) + "</h3>";
      if (plates.length) {
        html += '<p class="bs-note">Mounting plates PIM lists for this box (sold separately unless the box name says “with plate”).</p><div class="bs-acc-row">' +
          plates.map(function (p) {
            return '<div class="bs-acc-card">' + photo(p.image, p.name) + "<b>" + esc(p.sku) + "</b>" + esc(p.name) +
              "<br>Material: " + esc(p.material) + (p.size ? "<br>Size: " + esc(p.size[0] + " × " + p.size[1] + " mm") : "") + "</div>";
          }).join("") + "</div>";
      } else {
        html += '<p class="bs-note">No mounting plate SKU is listed for this box in our data – <a href="' + esc(mailto([b.sku], "Mounting plate")) + '">ask us</a>.</p>';
      }
    }
    html += "<h3>You may also need: cable glands</h3>" +
      '<p class="bs-note">Sorted by cable range. Our data does not say which gland fits which box, so check the box datasheet or ask us.</p>' +
      '<div class="bs-acc-row">' + DATA.glands.map(function (g) {
        return '<div class="bs-acc-card">' + photo(g.image, g.name) + "<b>" + esc(g.sku) + "</b>Cable range " + esc(g.cable_min + "–" + g.cable_max + " mm") + "</div>";
      }).join("") + "</div>";
    el.innerHTML = html;
  }

  // ------------------------------------------------------------------ other boxes
  function renderOther() {
    var groups = {};
    OTHER.forEach(function (b) { (groups[b.speciality_type] = groups[b.speciality_type] || []).push(b); });
    $("#bs-other-title").textContent = "Other Boxco boxes (" + OTHER.length + ") – terminal, push button and dual door boxes";
    $("#bs-other-body").innerHTML = '<p class="bs-note">These boxes are not covered by the filters above.</p>' +
      Object.keys(groups).sort().map(function (g) {
        return "<h3>" + esc(g) + " (" + groups[g].length + ')</h3><div class="bs-table-wrap"><table class="bs-table bs-table--other"><thead><tr>' +
          '<th scope="col"><span>Photo</span></th><th scope="col"><span>SKU</span></th><th scope="col"><span>Description</span></th><th scope="col"><span>External size (mm)</span></th>' +
          '<th scope="col"><span>Material</span></th><th scope="col"><span>Cover</span></th><th scope="col"><span>Operating temperature</span></th><th scope="col"><span>Datasheet</span></th></tr></thead><tbody>' +
          groups[g].sort(function (a, b) { return (a.volume || 0) - (b.volume || 0); }).map(function (b) {
            return '<tr><td class="bs-c-photo">' + photo(b.image, b.display_name) + '</td><td class="bs-c-sku">' + esc(b.sku) + "</td>" +
              '<td class="bs-c-series">' + esc(b.display_name) + '</td><td class="bs-c-size" data-label="External size">' + esc(fmtSize(b)) + "</td>" +
              '<td data-label="Material">' + esc(b.material_label) + '</td><td data-label="Cover">' + esc(b.cover_label) + "</td>" +
              '<td data-label="Operating temperature">' + esc(fmtTemp(b)) + '</td><td data-label="Datasheet">' + datasheetLink(b) + "</td></tr>";
          }).join("") + "</tbody></table></div>";
      }).join("");
  }

  // ------------------------------------------------------------------ ask us / mailto
  function answersText() {
    var lines = [];
    lines.push("- Where installed: " + (state.usage ? cap(state.usage) : "Any / not sure"));
    var fp = [state.L, state.W].filter(Boolean);
    lines.push("- Size (" + (state.sizeMode === "plate" ? "mounting area" : "outside size") + "): " +
      (fp.length ? fp.join(" x ") + " mm" : "not given") + (state.H ? ", height " + state.H + " mm" : ""));
    lines.push("- Lid: " + (state.closure === "screw" ? "Screw lid" : state.closure === "hinge" ? "Hinge and latch" : "Any"));
    lines.push("- Cover: " + (state.cover ? cap(state.cover) : "Any"));
    lines.push("- Material: " + (state.material === "pc" ? "Polycarbonate (PC)" : state.material === "abs" ? "ABS" : "Any"));
    if (state.hot) lines.push("- Operating temperature: above +70 °C");
    var w = state.wiz, P = PRESETS;
    function lab(q, id) { var o = (P[q] && P[q].options || []).filter(function (x) { return x.id === id; })[0]; return o ? o.label : null; }
    var wl = [];
    if (lab("where", w.where)) wl.push("Where: " + lab("where", w.where));
    if (lab("inside", w.inside)) wl.push("Inside: " + lab("inside", w.inside));
    if (lab("open", w.open)) wl.push("Opened: " + lab("open", w.open));
    if (lab("see", w.see)) wl.push("See inside: " + lab("see", w.see));
    if (lab("temp", w.temp)) wl.push("Temperature: " + lab("temp", w.temp));
    if (wl.length) lines.push("- Guided answers: " + wl.join("; "));
    return lines.join("\n");
  }
  function enquiryBody(skus, extra) {
    var reco = recommend(results());
    return "Hello Wellforces,\n\nI'm looking for a Boxco enclosure" + (extra ? " (" + extra + ")" : "") + ".\n\nMy answers:\n" + answersText() +
      "\n\nSelected SKUs: " + (skus && skus.length ? skus.join(", ") : "none") +
      (reco ? "\nRecommended by the selector: " + reco.sku : "") +
      "\n\n(Sent from the Boxco Enclosure Selector – draft)\n";
  }
  function mailto(skus, extra, msg, name) {
    var subject = "Boxco enclosure enquiry" + (skus && skus.length ? ": " + skus.join(", ") : "");
    var body = enquiryBody(skus, extra);
    if (msg) body = body.replace("My answers:", "Message:\n" + msg + "\n\nMy answers:");
    if (name) body += "\nName: " + name + "\n";
    return "mailto:" + ENQUIRY_EMAIL + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  }
  function askInline(skus) {
    return '<div class="bs-ask-inline"><span><b>Still not sure?</b> Ask us – we\'ll get back to you with advice.</span>' +
      '<a class="bs-btn" href="' + esc(mailto(skus)) + '">Ask us about ' + (skus && skus.length ? "these boxes" : "your enclosure") + "</a></div>";
  }
  function buildAsk() {
    $("#bs-ask").innerHTML = '<h2 id="bs-ask-title">Still not sure? Ask us</h2>' +
      "<p>Tell us what you need to fit inside and where the box will go. Your answers and ticked boxes are added for you.</p>" +
      '<div class="bs-ask-grid"><div>' +
      '<label for="bs-ask-name">Your name (optional)<input id="bs-ask-name" type="text" autocomplete="name"></label>' +
      '<label for="bs-ask-msg">Your question<textarea id="bs-ask-msg" placeholder="e.g. I need to fit a 24 V power supply, 4 relays and terminals on DIN rail, mounted outside."></textarea></label>' +
      '<a class="bs-btn bs-btn--primary" id="bs-ask-send" href="#">Email us</a>' +
      '<p class="bs-note" style="margin-top:8px">Opens your email app, addressed to ' + ENQUIRY_EMAIL + ".</p>" +
      '</div><div><span class="bs-note">What we\'ll include:</span><pre id="bs-ask-preview"></pre></div></div>';
    ["#bs-ask-name", "#bs-ask-msg"].forEach(function (s) { $(s).addEventListener("input", updateAsk); });
  }
  function updateAsk() {
    var msg = $("#bs-ask-msg").value.trim(), name = $("#bs-ask-name").value.trim();
    $("#bs-ask-send").setAttribute("href", mailto(state.ticked, null, msg, name));
    $("#bs-ask-preview").textContent = answersText() + "\nSelected SKUs: " + (state.ticked.length ? state.ticked.join(", ") : "none");
  }

  // ------------------------------------------------------------------ wizard
  var WQ = ["where", "inside", "open", "see", "temp"];
  function buildWizard() {
    $("#bs-wizard-questions").innerHTML = WQ.map(function (q, i) {
      var p = PRESETS[q];
      var opts = p.options.map(function (o) {
        return '<label class="bs-chip"><input type="radio" name="bs-wq-' + q + '" value="' + esc(o.id) + '"><span>' + esc(o.label) +
          (o.needs_confirmation ? ' <em class="bs-draft">' + DRAFT_TAG + "</em>" : "") + "</span></label>";
      }).join("");
      var extra = "";
      if (q === "inside") {
        extra = '<div class="bs-wq-dims" hidden><p class="bs-wq-num">Suggested minimum mounting plate (edit to suit) <span class="bs-draft">' + DRAFT_TAG + '</span></p><div class="bs-dims">' +
          '<label for="bs-wz-L">Length (mm)<input type="number" min="1" id="bs-wz-L" inputmode="numeric"></label>' +
          '<label for="bs-wz-W">Width (mm)<input type="number" min="1" id="bs-wz-W" inputmode="numeric"></label>' +
          '<label for="bs-wz-H">Height (mm)<input type="number" min="1" id="bs-wz-H" inputmode="numeric" placeholder="Any"></label></div></div>';
      }
      if (q === "where") extra = '<p class="bs-wq-note" data-note="where" hidden></p>';
      if (q === "open") extra = '<p class="bs-wq-num">' + esc(HELP.closure_reasoning ? HELP.closure_reasoning.text : "") + "</p>";
      return '<div class="bs-wq' + (i === 0 ? " is-current" : "") + '" data-q="' + q + '"><span class="bs-wq-num">Question ' + (i + 1) + " of 5</span>" +
        "<h3 id=\"bs-wq-h-" + q + '">' + esc(p.question) + "</h3>" + (p.help ? '<p class="bs-wq-num">' + esc(p.help) + "</p>" : "") +
        '<fieldset class="bs-options" aria-labelledby="bs-wq-h-' + q + '"><legend>' + esc(p.question) + "</legend>" + opts + "</fieldset>" + extra +
        '<div class="bs-wq-nav"><button type="button" class="bs-btn bs-btn--ghost bs-back"' + (i === 0 ? " disabled" : "") + '>Back</button>' +
        '<button type="button" class="bs-link-btn bs-skip">Skip</button>' +
        (i < WQ.length - 1 ? '<button type="button" class="bs-btn bs-next">Next</button>' : "") + "</div></div>";
    }).join("");

    WQ.forEach(function (q, i) {
      var box = root.querySelector('.bs-wq[data-q="' + q + '"]');
      box.querySelectorAll('input[type="radio"]').forEach(function (inp) {
        inp.addEventListener("change", function () { answer(q, inp.value); });
      });
      box.querySelector(".bs-back").addEventListener("click", function () { goStep(i - 1); });
      box.querySelector(".bs-skip").addEventListener("click", function () { answer(q, null); goStep(i + 1); });
      var nx = box.querySelector(".bs-next"); if (nx) nx.addEventListener("click", function () { goStep(i + 1); });
    });
    ["L", "W", "H"].forEach(function (k) {
      $("#bs-wz-" + k).addEventListener("input", function () { state[k] = num(this.value); state.sizeMode = "plate"; refreshWizardTicks(); update(); });
    });
    $("#bs-wizard-finish").addEventListener("click", finishWizard);
    $("#bs-wizard-close").addEventListener("click", function () { $("#bs-wizard").hidden = true; $("#bs-go-wizard").setAttribute("aria-expanded", "false"); $("#bs-go-wizard").focus(); });
    goStep(0);
  }
  function answer(q, id) {
    state.wiz[q] = id;
    var p = PRESETS[q], o = id ? p.options.filter(function (x) { return x.id === id; })[0] : null;
    var box = root.querySelector('.bs-wq[data-q="' + q + '"]');
    box.querySelectorAll('input[type="radio"]').forEach(function (inp) { inp.checked = inp.value === id; });
    if (q === "where") {
      state.usage = o && o.sets.usage || null;
      var note = box.querySelector('[data-note="where"]');
      note.hidden = !(o && o.note); note.textContent = o && o.note ? o.note : "";
    } else if (q === "inside") {
      var dims = box.querySelector(".bs-wq-dims");
      dims.hidden = !o;
      if (o) {
        state.sizeMode = "plate"; state.L = o.plate_min_mm[0]; state.W = o.plate_min_mm[1]; state.H = o.height_min_mm || null;
        $("#bs-wz-L").value = state.L; $("#bs-wz-W").value = state.W; $("#bs-wz-H").value = state.H || "";
      } else { state.L = state.W = state.H = null; }
    } else if (q === "open") {
      state.closure = o ? o.sets.closure : null;
    } else if (q === "see") {
      state.cover = o && o.sets.cover || null;
    } else if (q === "temp") {
      state.hot = !!(o && o.sets.hot);
    }
    state.shown = PAGE_SIZE;
    refreshWizardTicks();
    update();
  }
  function goStep(i) {
    i = Math.max(0, Math.min(WQ.length - 1, i));
    state.wiz.step = i;
    root.querySelectorAll(".bs-wq").forEach(function (el, j) { el.classList.toggle("is-current", j === i); });
    $("#bs-wizard").classList.toggle("is-last", i === WQ.length - 1);
    updateProgress();
    if (mqMobile.matches) { var h = root.querySelector('.bs-wq.is-current h3'); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: false }); } }
  }
  function updateProgress() {
    var answered = WQ.filter(function (q) { return state.wiz[q]; }).length;
    var mob = mqMobile.matches;
    var done = mob ? state.wiz.step + 1 : answered;
    $("#bs-progress-text").textContent = mob ? "Question " + (state.wiz.step + 1) + " of 5" : answered + " of 5 questions answered (you can skip any)";
    $("#bs-progress-fill").style.width = (done / 5 * 100) + "%";
  }
  // Top matches use the recommendation ordering, never the results-table sort.
  function wizardPicks() {
    var list = results();
    var ranked = recoRanked(list);
    return { list: list, reco: recommend(list), top: ranked.slice(0, 3) };
  }
  // Pre-tick the current top matches for comparison. Only ticks the wizard placed itself are replaced;
  // boxes the visitor ticked (or unticked) by hand stay as they are.
  function refreshWizardTicks() {
    if (!state.wiz.done) return;
    var p = wizardPicks();
    var manual = state.ticked.filter(function (s) { return state.wizTicks.indexOf(s) === -1; });
    var add = p.top.map(function (b) { return b.sku; })
      .filter(function (s) { return manual.indexOf(s) === -1 && state.unticked.indexOf(s) === -1; })
      .slice(0, Math.max(0, MAX_COMPARE - manual.length));
    state.ticked = manual.concat(add);
    state.wizTicks = add;
    state.focusSku = p.reco ? p.reco.sku : (p.top[0] && p.top[0].sku) || null;
  }
  function finishWizard() {
    state.wiz.done = true;
    refreshWizardTicks();
    update();   // renders the wizard result too
    var el = $("#bs-wizard-result");
    el.hidden = false;
    el.focus();
  }
  // Rebuilt on every update() once the wizard is finished, so the recommendation, top 3 and enquiry
  // link always follow the current answers and filters.
  function renderWizardResult() {
    if (!state.wiz.done) return;
    var p = wizardPicks(), list = p.list, reco = p.reco, top = p.top;
    var topSkus = top.map(function (b) { return b.sku; });
    var nTicked = topSkus.filter(function (s) { return state.ticked.indexOf(s) !== -1; }).length;
    var tickNote = nTicked === top.length ? (top.length === 1 ? "This box is" : "These " + top.length + " are") + " ticked for comparison."
      : nTicked ? nTicked + " of these are ticked for comparison, next to boxes you ticked yourself."
      : "Your own ticked boxes are kept in the compare bar; use “Compare these” to compare the matches above.";
    var el = $("#bs-wizard-result");
    var html = "<h3>Here's what we recommend</h3>";
    if (!list.length) {
      html += '<p>No box matches all your answers. Try skipping a question, or ask us.</p>';
    } else {
      html += reco ? recoCardHTML(reco, { noAlts: true }) :
        '<p class="bs-reco-empty">Add a size in question 2 for a single recommendation. Here are the smallest matches:</p>';
      html += '<div class="bs-top3-head"><h3 style="font-size:18px">Top ' + top.length + " matches (" + list.length + ' in total)</h3>' +
        '<button type="button" class="bs-btn bs-btn--primary" id="bs-wz-compare"' + (top.length < 2 ? " disabled" : "") + ">Compare these</button></div>" +
        '<div class="bs-top3">' + top.map(function (b) {
          return '<div class="bs-top3-card">' + photo(b.image, b.display_name) + "<div><b>" + esc(b.sku) + "</b>" +
            (reco && b.sku === reco.sku ? ' <span class="bs-tag-reco">Recommended</span>' : "") +
            "<br>" + esc(b.series_label) + " · " + esc(fmtSize(b)) + "<br>Mounting plate " + esc(fmtPlate(b)) +
            "<br>" + esc(b.material_label) + ", " + esc(b.cover) + " cover, " + esc(closureLabel(b).toLowerCase()) + "</div></div>";
        }).join("") + "</div>" +
        '<p class="bs-note" style="margin-top:10px">' + esc(tickNote) + ' Your answers are applied to the filters below – <a href="#bs-filters">adjust them</a> any time.</p>';
    }
    html += askInline(state.ticked);
    el.innerHTML = html;
    var c = $("#bs-wz-compare"); if (c) c.addEventListener("click", function () { openCompare(topSkus); });
  }

  // ------------------------------------------------------------------ main update
  function update() {
    syncFilterInputs();
    updateCounts();
    renderActive();
    var list = results();
    var reco = recommend(list);
    renderReco(list, reco);
    renderTable(list, reco);
    renderCompareBar();
    renderAccessories(reco);
    renderWizardResult();
    updateAsk();
    updateProgress();
  }

  // ------------------------------------------------------------------ events
  root.addEventListener("change", function (e) {
    var t = e.target;
    if (t.matches('input[type="checkbox"][data-sku]')) toggleTick(t.getAttribute("data-sku"), t.checked);
  });
  root.addEventListener("click", function (e) {
    var t = e.target.closest("[data-tick]");
    if (t) { toggleTick(t.getAttribute("data-tick")); return; }
    if (e.target.closest("[data-open-wizard]")) openWizard();
  });
  function openWizard() {
    var w = $("#bs-wizard"); w.hidden = false;
    $("#bs-go-wizard").setAttribute("aria-expanded", "true");
    w.scrollIntoView({ behavior: "smooth", block: "start" });
    var h = root.querySelector(".bs-wq.is-current h3"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }
  $("#bs-go-wizard").addEventListener("click", openWizard);
  $("#bs-go-filters").addEventListener("click", function () {
    $("#bs-filters").scrollIntoView({ behavior: "smooth", block: "start" });
    var first = root.querySelector('input[name="bs-f-usage"]'); if (first) first.focus({ preventScroll: true });
  });
  $("#bs-clear-all").addEventListener("click", function () {
    state.usage = state.closure = state.cover = state.material = null; state.hot = false;
    state.L = state.W = state.H = null; state.shown = PAGE_SIZE; update();
  });
  $("#bs-sort-select").addEventListener("change", function () {
    var p = this.value.split(":"); state.sort = { key: p[0], dir: +p[1] }; update();
  });
  $("#bs-compare-close").addEventListener("click", closeCompare);
  $("#bs-compare").addEventListener("click", function (e) { if (e.target === this) closeCompare(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#bs-compare").hidden) closeCompare(); });
  mqMobile.addEventListener ? mqMobile.addEventListener("change", function () { applyLayout(); updateProgress(); }) : null;

  // ------------------------------------------------------------------ boot
  function getJSON(url) { return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }); }
  Promise.all([getJSON("data/boxco_snapshot.json"), getJSON("help_copy.json"), getJSON("guided_presets.json")]).then(function (res) {
    DATA = res[0]; HELP = res[1]; PRESETS = res[2];
    DATA.boxes.forEach(function (b) { BY_SKU[b.sku] = b; (b.group === "main" ? MAIN : OTHER).push(b); });
    $("#bs-meta").textContent = "Draft built from PIM data on " + DATA.generated_at.slice(0, 10) + " · " + MAIN.length + " boxes in the selector, " + OTHER.length + " other boxes.";
    buildSteps(); buildHead(); buildAsk(); buildWizard(); renderOther();
    update();
    root.setAttribute("data-ready", "1");
  }).catch(function (err) {
    $("#bs-results").innerHTML = '<p class="bs-empty">The product data could not be loaded (' + esc(err.message) + "). Open this page through a local web server, e.g. <code>python3 -m http.server</code>.</p>";
  });
})();
