/* =========================================================
   MOON — логика отдельных страниц (по <body data-page="...">)
   ========================================================= */
(function () {
  const M = window.MOON;
  const { t, money } = M;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const page = document.body.dataset.page;

  /* ---------------- звёздное небо (главная) ---------------- */
  function stars(canvas) {
    const x = canvas.getContext("2d");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let pts = [];
    const size = () => {
      const dpr = Math.min(devicePixelRatio, 2);
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      pts = Array.from({ length: Math.round((canvas.width * canvas.height) / 9000) }, () => ({
        x: Math.random() * canvas.width, y: Math.random() * canvas.height,
        r: Math.random() * 1.1 * dpr + 0.2, p: Math.random() * 6.28, s: 0.4 + Math.random() * 1.4,
      }));
    };
    size();
    addEventListener("resize", size);
    (function draw(time) {
      x.clearRect(0, 0, canvas.width, canvas.height);
      x.fillStyle = "#e9e4d6";
      for (const s of pts) {
        x.globalAlpha = still ? 0.6 : 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(time * 0.001 * s.s + s.p));
        x.beginPath(); x.arc(s.x, s.y, s.r, 0, 6.28); x.fill();
      }
      if (!still) requestAnimationFrame(draw);
    })(0);
  }

  /* ---------------- ГЛАВНАЯ ---------------- */
  function home() {
    stars($("#stars"));
    const render = () => {
      $("#featured").innerHTML = M.PRODUCTS.filter((p) => p.tag).concat(M.PRODUCTS).filter((p, i, a) => a.indexOf(p) === i).slice(0, 4).map(M.cardHTML).join("");
      M.observeReveal();
    };
    render();
    M.onChange(render);

    // 3D-витрина: аватар сам меняет фигуры и вещи
    const stage = $("#studio");
    if (!window.Fit3D || !Fit3D.ok || !Fit3D.init($("#fitCanvas"), stage, { controls: false })) {
      stage.classList.add("no-3d");
      return;
    }
    const demo = [
      [{ gender: "f", height: 170, weight: 57, muscle: 50, shape: "hourglass" }, ["halo"], "bob"],
      [{ gender: "m", height: 182, weight: 78, muscle: 65, shape: "triangle" }, ["zenith", "regolith", "apogee"], "short"],
      [{ gender: "f", height: 164, weight: 62, muscle: 45, shape: "pear" }, ["eclipse", "orbit"], "long"],
      [{ gender: "m", height: 176, weight: 72, muscle: 55, shape: "rect" }, ["mare", "dune"], "wavy"],
      [{ gender: "f", height: 175, weight: 60, muscle: 40, shape: "rect" }, ["nocturne"], "bun"],
      [{ gender: "m", height: 178, weight: 92, muscle: 55, shape: "apple" }, ["crater", "kepler", "lunar"], "buzz"],
      [{ gender: "f", height: 166, weight: 56, muscle: 50, shape: "hourglass" }, ["aurora", "vega", "perigee"], "ponytail"],
    ];
    let i = 0;
    const label = $("#studioLabel");
    const step = () => {
      const [b, ids, hair] = demo[i % demo.length];
      Fit3D.setHairStyle(hair);
      const meas = Fit3D.setBody(avatarParams(b));
      const items = meas ? ids.map((id) => M.byId(id)).filter(Boolean).map((p) => ({ p, size: recommendSize(p, meas, b.gender) })) : [];
      Fit3D.setOutfit(items.map((x) => ({ product: x.p, girths: garmentGirths(x.p, x.size, b.gender) })));
      const shapeName = t("shape." + b.shape);
      label.innerHTML = `<b>${items.length ? items.map((x) => M.pName(x.p) + " · " + x.size).join(" + ") : "—"}</b><span>${shapeName} · ${b.height} ${t("fit.cm")} · ${b.weight} ${t("fit.kg")}</span>`;
      i++;
    };
    step();
    setInterval(step, 4200);
    M.onChange(() => { i = Math.max(0, i - 1); step(); });
  }

  /* ---------------- КАТАЛОГ ---------------- */
  function catalog() {
    let filter = M.param("cat") || "all";
    let sort = "new";
    let rise = M.param("rise") || "", sil = M.param("sil") || "";
    let gender = M.param("g") === "m" || M.param("g") === "f" ? M.param("g") : (M.body.set && M.body.gender === "m" ? "m" : "f");
    const render = () => {
      $$("#filters .chip").forEach((c) => c.classList.toggle("active", c.dataset.filter === filter));
      $$("#genderTabs button").forEach((b) => b.classList.toggle("active", b.dataset.g === gender));
      $('#filters [data-filter="dress"]').hidden = gender === "m";
      if (gender === "m" && filter === "dress") filter = "all";
      // у «Низа» — фильтры посадки и силуэта
      const sub = $("#subFilters");
      if (sub) {
        sub.hidden = filter !== "bottom";
        const own = M.PRODUCTS.filter((p) => p.gender === gender && p.fit && p.fit.type === "pants");
        const has = (k, v) => own.some((p) => p.fit[k] === v);
        sub.innerHTML = filter !== "bottom" ? "" : `
          <div class="subf"><span class="label">${t("pants.rise")}</span>${["", "low", "mid", "high"].filter((v) => !v || has("rise", v)).map((v) => `<button type="button" class="chip chip-sm ${rise === v ? "active" : ""}" data-rise="${v}">${v ? t("rise." + v) : t("filter.any")}</button>`).join("")}</div>
          <div class="subf"><span class="label">${t("pants.sil")}</span>${["", ...M.PANTS.silhouettes].filter((v) => !v || has("silhouette", v)).map((v) => `<button type="button" class="chip chip-sm ${sil === v ? "active" : ""}" data-sil="${v}">${v ? t("sil." + v) : t("filter.any")}</button>`).join("")}</div>`;
      }
      const pf = (p) => filter !== "bottom" || ((!rise || (p.fit && p.fit.rise === rise)) && (!sil || (p.fit && p.fit.silhouette === sil)));
      let list = M.PRODUCTS.filter((p) => p.gender === gender && (filter === "all" || p.cat === filter) && pf(p));
      if (sort === "asc") list = list.slice().sort((a, b) => a.usd - b.usd);
      if (sort === "desc") list = list.slice().sort((a, b) => b.usd - a.usd);
      $("#count").textContent = t("catalog.count", { n: list.length });
      $("#productGrid").innerHTML = list.map(M.cardHTML).join("");
      M.observeReveal();
    };
    $("#filters").addEventListener("click", (e) => {
      const b = e.target.closest(".chip");
      if (!b) return;
      filter = b.dataset.filter;
      history.replaceState(null, "", filter === "all" ? "catalog.html" : "catalog.html?cat=" + filter);
      render();
    });
    $("#sort").addEventListener("change", (e) => { sort = e.target.value; render(); });
    if ($("#subFilters")) $("#subFilters").addEventListener("click", (e) => {
      const b = e.target.closest("[data-rise],[data-sil]");
      if (!b) return;
      if (b.dataset.rise != null) rise = b.dataset.rise; else sil = b.dataset.sil;
      const q = new URLSearchParams(location.search);
      rise ? q.set("rise", rise) : q.delete("rise");
      sil ? q.set("sil", sil) : q.delete("sil");
      history.replaceState(null, "", "catalog.html?" + q);
      render();
    });
    $("#genderTabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-g]");
      if (!b) return;
      gender = b.dataset.g;
      const q = new URLSearchParams(location.search); q.set("g", gender);
      history.replaceState(null, "", "catalog.html?" + q);
      render();
    });
    render();
    M.onChange(render);
  }

  /* ---------------- ТОВАР ---------------- */
  function product() {
    const p = M.byId(M.param("id")) || null;
    let size = null;
    const render = () => {
      const box = $("#productView");
      if (!p) { box.innerHTML = `<p class="lead">${t("product.notFound")}</p><a class="btn btn-ghost" href="catalog.html">${t("product.back")}</a>`; return; }
      document.title = M.pName(p) + " — MOON";
      const rec = M.recommendFor(p);
      if (!size) size = rec.size;
      box.innerHTML = `
        <div class="pv-media reveal">${M.productSVG(p)}${p.tag ? `<span class="card-tag">${t("tag." + p.tag)}</span>` : ""}</div>
        <div class="pv-info reveal" style="--d:100ms">
          <nav class="crumbs"><a href="catalog.html">${t("product.back")}</a> / <a href="catalog.html?cat=${p.cat}">${t("cat." + p.cat)}</a></nav>
          <h1>${M.pName(p)}</h1>
          <p class="pv-price">${money(p.usd)}</p>
          <p class="pv-desc">${M.pDesc(p)}</p>
          ${p.fit && p.fit.type === "pants" ? pantsSpecHTML(p) : ""}
          <div class="field">
            <span class="label">${t("product.size")}</span>
            <div class="sizes" id="sizes">${p.sizes.map((s) => `<button type="button" data-s="${s}" class="${s === size ? "active" : ""}">${s}</button>`).join("")}</div>
            <p class="rec">${M.body.set ? `<span class="dot"></span>${t("product.rec", { s: rec.size })}` : `<a href="fitting.html?try=${p.id}">${t("product.recNone")} →</a>`}</p>
          </div>
          <div class="pv-actions">
            <button type="button" class="btn btn-primary" id="pvAdd">${t("card.add")} · ${money(p.usd)}</button>
            <a class="btn btn-ghost" href="fitting.html?try=${p.id}">${t("card.try")}</a>
          </div>
          <ul class="pv-perks">
            <li>${t("product.d1", { p: money(M.FREE_FROM) })}</li>
            <li>${t("product.d2")}</li>
            <li>${t("product.d3")}</li>
          </ul>
        </div>`;
      $("#sizes").addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        size = b.dataset.s;
        $$("#sizes button").forEach((x) => x.classList.toggle("active", x === b));
      });
      $("#pvAdd").addEventListener("click", () => M.addToCart(p.id, size));
      const same = M.PRODUCTS.filter((x) => x !== p && x.gender === p.gender);
      const related = same.filter((x) => x.cat === p.cat).concat(same.filter((x) => x.cat !== p.cat)).slice(0, 4);
      $("#related").innerHTML = related.map(M.cardHTML).join("");
      M.observeReveal();
    };
    render();
    M.onChange(render);
  }

  // посадка, силуэт и длина брюк — с пояснением, что это значит на теле
  function pantsSpecHTML(p, meas) {
    const f = p.fit;
    const row = (k, v, d) => `<div class="ps-row"><span>${t(k)}</span><div><b>${v}</b><small>${d}</small></div></div>`;
    const below = meas ? ` · ${t("rise.below", { n: M.riseBelowWaist(p, meas) })}` : "";
    return `<div class="pants-spec">
      ${row("pants.rise", t("rise." + f.rise), t("rise." + f.rise + "D") + below)}
      ${row("pants.sil", t("sil." + f.silhouette), t("sil." + f.silhouette + "D"))}
      ${row("pants.len", t("len." + f.length), t("len." + f.length + "D"))}
    </div>`;
  }

  /* ---------------- 3D-ПРИМЕРКА ---------------- */
  const MEAS_KEYS = ["bust", "underbust", "waist", "hips", "neck", "shoulder", "backLength", "armLength", "upperarm", "wrist", "thigh", "knee", "calf", "ankle", "inseam"];

  // обхваты изделия размера size: размерная сетка + припуски вещи
  function garmentGirths(p, size, gender) {
    const chart = M.SIZE_CHART[gender === "m" ? "m" : "f"][size], ease = (p.fit && p.fit.ease) || {};
    const out = {};
    for (const k of Object.keys(ease)) if (chart[k] != null) out[k] = chart[k] + ease[k];
    return out;
  }
  function recommendSize(p, meas, gender) {
    for (const s of p.sizes) if (!M.sizeFit(p, s, meas, gender).tight) return s;
    return p.sizes[p.sizes.length - 1];
  }
  const avatarParams = (b) => ({
    gender: b.gender, height: b.height, weight: b.weight,
    muscle: (b.muscle ?? 50) / 100, cup: (b.cup ?? 50) / 100, shape: b.shape, overrides: b.overrides || {},
  });

  function fitting() {
    const body = M.body;
    body.muscle ??= 50; body.cup ??= 50; body.overrides ||= {};
    for (const k of Object.keys(body.overrides)) if (M.checkMeas(k, body.overrides[k]).error) delete body.overrides[k]; body.tone ||= "#d9b59a"; body.hair ||= "#3b2619";
    if (!body.av2) { if (body.hairStyle === "bun") body.hairStyle = "long"; body.av2 = 1; } // новый аватар: по умолчанию длинные волосы
    body.hairStyle ||= body.gender === "m" ? "short" : "long";
    body.shoes ||= "sneakers";
    const F = window.Fit3D;
    // комплект: по одной вещи на категорию; размер следует за рекомендацией, пока его не выбрали вручную
    const SLOTS = ["top", "bottom", "dress", "outer"];
    const sel = {};
    let active = null;
    const tried0 = M.byId(M.param("try"));
    // вещь из каталога надевается на аватар своего пола
    if (tried0 && tried0.gender && tried0.gender !== body.gender) {
      body.gender = tried0.gender; body.overrides = {};
      body.height = body.gender === "m" ? 180 : 168; body.weight = body.gender === "m" ? 76 : 58;
      body.hairStyle = body.gender === "m" ? "short" : "long";
    }
    const fits = (x) => !x.gender || x.gender === body.gender;
    if (tried0 && fits(tried0)) { sel[tried0.cat] = { p: tried0, size: null, chosen: false }; active = tried0.cat; }
    (M.param("with") || "").split(",").map((id) => M.byId(id)).filter((x) => x && fits(x)).forEach((x) => { sel[x.cat] = { p: x, size: null, chosen: false }; });
    let meas = null;      // итоговые мерки: введённые клиентом + рассчитанные по аватару
    let avatarMeas = null; // что реально получилось на 3D-аватаре
    const measErr = {};   // поля с ошибкой: { k: { raw, error, min, max } }
    const tools = { fitmap: false, avatar: true, rotate: true };

    /* --- парсер мерок ---
       Источник правды — то, что ввёл клиент. Аватар ограничен диапазоном модели MakeHuman
       и при крайних мерках может не дотянуть, поэтому размер и ТЗ считаются по введённым значениям. */
    const parseMeasurements = () => {
      const values = { ...(avatarMeas || {}) }, source = {};
      MEAS_KEYS.forEach((k) => (source[k] = "auto"));
      for (const [k, v] of Object.entries(body.overrides)) {
        const c = M.checkMeas(k, v);
        if (c.error) { delete body.overrides[k]; continue; } // старые некорректные значения из localStorage
        values[k] = c.value; source[k] = "manual";
      }
      values.height = body.height;
      return { values, source };
    };
    // насколько аватар отстаёт от введённой мерки, см (больше 2 см — показываем)
    const avatarGap = (k) => (avatarMeas && body.overrides[k] != null ? Math.round((avatarMeas[k] - body.overrides[k]) * 10) / 10 : 0);

    /* --- вкладки --- */
    const showTab = (name) => {
      $$(".panel-tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      $$("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== name));
    };
    $(".panel-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
    if (active) showTab("garment");

    const fillSelect = () => {
      const own = M.PRODUCTS.filter(fits);
      $("#outfit").innerHTML = SLOTS.filter((c) => own.some((x) => x.cat === c)).map((c) => `<div class="slot" data-slot="${c}">
          <label><span class="label">${t("cat." + c)}</span><output data-rec></output></label>
          <select data-slot-select="${c}"><option value="">${t("fit.noneItem")}</option>${own.filter((x) => x.cat === c).map((x) => `<option value="${x.id}">${M.pName(x)} · ${money(x.usd)}</option>`).join("")}</select>
          <div class="sizes" data-sizes hidden></div><p class="muted small" data-intl></p>
          <div data-pants hidden></div>
        </div>`).join("");
      SLOTS.forEach((c) => { const el = $(`[data-slot-select="${c}"]`); if (el) el.value = sel[c] ? sel[c].p.id : ""; });
    };

    const syncControls = () => {
      $("#height").value = $("#heightNum").value = body.height;
      $("#weight").value = $("#weightNum").value = body.weight;
      $("#muscle").value = body.muscle;
      $("#cup").value = body.cup;
      $("#muscleOut").textContent = body.muscle + "%";
      $("#cupOut").textContent = body.cup + "%";
      $("#cupField").hidden = body.gender === "m";
      $$("#fitForm [data-name]").forEach((g) => $$("button", g).forEach((b) => b.classList.toggle("active", b.dataset.value === body[g.dataset.name])));
      $$("#tones button").forEach((b) => b.classList.toggle("active", b.dataset.tone === body.tone));
      $$("#hairs button").forEach((b) => b.classList.toggle("active", b.dataset.hair === body.hair));

    };

    /* --- таблица мерок --- */
    // главное для брюк: рост, талия, бёдра, длина по внутреннему шву — с подсказками, как снимать
    const KEY_MEAS = ["height", "waist", "hips", "inseam"];
    const errText = (e) => t("meas.err." + e.error, { min: e.min, max: e.max });
    const renderProfile = () => {
      const box = $("#measProfile");
      if (!box || !meas) return;
      const pr = M.figureProfile(meas, body.gender), chk = M.validateMeas(meas);
      const tags = pr.tags.map((x) => `<span class="pf-tag">${t("profile." + x)}</span>`).join("") || `<span class="pf-tag pf-std">${t("profile.std")}</span>`;
      const notes = [];
      if (pr.outOfGrid) notes.push(t("profile.outOfGrid"));
      if (pr.split) notes.push(t("profile.splitD"));
      if (pr.lengthAdjust) notes.push(t("profile.lengthD"));
      chk.warnings.forEach((w) => notes.push(t("meas.warn." + w.code)));
      box.innerHTML = `<div class="pf-tags">${tags}</div>${notes.map((n) => `<p class="pf-note">${n}</p>`).join("")}`;
    };
    const renderMeas = () => {
      if (!meas) return;
      const row = (k, key) => {
        const hint = key ? `<small class="meas-hint">${t("hint." + k)}</small>` : "";
        const [lo, hi] = M.MEAS_RANGE[k] || [10, 200];
        if (k === "height") return `<label class="meas-row key"><span>${t("meas.height")}${hint}</span>
          <span class="meas-in"><input type="number" step="1" min="140" max="210" data-h value="${body.height}" /> <small>${t("fit.cm")}</small></span></label>`;
        const err = measErr[k], custom = body.overrides[k] != null;
        const v = err ? err.raw : custom ? body.overrides[k] : Math.round(meas[k] * 2) / 2;
        const gap = !err && Math.abs(avatarGap(k)) > 2 ? `<small class="meas-hint meas-gap">${t("meas.avatarGap", { n: Math.round(avatarMeas[k]) })}</small>` : "";
        const msg = err ? `<small class="meas-hint meas-err">${errText(err)}</small>` : "";
        return `<label class="meas-row ${custom ? "custom" : ""} ${key ? "key" : ""} ${err ? "invalid" : ""}">
          <span>${t("meas." + k)}${hint}${msg}${gap}</span>
          <span class="meas-in"><input type="number" inputmode="decimal" step="0.5" min="${lo}" max="${hi}" data-k="${k}" value="${v}" aria-invalid="${!!err}" /> <small>${t("fit.cm")}</small>
          ${custom || err ? `<button type="button" class="meas-x" data-x="${k}" aria-label="auto">×</button>` : ""}</span>
        </label>`;
      };
      // не перерисовываем поле, в котором клиент сейчас печатает
      const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest("#measTable input");
      const fk = focused && (focused.dataset.k || (focused.dataset.h != null ? "h" : null)), caret = focused && focused.value;
      $("#measTable").innerHTML = `<div class="meas-gt">${t("meas.keyTitle")}</div>` + KEY_MEAS.map((k) => row(k, true)).join("") +
        `<div class="meas-gt">${t("meas.allTitle")}</div>` + MEAS_KEYS.filter((k) => !KEY_MEAS.includes(k)).map((k) => row(k, false)).join("");
      if (fk) { const el = $(fk === "h" ? "#measTable input[data-h]" : `#measTable input[data-k="${fk}"]`); if (el) { el.value = caret; el.focus(); } }
      renderProfile();
    };
    // ввод мерки: проверка диапазона → в overrides → пересборка аватара
    const applyMeasInput = (inp, now) => {
      const k = inp.dataset.k;
      if (inp.value.trim() === "") { delete measErr[k]; delete body.overrides[k]; M.saveBody(); rebuild(now); return; }
      const c = M.checkMeas(k, inp.value);
      if (c.error) {
        measErr[k] = { raw: inp.value, ...c };
        inp.closest(".meas-row").classList.add("invalid");
        if (now) renderMeas();
        return; // некорректное значение не трогает ни аватар, ни размер
      }
      delete measErr[k];
      inp.closest(".meas-row").classList.remove("invalid");
      if (body.overrides[k] === c.value && !now) return;
      body.overrides[k] = c.value;
      M.saveBody();
      rebuild(now);
    };
    // пока печатают — аватар обновляется с задержкой; по Enter/уходу с поля — сразу
    let measT = 0;
    $("#measTable").addEventListener("input", (e) => {
      const inp = e.target.closest("input[data-k]");
      if (!inp) return;
      clearTimeout(measT);
      measT = setTimeout(() => applyMeasInput(inp, false), 350);
    });
    $("#measTable").addEventListener("change", (e) => {
      clearTimeout(measT);
      const h = e.target.closest("input[data-h]");
      if (h) { body.height = clamp(Math.round(+h.value) || body.height, 140, 210); M.saveBody(); syncControls(); rebuild(true); return; }
      const inp = e.target.closest("input[data-k]");
      if (inp) applyMeasInput(inp, true);
    });
    $("#measTable").addEventListener("click", (e) => {
      const b = e.target.closest("[data-x]");
      if (!b) return;
      e.preventDefault();
      delete body.overrides[b.dataset.x];
      delete measErr[b.dataset.x];
      M.saveBody();
      rebuild(true);
    });
    $("#measReset").addEventListener("click", () => { body.overrides = {}; Object.keys(measErr).forEach((k) => delete measErr[k]); M.saveBody(); rebuild(true); });

    /* --- ТЗ для швеи: JSON --- */
    const currentSpec = () => {
      if (!meas) return null;
      const { source } = parseMeasurements();
      const items = SLOTS.filter((c) => sel[c] && sel[c].size).map((c) => ({ p: sel[c].p, size: sel[c].size, tailor: !!sel[c].tailor }));
      return M.buildOrderSpec({ body, meas, source, items });
    };
    $("#specExport").addEventListener("click", async () => {
      const spec = currentSpec();
      if (!spec) return;
      if (Object.keys(measErr).length) { M.toast(t("spec.fixErrors")); showTab("meas"); return; }
      try {
        const r = await M.submitSpec(spec);
        M.toast(t(r.sent ? "spec.sent" : "spec.saved"));
      } catch (err) { M.toast(t("spec.fail")); }
    });
    $("#specCopy").addEventListener("click", async () => {
      const spec = currentSpec();
      if (!spec) return;
      try { await navigator.clipboard.writeText(JSON.stringify(spec, null, 2)); M.toast(t("spec.copied")); }
      catch { M.downloadJSON(spec, "moon-spec.json"); M.toast(t("spec.saved")); }
    });

    /* --- размер и таблица посадки --- */
    const renderGarment = () => {
      const g = body.gender === "m" ? "m" : "f";
      if (!sel[active]) active = SLOTS.filter((c) => sel[c]).pop() || null;
      const list = [];
      let sum = 0;
      for (const c of SLOTS) {
        const box = $(`.slot[data-slot="${c}"]`), s = sel[c];
        if (!box) continue;
        box.classList.toggle("active", c === active);
        const sz = $("[data-sizes]", box);
        sz.hidden = !s || !meas;
        if (!s || !meas) { $("[data-rec]", box).textContent = ""; $("[data-intl]", box).textContent = ""; if (s) sum += s.p.usd; continue; }
        const rec = recommendSize(s.p, meas, body.gender);
        if (!s.chosen || !s.size || !s.p.sizes.includes(s.size)) s.size = rec;
        $("[data-rec]", box).textContent = t("fit.recSize", { s: rec });
        sz.innerHTML = s.p.sizes.map((x) => `<button type="button" data-s="${x}" class="${x === s.size ? "active" : ""} ${x === rec ? "rec" : ""}">${x}</button>`).join("");
        const ch = M.SIZE_CHART[g][s.size], hr = M.SIZE_HEIGHT[g];
        $("[data-intl]", box).textContent = `${s.size} = RU ${ch.ru} · EU ${ch.eu} · US ${ch.us} · ${t("fit.height").toLowerCase()} ${hr[0]}–${hr[1]} ${t("fit.cm")}`;
        sum += s.p.usd;
        const item = { product: s.p, girths: garmentGirths(s.p, s.size, body.gender) };
        const pb = $("[data-pants]", box), isPants = s.p.fit && s.p.fit.type === "pants";
        pb.hidden = !isPants;
        if (isPants) {
          const hem = M.pantsHem(s.p, s.size, meas, body.gender, { shoes: body.shoes, tailor: !!s.tailor });
          const std = M.pantsHem(s.p, s.size, meas, body.gender, { shoes: body.shoes });
          const tl = M.pantsHem(s.p, s.size, meas, body.gender, { shoes: body.shoes, tailor: true });
          s.inseam = s.tailor ? hem.inseam : null;
          item.length = { inseam: hem.inseam, drop: hem.drop };
          pb.innerHTML = pantsSpecHTML(s.p, meas) + `<div class="hem-box">
            <span class="label">${t("hem.title")}</span>
            <div class="seg seg-sm" data-hem>
              <button type="button" data-tailor="0" class="${s.tailor ? "" : "active"}">${t("hem.std", { n: std.inseam })}</button>
              <button type="button" data-tailor="1" class="${s.tailor ? "active" : ""}">${t("hem.tailor", { n: tl.inseam })}</button>
            </div>
            <p class="hem-note hem-${hem.status}"><span class="dot"></span>${t("hem." + hem.status, { n: hem.amount })}</p>
            <p class="muted small">${t("hem.legs", { b: hem.body, g: hem.inseam, s: t("shoes." + body.shoes).toLowerCase() })}</p>
          </div>`;
        }
        list.push(item);
      }
      if (F) F.setOutfit(list);
      const out = { size: "—", fit: "—" }, a = sel[active];
      $("#fitTable").hidden = !(a && meas);
      if (a && meas) {
        const f = M.sizeFit(a.p, a.size, meas, body.gender);
        const cls = (e) => (e < 0 ? "e-tight" : e < 3 ? "e-snug" : e < 14 ? "e-ok" : "e-loose");
        $("#fitTable").innerHTML = `<div class="ft-title">${M.pName(a.p)} · ${a.size}</div><div class="ft-head"><span>${t("ft.measure")}</span><span>${t("ft.body")}</span><span>${t("ft.garment")}</span><span>${t("ft.ease")}</span></div>` +
          f.rows.concat(f.info || []).map((r) => `<div class="ft-row"><span>${t("meas." + r.key)}${r.rise ? ` <small class="muted">· ${t("rise." + r.rise).toLowerCase()}</small>` : ""}</span><span>${r.body.toFixed(1)}</span><span>${r.garment.toFixed(1)}</span><span class="${r.info ? (Math.abs(r.ease) <= 2.5 ? "e-ok" : r.ease < 0 ? "e-snug" : "e-loose") : cls(r.ease)}">${r.ease > 0 ? "+" : ""}${r.ease.toFixed(1)}</span></div>`).join("");
        if (f.hem) {
          const h = M.pantsHem(a.p, a.size, meas, body.gender, { shoes: body.shoes, tailor: !!a.tailor });
          $("#fitTable").innerHTML += `<div class="ft-row ft-wide"><span>${t("hem.bottom")}</span><span class="hem-${h.status}">${t("hem." + h.status + "S", { n: h.amount })}</span></div>`;
        }
        out.size = a.size;
        out.fit = t("fit." + (f.tight ? "tight" : f.fit));
      }
      $("#sizeOut").textContent = out.size;
      $("#fitOut").textContent = out.fit;
      $("#hudS").textContent = out.size;
      const chosen = SLOTS.filter((c) => sel[c]), btn = $("#addTried");
      btn.disabled = !chosen.length;
      btn.textContent = !chosen.length ? t("fit.choose") : chosen.length === 1 ? t("fit.add", { s: sel[chosen[0]].size || "", p: money(sum) }) : t("fit.addOutfit", { n: chosen.length, p: money(sum) });
    };

    /* --- пересборка аватара (с ограничением частоты) --- */
    let pending = false, lastBuild = 0;
    function rebuild(now) {
      if (pending && !now) return;
      pending = true;
      const run = () => {
        pending = false;
        lastBuild = performance.now();
        if (F && F.ok) avatarMeas = F.setBody(avatarParams(body));
        meas = avatarMeas ? { ...avatarMeas, ...parseMeasurements().values } : null;
        if (meas) { body.meas = MEAS_KEYS.concat(["height", "rise", "ankleHeight"]).reduce((o, k) => ((o[k] = meas[k]), o), {}); M.saveBody(); }
        $("#bmiOut").textContent = (meas ? meas.weight : body.weight) + " " + t("fit.kg");
        $("#hudH").textContent = body.height;
        $("#hudW").textContent = body.weight;
        renderMeas();
        renderGarment();
      };
      const wait = Math.max(0, 70 - (performance.now() - lastBuild));
      now ? run() : setTimeout(() => requestAnimationFrame(run), wait);
    }

    const bindRange = (id, key, numId) => {
      const r = $(id), n = numId && $(numId);
      r.addEventListener("input", () => { body[key] = +r.value; if (n) n.value = r.value; syncControls(); M.saveBody(); rebuild(); });
      if (n) n.addEventListener("change", () => { const v = clamp(+n.value || +r.min, +r.min, +r.max); body[key] = v; syncControls(); M.saveBody(); rebuild(true); });
    };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    bindRange("#height", "height", "#heightNum");
    bindRange("#weight", "weight", "#weightNum");
    bindRange("#muscle", "muscle");
    bindRange("#cup", "cup");

    $$("#fitForm [data-name]").forEach((group) => group.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      body[group.dataset.name] = b.dataset.value;
      if (group.dataset.name === "shoes") { if (F) F.setShoes(body.shoes); M.saveBody(); syncControls(); renderGarment(); return; }
      if (group.dataset.name === "gender") {
        body.height = b.dataset.value === "m" ? 180 : 168;
        body.weight = b.dataset.value === "m" ? 76 : 58;
        body.overrides = {};
        body.hairStyle = b.dataset.value === "m" ? "short" : "long";
        SLOTS.forEach((k) => { if (sel[k] && !fits(sel[k].p)) delete sel[k]; }); // вещи другого пола снимаются
        fillSelect();
      }
      if (F) F.setHairStyle(body.hairStyle);
      M.saveBody();
      syncControls();
      rebuild(true);
    }));
    $("#tones").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      body.tone = b.dataset.tone;
      M.saveBody();
      syncControls();
      if (F) F.setTone(body.tone);
    });
    $("#hairs").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      body.hair = b.dataset.hair;
      M.saveBody();
      syncControls();
      if (F) F.setHair(body.hair);
    });
    $("#outfit").addEventListener("change", (e) => {
      const s = e.target.closest("[data-slot-select]");
      if (!s) return;
      const c = s.dataset.slotSelect, p = s.value ? M.byId(s.value) : null;
      if (p) sel[c] = { p, size: null, chosen: false }; else delete sel[c];
      // платье заменяет верх и низ, и наоборот
      if (p && c === "dress") { delete sel.top; delete sel.bottom; }
      if (p && (c === "top" || c === "bottom")) delete sel.dress;
      SLOTS.forEach((k) => { const el = $(`[data-slot-select="${k}"]`); if (el) el.value = sel[k] ? sel[k].p.id : ""; });
      if (p) active = c;
      const ids = SLOTS.filter((k) => sel[k]).map((k) => sel[k].p.id);
      history.replaceState(null, "", ids.length ? "fitting.html?try=" + ids[0] + (ids.length > 1 ? "&with=" + ids.slice(1).join(",") : "") : "fitting.html");
      renderGarment();
    });
    $("#outfit").addEventListener("click", (e) => {
      const box = e.target.closest(".slot");
      if (!box || e.target.closest("select")) return;
      const c = box.dataset.slot, b = e.target.closest("[data-s]"), tb = e.target.closest("[data-tailor]");
      if (!sel[c]) return;
      if (b) { sel[c].size = b.dataset.s; sel[c].chosen = true; }
      if (tb) sel[c].tailor = tb.dataset.tailor === "1";
      active = c;
      renderGarment();
    });
    $("#addTried").addEventListener("click", () => SLOTS.forEach((c) => sel[c] && M.addToCart(sel[c].p.id, sel[c].size, 1, { inseam: sel[c].inseam || null })));

    /* --- инструменты студии --- */
    const syncTools = () => {
      $$(".studio-tools [data-tool]").forEach((b) => { if (b.dataset.tool in tools) b.setAttribute("aria-pressed", tools[b.dataset.tool]); });
      $("#legend").hidden = !tools.fitmap;
    };
    $(".studio-tools").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tool]");
      if (!b || !F) return;
      const k = b.dataset.tool;
      if (k === "reset") { tools.rotate = false; F.setAutoRotate(false); F.resetCamera(); }
      else {
        tools[k] = !tools[k];
        if (k === "fitmap") F.setFitMap(tools.fitmap);
        if (k === "avatar") F.setAvatarVisible(tools.avatar);
        if (k === "rotate") F.setAutoRotate(tools.rotate);
      }
      syncTools();
    });
    $("#views").addEventListener("click", (e) => {
      const b = e.target.closest("[data-view]");
      if (!b || !F) return;
      F.setView(b.dataset.view);
      tools.rotate = false;
      $$("#views button").forEach((x) => x.classList.toggle("active", x === b));
      syncTools();
    });

    fillSelect();
    syncControls();
    const ok = F && F.ok && F.init($("#fitCanvas"), $("#studio"));
    if (!ok) $("#fitFallback").hidden = false;
    else { F.setTone(body.tone); F.setHair(body.hair); F.setHairStyle(body.hairStyle); F.setShoes(body.shoes); }
    rebuild(true);
    syncTools();
    M.onChange(() => { fillSelect(); renderMeas(); renderGarment(); });
  }

  /* ---------------- КОРЗИНА ---------------- */
  function lineHTML(l, i, compact) {
    const p = M.byId(l.id);
    return `
    <div class="line-item">
      <a href="product.html?id=${p.id}" class="thumb">${M.productSVG(p)}</a>
      <div class="line-main">
        <a href="product.html?id=${p.id}"><h3>${M.pName(p)}</h3></a>
        <small>${t("product.size")} ${l.size}${l.inseam ? " · " + t("cart.hemmed", { n: l.inseam }) : ""}${compact ? " · " + l.qty + " " + t("cart.pcs") : " · " + money(p.usd)}</small>
        ${compact ? "" : `<div class="qty"><button type="button" data-dec="${i}" aria-label="−">−</button><span>${l.qty}</span><button type="button" data-inc="${i}" aria-label="+">+</button></div>`}
      </div>
      <div class="line-right">
        <span class="line-price">${money(p.usd * l.qty)}</span>
        ${compact ? "" : `<button type="button" class="remove" data-rm="${i}">${t("cart.remove")}</button>`}
      </div>
    </div>`;
  }

  function promoBox(onApply) {
    return {
      html: `<form class="promo" id="promoForm"><input id="promoIn" placeholder="${t("cart.promo")}" autocomplete="off" /><button type="submit">${t("cart.apply")}</button></form>`,
      bind() {
        $("#promoForm").addEventListener("submit", (e) => {
          e.preventDefault();
          const ok = $("#promoIn").value.trim().toUpperCase() === "MOON10";
          M.promo = ok ? 0.1 : 0;
          M.toast(t(ok ? "cart.promoOk" : "cart.promoBad"));
          onApply();
        });
      },
    };
  }

  function cartPage() {
    const render = () => {
      const box = $("#cartView");
      const cart = M.cart;
      if (!cart.length) {
        box.innerHTML = `<div class="empty reveal"><div class="empty-moon"></div><h2>${t("cart.empty")}</h2><p class="muted">${t("cart.emptyText")}</p><a href="catalog.html" class="btn btn-primary">${t("nav.catalog")}</a></div>`;
        M.observeReveal();
        return;
      }
      const tt = M.totals();
      const left = M.FREE_FROM - (tt.sub - tt.disc);
      const pb = promoBox(render);
      box.innerHTML = `
        <div class="cart-lines">${cart.map((l, i) => lineHTML(l, i, false)).join("")}
          <a href="catalog.html" class="back-link">← ${t("cart.continue")}</a></div>
        <aside class="summary">
          <h2>${t("cart.summary")}</h2>
          <div class="free-bar"><span style="width:${Math.min(100, ((tt.sub - tt.disc) / M.FREE_FROM) * 100)}%"></span></div>
          <p class="small muted">${left > 0 ? t("cart.freeLeft", { p: money(left) }) : t("cart.freeOk")}</p>
          ${pb.html}
          <div class="sum-rows">
            <div><span class="muted">${t("cart.items")} (${tt.count})</span><span>${money(tt.sub)}</span></div>
            ${tt.disc ? `<div><span class="muted">${t("cart.discount")}</span><span>−${money(tt.disc)}</span></div>` : ""}
            <div><span class="muted">${t("cart.delivery")}</span><span class="muted">${t("cart.later")}</span></div>
            <div class="grand"><span>${t("cart.total")}</span><strong>${money(tt.total)}</strong></div>
          </div>
          <a href="checkout.html" class="btn btn-primary full">${t("cart.checkout")}</a>
        </aside>`;
      pb.bind();
    };
    $("#cartView").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const cart = M.cart;
      if (b.dataset.inc) cart[+b.dataset.inc].qty++;
      else if (b.dataset.dec) { const l = cart[+b.dataset.dec]; if (--l.qty < 1) cart.splice(+b.dataset.dec, 1); }
      else if (b.dataset.rm) cart.splice(+b.dataset.rm, 1);
      else return;
      M.saveCart();
      render();
    });
    render();
    M.onChange(render);
  }

  /* ---------------- ОФОРМЛЕНИЕ ---------------- */
  function checkout() {
    const delKey = () => $('input[name="delivery"]:checked').value;
    const renderPrices = () => {
      const sub = M.totals().sub;
      $$("[data-dprice]").forEach((el) => {
        const usd = M.DELIVERY[el.dataset.dprice];
        el.textContent = !usd || sub >= M.FREE_FROM ? t("free") : money(usd);
      });
    };
    const renderSummary = () => {
      const cart = M.cart;
      const tt = M.totals(delKey());
      const pb = promoBox(renderSummary);
      $("#summary").innerHTML = `
        <h2>${t("co.yourOrder")}</h2>
        ${cart.length ? cart.map((l, i) => lineHTML(l, i, true)).join("") : `<p class="muted">${t("co.emptyCart")}</p>`}
        ${pb.html}
        <div class="sum-rows">
          <div><span class="muted">${t("cart.items")}</span><span>${money(tt.sub)}</span></div>
          ${tt.disc ? `<div><span class="muted">${t("cart.discount")}</span><span>−${money(tt.disc)}</span></div>` : ""}
          <div><span class="muted">${t("cart.delivery")}</span><span>${tt.del ? money(tt.del) : t("free")}</span></div>
          <div class="grand"><span>${t("cart.total")}</span><strong>${money(tt.total)}</strong></div>
        </div>`;
      pb.bind();
      renderPrices();
    };
    $$('input[name="delivery"]').forEach((r) => r.addEventListener("change", () => {
      $("#addrField").hidden = delKey() === "pickup";
      renderSummary();
    }));
    $$('input[name="pay"]').forEach((r) => r.addEventListener("change", () => {
      $("#cardFields").hidden = $('input[name="pay"]:checked').value !== "card";
    }));
    $("#cCard").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim(); });
    $("#cExp").addEventListener("input", (e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 4); e.target.value = v.length > 2 ? v.slice(0, 2) + "/" + v.slice(2) : v; });
    $("#cPhone").addEventListener("focus", (e) => { if (!e.target.value) e.target.value = "+998 "; });

    $("#checkoutForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const req = ["#cName", "#cPhone"];
      if (delKey() !== "pickup") req.push("#cAddr");
      if ($('input[name="pay"]:checked').value === "card") req.push("#cCard", "#cExp", "#cCvc");
      let bad = false;
      req.forEach((s) => { const el = $(s); const empty = el.value.trim().length < 2; el.classList.toggle("invalid", empty); bad = bad || empty; });
      $("#formError").hidden = !bad;
      if (bad) { $(".invalid").focus(); return; }
      if (!M.cart.length) { M.toast(t("co.emptyCart")); return; }
      const tt = M.totals(delKey());
      M.store.set("moon-last-order", {
        num: "MOON-" + Math.floor(10000 + Math.random() * 89999),
        name: $("#cName").value.trim().split(" ")[0],
        phone: $("#cPhone").value.trim(),
        totalUsd: tt.total,
        delivery: delKey(),
      });
      M.cart = [];
      M.promo = 0;
      location.href = "success.html";
    });
    renderSummary();
    M.onChange(renderSummary);
  }

  /* ---------------- ГОТОВО ---------------- */
  function success() {
    const o = M.store.get("moon-last-order", null);
    const render = () => {
      if (!o) { $("#okText").textContent = t("ok.none"); $("#okCard").hidden = true; return; }
      $("#okText").textContent = t("ok.text", { name: o.name, phone: o.phone });
      const dn = { courier: "co.courier", pickup: "co.pickup", post: "co.post" }[o.delivery];
      $("#okCard").innerHTML = `
        <div><span>${t("ok.number")}</span>${o.num}</div>
        <div><span>${t("ok.sum")}</span>${money(o.totalUsd)}</div>
        <div><span>${t("ok.delivery")}</span>${t(dn)}</div>`;
    };
    render();
    M.onChange(render);
  }

  const PAGES = { home, catalog, product, fitting, cart: cartPage, checkout, success };
  if (PAGES[page]) PAGES[page]();
  M.observeReveal();
  document.documentElement.classList.remove("loading");
})();
