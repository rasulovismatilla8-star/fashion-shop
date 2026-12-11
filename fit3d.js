/* =========================================================
   MOON — 3D Fit Studio
   Реалистичный аватар (MakeHuman, CC0) с мерками как в CLO.
   Одежда сшита и просимулирована в Blender (папка garments/), на сайте
   она привязана к поверхности тела и подстраивается под мерки и размер;
   карта посадки = обхват изделия − обхват тела (см).

   Fit3D.init(canvas, stage, { controls })
   Fit3D.setBody({ gender, height, weight, muscle, cup, shape, overrides }) → мерки тела (см)
   Fit3D.setGarment(product | null, garmentGirths)  // { bust, waist, hips, upperarm, thigh } в см
   Fit3D.setView / setFitMap / setAvatarVisible / setAutoRotate / setTone / resetCamera
   ========================================================= */
(function () {
  const NOOP = { ok: false, init: () => false, setBody() { return null; }, setGarment() {}, setView() {}, setFitMap() {}, setAvatarVisible() {}, setAutoRotate() {}, setTone() {}, setHair() {}, setHairStyle() {}, setOutfit() {}, setShoes() {}, resetCamera() {} };
  if (typeof THREE === "undefined" || !window.MHAvatar || !window.MH_DATA) { window.Fit3D = NOOP; return; }

  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

  let A = null;               // движок аватара
  let REST = null;            // классификация вершин «костюма» и «юбки»
  let renderer, scene, camera, controls, root, avatarGroup, garmentGroup, stage, canvas;
  let bodyGeo, eyesGeo, posAttr, avatarMesh, eyesMesh, skinGeo = null;
  let cur = null;             // текущий результат A.build
  let params = null;
  let garments = [];          // надетые вещи, от нижнего слоя к верхнему
  let fitMap = false, autoRotate = true, opts = {};
  let visible = true, last = performance.now(), time = 0, camTween = null;
  const homeDist = 4.6;

  /* ---------- материалы ---------- */
  const skinMat = new THREE.MeshStandardMaterial({ color: lin("#d9b59a"), roughness: 0.6, metalness: 0, envMapIntensity: 0.55 });
  // глаза: белок, радужка и зрачок рисуются шейдером по направлению взгляда (+z)
  const eyeU = { uEyeL: { value: new THREE.Vector3() }, uEyeR: { value: new THREE.Vector3() }, uIris: { value: lin("#5a3d28") } };
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15 });
  eyeMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, eyeU);
    sh.vertexShader = "varying vec3 vObj;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vObj = transformed;");
    sh.fragmentShader = "uniform vec3 uEyeL; uniform vec3 uEyeR; uniform vec3 uIris; varying vec3 vObj;\n" +
      sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      vec3 ec = vObj.x > 0.0 ? uEyeL : uEyeR;
      vec3 dd = normalize(vObj - ec);
      float f = dd.z;
      float ang = atan(dd.y, dd.x);
      float iris = smoothstep(0.85, 0.875, f);
      float pupil = smoothstep(0.972, 0.98, f);
      float fibres = 0.78 + 0.22 * sin(ang * 31.0) * sin(ang * 7.0 + 1.3);
      float limbal = smoothstep(0.85, 0.9, f) * (1.0 - smoothstep(0.9, 0.93, f));
      vec3 irisC = uIris * fibres * mix(1.25, 0.7, smoothstep(0.88, 0.97, f));
      vec3 col = mix(vec3(0.72, 0.70, 0.66), irisC, iris);
      col = mix(col, col * 0.45, limbal);
      col = mix(col, vec3(0.005), pupil);
      diffuseColor.rgb = col;`);
  };
  // волосы: у края цвет плавно переходит в цвет кожи (мягкая линия роста)
  const hairU = { uSkin: { value: lin("#d9b59a") } };
  const hairMat = new THREE.MeshStandardMaterial({ color: lin("#3b2619"), roughness: 0.8, metalness: 0.0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  hairMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, hairU);
    sh.vertexShader = "attribute float aEdge;\nvarying float vEdge;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vEdge = aEdge;");
    sh.fragmentShader = "uniform vec3 uSkin; varying float vEdge;\n" +
      sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.a *= smoothstep(0.0, 1.0, vEdge);")
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  vec3 nBase = normal;")
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n  normal = normalize(mix(nBase, normal, vEdge));");
  };
  let HAIR_EDGE = null;
  const bunMat = new THREE.MeshStandardMaterial({ color: lin("#3b2619"), roughness: 0.48, metalness: 0.0 });
  const underU = { uBraOn: { value: 1 }, uBra: { value: new THREE.Vector3(9, -9, 0) }, uUnderCol: { value: lin("#3a3d46") } };
  skinMat.extensions = { derivatives: true };
  skinMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, underU);
    sh.vertexShader = "attribute vec2 aUnder;\nvarying vec2 vUnder;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vUnder = aUnder;");
    sh.fragmentShader = "uniform vec3 uBra; uniform float uBraOn; uniform vec3 uUnderCol; varying vec2 vUnder;\n" +
      sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      float uaa = fwidth(vUnder.x) + 1e-4;
      float briefs = smoothstep(-0.19 - uaa, -0.19 + uaa, vUnder.x) * (1.0 - smoothstep(0.07 - uaa, 0.07 + uaa, vUnder.x)) * step(vUnder.y, 0.3);
      float bra = smoothstep(uBra.x - uaa, uBra.x + uaa, vUnder.x) * (1.0 - smoothstep(uBra.y - uaa, uBra.y + uaa, vUnder.x)) * step(vUnder.y, uBra.z) * uBraOn;
      float under = max(briefs, bra);
      diffuseColor.rgb = mix(diffuseColor.rgb, uUnderCol, under);`)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.85, under);")
        // подповерхностное рассеяние (упрощённо): тени на коже тёплые, а не серые
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      float sssK = (1.0 - under) * 0.55;
      vec3 sssC = vec3(1.0, 0.36, 0.22) * sssK;
      reflectedLight.indirectDiffuse += diffuseColor.rgb * sssC * 0.08;
      reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.06, 0.97, 0.94), sssK);`);
  };
  const fitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });

  /* ---------- ткани: процедурные карты цвета и рельефа ----------
     tile — размер раппорта в метрах; gen(u, v) → [высота 0..1, множитель цвета (число или [r,g,b])];
     bump — сила рельефа, rough — шероховатость, sheen — ворс (свечение на касательных углах). */
  const TAU = Math.PI * 2, fract = (x) => x - Math.floor(x);
  const NP = 64, NG = new Float32Array(NP * NP);
  { let s = 11; for (let i = 0; i < NG.length; i++) NG[i] = ((s = (s * 16807) % 2147483647) / 2147483647); }
  // бесшовный шум: x, y в узлах решётки с периодом per
  function vnoise(x, y, per) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const g = (a, b) => NG[((((b % per) + per) % per) % NP) * NP + ((((a % per) + per) % per) % NP)];
    return lerp(lerp(g(xi, yi), g(xi + 1, yi), sx), lerp(g(xi, yi + 1), g(xi + 1, yi + 1), sx), sy);
  }
  const fbm = (u, v, base) => (vnoise(u * base, v * base, base) * 0.5 + vnoise(u * base * 2 + 7, v * base * 2 + 3, base * 2) * 0.3 + vnoise(u * base * 4 + 1, v * base * 4 + 9, base * 4) * 0.2);
  const weave = (u, v, T, jitter) => { // полотняное переплетение
    const a = u * T, b = v * T, ia = Math.floor(a), ib = Math.floor(b), fa = a - ia - 0.5, fb = b - ib - 0.5;
    const over = (ia + ib) & 1, ta = 1 - jitter * NG[(ia * 7) % 4096], tb = 1 - jitter * NG[(ib * 13 + 50) % 4096];
    const h = over ? Math.cos(Math.PI * fa) * ta * (0.75 + 0.25 * Math.cos(TAU * fb)) : Math.cos(Math.PI * fb) * tb * (0.75 + 0.25 * Math.cos(TAU * fa));
    return [h, over ? ta : tb];
  };
  const FABRICS = {
    cotton: { tile: 0.038, bump: 0.7, rough: 0.86, sheen: 0.05, gen: (u, v) => { const [h] = weave(u, v, 32, 0.15); return [h, 0.92 + 0.08 * h + 0.04 * (fbm(u, v, 4) - 0.5)]; } },
    linen: { tile: 0.052, bump: 2.0, rough: 0.92, sheen: 0.05, gen: (u, v) => { const [h, t] = weave(u, v, 24, 0.55); return [h, 0.8 + 0.12 * h + 0.16 * t + 0.1 * (fbm(u, v, 8) - 0.5)]; } },
    satin: { tile: 0.03, bump: 0.35, rough: 0.3, sheen: 0.14, gen: (u, v) => [0.5 + 0.5 * vnoise(u * 64, v * 4, 64), 1] },
    twill: { tile: 0.045, bump: 2.0, rough: 0.72, sheen: 0.06, gen: (u, v) => { const h = Math.pow(0.5 + 0.5 * Math.cos(TAU * (u * 32 + v * 16)), 0.8); return [h, 0.88 + 0.12 * h]; } },
    denim: { tile: 0.042, bump: 2.2, rough: 0.86, sheen: 0.04, gen: (u, v) => {
      const h = Math.pow(0.5 + 0.5 * Math.cos(TAU * (u * 32 + v * 16)), 0.7), sp = vnoise(u * 64, v * 64, 64), st = vnoise(u * 32, v * 2, 32);
      const k = 0.86 + 0.14 * h + 0.5 * (1 - h) * (1 - h) * (sp > 0.45 ? 1 : 0.2) + 0.14 * (st - 0.5);
      return [h, [k * 0.97, k * 0.99, k * 1.04]];
    } },
    wool: { tile: 0.04, bump: 1.0, rough: 0.93, sheen: 0.16, gen: (u, v) => { const n = fbm(u, v, 16); return [0.3 * (0.5 + 0.5 * Math.cos(TAU * (u * 40 + v * 20))) + 0.7 * n, 0.9 + 0.2 * (n - 0.5)]; } },
    coating: { tile: 0.06, bump: 1.4, rough: 0.96, sheen: 0.26, gen: (u, v) => { const n = 0.6 * fbm(u, v, 16) + 0.4 * vnoise(u * 64, v * 16, 64); return [n, 0.86 + 0.28 * (n - 0.5) + 0.07]; } },
    knit: { tile: 0.072, bump: 4.0, rough: 0.95, sheen: 0.2, gen: (u, v) => {
      const fa = fract(u * 16), leg = Math.abs(fa - 0.5) * 2, ph = fract(v * 20 - leg * 0.5);
      const h = (0.5 + 0.5 * Math.cos(TAU * (ph - 0.5))) * (1 - 0.8 * Math.pow(leg, 6)) * (0.72 + 0.28 * Math.min(1, leg * 4));
      return [h, 0.78 + 0.22 * h];
    } },
    corduroy: { tile: 0.052, bump: 4.0, rough: 0.9, sheen: 0.3, gen: (u, v) => { const fa = fract(u * 16) * 2 - 1, h = Math.sqrt(Math.max(0, 1 - fa * fa)) * (0.9 + 0.1 * vnoise(u * 64, v * 64, 64)); return [h, 0.66 + 0.34 * h]; } },
    velvet: { tile: 0.04, bump: 0.6, rough: 0.88, sheen: 0.75, gen: (u, v) => { const n = vnoise(u * 64, v * 64, 64); return [n, 0.94 + 0.08 * (fbm(u, v, 8) - 0.5)]; } },
    tweed: { tile: 0.064, bump: 2.2, rough: 0.96, sheen: 0.2, gen: (u, v) => {
      const col = Math.floor(u * 8), fa = fract(u * 8), ph = v * 32 + (col & 1 ? 1 : -1) * fa * 4, h = 0.5 + 0.5 * Math.cos(TAU * ph);
      const light = fract(ph) < 0.5, n = vnoise(u * 64, v * 64, 64), f = NG[(Math.floor(u * 64) * 31 + Math.floor(v * 64) * 17) % 4096];
      let c = light ? [1.28, 1.22, 1.1] : [0.56, 0.53, 0.5];
      if (f > 0.975) c = [1.45, 0.8, 0.5]; else if (f < 0.02) c = [0.6, 0.82, 1.3];
      const k = 0.9 + 0.2 * (n - 0.5);
      return [h * 0.7 + n * 0.3, [c[0] * k, c[1] * k, c[2] * k]];
    } },
    leather: { tile: 0.05, bump: 2.6, rough: 0.44, sheen: 0, gen: (u, v) => {
      const G = 14, x = u * G, y = v * G, xi = Math.floor(x), yi = Math.floor(y);
      let d1 = 9, d2 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const cx = xi + i, cy = yi + j, k = ((((cy % G) + G) % G) * G + (((cx % G) + G) % G)) * 2 + 200;
        const d = Math.hypot(cx + NG[k] - x, cy + NG[k + 1] - y);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      const h = smooth((d2 - d1) * 3);
      return [h, 0.86 + 0.14 * h];
    } },
  };
  const fabricCache = {};
  function fabric(type) {
    if (fabricCache[type]) return fabricCache[type];
    const F = FABRICS[type] || FABRICS.cotton, N = 256;
    const hm = new Float32Array(N * N);
    const mk = () => { const c = document.createElement("canvas"); c.width = c.height = N; return c; };
    const cm = mk(), cn = mk();
    const im = cm.getContext("2d").createImageData(N, N), inn = cn.getContext("2d").createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const [h, c] = F.gen((x + 0.5) / N, (y + 0.5) / N), i = (y * N + x) * 4;
      hm[y * N + x] = h;
      for (let k = 0; k < 3; k++) im.data[i + k] = clamp(Math.round(((Array.isArray(c) ? c[k] : c) / 1.6) * 255), 0, 255); // множитель цвета / 1.6
      im.data[i + 3] = 255;
    }
    const at = (x, y) => hm[((y + N) % N) * N + ((x + N) % N)];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * F.bump, dy = (at(x, y + 1) - at(x, y - 1)) * F.bump, l = Math.hypot(dx, dy, 1);
      inn.data[i] = Math.round((-dx / l * 0.5 + 0.5) * 255);
      inn.data[i + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255);
      inn.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
      inn.data[i + 3] = 255;
    }
    cm.getContext("2d").putImageData(im, 0, 0);
    cn.getContext("2d").putImageData(inn, 0, 0);
    const prep = (c) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (renderer) t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    return (fabricCache[type] = { map: prep(cm), normal: prep(cn), rough: F.rough, rep: 1 / F.tile, sheen: F.sheen, type: FABRICS[type] ? type : "cotton" });
  }

  /* ---------- исходное тело (для причёски) ---------- */
  function classify() { REST = { P: A.build({ gender: "f", height: 168, weight: 58, shape: "none" }).pos }; }

  /* ---------- риг: текстура кожи, естественная поза, брови и ресницы ----------
     Данные — avatar-rig.js (MakeHuman CC0): UV-развёртка тела, веса костей рук, суставы, прокси бровей/ресниц.
     Вся посадка одежды считается в исходной A-позе (так она запечена в Blender), а в самом конце тело,
     одежда и прокси ставятся в позу линейным скиннингом: руки опущены вдоль тела, локти чуть согнуты. */
  let RIG = null;
  function decodeRig() {
    const R = window.MH_RIG;
    if (!R) return;
    const px = {};
    for (const [k, p] of Object.entries(R.proxies)) px[k] = { t: b64(p.t, Uint16Array), w: b64(p.w, Float32Array), uv: b64(p.uv, Float32Array), idx: b64(p.idx, Uint16Array) };
    RIG = { rv: b64(R.uv.rv, Uint16Array), uv: b64(R.uv.uv, Float32Array), rt: b64(R.uv.rt, Uint16Array), arm: b64(R.arm, Uint8Array), joints: R.joints, px };
    RIG.NR = RIG.rv.length;
  }
  // текстура кожи по полу; mean — тон, при котором текстура показывается как есть (остальные тона — множитель к нему)
  const SKIN_TEX = { f: { name: "skin_f", mean: [217, 181, 154] }, m: { name: "skin_m", mean: [217, 181, 154] } };
  // Текстуры упакованы в assets/avatar/<имя>.js как data-URI: так они грузятся и с диска (file://),
  // где браузер не отдал бы WebGL картинку из файла, и с сервера. cb(texture) — когда картинка готова.
  const texCache = {}, texWait = {}, ASSET_BASE = ((document.currentScript && document.currentScript.src) || "").replace(/[^/]*$/, "");
  window.MOON_TEX = (name, uri) => {
    const img = new Image();
    img.onload = () => {
      const t = new THREE.Texture(img);
      t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.needsUpdate = true;
      texCache[name] = t;
      (texWait[name] || []).forEach((cb) => cb(t));
      delete texWait[name];
      if (renderer) Fit3D.renderNow();
    };
    img.src = uri;
  };
  function tex(name, cb) {
    if (texCache[name]) { cb(texCache[name]); return; }
    if (texWait[name]) { texWait[name].push(cb); return; }
    texWait[name] = [cb];
    const s = document.createElement("script");
    s.src = ASSET_BASE + "assets/avatar/" + name + ".js";
    s.onerror = () => { delete texWait[name]; };
    document.head.appendChild(s);
  }
  let skinTone = "#d9b59a", skinG = null;
  function applySkinTone() {
    const st = SKIN_TEX[skinG || "f"], c = lin(skinTone), m = new THREE.Color(st.mean[0] / 255, st.mean[1] / 255, st.mean[2] / 255).convertSRGBToLinear();
    if (skinMat.map) skinMat.color.setRGB(c.r / m.r, c.g / m.g, c.b / m.b); else skinMat.color.copy(c); // пока текстура грузится — ровный тон
    hairU.uSkin.value.copy(c);
  }

  // ---- поза ----
  const POSE = { armF: 0.19, armM: 0.22, fwd: 0.02, elbow: 0.2, sh: 0.55, cl: 0.12, curl: 0.065, thumbIn: 0.45, thumb: 0.4 }; // рад от вертикали / доли поворота
  const CH = 7, CW = 14; // каналов на сторону: ключица, дельта, плечо, предплечье, кисть, большой палец, пальцы
  let poseM = null, HAND = null; // [сторона][канал] → матрица 3×4 (R | t); HAND — сгиб пальцев
  const jc = (P, L) => { const c = [0, 0, 0]; for (const i of L) { c[0] += P[i * 3]; c[1] += P[i * 3 + 1]; c[2] += P[i * 3 + 2]; } return c.map((x) => x / L.length); };
  function rotM(ax, an, piv, pre) { // поворот вокруг оси ax через точку piv (после pre)
    const [x, y, z] = ax, c = Math.cos(an), s = Math.sin(an), t = 1 - c;
    const R = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
    const M = [R[0], R[1], R[2], piv[0] - (R[0] * piv[0] + R[1] * piv[1] + R[2] * piv[2]), R[3], R[4], R[5], piv[1] - (R[3] * piv[0] + R[4] * piv[1] + R[5] * piv[2]), R[6], R[7], R[8], piv[2] - (R[6] * piv[0] + R[7] * piv[1] + R[8] * piv[2])];
    return pre ? mulM(M, pre) : M;
  }
  function mulM(a, b) {
    const o = new Array(12);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c];
      o[r * 4 + 3] = a[r * 4] * b[3] + a[r * 4 + 1] * b[7] + a[r * 4 + 2] * b[11] + a[r * 4 + 3];
    }
    return o;
  }
  const apM = (M, p) => [M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + M[3], M[4] * p[0] + M[5] * p[1] + M[6] * p[2] + M[7], M[8] * p[0] + M[9] * p[1] + M[10] * p[2] + M[11]];
  const apR = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[4] * v[0] + M[5] * v[1] + M[6] * v[2], M[8] * v[0] + M[9] * v[1] + M[10] * v[2]];
  const nrm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  // поворот, переводящий направление a в b (оба единичные)
  function alignM(a, b, piv, pre) {
    const ax = cross3(a, b), sn = Math.hypot(...ax);
    if (sn < 1e-6) return pre ? pre.slice() : rotM([1, 0, 0], 0, piv);
    return rotM(nrm3(ax), Math.atan2(sn, dot3(a, b)), piv, pre);
  }
  // поворот вокруг оси ax (через piv), переводящий проекцию a на плоскость ⟂ ax в проекцию b
  function twistM(ax, a, b, piv, pre, k = 1) {
    const pa = nrm3(sub3(a, ax.map((x) => x * dot3(a, ax)))), pb = nrm3(sub3(b, ax.map((x) => x * dot3(b, ax))));
    const an = Math.atan2(dot3(cross3(pa, pb), ax), dot3(pa, pb));
    return rotM(ax, an * k, piv, pre);
  }
  function computePose() {
    poseM = null; HAND = null;
    if (!RIG || !cur) return;
    if (!ARMW) { ARMW = new Float32Array(RIG.arm.length); for (let i = 0; i < ARMW.length; i++) ARMW[i] = RIG.arm[i] / 255; }
    const P = cur.pos, J = RIG.joints, male = params && params.gender === "m";
    // центры ладони, большого пальца и пальцев (исходная поза)
    const cen = [0, 1].map(() => ({ palm: [0, 0, 0, 0], thumb: [0, 0, 0, 0], fing: [0, 0, 0, 0] }));
    for (let i = 0; i < A.N; i++) for (let s = 0; s < 2; s++) {
      const o = i * CW + s * CH;
      for (const [k, c] of [["palm", 4], ["thumb", 5], ["fing", 6]]) {
        const w = ARMW[o + c];
        if (w > 0.5) { const t = cen[s][k]; t[0] += P[i * 3]; t[1] += P[i * 3 + 1]; t[2] += P[i * 3 + 2]; t[3]++; }
      }
    }
    poseM = []; HAND = [];
    ["l", "r"].forEach((s, si) => {
      const sg = si === 0 ? 1 : -1, C = cen[si], c3 = (t) => [t[0] / t[3], t[1] / t[3], t[2] / t[3]];
      const palm = c3(C.palm), thumb = c3(C.thumb), fing = c3(C.fing);
      const cl = jc(P, J[s + "-cl"]), sh = jc(P, J[s + "-sh"]), el = jc(P, J[s + "-el"]), wr = jc(P, J[s + "-wr"]);
      // 1) плечо: опускаем руку до заданного угла от вертикали и чуть вперёд
      const u = nrm3(sub3(el, sh));
      const target = male ? POSE.armM : POSE.armF, d = Math.max(0, Math.acos(clamp(-u[1], -1, 1)) - target);
      const k1 = nrm3(cross3(u, [0, -1, 0]));
      let MU = rotM(k1, d, sh);
      const u2 = nrm3(apR(MU, u));
      MU = rotM(nrm3(cross3(u2, [0, 0, 1])), POSE.fwd, sh, MU);
      const u3 = nrm3(apR(MU, u)), el2 = apM(MU, el);
      // 2) локоть: предплечье почти продолжает плечо, с лёгким сгибом вперёд
      const f0 = nrm3(apR(MU, sub3(wr, el)));
      const fT = nrm3(apR(rotM(nrm3(cross3(u3, [0, 0, 1])), POSE.elbow, [0, 0, 0]), u3));
      const MF = alignM(f0, fT, el2, MU);
      // 3) кисть: разворот вокруг предплечья — большой палец вперёд, ладонь к бедру
      const wr2 = apM(MF, wr), h0 = nrm3(apR(MF, sub3(fing, palm))), t0 = apR(MF, sub3(thumb, palm));
      const tWant = nrm3([-sg * POSE.thumbIn, 0, 1]);
      const MH = twistM(fT, t0, tWant, wr2, MF);
      const MF2 = twistM(fT, t0, tWant, wr2, MF, 0.45); // предплечье берёт часть пронации
      // 4) сгиб пальцев: ось кисти, сторона ладони, линия костяшек
      const h = nrm3(apR(MH, sub3(fing, palm))), tt = apR(MH, sub3(thumb, palm));
      const tp = nrm3(sub3(tt, h.map((x) => x * dot3(tt, h))));
      // большой палец прижат к ладони (в исходной позе он сильно отведён)
      const tb = apM(MH, palm.map((x, k) => x + (thumb[k] - x) * 0.35));
      const MT = rotM(nrm3(cross3(tp, h)), POSE.thumb, tb, MH);
      poseM.push([rotM(k1, d * POSE.cl, cl), rotM(k1, d * POSE.sh, sh), MU, MF2, MH, MT, MH]);
      const n = nrm3(si === 0 ? cross3(h, tp) : cross3(tp, h)), wv = nrm3(cross3(n, h));
      const p2 = apM(MH, palm), f2 = apM(MH, fing);
      const K = p2.map((x, k) => x + (f2[k] - x) * 0.45);
      HAND.push({ K, h, n, wv, R: POSE.curl });
      void wr2; void h0;
    });
  }
  // сгиб пальцев: точка уходит по дуге радиуса R от линии костяшек к ладони
  function bendFinger(H, p, out, o, w) {
    const dx = p[0] - H.K[0], dy = p[1] - H.K[1], dz = p[2] - H.K[2];
    const sAx = dx * H.h[0] + dy * H.h[1] + dz * H.h[2];
    if (sAx <= 0) return;
    const on = dx * H.n[0] + dy * H.n[1] + dz * H.n[2], ow = dx * H.wv[0] + dy * H.wv[1] + dz * H.wv[2];
    const th = sAx / H.R, sn = Math.sin(th), cs = Math.cos(th), sq = 1 - 0.4 * smooth(sAx / 0.06); // пальцы сводятся
    for (let k = 0; k < 3; k++) {
      const C = H.K[k] + H.R * (sn * H.h[k] + (1 - cs) * H.n[k]);
      const N = -sn * H.h[k] + cs * H.n[k];
      out[o + k] = p[k] + (C + on * N + ow * sq * H.wv[k] - p[k]) * w;
    }
  }
  // p' = Σ w·M·p + (1 − Σw)·p; W — веса 14 каналов (лев. 7, прав. 7) 0..1
  function skinInto(W, wo, src, so, dst, nsrc, ndst) {
    let sw = 0, x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
    const px = src[so], py = src[so + 1], pz = src[so + 2];
    const hasN = !!nsrc, qx = hasN ? nsrc[so] : 0, qy = hasN ? nsrc[so + 1] : 0, qz = hasN ? nsrc[so + 2] : 0;
    for (let s = 0; s < 2; s++) for (let c = 0; c < CH; c++) {
      const w = W[wo + s * CH + c];
      if (!w) continue;
      const M = poseM[s][c];
      sw += w;
      x += w * (M[0] * px + M[1] * py + M[2] * pz + M[3]);
      y += w * (M[4] * px + M[5] * py + M[6] * pz + M[7]);
      z += w * (M[8] * px + M[9] * py + M[10] * pz + M[11]);
      if (hasN) { nx += w * (M[0] * qx + M[1] * qy + M[2] * qz); ny += w * (M[4] * qx + M[5] * qy + M[6] * qz); nz += w * (M[8] * qx + M[9] * qy + M[10] * qz); }
    }
    if (!sw) { dst[so] = px; dst[so + 1] = py; dst[so + 2] = pz; return false; }
    const r = 1 - sw;
    dst[so] = x + r * px; dst[so + 1] = y + r * py; dst[so + 2] = z + r * pz;
    if (hasN) { nx += r * qx; ny += r * qy; nz += r * qz; const l = Math.hypot(nx, ny, nz) || 1; ndst[so] = nx / l; ndst[so + 1] = ny / l; ndst[so + 2] = nz / l; }
    return true;
  }
  let ARMW = null; // веса тела 0..1
  function posedBody(out) {
    const P = cur.pos;
    if (!poseM) { out.set(P); return out; }
    const tmp = [0, 0, 0];
    for (let i = 0; i < A.N; i++) {
      if (!skinInto(ARMW, i * CW, P, i * 3, out)) continue;
      for (let s = 0; s < 2; s++) {
        const w = ARMW[i * CW + s * CH + 6];
        if (w < 0.01) continue;
        tmp[0] = out[i * 3]; tmp[1] = out[i * 3 + 1]; tmp[2] = out[i * 3 + 2];
        bendFinger(HAND[s], tmp, out, i * 3, w);
      }
    }
    return out;
  }
  // веса вершин ткани: из треугольника вспомогательной поверхности, к которой привязана вершина
  function garmentWeights(gm) {
    if (!RIG) return;
    if (!ARMW) { ARMW = new Float32Array(RIG.arm.length); for (let i = 0; i < ARMW.length; i++) ARMW[i] = RIG.arm[i] / 255; }
    const g = gm.data, b = g.A.T, T = A.tris.tights, n = g.n, N2 = n + gm.bverts.length, idx = [], W = [];
    const one = (i) => {
      const t = b.t[i] * 3, v = b.b[i * 2] / 65535, w = b.b[i * 2 + 1] / 65535, u = 1 - v - w, a = [T[t], T[t + 1], T[t + 2]], wt = [u, v, w];
      const o = new Float32Array(CW);
      let any = 0;
      for (let k = 0; k < 3; k++) for (let c = 0; c < CW; c++) { const x = ARMW[a[k] * CW + c] * wt[k]; o[c] += x; any += x; }
      return any > 1e-3 ? o : null;
    };
    const per = new Array(n);
    for (let i = 0; i < n; i++) per[i] = one(i);
    for (let i = 0; i < N2; i++) {
      const o = i < n ? per[i] : per[gm.bverts[i - n]];
      if (o) { idx.push(i); W.push(...o); }
    }
    gm.pose = { idx: Uint32Array.from(idx), W: Float32Array.from(W) };
  }
  function poseGarment(gm) {
    if (!poseM || !gm.pose) return;
    const pos = gm.geo.attributes.position.array, nrm = gm.geo.attributes.normal.array, { idx, W } = gm.pose;
    for (let k = 0; k < idx.length; k++) skinInto(W, k * CW, pos, idx[k] * 3, pos, nrm, nrm);
    gm.geo.attributes.position.needsUpdate = gm.geo.attributes.normal.needsUpdate = true;
    gm.geo.computeBoundingSphere();
  }

  // ---- брови и ресницы (прокси MakeHuman, привязаны к треугольникам лица) ----
  const browMat = new THREE.MeshStandardMaterial({ color: lin("#3b2619"), transparent: true, depthWrite: false, alphaTest: 0.02, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const lashMat = new THREE.MeshStandardMaterial({ color: lin("#141010"), transparent: true, depthWrite: false, alphaTest: 0.02, roughness: 0.7, side: THREE.DoubleSide });
  const proxyMeshes = {};
  function placeProxies() {
    if (!RIG || !cur) return;
    const g = params && params.gender === "m" ? "m" : "f", P = cur.pos;
    for (const kind of ["brow", "lash"]) {
      const key = kind + "_" + g, d = RIG.px[key];
      for (const [k, m] of Object.entries(proxyMeshes)) if (k.startsWith(kind) && k !== key) m.visible = false;
      if (!d) continue;
      let m = proxyMeshes[key];
      const n = d.uv.length / 2;
      if (!m) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        geo.setAttribute("uv", new THREE.BufferAttribute(d.uv, 2));
        geo.setIndex(new THREE.BufferAttribute(d.idx, 1));
        const mat = (kind === "brow" ? browMat : lashMat).clone();
        m = proxyMeshes[key] = new THREE.Mesh(geo, mat);
        m.renderOrder = 2;
        avatarGroup.add(m);
        tex(key, (t) => { mat.map = t; mat.needsUpdate = true; placeProxies(); });
      }
      m.visible = !!m.material.map; // без текстуры прокси выглядели бы сплошными полосами
      if (kind === "brow") m.material.color.copy(browMat.color);
      const out = m.geometry.attributes.position.array, T = d.t, W = d.w;
      for (let i = 0; i < n; i++) {
        const a = T[i * 3] * 3, b = T[i * 3 + 1] * 3, c = T[i * 3 + 2] * 3, v = W[i * 5], w = W[i * 5 + 1], u = 1 - v - w;
        const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2r = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
        const L = Math.hypot(...e1), x = nrm3(e1), nn = nrm3(cross3(e1, e2r)), y = cross3(nn, x);
        const o0 = W[i * 5 + 2] * L, o1 = W[i * 5 + 3] * L, o2 = W[i * 5 + 4] * L;
        for (let k = 0; k < 3; k++) out[i * 3 + k] = P[a + k] * u + P[b + k] * v + P[c + k] * w + x[k] * o0 + y[k] * o1 + nn[k] * o2;
      }
      m.geometry.attributes.position.needsUpdate = true;
      m.geometry.computeVertexNormals();
      m.geometry.computeBoundingSphere();
    }
  }

  /* ---------- одежда: модели сшиты и просимулированы в Blender (garments/<id>.<пол>.js) ----------
     Каждая вещь — сетка ткани после симуляции в двух состояниях: A (свой размер) и B (заметно свободнее).
     Вершины привязаны к поверхности тела, поэтому вещь повторяет любые мерки аватара; фактическая
     свобода облегания (обхват изделия − обхват тела) смешивает A и B или прижимает ткань к телу. */
  const GDATA = {}, GWAIT = {};
  const ZONES = ["bust", "waist", "hips", "upperarm", "thigh"];
  function b64(s, Type) {
    const str = atob(s), bin = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) bin[i] = str.charCodeAt(i);
    return new Type(bin.buffer, 0, bin.byteLength / Type.BYTES_PER_ELEMENT);
  }
  const parseBind = (d) => (d ? { t: b64(d.t, Uint16Array), b: b64(d.b, Uint16Array), o: b64(d.o, Int16Array) } : null);
  window.MOON_GARMENT = (d) => {
    const key = d.id + "." + d.gender;
    const g = {
      key, n: d.n, nMain: d.nMain || d.n, ease: d.ease, extra: d.extra, q: d.q, belt: d.belt || null, front: d.front || null,
      anchor: d.anchor ? b64(d.anchor, Uint16Array) : null, detail: d.detail ? b64(d.detail, Uint8Array) : null,
      tris: b64(d.tris, Uint16Array), zone: b64(d.zone, Uint8Array), rest: b64(d.rest, Int16Array),
      w2: d.w2 ? b64(d.w2, Uint8Array) : null, hide: b64(d.hide, Uint8Array),
      A: { T: parseBind(d.A.T), S: parseBind(d.A.S) }, B: { T: parseBind(d.B.T), S: parseBind(d.B.S) },
      legs: d.legs || null,
    };
    GDATA[key] = g.legs ? extendLegs(g) : g;
    const gg = GDATA[key];
    (GWAIT[key] || []).forEach((cb) => cb(gg));
    delete GWAIT[key];
  };

  /* ---------- брюки: длина штанин под рост, шаговый шов и обувь ----------
     В Blender штанина запечена до щиколотки. Здесь она наращивается вниз запасом ткани (EXT_ROWS рядов),
     а при примерке каждая точка штанины ниже колена получает свою «длину ткани от колена» m.
     Изделие длиной L (по внутреннему шву) кладётся так: ткань сверх длины изделия схлопывается в подгиб,
     остальная свободно висит вниз до препятствия (стопа, обувь, пол) — излишек собирается заломами. */
  const EXT_ROWS = 18, EXT_DY = 0.012;
  function extendLegs(g) {
    const n0 = g.nMain, nAll = g.n, T = g.tris, R = g.rest;
    // край ткани у низа штанин: рёбра с одним треугольником, ниже колена
    const ec = new Map();
    for (let t = 0; t < T.length; t += 3) {
      if (T[t] >= n0 || T[t + 1] >= n0 || T[t + 2] >= n0) continue;
      for (let k = 0; k < 3; k++) {
        const a = T[t + k], b = T[t + (k + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a;
        const e = ec.get(key);
        if (e) e.c++; else ec.set(key, { c: 1, a, b });
      }
    }
    // только горизонтальный край у самого низа (вертикальные края разрезов не наращиваем — иначе «лоскуты»)
    const hemQ = (g.legs.hem + 0.025) * 20000, hemE = [];
    for (const e of ec.values()) {
      if (e.c !== 1 || R[e.a * 3 + 1] > hemQ || R[e.b * 3 + 1] > hemQ) continue;
      const dy = Math.abs(R[e.a * 3 + 1] - R[e.b * 3 + 1]), dh = Math.hypot(R[e.a * 3] - R[e.b * 3], R[e.a * 3 + 2] - R[e.b * 3 + 2]);
      if (dy < 0.8 * dh) hemE.push(e);
    }
    const col = new Map(); // вершина подола → номер колонки
    for (const e of hemE) for (const v of [e.a, e.b]) if (!col.has(v)) col.set(v, col.size);
    const C = col.size, E = C * EXT_ROWS, n1 = n0 + E, nNew = nAll + E;
    const idx = (c, r) => (r === 0 ? null : n0 + c * EXT_ROWS + (r - 1)); // r ≥ 1
    const hemV = [...col.keys()];
    const at = (v, r) => (r === 0 ? v : idx(col.get(v), r));
    const shift = (i) => (i >= n0 ? i + E : i);
    // треугольники: исходные (детали сдвинуты) + полосы вниз; обход как у соседнего треугольника
    const tris = new Uint16Array(T.length + hemE.length * EXT_ROWS * 6);
    for (let i = 0; i < T.length; i++) tris[i] = shift(T[i]);
    let k = T.length;
    for (const e of hemE) for (let r = 0; r < EXT_ROWS; r++) {
      const a = at(e.a, r), b = at(e.b, r), a2 = at(e.a, r + 1), b2 = at(e.b, r + 1);
      tris[k++] = b; tris[k++] = a; tris[k++] = a2;
      tris[k++] = b; tris[k++] = a2; tris[k++] = b2;
    }
    const grow = (arr, per, Type, fill) => {
      const out = new Type(nNew * per);
      out.set(arr.subarray(0, n0 * per));
      out.set(arr.subarray(n0 * per, nAll * per), n1 * per);
      hemV.forEach((v, c) => { for (let r = 1; r <= EXT_ROWS; r++) fill(out, idx(c, r), v, r); });
      return out;
    };
    const copy = (per) => (out, i, v) => { for (let q = 0; q < per; q++) out[i * per + q] = out[v * per + q]; };
    const rest = grow(R, 3, Int16Array, (out, i, v, r) => { out[i * 3] = R[v * 3]; out[i * 3 + 1] = Math.max(-32000, R[v * 3 + 1] - r * EXT_DY * 20000); out[i * 3 + 2] = R[v * 3 + 2]; });
    const bind = (b) => b && { t: grow(b.t, 1, Uint16Array, copy(1)), b: grow(b.b, 2, Uint16Array, copy(2)), o: grow(b.o, 4, Int16Array, copy(4)) };
    return {
      ...g, n: nNew, nMain: n1, tris, rest,
      zone: grow(g.zone, 5, Uint8Array, copy(5)), w2: g.w2 ? grow(g.w2, 1, Uint8Array, copy(1)) : null,
      A: { T: bind(g.A.T), S: bind(g.A.S) }, B: { T: bind(g.B.T), S: bind(g.B.S) },
    };
  }
  function loadGarment(id, gender, cb) {
    const key = id + "." + gender;
    if (GDATA[key]) return cb(GDATA[key]);
    if (GWAIT[key]) return GWAIT[key].push(cb);
    GWAIT[key] = [cb];
    const s = document.createElement("script");
    s.src = "garments/" + key + ".js";
    s.onerror = () => { delete GWAIT[key]; };
    document.head.appendChild(s);
  }

  // нормали вершин поверхности-основы (как в Blender: сумма нормалей граней, взвешенная площадью)
  function proxyNormals(tris, out) {
    const P = cur.pos;
    out.fill(0);
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      out[a] += nx; out[a + 1] += ny; out[a + 2] += nz;
      out[b] += nx; out[b + 1] += ny; out[b + 2] += nz;
      out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
    }
    for (let i = 0; i < out.length; i += 3) {
      const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
      out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
    }
    return out;
  }
  let NT = null, NS = null;
  // Точка ткани = основание на теле (base) + смещение ткани от тела (off).
  // Складки живут в смещении, рельеф тела — в основании, поэтому их можно обрабатывать раздельно.
  const PB = [0, 0, 0], PO = [0, 0, 0], PN = [0, 0, 0];
  // r — на сколько (м) ткань должна подойти к телу: убираем ровно недостающее, свободные места остаются свободными
  function bindPoint(b, tris, N, i, s, q, r) {
    const P = cur.pos, t = b.t[i] * 3, i0 = tris[t] * 3, i1 = tris[t + 1] * 3, i2 = tris[t + 2] * 3;
    const v = b.b[i * 2] / 65535, w = b.b[i * 2 + 1] / 65535, u = 1 - v - w;
    let nx = N[i0] * u + N[i1] * v + N[i2] * w, ny = N[i0 + 1] * u + N[i1 + 1] * v + N[i2 + 1] * w, nz = N[i0 + 2] * u + N[i1 + 2] * v + N[i2 + 2] * w;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const o = i * 4, c0 = b.o[o] / q, sg = c0 < 0 ? -1 : 1; // знак c0 зависит от направления нормалей основы
    if (r > 0) s *= Math.max(0.25, 1 - r / Math.max(Math.abs(c0), 1e-4));
    let c = c0 * s;
    if (Math.abs(c) < 0.005) c = sg * Math.min(0.005, Math.abs(c0)); // зазор не меньше 5 мм
    PB[0] = P[i0] * u + P[i1] * v + P[i2] * w; PB[1] = P[i0 + 1] * u + P[i1 + 1] * v + P[i2 + 1] * w; PB[2] = P[i0 + 2] * u + P[i1 + 2] * v + P[i2 + 2] * w;
    PO[0] = nx * c + (b.o[o + 1] / q) * s; PO[1] = ny * c + (b.o[o + 2] / q) * s; PO[2] = nz * c + (b.o[o + 3] / q) * s;
    PN[0] = nx * sg; PN[1] = ny * sg; PN[2] = nz * sg; // нормаль «наружу, к ткани»
  }
  // out: [base(3), off(3), normal(3)]
  function variantPoint(g, V, i, s, out, r) {
    bindPoint(V.T, A.tris.tights, NT, i, s, g.q, r);
    for (let k = 0; k < 3; k++) { out[k] = PB[k]; out[3 + k] = PO[k]; out[6 + k] = PN[k]; }
    const w2 = g.w2 ? g.w2[i] / 255 : 0;
    if (w2 > 0) {
      bindPoint(V.S, A.tris.skirt, NS, i, s, g.q, r);
      for (let k = 0; k < 3; k++) { out[k] += (PB[k] - out[k]) * w2; out[3 + k] += (PO[k] - out[3 + k]) * w2; out[6 + k] += (PN[k] - out[6 + k]) * w2; }
    }
  }

  const FIT_STOPS = [[-3, "#e5484d"], [0, "#f08a24"], [2, "#f2d14b"], [5, "#3fbf7f"], [12, "#2bb3c0"], [24, "#4a6cf7"]].map(([v, c]) => [v, lin(c)]);
  const tmpC = new THREE.Color();
  function easeColor(e) {
    if (e <= FIT_STOPS[0][0]) return tmpC.copy(FIT_STOPS[0][1]);
    for (let i = 1; i < FIT_STOPS.length; i++) if (e <= FIT_STOPS[i][0]) return tmpC.copy(FIT_STOPS[i - 1][1]).lerp(FIT_STOPS[i][1], (e - FIT_STOPS[i - 1][0]) / (FIT_STOPS[i][0] - FIT_STOPS[i - 1][0]));
    return tmpC.copy(FIT_STOPS[FIT_STOPS.length - 1][1]);
  }

  function placeGarment(gm) {
    const g = gm.data, M = cur.meas, n = g.n;
    const pos = gm.geo.attributes.position.array, col = gm.geo.attributes.color.array;
    // по зонам: проектная свобода (см), отклонение фактической от проектной и доля перехода к варианту B
    const eA = [0, 0, 0, 0, 0], dE = [0, 0, 0, 0, 0], dX = [0, 0, 0, 0, 0];
    ZONES.forEach((z, k) => {
      if (g.ease[z] == null) return;
      eA[k] = g.ease[z];
      const garment = gm.G && gm.G[z] != null ? gm.G[z] : M[z] + g.ease[z];
      dE[k] = garment - M[z] - g.ease[z];
      dX[k] = dE[k] / g.extra[z];
    });
    const a = new Float32Array(9), b = new Float32Array(9), zw = g.zone, Bs = gm.base, Of = gm.off, Bn = gm.bnrm;
    for (let i = 0; i < n; i++) {
      let e0 = 0, d = 0, x = 0;
      // у бретелей веса зон нулевые (сидят по телу); воротник и пуговицы повторяют веса ткани под ними
      for (let k = 0; k < 5; k++) { const w = zw[i * 5 + k] / 255; if (w) { e0 += w * eA[k]; d += w * dE[k]; x += w * dX[k]; } }
      if (x > 0) {
        const t = Math.min(x, 1.6);
        variantPoint(g, g.A, i, 1, a);
        variantPoint(g, g.B, i, 1, b);
        for (let k = 0; k < 9; k++) a[k] += (b[k] - a[k]) * t;
      } else {
        // ткань начинает прилегать, только когда запаса остаётся меньше ~6 см (или меньше проектного)
        const r = Math.max(0, Math.max(Math.min(e0, 6), 1) - Math.max(e0 + d, 1)) / (2 * Math.PI) / 100;
        variantPoint(g, g.A, i, 1, a, r);
      }
      for (let k = 0; k < 3; k++) { Bs[i * 3 + k] = a[k]; Of[i * 3 + k] = a[3 + k]; Bn[i * 3 + k] = a[6 + k]; pos[i * 3 + k] = a[k] + a[3 + k]; }
      const c = easeColor(e0 + d);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
  }

  // Ткань: карты цвета и рельефа накладываются по трём осям исходной формы — без швов и растяжений.
  // Плюс детали кроя: отстрочка вдоль краёв, линия застёжки/запаха, пояс, пуговицы, ворс.
  function clothMaterial(p, fab, g) {
    const mat = new THREE.MeshStandardMaterial({ color: lin(p.color), roughness: fab.rough, metalness: 0, side: THREE.DoubleSide });
    mat.extensions = { derivatives: true };
    const f = (x) => x.toFixed(4), rep = f(fab.rep), type = fab.type;
    const stitch = type === "denim" ? "vec3(0.78, 0.5, 0.2)" : "diffuseColor.rgb * 0.62";
    const noStitch = type === "knit" || type === "velvet" || type === "satin";
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uMapA = { value: fab.map };
      sh.uniforms.uMapN = { value: fab.normal };
      sh.uniforms.uBelt = { value: new THREE.Vector2(g.belt ? g.belt[0] : 9, g.belt ? g.belt[1] : -9) };
      sh.uniforms.uFront = { value: new THREE.Vector2(g.front ? g.front[0] : 99, g.front ? g.front[1] : -9) };
      sh.vertexShader = "attribute vec3 aRest;\nattribute vec3 aRestN;\nattribute float aEdge;\nattribute float aDetail;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nvarying float vEdgeD;\nvarying float vDetail;\nvarying vec3 vNx;\nvarying vec3 vNy;\nvarying vec3 vNz;\n" +
        sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vRest = aRest; vRestN = aRestN; vEdgeD = aEdge; vDetail = aDetail;\n  vNx = normalMatrix * vec3(1.0, 0.0, 0.0); vNy = normalMatrix * vec3(0.0, 1.0, 0.0); vNz = normalMatrix * vec3(0.0, 0.0, 1.0);");
      sh.fragmentShader = "uniform sampler2D uMapA;\nuniform sampler2D uMapN;\nuniform vec2 uBelt;\nuniform vec2 uFront;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nvarying float vEdgeD;\nvarying float vDetail;\nvarying vec3 vNx;\nvarying vec3 vNy;\nvarying vec3 vNz;\n" +
        sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
        vec3 rn = normalize(vRestN);
        vec3 tw = pow(abs(rn), vec3(6.0)); tw /= (tw.x + tw.y + tw.z);
        vec2 ux = vRest.zy * ${rep}, uy = vRest.xz * ${rep}, uz = vRest.xy * ${rep};
        float isBtn = step(0.75, vDetail), isCloth = 1.0 - step(0.25, vDetail);
        vec3 alb = (texture2D(uMapA, ux).rgb * tw.x + texture2D(uMapA, uy).rgb * tw.y + texture2D(uMapA, uz).rgb * tw.z) * 1.6;
        // крупная неравномерность окраса, чтобы полотно не выглядело «пластиком»
        float macro = texture2D(uMapA, uz * 0.071 + ux * 0.053).g * 1.6;
        diffuseColor.rgb *= mix(vec3(1.0), alb * mix(1.0, macro, 0.18), 1.0 - isBtn);
        ${noStitch ? "" : `// отстрочка в 9 мм от края и подгиб
        float saa = fwidth(vEdgeD) + 1e-5;
        float st = (1.0 - smoothstep(0.0006, 0.0006 + saa, abs(vEdgeD - 0.009))) * step(0.5, fract(dot(vRest, vec3(170.0)))) ;
        diffuseColor.rgb = mix(diffuseColor.rgb, ${stitch}, st * 0.85);
        diffuseColor.rgb *= mix(0.9, 1.0, smoothstep(0.0095, 0.0115, vEdgeD));`}
        ${type === "knit" ? `// резинка по краям вязаной вещи
        float band = 1.0 - smoothstep(0.04, 0.045, vEdgeD);
        float ribc = mix(vRest.x, vRest.z, step(0.5, tw.x));
        diffuseColor.rgb *= mix(1.0, 0.8 + 0.2 * smoothstep(-0.3, 0.3, sin(ribc * 900.0)), band);` : ""}
        // линия застёжки / запаха спереди
        float faa = fwidth(vRest.x) + 1e-5;
        float fl = (1.0 - smoothstep(0.0009, 0.0009 + faa, abs(vRest.x - uFront.x))) * step(vRest.y, uFront.y) * step(0.15, rn.z) * isCloth;
        float fsh = (1.0 - smoothstep(0.0, 0.014, uFront.x - vRest.x)) * step(vRest.x, uFront.x) * step(vRest.y, uFront.y) * step(0.15, rn.z) * isCloth;
        diffuseColor.rgb *= (1.0 - 0.6 * fl) * (1.0 - 0.16 * fsh);
        // пояс
        float baa = fwidth(vRest.y) + 1e-5;
        float belt = smoothstep(uBelt.x - baa, uBelt.x + baa, vRest.y) * (1.0 - smoothstep(uBelt.y - baa, uBelt.y + baa, vRest.y)) * step(abs(vRest.x), ${g.key.endsWith(".m") ? "0.29" : "0.26"}) * isCloth;
        float bedge = belt * (1.0 - smoothstep(0.0, 0.003, min(vRest.y - uBelt.x, uBelt.y - vRest.y)));
        diffuseColor.rgb *= mix(1.0, 0.8, belt) * mix(1.0, 0.55, bedge);
        // пуговицы
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.22 + 0.012, isBtn);`)
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.35, isBtn);")
          .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          vec3 tx = texture2D(uMapN, ux).xyz * 2.0 - 1.0, ty = texture2D(uMapN, uy).xyz * 2.0 - 1.0, tz = texture2D(uMapN, uz).xyz * 2.0 - 1.0;
          vec3 dObj = vec3(0.0, tx.y, tx.x) * tw.x + vec3(ty.x, 0.0, ty.y) * tw.y + vec3(tz.x, tz.y, 0.0) * tw.z;
          normal = normalize(normal + (vNx * dObj.x + vNy * dObj.y + vNz * dObj.z) * (1.0 - isBtn));
        }`)
          .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          // ворс: мягкое свечение на касательных углах (бархат, шерсть, вельвет)
          float rimF = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
          totalEmissiveRadiance += (diffuseColor.rgb * 0.9 + 0.05) * rimF * ${f(fab.sheen)} * (1.0 - isBtn);
          ${type === "velvet" ? "diffuseColor.rgb *= mix(0.5, 1.0, rimF + 0.35);" : ""}
        }`);
    };
    return mat;
  }

  /* ---------- комплект: несколько вещей слоями ---------- */
  const LAYER = { pants: 1, skirt: 1, dress: 2, top: 3, coat: 4 }; // изнутри наружу
  const layerOf = (gm) => LAYER[(gm.product.fit || {}).type] || 3;
  let outfit = []; // что должно быть надето: [{ product, girths }]

  function removeGarment(gm) { garmentGroup.remove(gm.mesh); gm.geo.dispose(); gm.mat.dispose(); }
  function clearGarments() { garments.forEach(removeGarment); garments = []; }

  // Треугольники тела под тканью (кроме полосы у краёв вещи) не рисуем —
  // тело физически не может «пробить» одежду.
  function applyBodyMask() {
    const B = A.tris.body, nT = B.length / 3;
    // под вещью, закрывающей грудь, бюстгальтер не рисуем — иначе он выглядывает над вырезом
    underU.uBraOn.value = garments.some((g) => layerOf(g) >= 2) ? 0 : 1;
    if (!garments.length) { bodyGeo.setIndex(new THREE.BufferAttribute(B, 1)); if (skinGeo) skinGeo.setIndex(new THREE.BufferAttribute(RIG.rt, 1)); return; }
    const RT = RIG ? RIG.rt : null, out2 = RT ? new Uint16Array(B.length) : null;
    const hs = garments.map((g) => g.data.hide), out = new Uint16Array(B.length);
    const P = cur ? cur.pos : null, axes = {};
    let k = 0;
    for (let t = 0; t < nT; t++) {
      let hid = false;
      for (let q = 0; q < hs.length; q++) {
        const h = hs[q];
        if (!(h[t >> 3] & (1 << (t & 7)))) continue;
        const gm = garments[q];
        if (gm.leg && P && gm.leg.Lk[1] != null) { // штанина короче запечённой — открываем щиколотку
          const a = B[t * 3] * 3, b = B[t * 3 + 1] * 3, c = B[t * 3 + 2] * 3;
          const x = (P[a] + P[b] + P[c]) / 3, y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3, s = x >= 0 ? 1 : -1;
          const ax = axes[s] || (axes[s] = legAxis(s));
          if (y < ax.K[1] && y < gm.leg.cut[s][binOf(x - ax.x(y), z - ax.z(y))] - 0.008) continue;
        }
        hid = true; break;
      }
      if (hid) continue;
      if (RT) { out2[k] = RT[t * 3]; out2[k + 1] = RT[t * 3 + 1]; out2[k + 2] = RT[t * 3 + 2]; }
      out[k++] = B[t * 3]; out[k++] = B[t * 3 + 1]; out[k++] = B[t * 3 + 2];
    }
    bodyGeo.setIndex(new THREE.BufferAttribute(out.slice(0, k), 1));
    if (skinGeo) skinGeo.setIndex(new THREE.BufferAttribute(out2.slice(0, k), 1));
  }

  function makeGarment(p, g) {
    const n = g.n, T = g.tris;
    // край ткани: рёбра, у которых только один треугольник
    const ec = new Map();
    for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = T[t + k], b = T[t + (k + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a;
      const e = ec.get(key);
      if (e) e.c++; else ec.set(key, { c: 1, a, b });
    }
    const isB = new Uint8Array(n), rimOf = new Int32Array(n).fill(-1), bverts = [], rim = [];
    for (const e of ec.values()) if (e.c === 1 && e.a < g.nMain && e.b < g.nMain) {
      for (const v of [e.a, e.b]) if (rimOf[v] < 0) { rimOf[v] = n + bverts.length; bverts.push(v); isB[v] = 1; }
      rim.push(e.a, e.b, rimOf[e.b], e.a, rimOf[e.b], rimOf[e.a]); // подгиб: видимая толщина края
    }
    // соседи вершин (для сглаживания)
    const deg = new Uint32Array(n + 1);
    for (const e of ec.values()) { deg[e.a + 1]++; deg[e.b + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    const nb = new Uint32Array(deg[n]), fill = deg.slice(0, n);
    for (const e of ec.values()) { nb[fill[e.a]++] = e.b; nb[fill[e.b]++] = e.a; }

    const N2 = n + bverts.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N2 * 3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N2 * 3), 3));
    const rest = new Float32Array(N2 * 3);
    for (let i = 0; i < n * 3; i++) rest[i] = g.rest[i] / 20000;
    // нормали исходной формы — для наложения переплетения и чтобы знать, где «наружу»
    const tmp = new THREE.BufferGeometry();
    tmp.setAttribute("position", new THREE.BufferAttribute(rest, 3));
    tmp.setIndex(new THREE.BufferAttribute(T, 1));
    tmp.computeVertexNormals();
    const rn = tmp.attributes.normal.array;
    let out = 0;
    for (let i = 0; i < n; i++) out += rn[i * 3] * rest[i * 3] + rn[i * 3 + 2] * rest[i * 3 + 2];
    bverts.forEach((v, j) => { for (let k = 0; k < 3; k++) { rest[(n + j) * 3 + k] = rest[v * 3 + k]; rn[(n + j) * 3 + k] = rn[v * 3 + k]; } });
    geo.setAttribute("aRest", new THREE.BufferAttribute(rest, 3));
    geo.setAttribute("aRestN", tmp.attributes.normal);
    const full = new Uint16Array(T.length + rim.length);
    full.set(T); full.set(rim, T.length);
    geo.setIndex(new THREE.BufferAttribute(full, 1));
    // расстояние до края ткани (для отстрочки и резинки) и признак детали: 0 ткань, 0.5 воротник, 1 пуговица
    const edge = new Float32Array(N2).fill(0.2), det = new Float32Array(N2);
    for (let i = 0; i < g.nMain; i++) if (isB[i]) edge[i] = 0;
    for (let it = 0; it < 7; it++) for (let i = 0; i < g.nMain; i++) {
      let best = edge[i];
      for (let k = deg[i]; k < deg[i + 1]; k++) {
        const j = nb[k];
        if (j >= g.nMain) continue;
        const d = edge[j] + Math.hypot(rest[i * 3] - rest[j * 3], rest[i * 3 + 1] - rest[j * 3 + 1], rest[i * 3 + 2] - rest[j * 3 + 2]);
        if (d < best) best = d;
      }
      edge[i] = best;
    }
    for (let i = g.nMain; i < n; i++) det[i] = g.detail && g.anchor && g.anchor[i - g.nMain] !== 65535 ? (g.detail[i - g.nMain] > 200 ? 1 : 0.5) : 0;
    bverts.forEach((v, j) => { edge[n + j] = 0; });
    // воротник — полоса из трёх рядов: у горловины, середина, отлёт (свободный край с отстрочкой)
    const collar = [];
    for (let i = g.nMain; i < n; i++) if (det[i] === 0.5) collar.push(i);
    const CL = collar.length / 3;
    collar.forEach((i, j) => { edge[i] = [0.05, 0.022, 0][Math.floor(j / CL)]; });
    geo.setAttribute("aEdge", new THREE.BufferAttribute(edge, 1));
    geo.setAttribute("aDetail", new THREE.BufferAttribute(det, 1));
    const mat = clothMaterial(p, fabric(p.fabric || "cotton"), g);
    const mesh = new THREE.Mesh(geo, fitMap ? fitMat : mat);
    mesh.castShadow = mesh.receiveShadow = true;
    garmentGroup.add(mesh);
    const gmObj = { mesh, geo, mat, data: g, product: p, G: null, isB, bverts, rim: Uint16Array.from(rim), nb, nbStart: deg, flip: out < 0 ? -1 : 1, tmp: new Float32Array(n * 3), base: new Float32Array(n * 3), off: new Float32Array(n * 3), bnrm: new Float32Array(n * 3), before: g.anchor ? new Float32Array(g.nMain * 3) : null, collar, CL, len: null };
    if (g.legs) gmObj.leg = legInfo(gmObj);
    garmentWeights(gmObj);
    return gmObj;
  }

  // Сглаживаем только основание на теле: ткань не повторяет рёбра, пупок, ключицы и складки живота,
  // а перекрывает впадины (натяжение) — как на живой фигуре. Складки ткани (смещение) не трогаем.
  function smoothGarment(gm) {
    const pos = gm.geo.attributes.position.array, n = gm.data.nMain, tmp = gm.tmp, st = gm.nbStart, nb = gm.nb;
    const B = gm.base, O = gm.off, Nn = gm.bnrm, edge = gm.isB;
    const lap = (f) => {
      for (let i = 0; i < n; i++) {
        const a = st[i], b = st[i + 1];
        if (edge[i] || b === a) { tmp[i * 3] = B[i * 3]; tmp[i * 3 + 1] = B[i * 3 + 1]; tmp[i * 3 + 2] = B[i * 3 + 2]; continue; }
        let x = 0, y = 0, z = 0, c = 0;
        for (let k = a; k < b; k++) { const j = nb[k]; if (j >= n) continue; x += B[j * 3]; y += B[j * 3 + 1]; z += B[j * 3 + 2]; c++; }
        if (!c) { tmp[i * 3] = B[i * 3]; tmp[i * 3 + 1] = B[i * 3 + 1]; tmp[i * 3 + 2] = B[i * 3 + 2]; continue; }
        tmp[i * 3] = B[i * 3] + (x / c - B[i * 3]) * f;
        tmp[i * 3 + 1] = B[i * 3 + 1] + (y / c - B[i * 3 + 1]) * f;
        tmp[i * 3 + 2] = B[i * 3 + 2] + (z / c - B[i * 3 + 2]) * f;
      }
      B.set(tmp.subarray(0, n * 3));
    };
    const e = gm.data.ease, zs = ["bust", "waist", "hips"].filter((z) => e[z] != null);
    const loose = zs.reduce((a, z) => a + e[z], 0) / (zs.length || 1);
    // 1) мелкий рельеф тела — Таубин (без усадки)
    const B0 = gm.tmpB || (gm.tmpB = new Float32Array(n * 3));
    B0.set(B.subarray(0, n * 3));
    for (let r = 0; r < 4; r++) { lap(0.55); lap(-0.58); }
    // на стыках (подмышка, шаг) соседние основания лежат на разных частях тела — не уводим их далеко
    for (let i = 0; i < n; i++) {
      const dx = B[i * 3] - B0[i * 3], dy = B[i * 3 + 1] - B0[i * 3 + 1], dz = B[i * 3 + 2] - B0[i * 3 + 2], d = Math.hypot(dx, dy, dz);
      if (d > 0.006) { const k = 0.006 / d; B[i * 3] = B0[i * 3] + dx * k; B[i * 3 + 1] = B0[i * 3 + 1] + dy * k; B[i * 3 + 2] = B0[i * 3 + 2] + dz * k; }
    }
    // 2) натяжение: основание поднимается над впадинами (только наружу)
    const its = clamp(Math.round((loose - 3) * 1.5), 3, 18);
    for (let it = 0; it < its; it++) {
      for (let i = 0; i < n; i++) {
        const a = st[i], b = st[i + 1];
        tmp[i] = 0;
        if (edge[i] || b === a) continue;
        let x = 0, y = 0, z = 0, c = 0;
        for (let k = a; k < b; k++) { const j = nb[k]; if (j >= n) continue; x += B[j * 3]; y += B[j * 3 + 1]; z += B[j * 3 + 2]; c++; }
        if (!c) continue;
        const d = (x / c - B[i * 3]) * Nn[i * 3] + (y / c - B[i * 3 + 1]) * Nn[i * 3 + 1] + (z / c - B[i * 3 + 2]) * Nn[i * 3 + 2];
        if (d > 0) tmp[i] = Math.min(d * 0.75, 0.004);
      }
      for (let i = 0; i < n; i++) { const t = tmp[i]; if (t) { B[i * 3] += Nn[i * 3] * t; B[i * 3 + 1] += Nn[i * 3 + 1] * t; B[i * 3 + 2] += Nn[i * 3 + 2] * t; } }
    }
    // подъём сглаживаем как поле: соседние вершины поднимаются почти одинаково, без «зубцов» у края впадины
    const L = gm.lift || (gm.lift = new Float32Array(n)), L2 = gm.lift2 || (gm.lift2 = new Float32Array(n));
    for (let i = 0; i < n; i++) L[i] = (B[i * 3] - B0[i * 3]) * Nn[i * 3] + (B[i * 3 + 1] - B0[i * 3 + 1]) * Nn[i * 3 + 1] + (B[i * 3 + 2] - B0[i * 3 + 2]) * Nn[i * 3 + 2];
    for (let r = 0; r < 6; r++) {
      for (let i = 0; i < n; i++) {
        const a = st[i], b = st[i + 1];
        let m = 0, c = 0;
        for (let k = a; k < b; k++) { const j = nb[k]; if (j < n) { m += L[j]; c++; } }
        L2[i] = c ? Math.max(L[i] * 0.4, (L[i] + m / c) * 0.5) : L[i];
      }
      L.set(L2);
    }
    for (let i = 0; i < n; i++) {
      const t = Math.max(0, L[i]);
      for (let k = 0; k < 3; k++) {
        const tang = (B[i * 3 + k] - B0[i * 3 + k]) - Nn[i * 3 + k] * ((B[i * 3] - B0[i * 3]) * Nn[i * 3] + (B[i * 3 + 1] - B0[i * 3 + 1]) * Nn[i * 3 + 1] + (B[i * 3 + 2] - B0[i * 3 + 2]) * Nn[i * 3 + 2]);
        tmp[i * 3 + k] = B0[i * 3 + k] + tang + Nn[i * 3 + k] * t;
      }
    }
    B.set(tmp.subarray(0, n * 3));
    for (let i = 0; i < n * 3; i++) pos[i] = B[i] + O[i];
  }

  const CELL = 0.04;
  const cellKey = (x, y, z) => ((Math.floor(x / CELL) + 512) << 20) | ((Math.floor(y / CELL) + 512) << 10) | (Math.floor(z / CELL) + 512);
  function gridOf(gm) {
    const pos = gm.geo.attributes.position.array, grid = new Map();
    for (let i = 0; i < gm.data.nMain; i++) {
      const k = cellKey(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const c = grid.get(k);
      if (c) c.push(i); else grid.set(k, [i]);
    }
    return grid;
  }
  // ближайшая вершина другой вещи в радиусе CELL: → индекс или -1
  function nearestIn(grid, pos, x, y, z) {
    const cx = Math.floor(x / CELL) + 512, cy = Math.floor(y / CELL) + 512, cz = Math.floor(z / CELL) + 512;
    let best = -1, bd = CELL * CELL;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const c = grid.get(((cx + dx) << 20) | ((cy + dy) << 10) | (cz + dz));
      if (!c) continue;
      for (const j of c) {
        const ex = pos[j * 3] - x, ey = pos[j * 3 + 1] - y, ez = pos[j * 3 + 2] - z, d = ex * ex + ey * ey + ez * ez;
        if (d < bd) { bd = d; best = j; }
      }
    }
    return best;
  }
  // Нижний слой заправляется под верхний: там, где нижняя вещь выступила бы сквозь верхнюю,
  // она прижимается к телу. Верхняя вещь сохраняет свою посадку, поэтому на ней нет бугров.
  function tuckUnder(gm, outers) {
    const geo = gm.geo, pos = geo.attributes.position.array, nrm = geo.attributes.normal.array, n = gm.data.n, GAP = 0.005; // включая бретели
    const disp = new Float32Array(n), tmp = new Float32Array(n);
    let any = false;
    for (const o of outers) {
      const op = o.geo.attributes.position.array, on = o.geo.attributes.normal.array, f = o.flip;
      for (let i = 0; i < n; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        const j = nearestIn(o.grid, op, x, y, z);
        if (j < 0) continue;
        const nx = on[j * 3] * f, ny = on[j * 3 + 1] * f, nz = on[j * 3 + 2] * f;
        const ex = x - op[j * 3], ey = y - op[j * 3 + 1], ez = z - op[j * 3 + 2];
        const d = ex * nx + ey * ny + ez * nz; // > 0 — нижняя вещь снаружи верхней
        const side = Math.sqrt(Math.max(0, ex * ex + ey * ey + ez * ez - d * d));
        if (side > 0.02 || d <= -GAP) continue;
        const need = Math.min(d + GAP, 0.07);
        if (i >= gm.data.nMain) { // бретели: сразу под верхнюю вещь, вдоль её нормали
          pos[i * 3] -= nx * need; pos[i * 3 + 1] -= ny * need; pos[i * 3 + 2] -= nz * need;
          continue;
        }
        if (need > disp[i]) { disp[i] = need; any = true; }
      }
    }
    if (!any) return;
    const st = gm.nbStart, nb = gm.nb;
    for (let it = 0; it < 5; it++) { // плавный переход у края верхней вещи
      for (let i = 0; i < n; i++) {
        const a = st[i], b = st[i + 1];
        let m = 0;
        for (let k = a; k < b; k++) m += disp[nb[k]];
        tmp[i] = b > a ? Math.max(disp[i], (m / (b - a)) * 0.9) : disp[i];
      }
      disp.set(tmp);
    }
    for (let i = 0; i < gm.data.nMain; i++) {
      const t = -disp[i] * gm.flip;
      if (t) { pos[i * 3] += nrm[i * 3] * t; pos[i * 3 + 1] += nrm[i * 3 + 1] * t; pos[i * 3 + 2] += nrm[i * 3 + 2] * t; }
    }
  }
  // Разглаживание разрывов. Под мышкой и в шаге соседние точки ткани привязаны к разным частям тела
  // (рука и бок), и ткань «ломается» зубцами. Там, где ткань заметно растянута или сжата относительно
  // выкройки, точку подтягиваем к среднему соседей; ткань в остальных местах и складки не трогаем.
  function relaxStrain(gm) {
    const pos = gm.geo.attributes.position.array, R = gm.geo.attributes.aRest.array, n = gm.data.nMain;
    const st = gm.nbStart, nb = gm.nb, edge = gm.isB;
    const w = gm.sw || (gm.sw = new Float32Array(n)), w2 = gm.sw2 || (gm.sw2 = new Float32Array(n)), tmp = gm.tmp;
    const B = gm.base, Nn = gm.bnrm, d0 = gm.sd0 || (gm.sd0 = new Float32Array(n));
    const gapOf = (i) => { const o = i * 3; return (pos[o] - B[o]) * Nn[o] + (pos[o + 1] - B[o + 1]) * Nn[o + 1] + (pos[o + 2] - B[o + 2]) * Nn[o + 2]; };
    for (let i = 0; i < n; i++) d0[i] = gapOf(i);
    for (let it = 0; it < 10; it++) {
      // 1) отклонение длины рёбер от выкройки (медиана — общий масштаб фигуры)
      if (it % 3 === 0) {
        const ratios = [];
        for (let i = 0; i < n; i += 7) {
          const a = st[i], b = st[i + 1];
          for (let k = a; k < b; k++) {
            const j = nb[k]; if (j >= n) continue;
            const r0 = Math.hypot(R[i * 3] - R[j * 3], R[i * 3 + 1] - R[j * 3 + 1], R[i * 3 + 2] - R[j * 3 + 2]);
            const r1 = Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
            if (r0 > 1e-5 && r1 > 2e-4) ratios.push(r1 / r0);
          }
        }
        ratios.sort((x, y) => x - y);
        const med = ratios[ratios.length >> 1] || 1;
        for (let i = 0; i < n; i++) {
          const a = st[i], b = st[i + 1];
          let dev = 0, c = 0;
          for (let k = a; k < b; k++) {
            const j = nb[k]; if (j >= n) continue;
            const r0 = Math.hypot(R[i * 3] - R[j * 3], R[i * 3 + 1] - R[j * 3 + 1], R[i * 3 + 2] - R[j * 3 + 2]);
            if (r0 < 1e-5) continue;
            const r = Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]) / (r0 * med);
            if (r < 0.02 || (gm.leg && gm.leg.m[i] >= 0)) continue; // штанины ниже колена разложены по длине — их не трогаем
            dev = Math.max(dev, Math.abs(Math.log(r)));
            c++;
          }
          w[i] = c ? clamp((dev - 0.18) / 0.35, 0, 1) : 0;
        }
        // зона разглаживания чуть шире самого разрыва — без резкой границы
        for (let r = 0; r < 3; r++) {
          for (let i = 0; i < n; i++) {
            const a = st[i], b = st[i + 1];
            let m = w[i];
            for (let k = a; k < b; k++) { const j = nb[k]; if (j < n && w[j] * 0.8 > m) m = w[j] * 0.8; }
            w2[i] = m;
          }
          w.set(w2);
        }
      }
      // 2) точка — к среднему соседей с весом разрыва
      for (let i = 0; i < n; i++) {
        tmp[i * 3] = pos[i * 3]; tmp[i * 3 + 1] = pos[i * 3 + 1]; tmp[i * 3 + 2] = pos[i * 3 + 2];
        const f = w[i] * 0.6;
        if (!f) continue;
        const a = st[i], b = st[i + 1];
        let x = 0, y = 0, z = 0, c = 0;
        // край ткани (подол, манжета) выравниваем только вдоль самого края, чтобы он не «уезжал»
        for (let k = a; k < b; k++) { const j = nb[k]; if (j >= n || (edge[i] && !edge[j])) continue; x += pos[j * 3]; y += pos[j * 3 + 1]; z += pos[j * 3 + 2]; c++; }
        if (!c) continue;
        tmp[i * 3] += (x / c - pos[i * 3]) * f; tmp[i * 3 + 1] += (y / c - pos[i * 3 + 1]) * f; tmp[i * 3 + 2] += (z / c - pos[i * 3 + 2]) * f;
      }
      pos.set(tmp.subarray(0, n * 3));
    }
    // разглаживание стягивает трубку (рукав, штанину) внутрь — не даём ткани уйти глубже, чем была
    for (let i = 0; i < n; i++) {
      const o = i * 3, lim = Math.min(d0[i], 0.004), d = gapOf(i);
      if (d < lim) { const t = lim - d; pos[o] += Nn[o] * t; pos[o + 1] += Nn[o + 1] * t; pos[o + 2] += Nn[o + 2] * t; }
    }
  }

  /* --- обувь: оболочка вокруг стопы аватара (повторяет любую фигуру), подошва под стопой ---
     collar — линия верха: [у щиколотки, + к пятке/носку, + язычок спереди], м */
  const SHOE = {
    none: null,
    sneakers: { sole: 0.026, upper: "#ece8df", soleC: "#f6f4ef", line: "#b9b4a8", accent: "#d9d4c8", rough: 0.66, collar: [-0.016, 0.014, 0.018], toe: 0.008 },
    shoes: { sole: 0.018, upper: "#2b1e17", soleC: "#121010", line: "#4a3528", accent: "#1d1410", rough: 0.34, collar: [-0.03, 0.016, 0.0], toe: 0.012 },
  };
  let shoeKind = "sneakers", shoeMesh = null, shoeSole = 0, SKIN = null;
  const shoeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  // выпуклая оболочка точек [x, z] (монотонная цепь)
  function hull2(pts) {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  // выпуклый контур → K точек по лучам из его центра (одинаковые углы на всех срезах — без перекрутов)
  function resample(H, K) {
    let cx = 0, cz = 0;
    for (const p of H) { cx += p[0] / H.length; cz += p[1] / H.length; }
    const out = [];
    for (let k = 0; k < K; k++) {
      const a = -Math.PI / 2 + (TAU * k) / K, dx = Math.cos(a), dz = Math.sin(a);
      let best = 0;
      for (let i = 0; i < H.length; i++) {
        const p = H[i], q = H[(i + 1) % H.length], ex = q[0] - p[0], ez = q[1] - p[1];
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((p[0] - cx) * ez - (p[1] - cz) * ex) / den, u = ((p[0] - cx) * dz - (p[1] - cz) * dx) / den;
        if (t > best && u >= -1e-6 && u <= 1 + 1e-6) best = t;
      }
      out.push([cx + dx * best, cz + dz * best]);
    }
    return out;
  }
  // Обувь строится как колодка: горизонтальные срезы стопы → выпуклый контур (без пальцев и впадин),
  // контуры сшиваются в верх, снизу — подошва с рантом и подъёмом носка, сверху — линия канта.
  function buildShoes() {
    const S = SHOE[shoeKind] || null;
    shoeSole = S ? S.sole : 0;
    if (root) root.position.y = shoeSole;
    if (shoeMesh) { avatarGroup.remove(shoeMesh); shoeMesh.geometry.dispose(); shoeMesh = null; }
    if (!S || !cur) { buildObstacles(); return; }
    shoeMat.roughness = S.rough;
    const P = cur.pos, J = cur.joints, H = (params ? params.height : 170) / 170, K = 72;
    const cU = lin(S.upper), cS = lin(S.soleC), cL = lin(S.line), cA = lin(S.accent);
    const V = [], C = [], I = [];
    // только вершины кожи (в общем массиве есть и вспомогательные сетки MakeHuman)
    if (!SKIN) { SKIN = new Uint8Array(A.N); for (const i of A.tris.body) SKIN[i] = 1; }
    for (const s of [1, -1]) {
      const an = J[(s > 0 ? "l" : "r") + "-ankle"];
      const collarAt = (x, z) => {
        const dx = x - an[0], dz = z - an[2], c = dz / (Math.hypot(dx, dz) || 1);
        return an[1] + (S.collar[0] + S.collar[1] * Math.abs(c) + S.collar[2] * smooth((c - 0.55) / 0.45)) * H;
      };
      // срезы стопы
      const step = 0.005 * H, yTop = an[1] + 0.02 * H, rings = [];
      let prev = null;
      for (let y = 0.003; y <= yTop; y += step) {
        const pts = [];
        for (let i = 0; i < A.N; i++) {
          const py = P[i * 3 + 1];
          if (!SKIN[i] || Math.abs(py - y) > step * 0.9 || P[i * 3] * s < 0.005) continue;
          pts.push([P[i * 3], P[i * 3 + 2]]);
        }
        const R = pts.length >= 6 ? resample(hull2(pts), K) : prev;
        if (!R) continue;
        rings.push({ y, R });
        prev = R;
      }
      if (rings.length < 3) continue;
      // по высоте сглаживаем, чтобы верх был гладким
      for (let it = 0; it < 2; it++) for (let k = 1; k < rings.length - 1; k++) {
        const a = rings[k - 1].R, b = rings[k].R, c = rings[k + 1].R;
        rings[k].R = b.map((p, i) => [(a[i][0] + 2 * p[0] + c[i][0]) / 4, (a[i][1] + 2 * p[1] + c[i][1]) / 4]);
      }
      const ctr = (R) => R.reduce((m, p) => [m[0] + p[0] / R.length, m[1] + p[1] / R.length], [0, 0]);
      const push = (R, t, extraToe) => { const c = ctr(R); return R.map(([x, z]) => { const dx = x - c[0], dz = z - c[1], l = Math.hypot(dx, dz) || 1, f = smooth((z - an[2] - 0.08 * H) / (0.06 * H)); const tt = t + extraToe * f; return [x + (dx / l) * tt, z + (dz / l) * tt]; }); };
      const base = V.length / 3, rowsY = [];
      const addRow = (R, yOf, col) => { for (const [x, z] of R) { const y = yOf(x, z); V.push(x, y, z); const c = col(x, y, z); C.push(c.r, c.g, c.b); } rowsY.push(1); };
      const toeSpring = (z) => 0.007 * H * smooth((z - an[2] - 0.1 * H) / (0.07 * H));
      // подошва: низ, ребро, верх ранта
      const sole0 = push(rings[0].R, 0.0075, S.toe);
      addRow(sole0.map(([x, z]) => { const c = ctr(sole0); return [lerp(x, c[0], 0.03), lerp(z, c[1], 0.03)]; }), (x, z) => -S.sole + toeSpring(z), () => cL);
      addRow(sole0, (x, z) => -S.sole * 0.55 + toeSpring(z) * 0.6, () => cS);
      addRow(sole0, (x, z) => 0.003 + toeSpring(z) * 0.3, () => cS);
      addRow(push(rings[0].R, 0.0055, S.toe), () => 0.0045, () => cL);
      // верх
      for (const r of rings) {
        if (r.y < 0.007) continue;
        const R = push(r.R, 0.0045, S.toe);
        addRow(R, (x, z) => Math.min(r.y, collarAt(x, z)), (x, y, z) => {
          const top = collarAt(x, z), dz = z - an[2], dx = x - an[0], c = dz / (Math.hypot(dx, dz) || 1);
          if (top - y < 0.007 * H) return cA; // кант
          if (c > 0.55 && y > an[1] - 0.035 * H && dz < 0.07 * H) return cA; // язычок
          if (y < 0.012 * H) return cL;
          return cU;
        });
      }
      const rows = rowsY.length;
      for (let r = 0; r < rows - 1; r++) for (let i = 0; i < K; i++) {
        const a = base + r * K + i, b = base + r * K + ((i + 1) % K), c = base + (r + 1) * K + i, d = base + (r + 1) * K + ((i + 1) % K);
        I.push(a, b, d, a, d, c);
      }
      // дно
      const c0 = ctr(sole0), cid = V.length / 3;
      V.push(c0[0], -S.sole, c0[1]); C.push(cL.r, cL.g, cL.b);
      for (let i = 0; i < K; i++) I.push(cid, base + ((i + 1) % K), base + i);
    }
    if (!I.length) { buildObstacles(); return; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(V, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
    geo.setIndex(I);
    geo.computeVertexNormals();
    shoeMesh = new THREE.Mesh(geo, shoeMat);
    shoeMesh.castShadow = shoeMesh.receiveShadow = true;
    avatarGroup.add(shoeMesh);
    buildObstacles();
  }

  /* --- препятствия для штанин: радиус ноги / стопы / обуви вокруг оси голени, по высоте и углу --- */
  const NB = 36, OBS_DY = 0.006;
  let OBS = null;
  function legAxis(s) {
    const J = cur.joints, K = J[(s > 0 ? "l" : "r") + "-knee"], An = J[(s > 0 ? "l" : "r") + "-ankle"];
    return {
      K, An,
      x: (y) => (y >= An[1] ? lerp(An[0], K[0], (y - An[1]) / (K[1] - An[1])) : An[0]),
      z: (y) => (y >= An[1] ? lerp(An[2], K[2], (y - An[1]) / (K[1] - An[1])) : An[2]),
    };
  }
  const binOf = (dx, dz) => ((Math.floor(((Math.atan2(dz, dx) + Math.PI) / TAU) * NB) % NB) + NB) % NB;
  function buildObstacles() {
    if (!cur) return;
    OBS = {};
    const lists = [[cur.pos, A.tris.body]];
    if (shoeMesh) lists.push([shoeMesh.geometry.attributes.position.array, shoeMesh.geometry.index.array]);
    for (const s of [1, -1]) {
      const ax = legAxis(s), y0 = -shoeSole - 0.002, y1 = ax.K[1], ny = Math.ceil((y1 - y0) / OBS_DY) + 1;
      const R = new Float32Array(ny * NB);
      // треугольники ноги, стопы и обуви этой стороны ниже колена
      const tri = [];
      for (const [P, T] of lists) for (let t = 0; t < T.length; t += 3) {
        const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
        if (Math.min(P[a + 1], P[b + 1], P[c + 1]) > y1 + 0.01 || (P[a] + P[b] + P[c]) * s < 0.03) continue;
        tri.push(P, a, b, c);
      }
      // точный горизонтальный срез на каждой высоте → выпуклый контур → радиус по каждому направлению от оси
      for (let j = 0; j < ny; j++) {
        const y = y0 + (j + 0.5) * OBS_DY, cx = ax.x(y), cz = ax.z(y), pts = [];
        for (let k = 0; k < tri.length; k += 4) {
          const P = tri[k], v = [tri[k + 1], tri[k + 2], tri[k + 3]];
          for (let e = 0; e < 3; e++) {
            const p = v[e], q = v[(e + 1) % 3], yp = P[p + 1], yq = P[q + 1];
            if ((yp - y) * (yq - y) > 0 || yp === yq) continue;
            const t = (y - yp) / (yq - yp);
            pts.push([P[p] + (P[q] - P[p]) * t - cx, P[p + 2] + (P[q + 2] - P[p + 2]) * t - cz]);
          }
        }
        if (pts.length < 3) continue;
        const H = hull2(pts);
        for (let b = 0; b < NB; b++) {
          const a = ((b + 0.5) / NB) * TAU - Math.PI, dx = Math.cos(a), dz = Math.sin(a);
          let best = 0;
          for (let i = 0; i < H.length; i++) {
            const p = H[i], q = H[(i + 1) % H.length], ex = q[0] - p[0], ez = q[1] - p[1], den = dx * ez - dz * ex;
            if (Math.abs(den) < 1e-12) continue;
            const tt = (p[0] * ez - p[1] * ex) / den, u = (p[0] * dz - p[1] * dx) / den;
            if (tt > best && u >= -1e-6 && u <= 1 + 1e-6) best = tt;
          }
          if (!best) for (const p of H) best = Math.max(best, p[0] * dx + p[1] * dz); // ось вне контура — по проекции
          R[j * NB + b] = Math.max(0, best);
        }
      }
      for (let j = 1; j < ny; j++) if (!R[j * NB] && R[(j - 1) * NB]) R.copyWithin(j * NB, (j - 1) * NB, j * NB);
      OBS[s] = { R, y0, ny, ax };
    }
  }
  const obsAt = (O, y, b) => { const j = clamp(Math.floor((y - O.y0) / OBS_DY), 0, O.ny - 1); return O.R[j * NB + b]; };

  // запомнить «длину ткани от колена» для каждой точки штанины
  function legInfo(gm) {
    const g = gm.data, n = g.nMain, R = gm.geo.attributes.aRest.array;
    const m = new Float32Array(n).fill(-1), side = new Int8Array(n), mMax = { 1: 0, "-1": 0 };
    for (let i = 0; i < n; i++) {
      const y = R[i * 3 + 1];
      if (y >= g.legs.knee) continue;
      m[i] = g.legs.knee - y; side[i] = R[i * 3] >= 0 ? 1 : -1;
      if (m[i] > mMax[side[i]]) mMax[side[i]] = m[i];
    }
    return { m, side, mMax, edge0: Float32Array.from(gm.geo.attributes.aEdge.array), cut: { 1: new Float32Array(NB), "-1": new Float32Array(NB) }, Lk: {} };
  }

  // Раскладка штанин под длину изделия: свободный вис до препятствия, излишек — заломы, лишнее — в подгиб.
  function layoutLegs(gm) {
    const L = gm.leg;
    if (!L || !cur || !OBS) return;
    const g = gm.data, n = g.nMain, pos = gm.geo.attributes.position.array, Bs = gm.base;
    const edge = gm.geo.attributes.aEdge.array, crotch = cur.levels.crotchY, ground = -shoeSole + 0.003;
    const fabT = (gm.product.fabric || "cotton");
    const lam = { denim: 0.05, corduroy: 0.05, wool: 0.055, twill: 0.05, linen: 0.042, cotton: 0.04 }[fabT] || 0.045;
    const soft = gm.soft || (gm.soft = new Uint8Array(n)); // точки голени, которые можно разгладить
    soft.fill(0);
    const circ = (arr) => { // сглаживание по кругу
      const t = new Float32Array(NB);
      for (let r = 0; r < 2; r++) { for (let b = 0; b < NB; b++) t[b] = (arr[(b + NB - 1) % NB] + 2 * arr[b] + arr[(b + 1) % NB]) / 4; arr.set(t); }
    };
    for (const s of [1, -1]) {
      const O = OBS[s], ax = O.ax, kneeY = ax.K[1];
      let Lk = gm.len ? kneeY - (crotch - gm.len.drop / 100 - gm.len.inseam / 100) : g.legs.knee - g.legs.hem;
      Lk = clamp(Lk, 0.08, L.mMax[s] - 0.004);
      L.Lk[s] = Lk;
      // где сейчас ткань (по привязке к телу): угол и радиус вокруг оси голени
      const ids = [];
      for (let i = 0; i < n; i++) if (L.side[i] === s && L.m[i] >= 0) ids.push(i);
      const rH = new Float32Array(NB), yH = new Float32Array(NB).fill(9), cnt = new Float32Array(NB);
      const bin = new Int16Array(n), af = gm.af || (gm.af = new Float32Array(n));
      for (const i of ids) {
        const y = pos[i * 3 + 1], dx = pos[i * 3] - ax.x(y), dz = pos[i * 3 + 2] - ax.z(y), b = binOf(dx, dz);
        bin[i] = b;
        af[i] = ((Math.atan2(dz, dx) + Math.PI) / TAU) * NB;
        if (Math.abs(L.m[i] - Lk) < 0.02 || (L.m[i] > Lk && L.m[i] < Lk + 0.02)) { const r = Math.hypot(dx, dz); rH[b] += r; cnt[b]++; if (y < yH[b]) yH[b] = y; }
      }
      for (let b = 0; b < NB; b++) rH[b] = cnt[b] ? rH[b] / cnt[b] : 0;
      for (let it = 0; it < NB; it++) for (let b = 0; b < NB; b++) if (!cnt[b] && rH[(b + 1) % NB]) { rH[b] = rH[(b + 1) % NB]; yH[b] = yH[(b + 1) % NB]; cnt[b] = 0.5; }
      circ(rH);
      // докуда штанина может опуститься по каждому направлению: первое препятствие ниже нынешнего низа
      const floorY = new Float32Array(NB);
      for (let b = 0; b < NB; b++) {
        let f = ground, y = Math.min(yH[b], ax.An[1] + 0.1);
        for (; y > ground; y -= OBS_DY) if (obsAt(O, y, b) > rH[b] - 0.004) { f = y + OBS_DY; break; }
        floorY[b] = Math.max(f, ground);
      }
      // низ — почти жёсткое кольцо: сзади он опускается не больше чем на 3 см ниже точки опоры спереди
      let fMax = -9;
      for (let b = 0; b < NB; b++) fMax = Math.max(fMax, floorY[b]);
      for (let b = 0; b < NB; b++) floorY[b] = Math.max(floorY[b], fMax - 0.03);
      circ(floorY); circ(floorY);
      const cut = L.cut[s];
      cut.fill(9);
      // значения по кругу — с интерполяцией между секторами, чтобы низ был ровной линией, без ступенек
      const mHem = g.legs.knee - g.legs.hem;
      const at = (arr, f) => { const f0 = f - 0.5, b0 = Math.floor(f0), t = f0 - b0; return lerp(arr[((b0 % NB) + NB) % NB], arr[(((b0 + 1) % NB) + NB) % NB], t); };
      for (const i of ids) {
        const m = L.m[i], b = bin[i], o = i * 3, fa = af[i], th = (fa / NB) * TAU;
        const y = pos[o + 1], H = kneeY - at(floorY, fa), rh = Math.max(at(rH, fa), 0.02);
        const me = Math.min(m, Lk);
        let yn, bump = 0;
        if (Lk <= H) yn = kneeY - me;
        else { // залом: излишек E укладывается в зону Z над препятствием — несколько мягких косых складок
          const E = Lk - H, Z = Math.min(0.45 * H, 0.03 + 1.3 * E), ms = H - Z, c = (Z + E) / Z;
          if (me <= ms) yn = kneeY - me;
          else {
            const u = me - ms, lw = lam * 1.25;
            yn = kneeY - ms - u / c;
            const a = Math.min(0.011, 0.5 * Math.sqrt(Math.max(0, (lw / 2) ** 2 - (lw / (2 * c)) ** 2)));
            const ph1 = 2.6 * Math.sin(th + s * 1.3) + 1.1 * Math.sin(3 * th + 0.4), ph2 = 1.9 * Math.sin(2 * th - s) + 0.8 * Math.cos(th * 5 + 1.1);
            const ridge = (x) => Math.pow(0.5 - 0.5 * Math.cos(TAU * x), 1.6);
            const mod = 0.55 + 0.45 * Math.sin(2 * th + 0.9 * s) * Math.sin(th * 1.0 + 2.1);
            bump = a * mod * (0.65 * ridge(u / lw + ph1 / TAU) + 0.35 * ridge(u / (lw * 0.72) + ph2 / TAU)) * smooth(u / 0.015)
              + 0.004 * smooth((u - (Z + E - 0.015)) / 0.015); // низ слегка отходит, лёжа на обуви
          }
        }
        yn = lerp(y, yn, smooth(m / 0.08)); // у колена — плавный переход к посадке по телу
        const x0 = pos[o] - ax.x(y), z0 = pos[o + 2] - ax.z(y);
        let r = Math.hypot(x0, z0) || 1e-4;
        const ux = x0 / r, uz = z0 / r;
        // у запечённого низа симуляция собирает ткань в комки — выравниваем (свои заломы добавляются выше)
        r = lerp(r, rh, 0.75 * smooth((m - (mHem - 0.11)) / 0.08));
        r = lerp(r, rh, smooth((m - (Lk - 0.02)) / 0.02)); // последние 2 см — к ровной линии низа, подгиб — на ней
        r += bump;
        r = Math.max(r, obsAt(O, yn, b) + 0.004); // ткань не входит в ногу и обувь
        const nx = ax.x(yn) + ux * r, nz = ax.z(yn) + uz * r;
        const dx = nx - pos[o], dy = yn - pos[o + 1], dz = nz - pos[o + 2];
        pos[o] = nx; pos[o + 1] = yn; pos[o + 2] = nz;
        Bs[o] += dx; Bs[o + 1] += dy; Bs[o + 2] += dz;
        edge[i] = Math.min(L.edge0[i], Math.max(0, Lk - m));
        if (m >= Lk - 0.006 && yn < cut[b]) cut[b] = yn;
        if (!bump && m > 0.06 && m < Lk - 0.015) soft[i] = 1;
      }
      for (let it = 0; it < NB; it++) for (let b = 0; b < NB; b++) if (cut[b] > 8) cut[b] = Math.min(cut[(b + 1) % NB], cut[(b + NB - 1) % NB]);
    }
    // комки от симуляции на голени: несколько проходов горизонтального сглаживания (высота и заломы не меняются)
    const st = gm.nbStart, nb = gm.nb, tmp = gm.tmp;
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < n; i++) {
        if (!soft[i]) continue;
        let x = 0, z = 0, c = 0;
        for (let k = st[i]; k < st[i + 1]; k++) { const j = nb[k]; if (j < n) { x += pos[j * 3]; z += pos[j * 3 + 2]; c++; } }
        tmp[i * 3] = c ? (x / c - pos[i * 3]) * 0.5 : 0; tmp[i * 3 + 2] = c ? (z / c - pos[i * 3 + 2]) * 0.5 : 0;
      }
      for (let i = 0; i < n; i++) if (soft[i]) { pos[i * 3] += tmp[i * 3]; pos[i * 3 + 2] += tmp[i * 3 + 2]; Bs[i * 3] += tmp[i * 3]; Bs[i * 3 + 2] += tmp[i * 3 + 2]; }
    }
    // после сглаживания — снова не глубже ноги
    for (let i = 0; i < n; i++) {
      if (!soft[i]) continue;
      const s = L.side[i], O = OBS[s], ax = O.ax, o = i * 3, y = pos[o + 1];
      const dx = pos[o] - ax.x(y), dz = pos[o + 2] - ax.z(y), r = Math.hypot(dx, dz) || 1e-4, need = obsAt(O, y, binOf(dx, dz)) + 0.004;
      if (r < need) { const k = need / r - 1; pos[o] += dx * k; pos[o + 2] += dz * k; Bs[o] += dx * k; Bs[o + 2] += dz * k; }
    }
    gm.geo.attributes.aEdge.needsUpdate = true;
  }

  function finishGarment(gm) {
    const geo = gm.geo, pos = geo.attributes.position.array, n = gm.data.n;
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal.array, col = geo.attributes.color.array;
    gm.bverts.forEach((v, j) => {
      const o = (n + j) * 3, t = -0.003 * gm.flip;
      for (let k = 0; k < 3; k++) { pos[o + k] = pos[v * 3 + k] + nrm[v * 3 + k] * t; nrm[o + k] = nrm[v * 3 + k]; col[o + k] = col[v * 3 + k]; }
    });
    geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = geo.attributes.color.needsUpdate = true;
    geo.computeBoundingSphere();
  }
  const genderKey = () => (params && params.gender === "m" ? "m" : "f");
  function syncOutfit() {
    if (!A || !cur || !params) return;
    const gender = genderKey(), want = new Map(outfit.map((o) => [o.product.id + "." + gender, o]));
    const keep = [];
    let changed = false;
    for (const gm of garments) {
      const o = want.get(gm.data.key);
      if (o) { gm.G = o.girths || null; gm.len = o.length || null; keep.push(gm); } else { removeGarment(gm); changed = true; }
    }
    garments = keep;
    for (const [key, o] of want) {
      if (garments.some((g) => g.data.key === key)) continue;
      loadGarment(o.product.id, gender, (g) => {
        // пока грузилось, выбор мог измениться
        const now = outfit.find((x) => x.product.id === o.product.id);
        if (!now || genderKey() !== gender || garments.some((x) => x.data.key === key)) return;
        const gm = makeGarment(now.product, g);
        gm.G = now.girths || null;
        gm.len = now.length || null;
        garments.push(gm);
        garments.sort((a, b) => layerOf(a) - layerOf(b));
        applyBodyMask();
        updateGarments();
      });
    }
    if (changed) applyBodyMask();
    updateGarments();
  }

  function updateGarments() {
    if (!cur || !garments.length) { hairOverCloth(); return; }
    fitGarments();
    for (const gm of garments) poseGarment(gm);
    hairOverCloth();
  }
  function fitGarments() {
    if (!NT) { NT = new Float32Array(A.N * 3); NS = new Float32Array(A.N * 3); }
    proxyNormals(A.tris.tights, NT);
    proxyNormals(A.tris.skirt, NS);
    for (const gm of garments) {
      placeGarment(gm);
      const pos = gm.geo.attributes.position.array, g = gm.data;
      if (gm.before) gm.before.set(pos.subarray(0, g.nMain * 3));
      smoothGarment(gm);
      if (gm.leg) layoutLegs(gm);
      relaxStrain(gm);
      if (gm.before) for (let i = g.nMain; i < g.n; i++) { // воротник и пуговицы едут вместе с тканью под ними
        const a = g.anchor[i - g.nMain];
        if (a === 65535) continue;
        for (let k = 0; k < 3; k++) pos[i * 3 + k] += pos[a * 3 + k] - gm.before[a * 3 + k];
      }
      finishGarment(gm);
      if (gm.collar.length) { // приподнять воротник над тканью, чтобы он читался как отдельная деталь
        const nrm = gm.geo.attributes.normal.array;
        gm.collar.forEach((i, j) => {
          const a = g.anchor[i - g.nMain] * 3, t = [0.0005, 0.006, 0.0045][Math.floor(j / gm.CL)] * gm.flip;
          pos[i * 3] += nrm[a] * t; pos[i * 3 + 1] += nrm[a + 1] * t; pos[i * 3 + 2] += nrm[a + 2] * t;
        });
        // каждый ряд воротника — замкнутая линия: сглаживаем вдоль неё, чтобы край не волнился (шум нормалей ткани)
        const CL = gm.CL, tmp = new Float32Array(CL * 3);
        for (let r = 0; r < 3; r++) for (let it = 0; it < (r ? 4 : 2); it++) {
          for (let k = 0; k < CL; k++) {
            const a = gm.collar[r * CL + (k + CL - 1) % CL] * 3, b = gm.collar[r * CL + k] * 3, c = gm.collar[r * CL + (k + 1) % CL] * 3;
            for (let q = 0; q < 3; q++) tmp[k * 3 + q] = (pos[a + q] + 2 * pos[b + q] + pos[c + q]) / 4;
          }
          for (let k = 0; k < CL; k++) { const b = gm.collar[r * CL + k] * 3; for (let q = 0; q < 3; q++) pos[b + q] = tmp[k * 3 + q]; }
        }
        gm.geo.computeVertexNormals();
      }
    }
    if (garments.some((gm) => gm.leg)) applyBodyMask();
    if (garments.length < 2) return;
    for (const gm of garments) gm.grid = gridOf(gm);
    for (let k = garments.length - 2; k >= 0; k--) { tuckUnder(garments[k], garments.slice(k + 1)); finishGarment(garments[k]); }
  }

  // Бельё рисуется шейдером прямо на поверхности тела (по высоте на исходной фигуре),
  // поэтому у него ровный край и оно никогда не просвечивает сквозь одежду.
  function buildUnderwear() {
    const male = params && params.gender === "m";
    const r = A.build({ gender: male ? "m" : "f", height: male ? 180 : 168, weight: male ? 76 : 58, shape: "none" });
    const P = r.pos, L = r.levels, k = (male ? 1.8 : 1.68) / 1.68;
    const sOf = (y) => (y - L.legY) / (L.neckY - L.legY), bustS = sOf(L.bustY);
    const arr = bodyGeo.attributes.aUnder.array;
    for (let i = 0; i < A.N; i++) { arr[i * 2] = sOf(P[i * 3 + 1]); arr[i * 2 + 1] = Math.abs(P[i * 3]) / k; }
    bodyGeo.attributes.aUnder.needsUpdate = true;
    if (skinGeo) { const a2 = skinGeo.attributes.aUnder.array; for (let r = 0; r < RIG.NR; r++) { a2[r * 2] = arr[RIG.rv[r] * 2]; a2[r * 2 + 1] = arr[RIG.rv[r] * 2 + 1]; } skinGeo.attributes.aUnder.needsUpdate = true; }
    if (male) underU.uBra.value.set(9, -9, 0);
    else underU.uBra.value.set(bustS - 0.1, bustS + 0.065, (L.acromion[0] / k) * 0.92);
  }

  /* ---------- аватар ---------- */
  function setupAvatar() {
    posAttr = new THREE.BufferAttribute(new Float32Array(A.N * 3), 3);
    bodyGeo = new THREE.BufferGeometry();
    bodyGeo.setAttribute("position", posAttr);
    bodyGeo.setIndex(new THREE.BufferAttribute(A.tris.body, 1));
    eyesGeo = new THREE.BufferGeometry();
    eyesGeo.setAttribute("position", posAttr);
    eyesGeo.setIndex(new THREE.BufferAttribute(A.tris.eyes, 1));
    bodyGeo.setAttribute("aUnder", new THREE.BufferAttribute(new Float32Array(A.N * 2), 2));
    if (RIG) { // отображаемая кожа: вершины разрезаны по швам UV-развёртки
      skinGeo = new THREE.BufferGeometry();
      skinGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(RIG.NR * 3), 3));
      skinGeo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(RIG.NR * 3), 3));
      skinGeo.setAttribute("uv", new THREE.BufferAttribute(RIG.uv, 2));
      skinGeo.setAttribute("aUnder", new THREE.BufferAttribute(new Float32Array(RIG.NR * 2), 2));
      skinGeo.setIndex(new THREE.BufferAttribute(RIG.rt, 1));
    }
    avatarMesh = new THREE.Mesh(skinGeo || bodyGeo, skinMat);
    avatarMesh.castShadow = avatarMesh.receiveShadow = true;
    eyesMesh = new THREE.Mesh(eyesGeo, eyeMat);
    avatarGroup.add(avatarMesh, eyesMesh);
    setupHair();
  }

  /* --- волосы: «скульптурная» причёска по коже головы, как у базовых аватаров CLO --- */
  let hairGeo, hairMesh, bunMesh, HAIR = null;
  function eyeCenters(P) {
    const L = [0, 0, 0], R = [0, 0, 0];
    let nl = 0, nr = 0;
    for (const i of new Set(A.tris.eyes)) {
      const t = P[i * 3] > 0 ? L : R;
      t[0] += P[i * 3]; t[1] += P[i * 3 + 1]; t[2] += P[i * 3 + 2];
      P[i * 3] > 0 ? nl++ : nr++;
    }
    return { L: L.map((v) => v / nl), R: R.map((v) => v / nr) };
  }
  const headCenter = (E) => [0, (E.L[1] + E.R[1]) / 2 + 0.01, (E.L[2] + E.R[2]) / 2 - 0.075];

  function setupHair() {
    const P = REST.P, E = eyeCenters(P), Hc = headCenter(E);
    const ey = (E.L[1] + E.R[1]) / 2;
    const w = new Float32Array(A.N).fill(-1); // -1 = не волосы; иначе 0..1 (от линии роста к макушке)
    const edge = new Float32Array(A.N);       // 0 у самого края (цвет кожи) → 1 (полный цвет волос)
    const uv = new Float32Array(A.N * 2);
    const FADE = 0.24;                          // ширина мягкого края, рад (шире треугольников сетки)
    for (const i of new Set(A.tris.body)) {
      const x = P[i * 3] - Hc[0], y = P[i * 3 + 1] - Hc[1], z = P[i * 3 + 2] - Hc[2];
      if (Math.hypot(x, y, z) > 0.15 || P[i * 3 + 1] < ey - 0.075) continue;
      const el = Math.atan2(y, Math.hypot(x, z)), az = Math.atan2(x, z);
      // линия роста волос: высоко на лбу, выше ушей по бокам, низко на затылке
      const th = 0.55 * Math.cos(az) + 0.24 * Math.sin(az) ** 2;
      if (el <= th - FADE) continue;
      w[i] = el > th ? smooth((el - th) / 0.55) : 0;
      edge[i] = smooth((el - th + FADE) / (FADE * 1.25));
      uv[i * 2] = az * 9; uv[i * 2 + 1] = el * 3;
    }
    HAIR_EDGE = edge;
    const idx = [];
    const B = A.tris.body;
    for (let t = 0; t < B.length; t += 3) {
      if (w[B[t]] >= 0 && w[B[t + 1]] >= 0 && w[B[t + 2]] >= 0) idx.push(B[t], B[t + 1], B[t + 2]);
      else for (let k = 0; k < 3; k++) if (w[B[t + k]] >= 0) edge[B[t + k]] = 0; // граница оболочки — полностью прозрачна
    }
    const verts = [...new Set(idx)];
    // габариты головы под волосами (относительно центра) — для объёмных причёсок
    const R = { x: 0, y: 0, zf: 0, zb: 0, eye: E.L[0] - E.R[0] };
    for (const i of verts) {
      const x = Math.abs(P[i * 3] - Hc[0]), y = P[i * 3 + 1] - Hc[1], z = P[i * 3 + 2] - Hc[2];
      if (x > R.x) R.x = x; if (y > R.y) R.y = y; if (z > R.zf) R.zf = z; if (-z > R.zb) R.zb = -z;
    }
    HAIR = { w, verts, R };
    hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(A.N * 3), 3));
    hairGeo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    hairGeo.setAttribute("aEdge", new THREE.BufferAttribute(edge, 1));
    hairGeo.setIndex(idx);
    // рельеф прядей: тонкие полосы вдоль направления роста
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), im = g.createImageData(64, 64);
    for (let yy = 0; yy < 64; yy++) for (let xx = 0; xx < 64; xx++) {
      const s = Math.cos((xx / 64) * Math.PI * 2 * 9 + Math.sin(yy * 0.2) * 0.6) * 0.5;
      const o = (yy * 64 + xx) * 4;
      im.data[o] = Math.round((0.5 + s * 0.45) * 255); im.data[o + 1] = 128; im.data[o + 2] = 235; im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const nt = new THREE.CanvasTexture(c);
    nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
    hairMat.normalMap = nt;
    hairMat.normalScale.set(0.6, 0.6);
    bunMat.normalMap = nt;
    bunMat.normalScale.set(0.6, 0.6);
    hairMesh = new THREE.Mesh(hairGeo, hairMat);
    hairMesh.castShadow = false; // тонкая оболочка: её тень даёт ступеньки на лбу
    bunMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), bunMat);
    bunMesh.castShadow = true;
    bunMat.side = THREE.DoubleSide;
    styleMesh = new THREE.Mesh(new THREE.BufferGeometry(), hairCardMat);
    styleMesh.castShadow = false; // карта теней не знает о прозрачных промежутках прядей — тень ложилась бы полосами
    styleMesh.visible = false;
    avatarGroup.add(hairMesh, bunMesh, styleMesh);
  }

  /* --- причёски: пряди-ленты, уложенные в Blender по голове аватара (hair/<стиль>.<пол>.js) --- */
  const HDATA = {}, HWAIT = {};
  window.MOON_HAIR = (d) => {
    const key = d.style + "." + d.gender, str = atob(d.pos), bin = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) bin[i] = str.charCodeAt(i);
    const q = new Int16Array(bin.buffer), local = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) local[i] = q[i] / 40000;
    const sh = atob(d.shade);
    HDATA[key] = { key, cards: d.cards, segs: d.segs, eye: d.eye, local, shade: Uint8Array.from(sh, (c) => c.charCodeAt(0)) };
    (HWAIT[key] || []).forEach((cb) => cb(HDATA[key]));
    delete HWAIT[key];
  };
  // Пряди: каждая лента — пучок отдельных волосков (промежутки вырезаются по альфе),
  // блик анизотропный (Kajiya–Kay) вдоль волоса: основной белёсый и второй, окрашенный цветом волос.
  const hairCardMat = new THREE.MeshStandardMaterial({ color: lin("#3b2619"), roughness: 0.55, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, envMapIntensity: 0.35 });
  hairCardMat.onBeforeCompile = (sh) => {
    sh.vertexShader = "attribute float aShade;\nattribute vec3 aTan;\nvarying float vShade;\nvarying vec2 vHuv;\nvarying vec3 vTan;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vShade = aShade; vHuv = uv; vTan = normalize((modelViewMatrix * vec4(aTan, 0.0)).xyz);");
    sh.fragmentShader = "varying float vShade;\nvarying vec2 vHuv;\nvarying vec3 vTan;\n" +
      sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      // волоски внутри пряди: к кончикам их меньше и они тоньше
      float fx = vHuv.x * 9.0 + vShade * 17.0 + sin(vHuv.y * 7.0 + vShade * 40.0) * 0.6;
      float hid = floor(fx), hf = fract(fx);
      float hr = fract(sin(hid * 12.9898 + vShade * 78.233) * 43758.5453);
      float wdt = mix(1.25, 0.6, smoothstep(0.55, 1.0, vHuv.y)) * mix(0.8, 1.0, hr);
      float aa = fwidth(fx) * 0.75 + 0.02;
      float a = 1.0 - smoothstep(wdt * 0.5 - aa, wdt * 0.5 + aa, abs(hf - 0.5));
      if (vHuv.y > 1.0 - 0.22 * hr) a = 0.0; // волоски разной длины — рваный край пряди
      // лента, повёрнутая к камере ребром, сжалась бы в тёмную линию — такие участки не рисуем
      vec3 fN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      a *= smoothstep(0.12, 0.3, abs(dot(fN, normalize(vViewPosition))));
      diffuseColor.a = a;
      float streak = 0.8 + 0.2 * sin(vHuv.x * 38.0 + vShade * 60.0) * sin(vHuv.x * 11.0 + vShade * 9.0);
      diffuseColor.rgb *= mix(0.72, 1.12, vShade) * streak * mix(0.55, 1.0, hr) * mix(0.6, 1.0, smoothstep(0.0, 0.3, vHuv.y));`)
        // холст прозрачный: оставшиеся после отсечения волоски должны быть полностью непрозрачными
        .replace("#include <alphatest_fragment>", "#include <alphatest_fragment>\n  diffuseColor.a = 1.0;")
        // нормаль — «от головы наружу», одинаковая с обеих сторон ленты: свет ложится как на объём волос, а не на отдельные полоски
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 geometryNormal = normal;")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(0.7, 0.9, vShade);")
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      {
        vec3 Tn = normalize(vTan), Vv = normalize(vViewPosition);
        for (int li = 0; li < NUM_DIR_LIGHTS; li++) {
          vec3 Ld = directionalLights[li].direction, Hh = normalize(Ld + Vv);
          float wrap = clamp(dot(normal, Ld) * 0.6 + 0.4, 0.0, 1.0);
          float t1 = dot(Tn, Hh) + 0.08, t2 = dot(Tn, Hh) - 0.12;
          float s1 = pow(sqrt(max(0.0, 1.0 - t1 * t1)), 120.0) * 0.1;
          float s2 = pow(sqrt(max(0.0, 1.0 - t2 * t2)), 28.0) * 0.22;
          reflectedLight.directSpecular += directionalLights[li].color * wrap * (vec3(s1) + s2 * diffuseColor.rgb * 2.2) * (0.6 + 0.4 * vShade);
        }
      }
      #endif`);
  };
  let styleMesh = null, hairStyle = null, styleData = null;
  const styleNow = () => hairStyle || (params && params.gender === "m" ? "short" : "long");
  function buildStyle() {
    const st = styleNow(), gender = params && params.gender === "m" ? "m" : "f", key = st + "." + gender;
    styleData = null;
    if (styleMesh) styleMesh.visible = false;
    if (st === "buzz") { if (cur) placeHair(); return; }
    const done = (d) => {
      if (styleNow() !== st || (params && params.gender === "m" ? "m" : "f") !== gender) return; // пока грузилось, выбор изменился
      const R = d.segs + 1, nv = d.cards * R * 2, uv = new Float32Array(nv * 2), shade = new Float32Array(nv), idx = [];
      for (let c = 0; c < d.cards; c++) for (let k = 0; k < R; k++) for (let s = 0; s < 2; s++) {
        const v = (c * R + k) * 2 + s;
        uv[v * 2] = s; uv[v * 2 + 1] = k / d.segs; shade[v] = d.shade[c] / 255;
        if (s === 0 && k < d.segs) idx.push(v, v + 1, v + 3, v, v + 3, v + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setAttribute("aShade", new THREE.BufferAttribute(shade, 1));
      // касательная вдоль пряди (для анизотропного блика) — по соседним точкам той же стороны ленты
      const tan = new Float32Array(nv * 3), L = d.local;
      for (let c = 0; c < d.cards; c++) for (let k = 0; k < R; k++) for (let s2 = 0; s2 < 2; s2++) {
        const v = (c * R + k) * 2 + s2, a = (c * R + Math.max(0, k - 1)) * 2 + s2, b = (c * R + Math.min(R - 1, k + 1)) * 2 + s2;
        const tx = L[b * 3] - L[a * 3], ty = L[b * 3 + 1] - L[a * 3 + 1], tz = L[b * 3 + 2] - L[a * 3 + 2], l = Math.hypot(tx, ty, tz) || 1;
        tan[v * 3] = tx / l; tan[v * 3 + 1] = ty / l; tan[v * 3 + 2] = tz / l;
      }
      geo.setAttribute("aTan", new THREE.BufferAttribute(tan, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      geo.setIndex(idx);
      styleMesh.geometry.dispose();
      styleMesh.geometry = geo;
      styleData = d;
      if (cur) placeHair();
    };
    if (HDATA[key]) return done(HDATA[key]);
    if (HWAIT[key]) { HWAIT[key].push(done); return; }
    HWAIT[key] = [done];
    const s = document.createElement("script");
    s.src = "hair/" + key + ".js";
    s.onerror = () => { delete HWAIT[key]; };
    document.head.appendChild(s);
  }

  // Пряди запечены по голому телу: ниже подбородка они оказались бы под одеждой и «прорастали» сквозь неё.
  // Выталкиваем такие точки наружу над самой внешней вещью (по нормали ближайшей вершины ткани).
  let styleBase = null, hairY = 0, hairBody = null;
  function hairOverCloth() {
    if (!styleData || !styleBase || !styleMesh) return;
    if (window.__NOHAIRPUSH) { styleMesh.geometry.attributes.position.array.set(styleBase); styleMesh.geometry.attributes.position.needsUpdate = true; return; }
    const out = styleMesh.geometry.attributes.position.array;
    out.set(styleBase);
    // 1) из тела: пряди с затылка проходят сквозь шею и плечи и выглядывают из кожи тонкими линиями
    if (cur && bodyGeo.attributes.normal) {
      const BP = posAttr.array, BN = bodyGeo.attributes.normal.array;
      if (!hairBody || hairBody.cur !== cur) {
        if (!SKIN) { SKIN = new Uint8Array(A.N); for (const i of A.tris.body) SKIN[i] = 1; }
        const grid = new Map();
        let sgn = 0;
        for (let i = 0; i < A.N; i++) {
          if (!SKIN[i] || BP[i * 3 + 1] > hairY + 0.06 || BP[i * 3 + 1] < hairY - 0.45) continue;
          const k = cellKey(BP[i * 3], BP[i * 3 + 1], BP[i * 3 + 2]), c = grid.get(k);
          if (c) c.push(i); else grid.set(k, [i]);
          sgn += BN[i * 3] * BP[i * 3] + BN[i * 3 + 2] * BP[i * 3 + 2];
        }
        hairBody = { cur, grid, f: sgn < 0 ? -1 : 1 };
      }
      const { grid, f } = hairBody, GAP = 0.003;
      for (let i = 0; i < out.length; i += 3) {
        if (out[i + 1] > hairY + 0.03) continue;
        for (let pass = 0; pass < 2; pass++) {
          const j = nearestIn(grid, BP, out[i], out[i + 1], out[i + 2]);
          if (j < 0) break;
          const nx = BN[j * 3] * f, ny = BN[j * 3 + 1] * f, nz = BN[j * 3 + 2] * f;
          const d = (out[i] - BP[j * 3]) * nx + (out[i + 1] - BP[j * 3 + 1]) * ny + (out[i + 2] - BP[j * 3 + 2]) * nz;
          if (d < GAP && d > -0.05) { const k = GAP - d; out[i] += nx * k; out[i + 1] += ny * k; out[i + 2] += nz * k; } else break;
        }
      }
    }
    // 2) из одежды
    if (garments.length) {
      const list = garments.map((gm) => ({ gm, grid: gridOf(gm), pos: gm.geo.attributes.position.array, nrm: gm.geo.attributes.normal.array, f: gm.flip }));
      const GAP = 0.005;
      for (let i = 0; i < out.length; i += 3) {
        const y = out[i + 1];
        if (y > hairY) continue;
        // направление пряди от вертикальной оси тела: ткань должна смотреть в ту же сторону,
        // иначе прядь за шеей «вытолкнуло» бы к воротнику спереди
        const rl = Math.hypot(out[i], out[i + 2]) || 1, rx = out[i] / rl, rz = out[i + 2] / rl;
        for (let pass = 0; pass < 2; pass++) for (const L of list) {
          const j = nearestIn(L.grid, L.pos, out[i], out[i + 1], out[i + 2]);
          if (j < 0) continue;
          const nx = L.nrm[j * 3] * L.f, ny = L.nrm[j * 3 + 1] * L.f, nz = L.nrm[j * 3 + 2] * L.f;
          if (nx * rx + nz * rz < 0.35) continue;
          const d = (out[i] - L.pos[j * 3]) * nx + (out[i + 1] - L.pos[j * 3 + 1]) * ny + (out[i + 2] - L.pos[j * 3 + 2]) * nz;
          if (d < GAP && d > -0.04) { const k = GAP - d; out[i] += nx * k; out[i + 1] += ny * k; out[i + 2] += nz * k; }
        }
      }
    }
    styleMesh.geometry.attributes.position.needsUpdate = true;
    styleMesh.geometry.computeBoundingSphere();
  }

  function placeHair() {
    if (!HAIR || !bodyGeo.attributes.normal) return; // нормали появятся в applyBody, он и расставит волосы
    const P = cur.pos, N = bodyGeo.attributes.normal.array, out = hairGeo.attributes.position.array;
    const male = params && params.gender === "m", st = styleNow();
    const base = st === "buzz" ? 0.0012 : 0.002, extra = st === "buzz" ? 0 : 0.003; // под прядями — тонкая «шапочка», чтобы не просвечивала кожа
    for (const i of HAIR.verts) {
      const t = (base + extra * HAIR.w[i]) * HAIR_EDGE[i];
      out[i * 3] = P[i * 3] + N[i * 3] * t;
      out[i * 3 + 1] = P[i * 3 + 1] + N[i * 3 + 1] * t;
      out[i * 3 + 2] = P[i * 3 + 2] + N[i * 3 + 2] * t;
    }
    hairGeo.attributes.position.needsUpdate = true;
    hairGeo.computeVertexNormals();
    hairGeo.computeBoundingSphere();
    const E = eyeCenters(P), Hc = headCenter(E);
    eyeU.uEyeL.value.set(...E.L);
    eyeU.uEyeR.value.set(...E.R);
    // пучок на затылке (женский аватар)
    bunMesh.visible = false;
    styleMesh.visible = !!styleData;
    if (styleData) {
      const k = (E.L[0] - E.R[0]) / styleData.eye, loc = styleData.local, out2 = styleMesh.geometry.attributes.position.array;
      for (let i = 0; i < loc.length; i += 3) { out2[i] = Hc[0] + loc[i] * k; out2[i + 1] = Hc[1] + loc[i + 1] * k; out2[i + 2] = Hc[2] + loc[i + 2] * k; }
      const nr = styleMesh.geometry.attributes.normal.array;
      for (let i = 0; i < loc.length; i += 3) {
        const x = out2[i] - Hc[0], y = Math.max(0, out2[i + 1] - Hc[1]) + 0.02, z = out2[i + 2] - (Hc[2] - 0.01), l = Math.hypot(x, y, z) || 1;
        nr[i] = x / l; nr[i + 1] = y / l; nr[i + 2] = z / l;
      }
      styleMesh.geometry.attributes.position.needsUpdate = true;
      styleMesh.geometry.attributes.normal.needsUpdate = true;
      styleMesh.geometry.computeBoundingSphere();
      hairY = Hc[1] - 0.09;
      // пряди, застрявшие при симуляции перед горлом (тянутся поперёк шеи), убираем целиком
      {
        const BP = posAttr.array;
        let cx = 0, cz = 0, cn = 0;
        for (let i = 0; i < A.N; i++) {
          const y = BP[i * 3 + 1];
          if (y < hairY - 0.08 || y > hairY || Math.abs(BP[i * 3]) > 0.07) continue;
          cx += BP[i * 3]; cz += BP[i * 3 + 2]; cn++;
        }
        if (cn) {
          cx /= cn; cz /= cn;
          const R = styleData.segs + 1, per = R * 2;
          for (let c = 0; c < styleData.cards; c++) {
            let bad = false;
            for (let v = c * per; v < (c + 1) * per && !bad; v++) {
              const x = out2[v * 3], y = out2[v * 3 + 1], z = out2[v * 3 + 2];
              if (Math.abs(x - cx) < 0.035 && z > cz + 0.02 && y < hairY + 0.04 && y > hairY - 0.3) bad = true;
            }
            if (bad) for (let v = c * per; v < (c + 1) * per; v++) { out2[v * 3] = out2[c * per * 3]; out2[v * 3 + 1] = out2[c * per * 3 + 1]; out2[v * 3 + 2] = out2[c * per * 3 + 2]; }
          }
        }
      }
      styleBase = out2.slice();
      hairOverCloth();
    }
    const s = (params ? params.height : 168) / 168;
    bunMesh.position.set(Hc[0], Hc[1] - 0.012 * s, Hc[2] - 0.098 * s);
    bunMesh.scale.set(0.046 * s, 0.04 * s, 0.038 * s);
    bunMesh.rotation.x = -0.35;
  }

  function applyBody() {
    computePose();
    posedBody(posAttr.array);
    posAttr.needsUpdate = true;
    bodyGeo.computeVertexNormals();
    eyesGeo.computeVertexNormals();
    bodyGeo.computeBoundingSphere();
    eyesGeo.computeBoundingSphere();
    if (skinGeo) {
      const P = posAttr.array, Nn = bodyGeo.attributes.normal.array, sp = skinGeo.attributes.position.array, sn = skinGeo.attributes.normal.array, rv = RIG.rv;
      for (let r = 0; r < RIG.NR; r++) { const i = rv[r] * 3; sp[r * 3] = P[i]; sp[r * 3 + 1] = P[i + 1]; sp[r * 3 + 2] = P[i + 2]; sn[r * 3] = Nn[i]; sn[r * 3 + 1] = Nn[i + 1]; sn[r * 3 + 2] = Nn[i + 2]; }
      skinGeo.attributes.position.needsUpdate = skinGeo.attributes.normal.needsUpdate = true;
      skinGeo.computeBoundingSphere();
      const g = params && params.gender === "m" ? "m" : "f";
      if (skinG !== g) {
        skinG = g;
        tex(SKIN_TEX[g].name, (t) => { if (skinG !== g) return; skinMat.map = t; skinMat.needsUpdate = true; applySkinTone(); });
      }
    }
    placeHair();
    placeProxies();
    buildShoes();
  }

  /* ---------- студия ---------- */
  function radialTexture(inner, outer) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const x = c.getContext("2d"), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, inner); g.addColorStop(1, outer);
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }
  // карта окружения: тёмная студия с тремя софтбоксами — мягкие блики на коже и ткани, как на фотосъёмке
  function buildEnv() {
    const env = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.037, 0.045), side: THREE.BackSide }));
    room.position.y = 2;
    env.add(room);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.058, 0.055) }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.9;
    env.add(floor);
    const box = (w, h, x, y, z, c, k) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 1, 0); env.add(m);
    };
    box(2.4, 3.2, -3.2, 3, 4.2, 0xfff3e6, 5.5);  // ключевой софтбокс слева спереди
    box(3.4, 2.2, 4.6, 1.8, 2.8, 0xf4f6ff, 1.6);  // заполняющий справа
    box(1.2, 4.0, 2.8, 2.6, -4.6, 0xc9d3ff, 4.0); // контровой сзади
    box(4.0, 4.0, 0, 6, 0, 0xffffff, 1.2);        // потолок
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.035).texture;
    pm.dispose();
  }
  function buildStudio() {
    if (renderer) buildEnv();
    scene.add(new THREE.HemisphereLight(0xe9ecf5, 0x15161c, 0.22));
    const key = new THREE.DirectionalLight(0xfff1de, 0.9);
    key.position.set(-2.2, 4.2, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 2.3, bottom: -0.3, near: 0.5, far: 12 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 5;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xbac3ff, 0.75);
    rim.position.set(2.6, 3, -3.2);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.12);
    fill.position.set(3, 1.4, 2.6);
    scene.add(fill);

    const podium = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.03, 96), new THREE.MeshStandardMaterial({ color: lin("#171a22"), roughness: 0.35, metalness: 0.2 }));
    podium.position.y = -0.015;
    podium.receiveShadow = true;
    scene.add(podium);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.0025, 8, 128), new THREE.MeshBasicMaterial({ color: lin("#e9e4d6"), transparent: true, opacity: 0.55 }));
    edge.rotation.x = Math.PI / 2;
    edge.position.y = 0.001;
    scene.add(edge);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshBasicMaterial({ map: radialTexture("rgba(233,228,214,0.16)", "rgba(233,228,214,0)"), transparent: true, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = -0.029;
    scene.add(pool);
    const grid = new THREE.GridHelper(10, 40, 0x3a3f4d, 0x262a35);
    grid.position.y = -0.03;
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    scene.add(grid);
  }

  /* ---------- камера ---------- */
  const targetY = () => (params ? params.height / 100 : 1.7) * 0.53;
  function setCamera(theta, phi, r) {
    const t = controls ? controls.target : new THREE.Vector3(0, targetY(), 0);
    camera.position.set(t.x + r * Math.sin(phi) * Math.sin(theta), t.y + r * Math.cos(phi), t.z + r * Math.sin(phi) * Math.cos(theta));
    camera.lookAt(t);
  }
  function currentSpherical() {
    const t = controls.target, v = camera.position.clone().sub(t), r = v.length();
    return { theta: Math.atan2(v.x, v.z), phi: Math.acos(clamp(v.y / r, -1, 1)), r };
  }
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!visible) return;
    time += dt;
    if (controls) {
      if (!camLock) controls.target.y += (targetY() - controls.target.y) * 0.12;
      if (camTween) {
        camTween.t = Math.min(1, camTween.t + dt / 0.7);
        const e = 1 - Math.pow(1 - camTween.t, 3), a = camTween.from, b = camTween.to;
        const dTh = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
        setCamera(a.theta + dTh * e, a.phi + (b.phi - a.phi) * e, a.r + (b.r - a.r) * e);
        if (camTween.t >= 1) camTween = null;
      }
      controls.update();
    } else {
      if (autoRotate && !reduceMotion) root.rotation.y += dt * 0.35;
      setCamera(0, 1.47, homeDist);
    }
    renderer.render(scene, camera);
    frames++;
  }
  let frames = 0, camLock = false;

  /* ---------- API ---------- */
  window.Fit3D = {
    ok: true,
    init(cv, st, o = {}) {
      canvas = cv; stage = st; opts = o;
      try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { this.ok = false; return false; }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.88;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      A = MHAvatar.create(window.MH_DATA);
      classify();
      decodeRig();
      if (RIG && A.setArmWeights) { const w = new Float32Array(RIG.arm.length); for (let i = 0; i < w.length; i++) w[i] = RIG.arm[i] / 255; A.setArmWeights(w); }

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
      root = new THREE.Group();
      avatarGroup = new THREE.Group();
      garmentGroup = new THREE.Group();
      root.add(avatarGroup, garmentGroup);
      scene.add(root);
      buildStudio();
      setupAvatar();

      if (o.controls !== false && THREE.OrbitControls) {
        controls = new THREE.OrbitControls(camera, canvas);
        Object.assign(controls, {
          enableDamping: true, dampingFactor: 0.08, enablePan: false,
          minDistance: 1.0, maxDistance: 7, minPolarAngle: 0.3, maxPolarAngle: 1.62,
          autoRotateSpeed: 1.1, rotateSpeed: 0.7, zoomSpeed: 0.8,
        });
        controls.autoRotate = autoRotate && !reduceMotion;
        controls.target.set(0, targetY(), 0);
        setCamera(0.35, 1.47, homeDist);
        controls.addEventListener("start", () => { camTween = null; });
      }
      new ResizeObserver(resize).observe(stage);
      if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(stage);
      resize();
      requestAnimationFrame(tick);
      return true;
    },
    setBody(p) {
      if (!A) return null;
      const genderChanged = !params || params.gender !== p.gender;
      params = { ...p };
      cur = A.build(params);
      if (genderChanged) { buildUnderwear(); buildStyle(); }
      applyBody();
      if (genderChanged) { clearGarments(); applyBodyMask(); syncOutfit(); } else updateGarments();
      return cur.meas;
    },
    // комплект: [{ product, girths }] — обхваты изделия выбранного размера, см
    setOutfit(list) { outfit = (list || []).filter((o) => o && o.product); syncOutfit(); },
    setGarment(p, girths) { this.setOutfit(p ? [{ product: p, girths }] : []); },
    setView(v) {
      if (!controls) return;
      const th = { front: 0, side: Math.PI / 2, back: Math.PI, "34": Math.PI / 4 }[v] ?? 0;
      this.setAutoRotate(false);
      camTween = { t: 0, from: currentSpherical(), to: { theta: th, phi: 1.47, r: currentSpherical().r } };
    },
    resetCamera() { if (controls) camTween = { t: 0, from: currentSpherical(), to: { theta: 0.35, phi: 1.47, r: homeDist } }; },
    setFitMap(on) {
      fitMap = !!on;
      garments.forEach((g) => (g.mesh.material = fitMap ? fitMat : g.mat));
    },
    setAvatarVisible(on) { avatarGroup.visible = !!on; },
    setAutoRotate(on) { autoRotate = !!on; if (controls) controls.autoRotate = autoRotate && !reduceMotion; },
    // обувь аватара: "none" | "sneakers" | "shoes"
    setShoes(kind) { shoeKind = SHOE[kind] !== undefined ? kind : "sneakers"; if (cur) { buildShoes(); updateGarments(); } },
    setTone(hex) { skinTone = hex; applySkinTone(); },
    setHair(hex) { hairMat.color.copy(lin(hex)); browMat.color.copy(lin(hex)).multiplyScalar(0.8); for (const [k, m] of Object.entries(proxyMeshes)) if (k.startsWith("brow")) m.material.color.copy(browMat.color); bunMat.color.copy(hairMat.color); hairCardMat.color.copy(hairMat.color); },
    // причёска: "buzz" | "short" | "bun" | "bob" | "long"; null — по умолчанию для пола
    setHairStyle(st) { hairStyle = st || null; if (HAIR) buildStyle(); },
    // отладка: принудительно отрисовать кадр (для автоматических скриншотов)
    renderNow() { if (renderer) { if (controls) controls.update(); renderer.render(scene, camera); } },
    // отладка: поставить камеру в точку pos и смотреть на target (для крупных планов в тестах)
    debugCam(pos, target) { if (!controls) return; camLock = true; controls.minDistance = 0.3; controls.target.set(...target); camera.position.set(...pos); camTween = null; this.setAutoRotate(false); },
    // отладка: сколько кадров отрисовано и что в кадре
    get debug() {
      return renderer ? {
        frames, visible, tris: renderer.info.render.triangles, calls: renderer.info.render.calls,
        cam: camera.position.toArray().map((v) => +v.toFixed(2)), size: [stage.clientWidth, stage.clientHeight],
        bodyR: bodyGeo && bodyGeo.boundingSphere ? +bodyGeo.boundingSphere.radius.toFixed(2) : null,
        garments: garments.map((g) => g.data.key), nan: garments.map((g) => g.geo).map((g) => {
          let n = 0; for (const name of ["position", "normal", "uv"]) { const a = g.attributes[name]; if (a) for (const v of a.array) if (!Number.isFinite(v)) n++; } return n;
        }),
      } : null;
    },
  };
})();
