/* =========================================================
   MOON — движок 3D-аватара (без зависимостей, работает и в Node)
   Модель и мерки: MakeHuman (CC0). Данные: avatar-data.js → window.MH_DATA

   const A = MHAvatar.create(MH_DATA)
   const r = A.build({ gender: "f", height: 168, weight: 58, muscle: 0.5, cup: 0.5,
                       shape: "hourglass", overrides: { waist: 68, ... } })
   r.pos   — Float32Array, метры, ступни на y = 0
   r.meas  — мерки в см (как в CLO: грудь, талия, бёдра, ...)
   r.joints, r.levels — опорные точки для одежды
   ========================================================= */
(function (root) {
  const DENSITY = 1010; // кг/м³, средняя плотность тела

  /* ---------- декодирование ---------- */
  function fromB64(s, Type) {
    let bin;
    if (typeof atob === "function") {
      const str = atob(s);
      bin = new Uint8Array(str.length);
      for (let i = 0; i < str.length; i++) bin[i] = str.charCodeAt(i);
    } else {
      bin = new Uint8Array(Buffer.from(s, "base64"));
    }
    return new Type(bin.buffer, 0, bin.byteLength / Type.BYTES_PER_ELEMENT);
  }

  /* ---------- геометрия: срезы и выпуклая оболочка ---------- */
  function hull(pts) { // выпуклая оболочка, обход против часовой стрелки
    if (pts.length < 3) return [];
    const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of P) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }
  function hullPerimeter(pts) {
    const H = hull(pts);
    let per = 0;
    for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length]; per += Math.hypot(a[0] - b[0], a[1] - b[1]); }
    return per;
  }
  // контур охватывает начало координат плоскости среза (т.е. точку p, через которую резали)?
  function enclosesOrigin(pts) {
    const H = hull(pts);
    if (H.length < 3) return false;
    for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length]; if (a[0] * b[1] - a[1] * b[0] < 0) return false; }
    return true;
  }

  // Срез треугольной сетки плоскостью (точка p, нормаль n).
  // maxR — учитывать только треугольники не дальше maxR от p (срез одной конечности).
  // Возвращает связные контуры: [{ pts2d, centroid3 }]
  function slice(pos, tris, p, n, maxR) {
    // базис плоскости
    const a = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let u = [a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0]];
    const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const dist = (i) => (pos[i * 3] - p[0]) * n[0] + (pos[i * 3 + 1] - p[1]) * n[1] + (pos[i * 3 + 2] - p[2]) * n[2];
    const points = new Map(); // ключ ребра → точка
    const adj = new Map();
    const pointOn = (i, j, di, dj) => {
      const key = i < j ? i * 65536 + j : j * 65536 + i;
      if (!points.has(key)) {
        const t = di / (di - dj);
        points.set(key, [
          pos[i * 3] + (pos[j * 3] - pos[i * 3]) * t,
          pos[i * 3 + 1] + (pos[j * 3 + 1] - pos[i * 3 + 1]) * t,
          pos[i * 3 + 2] + (pos[j * 3 + 2] - pos[i * 3 + 2]) * t,
        ]);
      }
      return key;
    };
    const link = (k1, k2) => {
      if (!adj.has(k1)) adj.set(k1, []);
      if (!adj.has(k2)) adj.set(k2, []);
      adj.get(k1).push(k2); adj.get(k2).push(k1);
    };
    for (let t = 0; t < tris.length; t += 3) {
      const i0 = tris[t], i1 = tris[t + 1], i2 = tris[t + 2];
      if (maxR && Math.hypot(pos[i0 * 3] - p[0], pos[i0 * 3 + 1] - p[1], pos[i0 * 3 + 2] - p[2]) > maxR) continue;
      const d0 = dist(i0), d1 = dist(i1), d2 = dist(i2);
      const s0 = d0 > 0, s1 = d1 > 0, s2 = d2 > 0;
      if (s0 === s1 && s1 === s2) continue;
      const ks = [];
      if (s0 !== s1) ks.push(pointOn(i0, i1, d0, d1));
      if (s1 !== s2) ks.push(pointOn(i1, i2, d1, d2));
      if (s2 !== s0) ks.push(pointOn(i2, i0, d2, d0));
      if (ks.length === 2) link(ks[0], ks[1]);
    }
    const seen = new Set(), comps = [];
    for (const k of adj.keys()) {
      if (seen.has(k)) continue;
      const stack = [k], keys = [];
      seen.add(k);
      while (stack.length) {
        const c = stack.pop(); keys.push(c);
        for (const nb of adj.get(c)) if (!seen.has(nb)) { seen.add(nb); stack.push(nb); }
      }
      if (keys.length < 6) continue;
      const c3 = [0, 0, 0], pts2 = [];
      for (const key of keys) {
        const q = points.get(key);
        c3[0] += q[0]; c3[1] += q[1]; c3[2] += q[2];
        const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
        pts2.push([dx * u[0] + dy * u[1] + dz * u[2], dx * v[0] + dy * v[1] + dz * v[2]]);
      }
      comps.push({ pts: pts2, c: c3.map((x) => x / keys.length) });
    }
    return comps;
  }
  const girth = (comp) => (comp ? hullPerimeter(comp.pts) : 0);
  const nearest = (comps, q, maxD = Infinity) => {
    let best = null, bd = maxD;
    for (const c of comps) { const d = Math.hypot(c.c[0] - q[0], c.c[2] - q[2], (c.c[1] - q[1]) * 0); if (d < bd) { bd = d; best = c; } }
    return best;
  };
  const nearest3 = (comps, q) => {
    let best = null, bd = Infinity;
    for (const c of comps) { const d = Math.hypot(c.c[0] - q[0], c.c[1] - q[1], c.c[2] - q[2]); if (d < bd) { bd = d; best = c; } }
    return best;
  };

  function volume(pos, tris) {
    let v = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
      v += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1])
         - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c])
         + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
    }
    return Math.abs(v / 6);
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /* ---------- мерки ↔ модификаторы MakeHuman ---------- */
  const MEASURE_MODS = {
    bust: ["measure-bust-circ"], underbust: ["measure-underbust-circ"], waist: ["measure-waist-circ"],
    hips: ["measure-hips-circ"], neck: ["measure-neck-circ"], shoulder: ["measure-shoulder-dist"],
    upperarm: ["measure-upperarm-circ"], wrist: ["measure-wrist-circ"],
    armLength: ["measure-upperarm-length", "measure-lowerarm-length"],
    thigh: ["measure-thigh-circ"], calf: ["measure-calf-circ"],
    knee: ["measure-knee-circ"], ankle: ["measure-ankle-circ"], backLength: ["measure-napetowaist-dist"],
    inseam: ["measure-upperleg-height", "measure-lowerleg-height"],
  };
  const SHAPES = {
    f: { hourglass: "shape-fem-full-hourglass", pear: "shape-fem-triangle", apple: "shape-fem-apple", rect: "shape-fem-rectangle", triangle: "shape-fem-invert-triangle" },
    m: { hourglass: "shape-man-trapezoid", pear: "shape-man-triangle", apple: "shape-man-apple", rect: "shape-man-rectangle", triangle: "shape-man-invert-triangle" },
  };

  function create(D) {
    const base = fromB64(D.v, Float32Array);
    const N = base.length / 3;
    const tris = {
      body: fromB64(D.body, Uint16Array), tights: fromB64(D.tights, Uint16Array),
      skirt: fromB64(D.skirt, Uint16Array), eyes: fromB64(D.eyes, Uint16Array),
    };
    const T = {};
    for (const [k, [i, d, s]] of Object.entries(D.targets)) T[k] = { idx: fromB64(i, Uint16Array), d: fromB64(d, Int8Array), s };
    const bodyVerts = new Uint8Array(N);
    for (const i of tris.body) bodyVerts[i] = 1;

    /* --- смешивание мерок --- */
    function weights(p) {
      const W = {};
      const g = p.gender === "m" ? 1 : p.gender === "f" ? 0 : clamp(+p.gender, 0, 1);
      const gw = { female: 1 - g, male: g };
      const tri = (x) => ({ min: Math.max(0, (0.5 - x) * 2), max: Math.max(0, (x - 0.5) * 2), average: 1 - Math.abs(x - 0.5) * 2 });
      const mw = tri(clamp(p.muscle ?? 0.5, 0, 1));
      const ww = tri(clamp(p.weightW ?? 0.5, -0.6, 2.4));
      ww.average = 1 - Math.min(1, Math.abs((p.weightW ?? 0.5) - 0.5) * 2);
      const hw = tri(clamp(p.heightW ?? 0.5, 0, 1));
      for (const gd of ["female", "male"]) {
        if (!gw[gd]) continue;
        W[`race-${gd}`] = gw[gd];
        for (const m of ["min", "average", "max"]) for (const w of ["min", "average", "max"]) {
          const x = gw[gd] * mw[m] * ww[w];
          if (x) W[`u-${gd}-${m}m-${w}w`] = x;
        }
        if (hw.min) W[`h-${gd}-min`] = gw[gd] * hw.min;
        if (hw.max) W[`h-${gd}-max`] = gw[gd] * hw.max;
      }
      if (gw.female) {
        const c = clamp(p.cup ?? 0.5, 0, 1);
        if (c < 0.5) W["cup-min"] = gw.female * (0.5 - c) * 2;
        if (c > 0.5) W["cup-max"] = gw.female * (c - 0.5) * 2;
      }
      const sh = SHAPES[g > 0.5 ? "m" : "f"][p.shape];
      if (sh) W[sh] = p.shapeAmount ?? 0.4;
      for (const [k, v] of Object.entries(p.mods || {})) {
        if (!v) continue;
        const name = `${k}-${v > 0 ? "incr" : "decr"}`;
        W[name] = (W[name] || 0) + Math.abs(v);
      }
      return W;
    }

    function morph(W) {
      const out = new Float32Array(base);
      for (const [k, w] of Object.entries(W)) {
        const t = T[k];
        if (!t || !w) continue;
        const f = w * t.s, idx = t.idx, d = t.d;
        for (let n = 0; n < idx.length; n++) {
          const o = idx[n] * 3;
          out[o] += f * d[n * 3]; out[o + 1] += f * d[n * 3 + 1]; out[o + 2] += f * d[n * 3 + 2];
        }
      }
      return out;
    }

    // нормализация: метры, ступни на нуле, точный рост
    function normalize(pos, heightCm) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < N; i++) if (bodyVerts[i]) { const y = pos[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
      const s = heightCm / 100 / (hi - lo);
      for (let i = 0; i < N; i++) { pos[i * 3] *= s; pos[i * 3 + 1] = (pos[i * 3 + 1] - lo) * s; pos[i * 3 + 2] *= s; }
      return pos;
    }

    function joints(pos) {
      const J = {};
      for (const [k, list] of Object.entries(D.joints)) {
        if (!list.length) continue;
        const c = [0, 0, 0];
        for (const i of list) { c[0] += pos[i * 3]; c[1] += pos[i * 3 + 1]; c[2] += pos[i * 3 + 2]; }
        J[k] = c.map((x) => x / list.length);
      }
      return J;
    }

    /* --- снятие мерок --- */
    function measure(pos, heightCm) {
      const J = joints(pos), B = tris.body;
      const legY = (J["l-upper-leg"][1] + J["r-upper-leg"][1]) / 2, neckY = J.neck[1];
      const sY = (s) => lerp(legY, neckY, s);
      const torsoAt = (y) => {
        const comps = slice(pos, B, [0, y, 0], [0, 1, 0]).filter((c) => Math.abs(c.c[0]) < 0.035);
        return comps.length ? comps.reduce((a, b) => (girth(a) > girth(b) ? a : b)) : null;
      };
      // руки отделены от торса на этой высоте? (выше подмышек контуры сливаются)
      const armsSeparate = (y) => slice(pos, B, [0, y, 0], [0, 1, 0]).some((c) => Math.abs(c.c[0]) > 0.12);
      const scan = (s0, s1, steps, pick, stopAtArmpit) => {
        let best = null;
        for (let i = 0; i <= steps; i++) {
          const y = sY(lerp(s0, s1, i / steps));
          if (stopAtArmpit && !armsSeparate(y)) break;
          const c = torsoAt(y);
          if (!c) continue;
          const g = girth(c);
          if (!best || (pick === "max" ? g > best.g : g < best.g)) best = { g, y, c: c.c };
        }
        return best || { g: 0, y: sY((s0 + s1) / 2), c: [0, sY((s0 + s1) / 2), 0] };
      };
      const H = heightCm / 100;
      const bust = scan(0.5, 0.76, 13, "max", true);
      const waist = scan(0.33, 0.45, 8, "min"); // естественная талия: узкий диапазон, чтобы уровень не «прыгал»
      const ubY = bust.y - 0.045 * H;
      const ub = torsoAt(ubY);
      // промежность: самая высокая точка, где ноги уже разделены
      let lo = J["l-knee"][1], hi = J.pelvis[1];
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (torsoAt(m)) hi = m; else lo = m; }
      const crotchY = lo;
      // бёдра — по ISO 8559: горизонтальный обхват на уровне наиболее выступающей точки ягодиц
      let hips = null;
      for (let i = 0; i <= 16; i++) {
        const y = lerp(crotchY + 0.02 * H / 1.7, waist.y - 0.07 * H / 1.7, i / 16);
        const c = torsoAt(y);
        if (!c) continue;
        let rear = Infinity;
        for (const q of c.pts) if (q[0] < rear) rear = q[0]; // базис горизонтального среза: (z, x)
        if (!hips || rear < hips.rear) hips = { g: girth(c), y, c: c.c, rear };
      }
      if (!hips) hips = scan(-0.06, 0.2, 13, "max");
      // срез одной конечности: только ближние треугольники, контур должен охватывать ось
      const R = 0.17 * H / 1.7;
      const ring = (p, n) => {
        const comps = slice(pos, B, p, n, R);
        const inside = comps.filter((c) => enclosesOrigin(c.pts));
        return inside.length ? inside.reduce((a, b) => (girth(a) < girth(b) ? a : b)) : nearest3(comps, p);
      };
      const legAt = (y) => { const k = J["l-knee"], a = J["l-ankle"], u = J["l-upper-leg"]; const [s, e] = y > k[1] ? [u, k] : [k, a]; return ring(lerp3(s, e, clamp((y - s[1]) / (e[1] - s[1]), -0.3, 1.2)), [0, 1, 0]); };
      const thigh = girth(legAt(crotchY - 0.035 * H / 1.7));
      let calf = 0, ankle = Infinity;
      for (let i = 0; i <= 8; i++) calf = Math.max(calf, girth(legAt(lerp(J["l-knee"][1], J["l-ankle"][1], lerp(0.12, 0.5, i / 8)))));
      for (let i = 0; i <= 6; i++) { const g = girth(legAt(J["l-ankle"][1] + lerp(0.005, 0.07, i / 6) * H / 1.7)); if (g > 0.05 && g < ankle) ankle = g; }
      const knee = girth(legAt(J["l-knee"][1]));
      const limb = (a, b, t) => girth(ring(lerp3(J[a], J[b], t), norm3(sub3(J[b], J[a]))));
      let wrist = Infinity;
      for (const t of [0.84, 0.88, 0.92, 0.96]) { const g = limb("l-elbow", "l-hand", t); if (g > 0.05 && g < wrist) wrist = g; }
      const neckP = lerp3(J.neck, J.head, 0.32);
      const neck = girth(nearest3(slice(pos, B, neckP, norm3(sub3(J.head, J.neck))), neckP));
      // плечевая точка (акромион): верх плеча над плечевым суставом
      const sj = J["l-shoulder"], ax = sj[0] + 0.02 * H / 1.7;
      const sc = nearest3(slice(pos, B, [ax, sj[1], sj[2]], [1, 0, 0], R), [ax, sj[1], sj[2]]);
      let acr = [ax, sj[1] + 0.045 * H / 1.7, sj[2]];
      if (sc) { let top = -Infinity; for (const q of sc.pts) if (q[1] > top) { top = q[1]; acr = [ax, sj[1] + q[1], sj[2] - q[0]]; } } // базис: (−z, y)
      // длина спины: от основания шеи сзади до талии по контуру спины
      let back = 0, prev = null;
      for (let i = 0; i <= 8; i++) {
        const y = lerp(waist.y, neckY, i / 8), c = torsoAt(y);
        if (!c) continue;
        let rear = Infinity;
        for (const q of c.pts) if (Math.abs(q[1]) < 0.03 && q[0] < rear) rear = q[0];
        if (rear === Infinity) continue;
        if (prev) back += Math.hypot(y - prev[0], rear - prev[1]);
        prev = [y, rear];
      }
      const cm = (m) => Math.round(m * 1000) / 10;
      return {
        meas: {
          height: heightCm,
          bust: cm(bust.g), underbust: cm(girth(ub)), waist: cm(waist.g), hips: cm(hips.g),
          neck: cm(neck), shoulder: cm(2 * ax * 1.04),
          upperarm: cm([0.42, 0.5, 0.58].map((t) => limb("l-shoulder", "l-elbow", t)).sort((a, b) => a - b)[1]), wrist: cm(wrist === Infinity ? 0 : wrist),
          armLength: cm(dist3(acr, J["l-elbow"]) + dist3(J["l-elbow"], J["l-hand"])),
          backLength: cm(back),
          thigh: cm(thigh), knee: cm(knee), calf: cm(calf), ankle: cm(ankle === Infinity ? 0 : ankle),
          inseam: cm(crotchY), waistHeight: cm(waist.y), rise: cm(waist.y - crotchY), ankleHeight: cm(J["l-ankle"][1]),
        },
        levels: {
          legY, neckY, crotchY, bustY: bust.y, waistY: waist.y, hipY: hips.y, underbustY: ubY,
          bustC: bust.c, waistC: waist.c, hipC: hips.c, acromion: acr,
        },
        joints: J,
      };
    }

    function massOf(pos) { return volume(pos, tris.body) * DENSITY; }

    /* --- полнота сверх морфа MakeHuman ---
       Морф полноты u-*-maxw анатомичен только до своего предела; если его растянуть дальше (×2…2.4),
       появляются «спасательные круги», вздутия и разрывы у плеч. Поэтому морф ограничен WMAX,
       а остальная масса добавляется мягким наполнением по нормалям — по карте распределения жира:
       живот, бёдра, ягодицы, плечи — много; голень, предплечье — мало; кисти, стопы, лицо — почти ничего. */
    const WMAX = 1.05;
    const BT = tris.body;
    // соседи вершин тела (CSR)
    const nb = (() => {
      const deg = new Uint32Array(N + 1), pairs = [];
      for (let t = 0; t < BT.length; t += 3) for (let e = 0; e < 3; e++) { const a = BT[t + e], b = BT[t + (e + 1) % 3]; pairs.push(a, b); deg[a + 1]++; deg[b + 1]++; }
      for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
      const list = new Uint32Array(deg[N]), fill = deg.slice(0, N);
      for (let k = 0; k < pairs.length; k += 2) { list[fill[pairs[k]]++] = pairs[k + 1]; list[fill[pairs[k + 1]]++] = pairs[k]; }
      return { s: deg, l: list };
    })();
    const smoothField = (f, dim, it, mask) => {
      let a = f, b = new Float32Array(f.length);
      for (let k = 0; k < it; k++) {
        for (let i = 0; i < N; i++) {
          const s = nb.s[i], e = nb.s[i + 1];
          if (!bodyVerts[i] || e === s || (mask && !mask[i])) { for (let d = 0; d < dim; d++) b[i * dim + d] = a[i * dim + d]; continue; }
          for (let d = 0; d < dim; d++) {
            let acc = 0;
            for (let j = s; j < e; j++) acc += a[nb.l[j] * dim + d];
            b[i * dim + d] = 0.5 * a[i * dim + d] + 0.5 * acc / (e - s);
          }
        }
        [a, b] = [b, a];
      }
      return a;
    };
    // вершины вне тела (колготки-хелпер, юбка, глаза) двигаются вместе с ближайшей вершиной тела
    let yLo = Infinity, yHi = -Infinity;
    for (let i = 0; i < N; i++) if (bodyVerts[i]) { yLo = Math.min(yLo, base[i * 3 + 1]); yHi = Math.max(yHi, base[i * 3 + 1]); }
    const U = (yHi - yLo) / 1.7; // единиц базовой сетки на «метр» человека ростом 1,7 м
    const host = (() => {
      const h = new Int32Array(N).fill(-1), cell = 0.03 * U, grid = new Map(), key = (x, y, z) => x + "," + y + "," + z;
      for (let i = 0; i < N; i++) if (bodyVerts[i]) {
        h[i] = i;
        const k = key(Math.floor(base[i * 3] / cell), Math.floor(base[i * 3 + 1] / cell), Math.floor(base[i * 3 + 2] / cell));
        (grid.get(k) || grid.set(k, []).get(k)).push(i);
      }
      for (let i = 0; i < N; i++) if (!bodyVerts[i]) {
        const cx = Math.floor(base[i * 3] / cell), cy = Math.floor(base[i * 3 + 1] / cell), cz = Math.floor(base[i * 3 + 2] / cell);
        let best = -1, bd = Infinity;
        for (let r = 1; r <= 6 && best < 0; r++)
          for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
            const L = grid.get(key(cx + dx, cy + dy, cz + dz));
            if (L) for (const j of L) { const d = (base[j * 3] - base[i * 3]) ** 2 + (base[j * 3 + 1] - base[i * 3 + 1]) ** 2 + (base[j * 3 + 2] - base[i * 3 + 2]) ** 2; if (d < bd) { bd = d; best = j; } }
          }
        h[i] = best;
      }
      return h;
    })();

    /* карта жира 0..1 по полу. armW — веса костей рук из рига (14 каналов на вершину), без них руки считаются как торс */
    const FAT = {};
    let ARM = null;
    function setArmWeights(w) { ARM = w; FAT.f = FAT.m = null; }
    const ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
    function fatMap(gender) {
      if (FAT[gender]) return FAT[gender];
      const m = gender === "m", J = joints(base), f = new Float32Array(N);
      const ank = J["l-ankle"][1], kn = J["l-knee"][1], hip = J["l-upper-leg"][1], neck = J.neck[1], head = J.head[1];
      const pelvis = J.pelvis[1], waistY = lerp(hip, neck, 0.38), chest = lerp(hip, neck, 0.72);
      // по рукам: [дельта, плечо, предплечье, кисть, пальцы]
      const armF = m ? [0.35, 0.45, 0.2, 0.03, 0.02, 0.02] : [0.35, 0.55, 0.2, 0.03, 0.02, 0.02];
      for (let i = 0; i < N; i++) {
        if (!bodyVerts[i]) continue;
        const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
        let t;
        if (y < hip && Math.abs(x) > 0.004 * U) { // нога
          const s = Math.sign(x), side = s > 0 ? "l" : "r";
          const a = J[side + "-ankle"], k = J[side + "-knee"], u = J[side + "-upper-leg"];
          const [p0, p1] = y > k[1] ? [k, u] : [a, k], cx = lerp(p0[0], p1[0], ramp(y, p0[1], p1[1]));
          const inner = clamp(((cx - x) * s) / (0.06 * U), 0, 1); // внутренняя сторона бедра — меньше (ноги не врезаются друг в друга)
          if (y < ank) t = 0.03;
          else if (y < kn) t = lerp(0.1, m ? 0.25 : 0.32, ramp(y, ank, kn));
          else t = lerp(m ? 0.25 : 0.32, m ? 0.8 : 1.0, ramp(y, kn, lerp(kn, hip, 0.8)));
          t *= 1 - 0.45 * inner * ramp(y, kn, hip);
          if (y > pelvis - 0.5 * (pelvis - hip) || y > hip - 0.04 * U) t = Math.max(t, m ? 0.8 : 1.0); // ягодицы
        } else if (y < neck) { // торс
          const front = z > 0 ? 1 : 0;
          const belly = m ? 1.1 : 1.0, hips = m ? 0.8 : 0.95, upper = m ? 0.45 : 0.4;
          if (y < waistY) t = lerp(hips, belly, ramp(y, hip, waistY));
          else if (y < chest) t = lerp(belly, upper + 0.15, ramp(y, waistY, chest));
          else t = lerp(upper + 0.1, 0.25, ramp(y, chest, neck));
          if (front && y < chest && y > hip) t *= m ? 1.25 : 1.12;
        } else t = lerp(0.25, 0.02, ramp(y, neck, lerp(neck, head, 0.45))); // шея, подбородок → лицо почти не полнеет
        if (ARM) {
          let sum = 0, acc = 0;
          for (let s = 0; s < 2; s++) for (let c = 1; c < 7; c++) { const w = ARM[i * 14 + s * 7 + c]; sum += w; acc += w * armF[c - 1]; }
          sum = Math.min(1, sum);
          t = t * (1 - sum) + acc;
        }
        f[i] = t;
      }
      return (FAT[gender] = smoothField(f, 1, 8));
    }
    function normalsOf(pos) {
      const n = new Float32Array(N * 3);
      for (let t = 0; t < BT.length; t += 3) {
        const a = BT[t] * 3, b = BT[t + 1] * 3, c = BT[t + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const o of [a, b, c]) { n[o] += nx; n[o + 1] += ny; n[o + 2] += nz; }
      }
      for (let i = 0; i < N; i++) { const o = i * 3, l = Math.hypot(n[o], n[o + 1], n[o + 2]) || 1; n[o] /= l; n[o + 1] /= l; n[o + 2] /= l; }
      return n;
    }
    // направление наполнения: сглаженные нормали (без складок) × карта жира
    function fatDir(pos, gender) {
      const f = fatMap(gender), n = normalsOf(pos), d = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] = n[i * 3 + k] * f[i];
      const s = smoothField(d, 3, 6);
      for (let i = 0; i < N; i++) if (!bodyVerts[i] && host[i] >= 0) for (let k = 0; k < 3; k++) s[i * 3 + k] = s[host[i] * 3 + k];
      return s;
    }
    function inflate(pos, dir, k) {
      if (!k) return pos;
      const out = new Float32Array(pos);
      for (let i = 0; i < out.length; i++) out[i] += dir[i] * k;
      let lo = Infinity;
      for (let i = 0; i < N; i++) if (bodyVerts[i] && out[i * 3 + 1] < lo) lo = out[i * 3 + 1];
      for (let i = 0; i < N; i++) out[i * 3 + 1] -= lo; // стопы на полу
      return out;
    }

    /* --- полная сборка аватара --- */
    function build(p) {
      const g = p.gender === "m" ? 1 : 0;
      const hRange = g ? [160, 200] : [148, 188];
      const heightW = clamp((p.height - hRange[0]) / (hRange[1] - hRange[0]), 0, 1);
      const base = { gender: p.gender, muscle: p.muscle ?? 0.5, heightW, cup: p.cup ?? 0.5, shape: p.shape, shapeAmount: p.shapeAmount };
      const wMax = p.wMax ?? WMAX;
      let fatK = 0, dir = null;
      const make = (weightW, mods) => {
        const pos = normalize(morph(weights({ ...base, weightW, mods })), p.height);
        return fatK ? inflate(pos, dir, fatK) : pos;
      };

      // 1) вес → параметр полноты (по объёму тела); выше предела морфа — наполнение
      let lo = -0.6, hi = wMax, weightW;
      const top = make(hi, {});
      if (massOf(top) < p.weight) {
        weightW = hi;
        dir = fatDir(top, g ? "m" : "f");
        let a = 0, b = 0.25;
        for (let i = 0; i < 16; i++) { const k = (a + b) / 2; if (massOf(inflate(top, dir, k)) < p.weight) a = k; else b = k; }
        fatK = (a + b) / 2;
      } else {
        for (let i = 0; i < 18; i++) {
          const m = (lo + hi) / 2;
          if (massOf(make(m, {})) < p.weight) lo = m; else hi = m;
        }
        weightW = (lo + hi) / 2;
      }

      // 2) мерки, заданные вручную → модификаторы MakeHuman
      const mods = {};
      const keys = Object.keys(p.overrides || {}).filter((k) => MEASURE_MODS[k] && p.overrides[k] > 0);
      let pos = make(weightW, mods), M = measure(pos, p.height);
      if (keys.length) {
        const setMod = (k, v) => MEASURE_MODS[k].forEach((name) => (mods[name] = v));
        const val = {}; keys.forEach((k) => (val[k] = 0));
        const gain = {};
        for (const k of keys) { // чувствительность: см на единицу модификатора
          setMod(k, 0.5);
          const m2 = measure(make(weightW, mods), p.height).meas[k];
          setMod(k, 0);
          gain[k] = (m2 - M.meas[k]) / 0.5;
        }
        for (let it = 0; it < 3; it++) {
          for (const k of keys) {
            if (Math.abs(gain[k]) < 0.05) continue;
            val[k] = clamp(val[k] + (p.overrides[k] - M.meas[k]) / gain[k], -1.6, 1.6);
            setMod(k, val[k]);
          }
          pos = make(weightW, mods);
          M = measure(pos, p.height);
        }
      }
      return { pos, meas: { ...M.meas, weight: Math.round(massOf(pos) * 10) / 10 }, levels: M.levels, joints: M.joints, weightW, mods, fatK };
    }

    return { N, tris, base, build, setArmWeights, measure, joints, slice, girth, nearest, nearest3, hull, hullPerimeter, D };
  }

  const api = { create, MEASURE_MODS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MHAvatar = api;
})(typeof window !== "undefined" ? window : globalThis);
