# MOON — пошив и симуляция одежды в Blender (headless).
# blender -b --python bake.py -- <bake_dir> <out_dir> <gender f|m> <id,id,...|all> [render]
import bpy, bmesh, json, sys, math, os, time, base64, heapq
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]
BAKE_DIR, OUT_DIR, GENDER, IDS = os.path.abspath(argv[0]), os.path.abspath(argv[1]), argv[2], argv[3]
RENDER = "render" in argv[4:]
NOSIM = "nosim" in argv[4:]

PRODUCTS = {
    "selene": dict(gender="f", type="top", top=1, bottom=-0.12, sleeve=0.95, neck="crew", collar="shirt", buttons="shirt", front=0.011, fitted=True, ease=dict(bust=10, waist=11, hips=10, upperarm=8), fabric="cotton"),
    "eclipse": dict(gender="f", type="top", top=0.7, bottom=-0.05, sleeve=0, straps=True, ease=dict(bust=4, waist=7, hips=5), fabric="satin"),
    "crater": dict(gender="m", type="top", top=1, bottom=-0.10, sleeve=0.97, neck="crew", ease=dict(bust=18, waist=22, hips=14, upperarm=12), fabric="knit"),
    "mare": dict(gender="m", type="top", top=1, bottom=-0.08, sleeve=0.3, neck="v", vapex=0.085, collar="lapel", lapel=0.05, buttons="shirt", front=0.011, ease=dict(bust=14, waist=16, hips=12, upperarm=10), fabric="linen"),
    "tide": dict(gender="f", type="skirt", skirt=0.45, flare=0.45, ease=dict(waist=2, hips=10), fabric="cotton"),
    "nocturne": dict(gender="f", type="dress", top=0.7, straps=True, skirt=0.72, flare=0.3, ease=dict(bust=6, waist=10, hips=9), fabric="satin"),
    "halo": dict(gender="f", type="dress", top=1, neck="scoop", sleeve=0.32, skirt=0.5, flare=0.6, ease=dict(bust=7, waist=5, hips=14, upperarm=6), fabric="cotton"),
    "umbra": dict(gender="f", type="dress", top=1, neck="scoop", sleeve=0.95, skirt=0.4, flare=0.25, ease=dict(bust=6, waist=6, hips=8, upperarm=5), fabric="velvet"),
    "apogee": dict(gender="m", type="coat", top=1, neck="v", collar="lapel", lapel=0.085, buttons="double", front=0.085, sleeve=1, skirt=0.62, flare=0.12, ease=dict(bust=18, waist=20, hips=18, upperarm=12), fabric="coating"),
    "perigee": dict(gender="f", type="coat", top=1, neck="v", collar="lapel", lapel=0.09, buttons="double", front=0.085, sleeve=1, skirt=0.58, flare=0.2, belt=True, ease=dict(bust=16, waist=12, hips=16, upperarm=11), fabric="twill"),
    "nova": dict(gender="f", type="coat", top=1, neck="v", vapex=-0.03, collar="lapel", lapel=0.07, buttons="single", front=0.012, sleeve=1, skirt=0.1, flare=0.03, ease=dict(bust=12, waist=12, hips=10, upperarm=9), fabric="tweed"),
    "meteor": dict(gender="m", type="coat", top=1, neck="v", vapex=0.07, collar="lapel", lapel=0.06, front=0.0, sleeve=1, skirt=-0.1, flare=0.0, ease=dict(bust=14, waist=16, hips=12, upperarm=10), fabric="leather"),
    "aurora": dict(gender="f", type="top", top=1, bottom=-0.06, sleeve=0.97, neck="v", vapex=0.06, ease=dict(bust=14, waist=16, hips=12, upperarm=10), fabric="knit"),
    "zenith": dict(gender="m", type="top", top=1, bottom=-0.12, sleeve=0.95, neck="crew", collar="shirt", buttons="shirt", front=0.011, ease=dict(bust=12, waist=14, hips=10, upperarm=9), fabric="cotton"),
    "lunar": dict(gender="m", type="coat", top=1, neck="v", vapex=-0.03, collar="lapel", lapel=0.075, buttons="single", front=0.012, sleeve=1, skirt=0.12, flare=0.03, ease=dict(bust=12, waist=12, hips=10, upperarm=9), fabric="wool"),
    "orbit": dict(gender="f", type="pants", rise="high", cut="wide", ease=dict(waist=2, hips=8, thigh=20), fabric="wool"),
    "regolith": dict(gender="m", type="pants", rise="mid", cut="straight", ease=dict(waist=1, hips=3, thigh=4), fabric="denim"),
    "callisto": dict(gender="m", type="pants", rise="mid", cut="skinny", ease=dict(waist=0, hips=1, thigh=1), fabric="denim"),
    "triton": dict(gender="m", type="pants", rise="low", cut="baggy", ease=dict(waist=3, hips=10, thigh=26), fabric="denim"),
    "dune": dict(gender="m", type="pants", rise="high", cut="straight", ease=dict(waist=2, hips=6, thigh=9), fabric="corduroy"),
    "vega": dict(gender="f", type="pants", rise="mid", cut="straight", ease=dict(waist=1, hips=3, thigh=5), fabric="denim"),
    "lyra": dict(gender="f", type="pants", rise="high", cut="skinny", ease=dict(waist=0, hips=0, thigh=0), fabric="denim"),
    "ceres": dict(gender="f", type="pants", rise="low", cut="baggy", ease=dict(waist=3, hips=10, thigh=24), fabric="denim"),
    "phoebe": dict(gender="f", type="pants", rise="high", cut="flare", ease=dict(waist=1, hips=3, thigh=4), fabric="denim"),
    "kepler": dict(gender="m", type="pants", rise="mid", cut="taper", ease=dict(waist=2, hips=6, thigh=8), fabric="twill"),
    "titan": dict(gender="m", type="pants", rise="mid", cut="straight", ease=dict(waist=2, hips=7, thigh=11), fabric="wool"),
    "carina": dict(gender="f", type="pants", rise="high", cut="mom", ease=dict(waist=1, hips=6, thigh=10), fabric="denim"),
    "mira": dict(gender="f", type="pants", rise="mid", cut="relaxed", ease=dict(waist=2, hips=9, thigh=14), fabric="linen"),
    "io": dict(gender="m", type="pants", rise="mid", cut="relaxed", ease=dict(waist=2, hips=7, thigh=12), fabric="denim"),
}
FABRICS = {  # масса, растяжение, сдвиг, изгиб
    "cotton": (0.25, 15, 5, 0.5), "satin": (0.15, 10, 3, 0.08), "knit": (0.35, 8, 3, 1.5),
    "wool": (0.45, 20, 8, 3.0), "denim": (0.6, 40, 15, 8.0), "twill": (0.45, 30, 12, 9.0),
    "coating": (0.6, 30, 12, 14.0), "tweed": (0.5, 30, 12, 10.0), "leather": (0.7, 40, 20, 25.0),
    "corduroy": (0.45, 25, 10, 5.0), "velvet": (0.3, 12, 5, 0.7), "linen": (0.25, 20, 8, 1.5),
}
# брюки: высота пояса — доля пути «промежность → естественная талия» (зеркально PANTS.rise в core.js)
RISE = dict(low=0.64, mid=0.8, high=0.97)
LEG = 0.98  # низ штанины при запекании — у щиколотки; длину под рост и обувь задаёт fit3d.js (наращивает и укорачивает)
ZONES = ["bust", "waist", "hips", "upperarm", "thigh"]
EXTRA = dict(bust=14.0, waist=14.0, hips=14.0, upperarm=5.0, thigh=7.0)  # вариант B: на сколько см свободнее
DMIN = 0.007
VOXEL = 0.011
FRAMES = 55

t00 = time.time()
def log(*a):
    print("[bake %6.1fs]" % (time.time() - t00), *a, flush=True)

lerp = lambda a, b, t: a + (b - a) * t
def smooth(t):
    t = min(1.0, max(0.0, t)); return t * t * (3 - 2 * t)
def to_bl(p):
    p = np.asarray(p, dtype=np.float64); return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)
def from_bl(p):
    p = np.asarray(p, dtype=np.float64); return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)

# ---------------------------------------------------------------- тело
REF = json.load(open(os.path.join(BAKE_DIR, "ref_%s.json" % GENDER)))
V = np.array(REF["pos"], dtype=np.float64).reshape(-1, 3)
T_BODY = np.array(REF["body"], dtype=np.int64).reshape(-1, 3)
T_TIGHTS = np.array(REF["tights"], dtype=np.int64).reshape(-1, 3)
T_SKIRT = np.array(REF["skirt"], dtype=np.int64).reshape(-1, 3)
J = {k: np.array(v) for k, v in REF["joints"].items()}
L = REF["levels"]; MEAS = REF["meas"]
SC = MEAS["height"] / 170.0
ACR = np.array(L["acromion"])
legY, neckY, crotchY, bustY, waistY, hipY = L["legY"], L["neckY"], L["crotchY"], L["bustY"], L["waistY"], L["hipY"]
ankleY = float(J["l-ankle"][1])
yOfS = lambda s: legY + s * (neckY - legY)

def hull2d(P):
    P = np.unique(np.round(np.asarray(P, dtype=np.float64), 6), axis=0)
    if len(P) < 3: return P
    P = P[np.lexsort((P[:, 1], P[:, 0]))]
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo = []
    for p in P:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    up = []
    for p in P[::-1]:
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return np.array(lo[:-1] + up[:-1])
def perimeter(H):
    return float(np.linalg.norm(H - np.roll(H, -1, axis=0), axis=1).sum()) if len(H) >= 3 else 0.0
def encloses_origin(H):
    if len(H) < 3: return False
    Hn = np.roll(H, -1, axis=0)
    return bool(np.all(H[:, 0] * Hn[:, 1] - H[:, 1] * Hn[:, 0] >= 0))

def slice_mesh(Vv, T, p, n, maxR=None):
    """Срез плоскостью → связные контуры: [{'seg': (S,2,3), 'c': centroid}]"""
    p = np.asarray(p, dtype=np.float64); n = np.asarray(n, dtype=np.float64)
    if maxR is not None:
        T = T[np.linalg.norm(Vv[T[:, 0]] - p, axis=1) < maxR]
    d = (Vv - p) @ n
    dt = d[T]; s = dt > 0
    cr = ~((s[:, 0] == s[:, 1]) & (s[:, 1] == s[:, 2]))
    T = T[cr]; dt = dt[cr]; s = s[cr]
    parent = {}
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    pts = {}; segs = []
    for ti in range(len(T)):
        ks = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            if s[ti, a] != s[ti, b]:
                i, j = int(T[ti, a]), int(T[ti, b])
                key = (i, j) if i < j else (j, i)
                if key not in pts:
                    t = dt[ti, a] / (dt[ti, a] - dt[ti, b])
                    pts[key] = Vv[i] + (Vv[j] - Vv[i]) * t
                    parent[key] = key
                ks.append(key)
        if len(ks) == 2:
            segs.append(ks)
            ra, rb = find(ks[0]), find(ks[1])
            if ra != rb: parent[ra] = rb
    groups = {}
    for a, b in segs:
        groups.setdefault(find(a), []).append((pts[a], pts[b]))
    out = []
    for g in groups.values():
        if len(g) < 5: continue
        seg = np.array(g)
        out.append(dict(seg=seg, c=seg.reshape(-1, 3).mean(axis=0)))
    return out

def plane_basis(n):
    n = np.asarray(n, dtype=np.float64); n = n / np.linalg.norm(n)
    a = np.array([0.0, 0.0, 1.0]) if abs(n[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    u = np.cross(a, n); u /= np.linalg.norm(u)
    v = np.cross(n, u)
    return u, v

def ring_from_hull(H, d, K):
    """Выпуклый контур (2D) → K точек по длине дуги, смещённых наружу на d. Начало — по углу 0."""
    c = H.mean(axis=0)
    seg = np.roll(H, -1, axis=0) - H
    ln = np.linalg.norm(seg, axis=1); tot = ln.sum()
    cum = np.concatenate([[0], np.cumsum(ln)])
    s = np.linspace(0, tot, K * 4, endpoint=False)
    idx = np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(H) - 1)
    f = (s - cum[idx]) / np.maximum(ln[idx], 1e-9)
    P = H[idx] + seg[idx] * f[:, None]
    # сглаживание углов оболочки и нормали
    for _ in range(3): P = (np.roll(P, 1, axis=0) + P * 2 + np.roll(P, -1, axis=0)) / 4
    tg = np.roll(P, -1, axis=0) - np.roll(P, 1, axis=0)
    nr = np.stack([tg[:, 1], -tg[:, 0]], -1); nr /= np.maximum(np.linalg.norm(nr, axis=1), 1e-9)[:, None]
    if np.sum(nr * (P - c)) < 0: nr = -nr
    P = P + nr * d
    ang = np.arctan2(P[:, 1] - c[1], P[:, 0] - c[0])
    order = np.argsort(ang)
    P = P[order]
    # равномерно по углу → K точек (контур выпуклый, порядок по углу корректен)
    return P[np.linspace(0, len(P), K, endpoint=False).astype(int)]

def comp_pts(c, xclip=None):
    seg = c["seg"]
    if xclip is None: return seg.reshape(-1, 3)
    out = []
    for a, b in seg:
        ia, ib = abs(a[0]) <= xclip, abs(b[0]) <= xclip
        if ia: out.append(a)
        if ib: out.append(b)
        if ia != ib:
            xs = xclip if (a[0] if not ia else b[0]) > 0 else -xclip
            t = (xs - a[0]) / (b[0] - a[0]); out.append(a + (b - a) * t)
    return np.array(out) if out else np.zeros((0, 3))

def torso_pts(y, xclip):
    comps = slice_mesh(V, T_BODY, [0, y, 0], [0, 1, 0])
    tor = [c for c in comps if abs(c["c"][0]) < 0.035]
    if tor:
        best = max(tor, key=lambda c: perimeter(hull2d(c["seg"].reshape(-1, 3)[:, [0, 2]])))
        return comp_pts(best, xclip), True
    legs = [c for c in comps if 0.03 < abs(c["c"][0]) < 0.3 and perimeter(hull2d(c["seg"].reshape(-1, 3)[:, [0, 2]])) > 0.2]
    if legs: return np.concatenate([c["seg"].reshape(-1, 3) for c in legs]), False
    return np.zeros((0, 3)), False

# уровень подмышки: выше него контур торса сливается с руками
armpitY = bustY
while armpitY < neckY:
    p, _ = torso_pts(armpitY, None)
    if len(p) == 0 or np.abs(p[:, 0]).max() > ACR[0] + 0.03: break
    armpitY += 0.004
log("gender", GENDER, "armpitY %.3f acr" % armpitY, ACR.round(3), "levels", {k: round(v, 3) for k, v in L.items() if isinstance(v, float)})

# ---------------------------------------------------------------- построение оболочки
class Shell:
    def __init__(self): self.verts = []; self.faces = []
    def tube(self, rings):
        base = len(self.verts); K = len(rings[0])
        for r in rings: self.verts.extend(r.tolist())
        for i in range(len(rings) - 1):
            for k in range(K):
                a = base + i * K + k; b = base + i * K + (k + 1) % K
                self.faces.append((a, b, b + K, a + K))
        self.faces.append(tuple(base + k for k in range(K))[::-1])
        self.faces.append(tuple(base + (len(rings) - 1) * K + k for k in range(K)))
    def to_object(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata(to_bl(np.array(self.verts)).tolist(), [], self.faces)
        me.update()
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
        return ob

def trunk_d_profile(spec, extra):
    e = spec["ease"]
    ez = lambda k, fb: (e[k] + extra * EXTRA[k]) / 100.0 if k in e else fb
    eh = ez("hips", None); ew = ez("waist", None); eb = ez("bust", None)
    if eh is None: eh = ew if ew is not None else eb
    if ew is None: ew = (eh + eb) / 2 if eb is not None else eh
    if eb is None: eb = ew
    d_sh = min(0.02, max(0.009, eb / (2 * math.pi) * 0.5))
    def d(y):
        if y <= hipY: v = eh
        elif y <= waistY: v = lerp(eh, ew, (y - hipY) / (waistY - hipY))
        elif y <= bustY: v = lerp(ew, eb, (y - waistY) / (bustY - waistY))
        else: return max(DMIN, lerp(eb / (2 * math.pi), d_sh, smooth((y - bustY) / (ACR[1] - bustY))))
        return max(DMIN, v / (2 * math.pi))
    return d

def hang_envelope(rings, slope):
    """Ткань висит от груди вниз: радиус (по каждому направлению) убывает не быстрее slope·dy.
    Так рубашка и пальто перекрывают талию, как настоящая вещь, а не повторяют фигуру."""
    ys = np.array([r[:, 1].mean() for r in rings])
    ib = int(np.argmin(np.abs(ys - bustY)))
    C = rings[ib][:, [0, 2]].mean(axis=0); K = len(rings[0])
    A = np.linspace(-math.pi, math.pi, K, endpoint=False)
    polar = []
    for r in rings[: ib + 1]:
        q = r[:, [0, 2]] - C; ang = np.arctan2(q[:, 1], q[:, 0]); rad = np.hypot(q[:, 0], q[:, 1])
        o = np.argsort(ang); ang, rad = ang[o], rad[o]
        polar.append(np.interp(A, np.concatenate([ang - 2 * math.pi, ang, ang + 2 * math.pi]), np.tile(rad, 3)))
    for i in range(ib - 1, -1, -1):
        polar[i] = np.maximum(polar[i], polar[i + 1] - slope * (ys[i + 1] - ys[i]))
    for _ in range(2):  # без изломов по окружности
        polar = [(np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4 for r in polar]
    out = [np.stack([C[0] + rr * np.cos(A), np.full(K, ys[i]), C[1] + rr * np.sin(A)], -1) for i, rr in enumerate(polar)]
    return out + rings[ib + 1:]

def build_shell(spec, extra=0.0):
    sh = Shell(); K = 72
    typ = spec["type"]; e = spec["ease"]
    dprof = trunk_d_profile(spec, extra)
    info = {}
    strapless = spec.get("top", 1) < 1 and typ in ("top", "dress")
    # --- диапазон туловища ---
    if typ == "top": y_top = yOfS(spec["top"]); y_bot = yOfS(spec["bottom"])
    elif typ == "pants": y_top = crotchY + RISE[spec["rise"]] * (waistY - crotchY); y_bot = crotchY - 0.004
    elif typ == "skirt": y_top = waistY + 0.012; y_bot = hipY - spec["skirt"] * (hipY - ankleY)
    else: y_top = yOfS(spec["top"]); y_bot = hipY - spec["skirt"] * (hipY - ankleY)
    if strapless: y_top = min(y_top, armpitY - 0.012)
    full_top = spec.get("top", 0) >= 1 and typ != "pants" and typ != "skirt"
    info.update(y_top=y_top, y_bot=y_bot, full_top=full_top, strapless=strapless)
    xclip = ACR[0] + 0.006
    flare = spec.get("flare", 0.0) if typ in ("skirt", "dress", "coat") else 0.0
    hip_ring = None
    ys = np.arange((y_bot - 0.03) if typ != "pants" else y_bot, (neckY + 0.035) if full_top else (y_top + 0.03), 0.012)
    rings = []
    # опорное кольцо бёдер для юбок
    if typ in ("skirt", "dress", "coat"):
        p, _ = torso_pts(hipY, None)
        hip_ring = ring_from_hull(hull2d(p[:, [0, 2]]), dprof(hipY), 200)
        hip_c = hip_ring.mean(axis=0)
    for y in ys:
        p, is_torso = torso_pts(y, xclip if y > armpitY - 0.004 else None)
        if len(p) < 3: break
        H = hull2d(p[:, [0, 2]])
        if typ in ("skirt", "dress", "coat") and y < hipY:
            f = min(1.0, (hipY - y) / max(1e-6, hipY - y_bot))
            k = 1 + flare * 1.5 * f ** 1.15
            fl = hip_c + (hip_ring - hip_c) * k
            R = ring_from_hull(hull2d(np.concatenate([fl, ring_from_hull(H, 0.015, 96)])), 0.0, K)
        else:
            R = ring_from_hull(H, dprof(y), K)
        dy = 0.012 * smooth((y - armpitY) / max(1e-6, ACR[1] - armpitY)) if full_top else 0.0
        rings.append(np.stack([R[:, 0], np.full(K, y + dy), R[:, 1]], -1))
    if typ in ("top", "coat") and e.get("bust", 0) >= 10 and not spec.get("fitted"):
        rings = hang_envelope(rings, {"leather": 0.12, "coating": 0.14, "tweed": 0.14, "twill": 0.16, "wool": 0.18}.get(spec["fabric"], 0.24))
    sh.tube(rings)

    # --- рукава ---
    S = spec.get("sleeve", 0)
    if S > 0:
        sj, el, ha = J["l-shoulder"], J["l-elbow"], J["l-hand"]
        n1 = (el - sj) / np.linalg.norm(el - sj); n2 = (ha - el) / np.linalg.norm(ha - el)
        def cen(t): return sj + (el - sj) * (t / 0.5) if t < 0.5 else el + (ha - el) * ((t - 0.5) / 0.5)
        def nrm(t):
            w = smooth((t - 0.4) / 0.2); n = n1 * (1 - w) + n2 * w; return n / np.linalg.norm(n)
        Gua = (MEAS["upperarm"] + e.get("upperarm", 8) + extra * EXTRA["upperarm"]) / 100.0
        Gcuff = max((MEAS["wrist"] + 7) / 100.0, Gua * 0.62)
        ts = np.arange(-0.14, S + 0.07, 0.028)
        shapes = {}
        for t in ts:
            if t < 0.15 or t > 0.96: continue
            p, n = cen(t), nrm(t)
            comps = slice_mesh(V, T_BODY, p, n, 0.13 * SC)
            u, v = plane_basis(n)
            best = None
            for c in comps:
                q = c["seg"].reshape(-1, 3) - p
                H = hull2d(np.stack([q @ u, q @ v], -1))
                if encloses_origin(H) and perimeter(H) < 0.55 and (best is None or perimeter(H) < perimeter(best)): best = H
            if best is not None: shapes[round(float(t), 3)] = best
        keys = sorted(shapes)
        ringsL = []
        for t in ts:
            tk = min(keys, key=lambda k: abs(k - t)); H = shapes[tk]
            G = lerp(Gua, Gcuff, smooth((t - 0.2) / 0.8)) if S > 0.5 else Gua
            d = max(DMIN, (G - perimeter(H)) / (2 * math.pi))
            R = ring_from_hull(H, d, 40)
            p, n = cen(t), nrm(t); u, v = plane_basis(n)
            ringsL.append(p + R[:, :1] * u + R[:, 1:] * v)
        sh.tube(ringsL)
        sh.tube([r * np.array([-1, 1, 1]) for r in ringsL][::-1])
        # радиус среза манжеты — по самому рукаву (+запас), иначе у короткого рукава срез задевает бок торса
        iS = int(np.argmin(np.abs(ts - S))); cR = float(np.linalg.norm(ringsL[iS] - cen(ts[iS]), axis=1).max())
        info.update(cuff_p=cen(S), cuff_n=nrm(S), arm=(sj, el, ha), cuff_r=cR + 0.025)

    # --- штанины ---
    if typ == "pants":
        hemY = lerp(crotchY, ankleY, LEG)
        Gth = (MEAS["thigh"] + e.get("thigh", 6) + extra * EXTRA["thigh"]) / 100.0
        wide = spec.get("wide", False)
        cutk = spec.get("cut", "wide" if wide else "taper")
        ringsL = []
        for y in np.arange(crotchY + 0.05, hemY - 0.035, -0.014):
            comps = slice_mesh(V, T_BODY, [0, y, 0], [0, 1, 0])
            tor = [c for c in comps if abs(c["c"][0]) < 0.035]
            if tor:
                p = max(tor, key=lambda c: len(c["seg"]))["seg"].reshape(-1, 3); p = p[p[:, 0] > 0.0]
            else:
                lg = [c for c in comps if 0.03 < c["c"][0] < 0.3]
                if not lg: continue
                p = max(lg, key=lambda c: len(c["seg"]))["seg"].reshape(-1, 3)
            H = hull2d(p[:, [0, 2]]); P = perimeter(H)
            t = min(1.0, max(0.0, (crotchY - y) / (crotchY - ankleY)))
            if cutk == "wide": G = Gth * lerp(1, 0.68, smooth(t))
            elif cutk == "baggy": G = max(P + 0.06, Gth * lerp(1, 0.78, smooth(t)))  # свободно до самого низа
            elif cutk == "skinny": G = P + lerp(0.018, 0.01, t)  # по ноге, стрейч
            elif cutk == "straight": G = max(P + 0.03, Gth * lerp(1, 0.66, smooth(min(1.0, t / 0.55))))  # от колена прямо
            elif cutk == "relaxed": G = max(P + 0.05, Gth * lerp(1, 0.76, smooth(min(1.0, t / 0.6))))  # свободно, почти прямо
            elif cutk == "mom": G = max(P + 0.03, Gth * lerp(1.0, 0.5, smooth(t) ** 0.85))  # свободные бёдра, сужение к щиколотке
            elif cutk == "flare":  # узко до колена, ниже клёш
                G = max(P + 0.02, Gth * (lerp(1, 0.6, smooth(t / 0.48)) if t < 0.48 else lerp(0.6, 0.98, smooth((t - 0.48) / 0.52))))
            else: G = max(P + 0.03, Gth * lerp(1, 0.55, t))
            d = max(DMIN, (G - P) / (2 * math.pi)) if y < crotchY else dprof(hipY)
            R = ring_from_hull(H, d, 48)
            gap = 0.013 if (cutk in ("wide", "baggy") or extra > 0) else 0.004 if cutk == "skinny" else 0.005
            R[:, 0] = np.maximum(R[:, 0], gap)
            ringsL.append(np.stack([R[:, 0], np.full(len(R), y), R[:, 1]], -1))
        sh.tube(ringsL)
        sh.tube([r * np.array([-1, 1, 1]) for r in ringsL][::-1])
        info.update(hemY=hemY)
    return sh, info

def prism(poly_xy_bl, z0, z1, name):
    """Призма в координатах Blender: многоугольник (X,Y) от Z=z0 до z1."""
    n = len(poly_xy_bl)
    verts = [(x, y, z0) for x, y in poly_xy_bl] + [(x, y, z1) for x, y in poly_xy_bl]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob

def mesh_from_body_pts(pts, faces, name):
    me = bpy.data.meshes.new(name); me.from_pydata(to_bl(np.array(pts)).tolist(), [], faces); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob

def swept(center, n, radius, length, name, sides=20):
    """Цилиндр-резак вдоль n от center (координаты тела)."""
    u, v = plane_basis(n); n = np.asarray(n) / np.linalg.norm(n)
    a = [center + radius * (math.cos(2 * math.pi * i / sides) * u + math.sin(2 * math.pi * i / sides) * v) for i in range(sides)]
    b = [p + n * length for p in a]
    faces = [tuple(range(sides))[::-1], tuple(range(sides, 2 * sides))] + [(i, (i + 1) % sides, sides + (i + 1) % sides, sides + i) for i in range(sides)]
    return mesh_from_body_pts(a + b, faces, name)

def box_body(lo, hi, name):
    x0, y0, z0 = lo; x1, y1, z1 = hi
    pts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return mesh_from_body_pts(pts, faces, name)

def make_cutters(spec, info):
    cut = []
    typ = spec["type"]
    if typ == "pants": cut.append(box_body((-2, info["hemY"] - 3, -2), (2, info["hemY"], 2), "c_hem"))
    elif spec.get("collar") == "shirt" or spec.get("hem") == "curved":
        # рубашечный подол: по центру спереди и сзади ниже, по бокам выше
        Nn = 64; yb = info["y_bot"]; pts = []
        for k in range(Nn):
            a = 2 * math.pi * k / Nn
            pts.append((0.6 * math.sin(a), yb + 0.045 * abs(math.sin(a)) ** 1.6, 0.6 * math.cos(a)))
        pts += [(x, yb - 3, z) for x, _, z in pts] + [(0, yb + 0.02, 0), (0, yb - 3, 0)]
        faces = [(k, (k + 1) % Nn, Nn + (k + 1) % Nn, Nn + k) for k in range(Nn)]
        faces += [(2 * Nn, (k + 1) % Nn, k) for k in range(Nn)] + [(2 * Nn + 1, Nn + k, Nn + (k + 1) % Nn) for k in range(Nn)]
        cut.append(mesh_from_body_pts(pts, faces, "c_hem"))
    else: cut.append(box_body((-2, info["y_bot"] - 3, -2), (2, info["y_bot"], 2), "c_hem"))
    if not info["full_top"]: cut.append(box_body((-2, info["y_top"], -2), (2, info["y_top"] + 3, 2), "c_top"))
    else:
        p, _ = torso_pts(neckY, None)
        w = np.abs(p[:, 0]).max(); zb, zf = p[:, 2].min(), p[:, 2].max()
        kind = spec.get("neck", "crew")
        shirt = spec.get("collar") == "shirt"  # рубашечный ворот сидит у основания шеи
        rx = w + (0.036 if kind == "scoop" else 0.008 if shirt else 0.014)
        f_add = 0.055 if kind == "scoop" else 0.008 if shirt else 0.022
        z0 = (zb - 0.008 + zf + f_add) / 2; rz = (zf + f_add - (zb - 0.008)) / 2
        poly = [(rx * math.cos(a), z0 + rz * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 40, endpoint=False)]  # (x, z)
        pts = [(x, neckY - 0.3, z) for x, z in poly] + [(x, neckY + 0.4, z) for x, z in poly]
        n = len(poly)
        faces = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        cut.append(mesh_from_body_pts(pts, faces, "c_neck"))
        if kind == "v":
            apex = bustY + spec.get("vapex", 0.035); topw = w + 0.03
            tri = [(0.0, apex), (topw, neckY + 0.08), (-topw, neckY + 0.08)]  # (x, y)
            zmid = (zb + zf) / 2
            pts = [(x, y, zmid) for x, y in tri] + [(x, y, zmid + 0.6) for x, y in tri]
            cut.append(mesh_from_body_pts(pts, [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], "c_v"))
    if spec.get("sleeve", 0) > 0:
        for sgn in (1, -1):
            m = np.array([sgn, 1, 1])
            cut.append(swept(info["cuff_p"] * m, info["cuff_n"] * m, info["cuff_r"], 0.5, "c_cuff"))
    for c in cut:
        bm = bmesh.new(); bm.from_mesh(c.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(c.data); bm.free(); c.data.update()
    return cut

def eval_mesh(ob):
    dg = bpy.context.evaluated_depsgraph_get(); dg.update()
    return bpy.data.meshes.new_from_object(ob.evaluated_get(dg))

def bvh_of(ob_or_mesh):
    me = ob_or_mesh.data if hasattr(ob_or_mesh, "data") else ob_or_mesh
    vs = [v.co.copy() for v in me.vertices]
    ps = [tuple(p.vertices) for p in me.polygons]
    return BVHTree.FromPolygons(vs, ps)

# тело в Blender
def make_body():
    used = np.unique(T_BODY); remap = -np.ones(len(V), dtype=np.int64); remap[used] = np.arange(len(used))
    me = bpy.data.meshes.new("body"); me.from_pydata(to_bl(V[used]).tolist(), [], remap[T_BODY].tolist()); me.update()
    ob = bpy.data.objects.new("body", me); bpy.context.scene.collection.objects.link(ob)
    # ориентация наружу
    P = to_bl(V[used]); F = remap[T_BODY]
    vol = np.einsum("ij,ij->i", P[F[:, 0]], np.cross(P[F[:, 1]], P[F[:, 2]])).sum()
    if vol < 0:
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    return ob

def build_garment(spec):
    sh, info = build_shell(spec, 0.0)
    raw = sh.to_object("raw")
    rm = raw.modifiers.new("R", "REMESH"); rm.mode = "VOXEL"; rm.voxel_size = VOXEL; rm.adaptivity = 0.0
    me = eval_mesh(raw)
    g = bpy.data.objects.new("garment", me); bpy.context.scene.collection.objects.link(g)
    bpy.data.objects.remove(raw)
    log("  remesh verts", len(me.vertices))
    cutters = make_cutters(spec, info)
    for c in cutters:
        b = g.modifiers.new("B", "BOOLEAN"); b.operation = "DIFFERENCE"; b.object = c; b.solver = "EXACT"
        me2 = eval_mesh(g); g.modifiers.clear()
        if len(me2.polygons) < 100:  # точный решатель иногда даёт пустой результат — пробуем другой
            log("  boolean", c.name, "empty with EXACT → retry")
            for solver in ("MANIFOLD", "FLOAT"):
                try:
                    b = g.modifiers.new("B", "BOOLEAN"); b.operation = "DIFFERENCE"; b.object = c; b.solver = solver
                    me2 = eval_mesh(g)
                except Exception as ex: log("   ", solver, ex)
                g.modifiers.clear()
                if len(me2.polygons) >= 100: break
        old = g.data; g.data = me2; bpy.data.meshes.remove(old)
    trees = [bvh_of(c) for c in cutters]
    bm = bmesh.new(); bm.from_mesh(g.data)
    dead = []
    for f in bm.faces:
        c = f.calc_center_median()
        for tr in trees:
            r = tr.find_nearest(c)
            if r[0] is not None and r[3] < 3e-4: dead.append(f); break
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0035)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    # убрать мелкие отдельные островки
    bm.verts.ensure_lookup_table()
    seen = set(); islands = []
    for v in bm.verts:
        if v.index in seen: continue
        st = [v]; seen.add(v.index); isl = [v]
        while st:
            a = st.pop()
            for ed in a.link_edges:
                o = ed.other_vert(a)
                if o.index not in seen: seen.add(o.index); st.append(o); isl.append(o)
        islands.append(isl)
    big = max(len(i) for i in islands)
    junk = [v for i in islands if len(i) < big * 0.5 for v in i]
    if junk: bmesh.ops.delete(bm, geom=junk, context="VERTS")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose: bmesh.ops.delete(bm, geom=loose, context="VERTS")
    for _ in range(4):
        inner = [v for v in bm.verts if not v.is_boundary]
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for _ in range(3):
        bnd = [v for v in bm.verts if v.is_boundary]
        newco = {}
        for v in bnd:
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2: newco[v] = (v.co * 2 + nb[0].co + nb[1].co) / 4
        for v, c in newco.items(): v.co = c
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(g.data); bm.free()
    for c in cutters: bpy.data.objects.remove(c)
    for p in g.data.polygons: p.use_smooth = True
    return g, info

def depenetrate(co_bl, body_bvh, dmin):
    out = co_bl.copy(); moved = 0
    for i in range(len(out)):
        r = body_bvh.find_nearest(Vector(out[i]))
        if r[0] is None: continue
        loc, nrm, _, dist = r
        side = (Vector(out[i]) - loc).dot(nrm)
        if side < 0 or dist < dmin:
            out[i] = np.array(loc + nrm * dmin); moved += 1
    return out, moved

def get_co(ob):
    a = np.zeros(len(ob.data.vertices) * 3); ob.data.vertices.foreach_get("co", a); return a.reshape(-1, 3)
def set_co(ob, co):
    ob.data.vertices.foreach_set("co", np.asarray(co).reshape(-1)); ob.data.update()

def zone_weights(spec, info, P):
    """P — координаты тела (до симуляции). → (n,5) веса зон."""
    n = len(P); W = np.zeros((n, 5))
    e = spec["ease"]; typ = spec["type"]
    wa = np.zeros(n); wl = np.zeros(n)
    if spec.get("sleeve", 0) > 0 and "upperarm" in e:
        sj, el, ha = info["arm"]
        for sgn in (1, -1):
            m = np.array([sgn, 1, 1]); a, b = sj * m, el * m
            ab = b - a; ln = np.linalg.norm(ab); dirv = ab / ln
            t = (P - a) @ dirv
            rad = np.linalg.norm((P - a) - np.outer(t, dirv), axis=1)
            side = (P[:, 0] * sgn > 0)
            w = np.array([smooth((ti - 0.03) / 0.09) for ti in t]) * (rad < 0.2) * side
            wa = np.maximum(wa, w)
    if typ == "pants" and "thigh" in e:
        wl = np.array([smooth((crotchY + 0.01 - y) / 0.09) for y in P[:, 1]])
    y = P[:, 1]
    tb = np.clip((y - waistY) / (bustY - waistY), 0, 1); th = np.clip((waistY - y) / (waistY - hipY), 0, 1)
    wb = np.where(y > waistY, tb, 0); wh = np.where(y <= waistY, th, 0); ww = 1 - wb - wh
    if "bust" not in e: ww = ww + wb; wb = wb * 0
    if "hips" not in e: ww = ww + wh; wh = wh * 0
    if "waist" not in e: wh = wh + ww * (y <= waistY); wb = wb + ww * (y > waistY); ww = ww * 0
    rest = 1 - wa - wl
    W[:, 0] = wb * rest; W[:, 1] = ww * rest; W[:, 2] = wh * rest; W[:, 3] = wa; W[:, 4] = wl
    return W

def laplacian_smooth_field(F, tris, iters=8):
    n = len(F); nb = [set() for _ in range(n)]
    for a, b, c in tris: nb[a].update((b, c)); nb[b].update((a, c)); nb[c].update((a, b))
    idx = [np.array(sorted(s), dtype=np.int64) for s in nb]
    for _ in range(iters):
        G = F.copy()
        for i in range(n):
            if len(idx[i]): G[i] = 0.5 * F[i] + 0.5 * F[idx[i]].mean(axis=0)
        F = G
    return F

SOFT = {"satin": 1.15, "velvet": 1.1, "knit": 1.0, "cotton": 1.0, "linen": 1.05, "denim": 0.75, "corduroy": 0.85,
        "wool": 0.9, "twill": 0.8, "coating": 0.7, "tweed": 0.75, "leather": 0.6}

def fold_seeds(P, N, spec, info):
    """Смещение вершин вдоль нормали: волны на локтях, коленях, у щиколоток и манжет, вертикальные складки
    от груди к подолу и годе на юбках. Это лишняя длина ткани в исходной форме — симуляция превращает её
    в естественные складки под весом ткани."""
    rng = np.random.default_rng(abs(hash(spec["fabric"] + spec["type"])) % 1000)
    typ = spec["type"]; amp0 = 0.0085 * SOFT.get(spec["fabric"], 1.0)
    d = np.zeros(len(P))
    # расстояние до тела: складки возникают только там, где ткань не лежит на теле
    gap = np.array([(lambda r: r[3] if r[0] is not None else 0.02)(body_bvh.find_nearest(Vector(q))) for q in to_bl(P)])
    free = np.clip((gap - 0.006) / 0.02, 0, 1)
    def limb(a, b, c, sgn, w_fn):
        m = np.array([sgn, 1, 1]); A, Bp, Cp = a * m, b * m, c * m
        L1 = np.linalg.norm(Bp - A); L2 = np.linalg.norm(Cp - Bp)
        out = np.zeros(len(P))
        for (S0, S1, off) in ((A, Bp, 0.0), (Bp, Cp, L1)):
            ax = S1 - S0; ln = np.linalg.norm(ax); ax = ax / ln
            t = (P - S0) @ ax; q = P - S0 - np.outer(t, ax)
            rad = np.linalg.norm(q, axis=1)
            sel = (t >= -0.02) & (t <= ln + 0.02) & (rad < 0.16) & (P[:, 0] * sgn > 0.04)
            u, _ = plane_basis(ax); v = np.cross(ax, u)
            th = np.arctan2(q @ v, q @ u)
            s_ = off + t
            ph = rng.random() * 6.28
            wave = 0.65 * np.sin(2 * math.pi * s_ / 0.055 + 1.0 * th + ph) + 0.35 * np.sin(2 * math.pi * s_ / 0.08 - 1.0 * th + ph * 1.7)
            env = w_fn(s_ / (L1 + L2))
            out = np.where(sel & (np.abs(out) < 1e-9), wave * env, out)
        return out
    if spec.get("sleeve", 0) > 0 and typ != "pants":
        sj, el, ha = info["arm"]
        env = lambda t: 0.35 + 0.9 * np.exp(-((t - 0.5) / 0.09) ** 2) + 1.1 * np.clip((t - 0.72) / 0.2, 0, 1)
        for sgn in (1, -1): d += limb(sj, el, ha, sgn, env) * amp0
    if typ == "pants":
        env = lambda t: 0.25 + 0.8 * np.exp(-((t - 0.5) / 0.1) ** 2) + 1.4 * np.clip((t - 0.8) / 0.18, 0, 1)
        for sgn in (1, -1): d += limb(J["l-upper-leg"], J["l-knee"], J["l-ankle"], sgn, env) * amp0 * {"wide": 1.4, "baggy": 1.6, "skinny": 0.45, "flare": 1.1, "relaxed": 1.25, "mom": 1.1}.get(spec.get("cut", "wide" if spec.get("wide") else ""), 1.0)
    y = P[:, 1]
    if typ in ("top", "coat", "dress", "skirt"):
        c = np.array([0.0, (bustY + hipY) / 2, P[:, 2].mean()])
        th = np.arctan2(P[:, 0] - c[0], P[:, 2] - c[2])
        torso = (np.abs(P[:, 0]) < ACR[0] + 0.02) & (y < bustY)
        n = 9 + int(rng.integers(0, 3)); ph = rng.random() * 6.28
        drape = np.clip((bustY - y) / 0.35, 0, 1) * free
        wave = 0.7 * np.sin(n * th + ph + 0.4 * np.sin(3 * th)) + 0.3 * np.sin((n + 4) * th - ph)
        if typ in ("skirt", "dress", "coat"):
            f = np.clip((hipY - y) / max(1e-6, hipY - info["y_bot"]), 0, 1)
            fl = spec.get("flare", 0.0)
            wave = wave + (0.6 + 2.2 * fl) * f * np.sin((7 + 6 * fl) * th + ph * 1.3)
        d = np.where(torso, d + wave * drape * amp0 * 1.25, d)
    d *= np.clip(1 - 0.5 * np.exp(-gap / 0.004), 0.3, 1)
    return d

def simulate(g, body, spec, pins):
    fab = FABRICS[spec["fabric"]]
    for m in list(g.modifiers): g.modifiers.remove(m)
    if "pin" in g.vertex_groups: g.vertex_groups.remove(g.vertex_groups["pin"])
    cm = g.modifiers.new("Cloth", "CLOTH"); s = cm.settings
    s.quality = 7; s.mass = fab[0]; s.tension_stiffness = fab[1]; s.compression_stiffness = fab[1]
    s.shear_stiffness = fab[2]; s.bending_stiffness = fab[3]; s.air_damping = 1.5
    s.tension_damping = 8; s.compression_damping = 8; s.shear_damping = 8; s.bending_damping = 0.8
    if len(pins):
        vg = g.vertex_groups.new(name="pin"); vg.add([int(i) for i in pins], 1.0, "REPLACE"); s.vertex_group_mass = "pin"; s.pin_stiffness = 1.0
    cs = cm.collision_settings; cs.use_collision = True; cs.collision_quality = 4; cs.distance_min = 0.003
    cs.use_self_collision = False
    sc = bpy.context.scene
    cm.point_cache.frame_start = 1; cm.point_cache.frame_end = FRAMES
    sc.frame_start = 1; sc.frame_end = FRAMES
    for f in range(1, FRAMES + 1):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = g.evaluated_get(dg)
    a = np.zeros(len(ev.data.vertices) * 3); ev.data.vertices.foreach_get("co", a)
    co = a.reshape(-1, 3).copy()
    g.modifiers.remove(cm); sc.frame_set(1)
    return relax(g, co)

def relax(g, co, iters=2):
    """Лёгкое сглаживание после симуляции (убирает шум сетки), затем выталкивание из тела."""
    me = g.data
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    for v in bm.verts: v.co = Vector(co[v.index])
    for _ in range(iters):
        inner = [v for v in bm.verts if not v.is_boundary]
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        newco = {}
        for v in bm.verts:
            if not v.is_boundary: continue
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2: newco[v] = (v.co * 2 + nb[0].co + nb[1].co) / 4
        for v, c in newco.items(): v.co = c
    out = np.array([tuple(v.co) for v in bm.verts]); bm.free()
    out, _ = depenetrate(out, body_bvh, 0.004)
    return out

# ---------------------------------------------------------------- привязка к телу
def proxy_normals(T):
    N = np.zeros_like(V)
    fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    for k in range(3): np.add.at(N, T[:, k], fn)
    ln = np.linalg.norm(N, axis=1); ln[ln == 0] = 1
    return N / ln[:, None]

class Proxy:
    def __init__(self, T):
        self.T = T; self.N = proxy_normals(T)
        self.bvh = BVHTree.FromPolygons([Vector(p) for p in V], [tuple(int(i) for i in t) for t in T])
    def bind(self, P):
        n = len(P); tri = np.zeros(n, dtype=np.uint16); bary = np.zeros((n, 2)); c = np.zeros(n); r = np.zeros((n, 3))
        for i in range(n):
            loc, _, idx, _ = self.bvh.find_nearest(Vector(P[i]))
            a, b, cc = V[self.T[idx]]
            v0, v1, v2 = b - a, cc - a, np.array(loc) - a
            d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
            den = d00 * d11 - d01 * d01
            vv = (d11 * d20 - d01 * d21) / den; ww = (d00 * d21 - d01 * d20) / den
            vv = min(1, max(0, vv)); ww = min(1 - vv, max(0, ww)); uu = 1 - vv - ww
            base = a * uu + b * vv + cc * ww
            Nn = self.N[self.T[idx, 0]] * uu + self.N[self.T[idx, 1]] * vv + self.N[self.T[idx, 2]] * ww
            Nn = Nn / (np.linalg.norm(Nn) or 1)
            o = P[i] - base
            tri[i] = idx; bary[i] = (vv, ww); c[i] = o @ Nn; r[i] = o - Nn * (o @ Nn)
        return tri, bary, c, r

def b64(a): return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode("ascii")
Q = 50000.0
def pack_bind(b):
    tri, bary, c, r = b
    return dict(t=b64(tri.astype("<u2")), b=b64(np.round(np.clip(bary, 0, 1) * 65535).astype("<u2")),
                o=b64(np.round(np.clip(np.concatenate([c[:, None], r], axis=1) * Q, -32767, 32767)).astype("<i2")))

def boundary_distance(P, tris):
    n = len(P); ec = {}
    for a, b, c in tris:
        for x, y in ((a, b), (b, c), (c, a)):
            k = (x, y) if x < y else (y, x); ec[k] = ec.get(k, 0) + 1
    adj = [[] for _ in range(n)]
    for (a, b) in ec:
        w = float(np.linalg.norm(P[a] - P[b])); adj[a].append((b, w)); adj[b].append((a, w))
    dist = np.full(n, 1e9); hq = []
    for (a, b), cnt in ec.items():
        if cnt == 1:
            for x in (a, b):
                if dist[x] > 0: dist[x] = 0; heapq.heappush(hq, (0.0, x))
    while hq:
        d, x = heapq.heappop(hq)
        if d > dist[x] or d > 0.08: continue
        for y, w in adj[x]:
            if d + w < dist[y]: dist[y] = d + w; heapq.heappush(hq, (d + w, y))
    return dist

def hide_mask(P, tris):
    bd = boundary_distance(P, tris)
    bvh = BVHTree.FromPolygons([Vector(p) for p in P], [tuple(int(i) for i in t) for t in tris])
    cen = V[T_BODY].mean(axis=1)
    fn = np.cross(V[T_BODY[:, 1]] - V[T_BODY[:, 0]], V[T_BODY[:, 2]] - V[T_BODY[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1), 1e-12)[:, None]
    # ориентация нормалей тела наружу
    if np.einsum("ij,ij->i", V[T_BODY[:, 0]], np.cross(V[T_BODY[:, 1]], V[T_BODY[:, 2]])).sum() < 0: fn = -fn
    bits = np.zeros(len(T_BODY), dtype=np.uint8)
    for i in range(len(T_BODY)):
        if abs(cen[i, 1] - 0.5) > 5: continue
        r = bvh.ray_cast(Vector(cen[i] + fn[i] * 0.0003), Vector(fn[i]), 0.045)
        if r[0] is None: continue
        arm = abs(cen[i, 0]) > ACR[0] - 0.01 and cen[i, 1] < ACR[1] + 0.02  # на руке рукав узкий — прячем ближе к краю
        if bd[tris[r[2]]].min() > (0.015 if arm else 0.035): bits[i] = 1
    return np.packbits(bits, bitorder="little"), int(bits.sum())

# ---------------------------------------------------------------- детали: пояс, бретели
def ribbon_ring(P, tris, y, height, off, K=64):
    comps = slice_mesh(P, tris, [0, y, 0], [0, 1, 0])
    comps = [c for c in comps if abs(c["c"][0]) < 0.06]
    if not comps: return None
    p = max(comps, key=lambda c: len(c["seg"]))["seg"].reshape(-1, 3)
    R = ring_from_hull(hull2d(p[:, [0, 2]]), off, K)
    lo = np.stack([R[:, 0], np.full(K, y - height / 2), R[:, 1]], -1); hi = lo + np.array([0, height, 0])
    verts = np.concatenate([lo, hi]); f = []
    for k in range(K):
        a, b = k, (k + 1) % K; f += [(a, b, b + K), (a, b + K, a + K)]
    return verts, np.array(f)

def strap(P, top_y, sgn, K=22, width=0.008):
    xs = sgn * abs(J["l-shoulder"][0]) * 0.52
    near = P[(np.abs(P[:, 0] - xs) < 0.02) & (P[:, 1] > top_y - 0.03)]
    if len(near) < 2: return None
    fr = near[np.argmax(near[:, 2])]; bk = near[np.argmin(near[:, 2])]
    comps = slice_mesh(V, T_BODY, [xs, 0, 0], [1, 0, 0])
    if not comps: return None
    p = np.concatenate([c["seg"].reshape(-1, 3) for c in comps])
    p = p[(p[:, 1] > waistY) & (p[:, 1] < ACR[1] + 0.04)]  # только торс и плечо: без шеи, головы и ног
    if len(p) < 3: return None
    H = hull2d(p[:, [2, 1]])  # (z, y)
    c = H.mean(axis=0); H = c + (H - c) * 1.0
    up = H[(H[:, 1] > max(fr[1], bk[1]) + 0.004)]
    up = up[np.argsort(-up[:, 0])]  # спереди назад
    path = np.concatenate([[[fr[2], fr[1]]], up + np.sign(up - c) * 0.0 , [[bk[2], bk[1]]]])
    # смещение наружу на 3 мм
    d = path - c; path = path + d / np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None] * 0.006
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1); cum = np.concatenate([[0], np.cumsum(seg)])
    s = np.linspace(0, cum[-1], K)
    zy = np.stack([np.interp(s, cum, path[:, 0]), np.interp(s, cum, path[:, 1])], -1)
    a = np.stack([np.full(K, xs - width / 2), zy[:, 1], zy[:, 0]], -1); b = a + np.array([width, 0, 0])
    verts = np.concatenate([a, b]); f = []
    for k in range(K - 1): f += [(k, k + 1, k + 1 + K), (k, k + 1 + K, k + K)]
    return verts, np.array(f)

def boundary_loops(tris):
    ec = {}
    for a, b, c in tris:
        for x, y in ((a, b), (b, c), (c, a)):
            k = (x, y) if x < y else (y, x); ec[k] = ec.get(k, 0) + 1
    adj = {}
    for (a, b), cnt in ec.items():
        if cnt == 1: adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    seen = set(); loops = []
    for st in sorted(adj):
        if st in seen: continue
        loop = [st]; seen.add(st); prev = None; cur = st
        while True:
            nxt = [v for v in adj[cur] if v != prev and v not in seen]
            if not nxt: break
            prev, cur = cur, nxt[0]; loop.append(cur); seen.add(cur)
        if len(loop) >= 8: loops.append(loop)
    return loops

def vertex_normals(P, tris):
    N = np.zeros_like(P)
    fn = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
    for k in range(3): np.add.at(N, tris[:, k], fn)
    N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
    c = P.mean(axis=0)
    if np.sum(N[:, [0, 2]] * (P - c)[:, [0, 2]]) < 0: N = -N
    return N

def collar_strip(P, tris, N, bvh, loop, spec):
    """Воротник из 3 рядов вдоль горловины: шов горловины → линия сгиба → отлёт.
    Сзади и по бокам воротник, как настоящий, поднимается стойкой по шее и отгибается вниз,
    поэтому читается как воротник, а не как плоская рюша. Лацканы пальто спереди лежат на груди."""
    L = len(loop); idx = np.array(loop); p = P[idx].copy(); n = N[idx].copy()
    # край ткани после симуляции неровный — воротник строим по сглаженной линии горловины, иначе он волнится, как рюша
    for _ in range(14):
        p = (np.roll(p, 1, axis=0) + 2 * p + np.roll(p, -1, axis=0)) / 4
        n = np.roll(n, 1, axis=0) + 2 * n + np.roll(n, -1, axis=0)
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
    cen = p.mean(axis=0)
    t = np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)
    o = np.cross(t, n); o /= np.maximum(np.linalg.norm(o, axis=1), 1e-9)[:, None]
    flip = np.sum(o * (p - cen), axis=1) < 0; o[flip] = -o[flip]
    y0, y1 = p[:, 1].min(), p[:, 1].max(); s = (p[:, 1] - y0) / max(1e-6, y1 - y0)
    zmid = (p[:, 2].min() + p[:, 2].max()) / 2
    inw = np.stack([cen[0] - p[:, 0], np.zeros(L), cen[2] - p[:, 2]], -1)
    inw /= np.maximum(np.linalg.norm(inw, axis=1), 1e-9)[:, None]
    w = np.zeros(L)   # отлёт: насколько край воротника уходит от шва горловины по ткани
    st = np.zeros(L)  # высота стойки (линия сгиба над швом)
    k = np.zeros(L)   # 1 — стойка с отгибом, 0 — лацкан, лежащий на груди
    if spec["collar"] == "lapel":
        Wd = spec.get("lapel", 0.08) * SC; ST = 0.03 * SC
        for i in range(L):
            si = s[i]
            if p[i, 2] > zmid and si < 0.9:
                if si < 0.3: w[i] = Wd * smooth(si / 0.3)
                elif si < 0.68: w[i] = Wd
                elif si < 0.8: w[i] = lerp(Wd, 0.03 * SC, (si - 0.68) / 0.12)
                else: w[i] = lerp(0.03 * SC, 0.02 * SC, (si - 0.8) / 0.1)
                k[i] = smooth((si - 0.66) / 0.2)
            else: w[i] = 0.02 * SC; k[i] = 1.0
            st[i] = ST * k[i]
    else:
        ST = 0.027 * SC
        for i in range(L):
            front = p[i, 2] > zmid
            fr = max(0.0, 1.0 - abs(p[i, 0]) / (0.07 * SC)) if front else 0.0  # ближе к центру переда — уголки
            if front and abs(p[i, 0]) < 0.012: w[i] = 0.0; st[i] = 0.0; k[i] = 1.0; continue  # расстёгнутый ворот
            st[i] = ST * (1 - 0.6 * fr); w[i] = lerp(0.02, 0.055, fr ** 1.3) * SC; k[i] = 1.0
    for _ in range(2):
        w = (np.roll(w, 1) + 2 * w + np.roll(w, -1)) / 4
        st = (np.roll(st, 1) + 2 * st + np.roll(st, -1)) / 4
        k = (np.roll(k, 1) + 2 * k + np.roll(k, -1)) / 4
    rows = [p + n * 0.002]
    # линия сгиба: стойка вверх по шее (с лёгким наклоном к шее); у лацкана — середина лацкана на груди
    r1 = np.zeros_like(p); r2 = np.zeros_like(p)
    for i in range(L):
        roll = p[i] + np.array([0.0, st[i], 0.0]) + inw[i] * st[i] * 0.2 + n[i] * 0.003
        hit = bvh.find_nearest(Vector(p[i] + o[i] * w[i] * 0.5))
        flat = (np.array(hit[0]) if hit[0] is not None else p[i]) + n[i] * 0.008
        r1[i] = flat + (roll - flat) * k[i]
        hit = bvh.find_nearest(Vector(p[i] + o[i] * w[i]))
        r2[i] = (np.array(hit[0]) if hit[0] is not None else p[i]) + n[i] * (0.0045 + 0.002 * k[i])
    rows += [r1, r2]
    verts = np.concatenate(rows); f = []
    for r in range(2):
        for k in range(L):
            a, b = r * L + k, r * L + (k + 1) % L
            f += [(a, b, b + L), (a, b + L, a + L)]
    return verts, np.array(f), np.concatenate([idx, idx, idx]), np.zeros(len(verts), dtype=np.uint8)

def button(bvh, x, y, r):
    hit = bvh.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)), 2.0)
    if hit[0] is None: hit = bvh.find_nearest(Vector((x, y, 0.2)))
    c = np.array(hit[0]); n = np.array(hit[1]); n = n if n[2] > 0 else -n
    u, v = plane_basis(n)
    ring = [c + n * 0.0015 + r * (math.cos(a) * u + math.sin(a) * v) for a in np.linspace(0, 2 * math.pi, 10, endpoint=False)]
    verts = np.array([c + n * 0.0045] + ring)
    f = np.array([(0, 1 + k, 1 + (k + 1) % 10) for k in range(10)])
    return verts, f, c

def make_details(P, tris, spec, info):
    """→ список (verts, faces, anchors|None, detail). Количество вершин одинаково для вариантов A и B."""
    parts = []
    if not (spec.get("collar") or spec.get("buttons")): return parts, None
    N = vertex_normals(P, tris)
    bvh = BVHTree.FromPolygons([Vector(q) for q in P], [tuple(int(i) for i in t) for t in tris])
    kd = __import__("mathutils").kdtree.KDTree(len(P))
    for i, q in enumerate(P): kd.insert(Vector(q), i)
    kd.balance()
    loops = boundary_loops(tris)
    neck = max(loops, key=lambda l: P[l][:, 1].mean() - abs(P[l][:, 0].mean()) * 5)
    apex_y = float(P[neck][:, 1].min())
    if spec.get("collar"):
        parts.append(collar_strip(P, tris, N, bvh, neck, spec))
    b = spec.get("buttons")
    pts = []
    if b == "shirt":
        ys = np.linspace(apex_y - 0.035, info["y_bot"] + 0.07, 6 if spec.get("sleeve", 0) > 0.5 else 5); pts = [(0.0, y, 0.0055) for y in ys]
    elif b == "double":
        ys = np.linspace(apex_y - 0.07, hipY + 0.03, 3); pts = [(sx * 0.052 * SC, y, 0.0115) for y in ys for sx in (1, -1)]
    elif b == "single":
        pts = [(0.0, apex_y - 0.05, 0.0105), (0.0, apex_y - 0.14, 0.0105)]
    for x, y, r in pts:
        v, f, c = button(bvh, x, y, r)
        a = kd.find(Vector(c))[1]
        parts.append((v, f, np.full(len(v), a), np.full(len(v), 255, dtype=np.uint8)))
    return parts, apex_y

# ---------------------------------------------------------------- предпросмотр
def render_preview(path, body, objs):
    sc = bpy.context.scene
    def mat(name, col, rough=0.7):
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = m.node_tree.nodes.get("Principled BSDF")
        if b: b.inputs["Base Color"].default_value = (*col, 1); b.inputs["Roughness"].default_value = rough
        m.diffuse_color = (*col, 1)
        return m
    if not body.data.materials: body.data.materials.append(mat("skin", (0.75, 0.55, 0.45)))
    for o, col in objs:
        o.data.materials.clear(); o.data.materials.append(mat("cloth", col))
    if "Cam" not in bpy.data.objects:
        cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
        cam.data.type = "ORTHO"; cam.data.ortho_scale = MEAS["height"] / 100 * 1.08
        for nm, loc, en in (("Key", (-2, -4, 4), 4.0), ("Fill", (3, -3, 2), 1.5), ("Back", (0, 4, 3), 3.0)):
            ld = bpy.data.lights.new(nm, "SUN"); ld.energy = en; lo = bpy.data.objects.new(nm, ld); sc.collection.objects.link(lo)
            lo.rotation_euler = Vector(loc).to_track_quat("Z", "Y").to_euler()
        w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
        w.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.36, 0.4, 1)
    cam = bpy.data.objects["Cam"]
    sc.render.engine = "CYCLES"; sc.cycles.samples = 12; sc.cycles.device = "CPU"
    try: sc.cycles.use_denoising = False
    except Exception: pass
    sc.render.resolution_x = 420; sc.render.resolution_y = 700
    h = MEAS["height"] / 100
    for nm, ang in (("front", 0), ("side", 90), ("back", 180), ("q", 35)):
        a = math.radians(ang)
        cam.location = (6 * math.sin(a), -6 * math.cos(a), h * 0.52)
        cam.rotation_euler = (math.radians(90), 0, a)
        sc.render.filepath = path + "_" + nm + ".png"
        bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------- основной цикл
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
body = make_body()
cmod = body.modifiers.new("Collision", "COLLISION")
body.collision.thickness_outer = 0.003; body.collision.thickness_inner = 0.01; body.collision.cloth_friction = 12
body_bvh = bvh_of(body)
PX_T = Proxy(T_TIGHTS); PX_S = Proxy(T_SKIRT)
os.makedirs(OUT_DIR, exist_ok=True)

ids = [k for k, v in PRODUCTS.items() if v.get("gender", GENDER) == GENDER] if IDS == "all" else IDS.split(",")
for pid in ids:
    spec = PRODUCTS[pid]; t0 = time.time()
    log("==", pid, GENDER)
    g, info = build_garment(spec)
    co0, moved = depenetrate(get_co(g), body_bvh, DMIN)
    set_co(g, co0)
    tris = np.zeros(len(g.data.polygons) * 3, dtype=np.int32); g.data.polygons.foreach_get("vertices", tris); tris = tris.reshape(-1, 3)
    P0 = from_bl(co0)
    log("  mesh verts", len(P0), "tris", len(tris), "depen", moved)
    if "debug" in argv:
        fc = P0[tris].mean(axis=1); fnn = np.cross(P0[tris[:,1]]-P0[tris[:,0]], P0[tris[:,2]]-P0[tris[:,0]]); fnn /= np.maximum(np.linalg.norm(fnn,axis=1),1e-12)[:,None]
        bd = boundary_distance(P0, tris)
        log("  DEBUG y range", P0[:,1].min(), P0[:,1].max(), "y_bot", info["y_bot"], "flat faces near bottom", int(((np.abs(fnn[:,1])>0.8)&(fc[:,1]<info["y_bot"]+0.02)).sum()), "boundary verts", int((bd==0).sum()))
        bv = P0[bd==0]; 
        for lo,hi in ((0,0.8),(0.8,1.0),(1.0,1.2),(1.2,1.6)): 
            q = bv[(bv[:,1]>=lo)&(bv[:,1]<hi)]; log("   boundary y", lo, hi, len(q), (q.min(axis=0).round(3), q.max(axis=0).round(3)) if len(q) else "")
    # складки: излишек ткани в исходной форме
    g.data.update()
    nf = np.zeros(len(P0) * 3); g.data.vertices.foreach_get("normal", nf); nf = nf.reshape(-1, 3)
    if np.sum(nf * (co0 - co0.mean(axis=0))) < 0: nf = -nf
    fd = fold_seeds(P0, from_bl(nf), spec, info)
    co0, _ = depenetrate(co0 + nf * fd[:, None], body_bvh, DMIN)
    set_co(g, co0); P0 = from_bl(co0)
    log("  folds: max %.1f mm" % (np.abs(fd).max() * 1000))
    W = zone_weights(spec, info, P0)
    W = laplacian_smooth_field(W, tris, 6); W = W / np.maximum(W.sum(axis=1), 1e-9)[:, None]
    typ = spec["type"]
    # закрепление
    pins = []
    if typ in ("pants", "skirt"): pins = np.nonzero(P0[:, 1] > info["y_top"] - 0.022)[0]
    elif info["strapless"]:
        xs = abs(J["l-shoulder"][0]) * 0.52
        pins = np.nonzero((np.abs(np.abs(P0[:, 0]) - xs) < 0.03) & (P0[:, 1] > info["y_top"] - 0.02))[0]
    # нормали для раздувания варианта B
    g.data.update()
    nb = np.zeros(len(P0) * 3); g.data.vertices.foreach_get("normal", nb); nb = nb.reshape(-1, 3)
    cen_out = co0 - co0.mean(axis=0)
    if np.sum(nb * cen_out) < 0: nb = -nb
    X = np.array([EXTRA[z] for z in ZONES]) / 100.0 / (2 * math.pi)
    infl = (W @ X)
    if info["full_top"]:
        infl = infl * np.array([lerp(1, 0.35, smooth((y - bustY) / (ACR[1] - bustY))) for y in P0[:, 1]])
    variants = {}
    for vn, amount in (("A", 0.0), ("B", 1.0)):
        start = co0 + nb * (infl * amount)[:, None]
        if amount: start, _ = depenetrate(start, body_bvh, DMIN)
        set_co(g, start)
        res = start if NOSIM else simulate(g, body, spec, pins)
        variants[vn] = from_bl(res)
        log("  sim", vn, "done; dz mean %.3f" % float((res[:, 2] - start[:, 2]).mean()))
        if RENDER:
            set_co(g, res)
            render_preview(os.path.join(OUT_DIR, "prev_%s_%s_%s" % (pid, GENDER, vn)), body, [(g, (0.55, 0.6, 0.8))])
    # детали: бретели (сидят по телу), воротник/лацканы/пуговицы (следуют за тканью)
    extras_v = {"A": [], "B": []}; extras_f = []; n_main = len(P0)
    ex_zone = []; ex_anchor = []; ex_detail = []; apex_y = None
    for vn in ("A", "B"):
        P = variants[vn]; parts = []
        if spec.get("straps"):
            for sgn in (1, -1):
                st = strap(P, info["y_top"], sgn)
                if st: parts.append((st[0], st[1], None, np.zeros(len(st[0]), dtype=np.uint8)))
        dparts, ay = make_details(P, tris, spec, info)
        parts += dparts
        if vn == "A": apex_y = ay
        off = n_main
        for vv, ff, anc, det in parts:
            extras_v[vn].append(vv)
            if vn == "A":
                extras_f.append(ff + off)
                if anc is None: ex_zone += [[0, 0, 0, 0, 0]] * len(vv); ex_anchor += [65535] * len(vv)
                else: ex_zone += W[anc].tolist(); ex_anchor += [int(a) for a in anc]
                ex_detail += det.tolist()
            off += len(vv)
    for vn in ("A", "B"):
        if extras_v[vn]: variants[vn] = np.concatenate([variants[vn]] + extras_v[vn])
    all_tris = np.concatenate([tris] + extras_f) if extras_f else tris
    if ex_zone: W = np.concatenate([W, np.array(ex_zone, dtype=np.float64)])
    n = len(variants["A"])
    assert len(variants["B"]) == n, "extras mismatch"
    skirted = typ in ("skirt", "dress", "coat")
    out = dict(id=pid, gender=GENDER, n=n, nMain=n_main, ease=spec["ease"], extra=EXTRA, q=Q,
               tris=b64(all_tris.astype("<u2")), zone=b64(np.round(W * 255).astype(np.uint8)),
               rest=b64(np.round(variants["A"] * 20000).astype("<i2")))
    if ex_anchor:
        out["anchor"] = b64(np.array(ex_anchor, dtype="<u2")); out["detail"] = b64(np.array(ex_detail, dtype=np.uint8))
    if spec.get("front") is not None and apex_y is not None:  # линия застёжки / запаха
        out["front"] = [round(spec["front"] * SC, 4), round(apex_y, 4)]
    if spec.get("belt"):  # пояс — полоса на самой ткани (по высоте исходной формы)
        out["belt"] = [round(waistY - 0.019, 4), round(waistY + 0.019, 4)]
    if typ == "pants":  # уровни эталонного тела — для подгонки длины штанин в fit3d.js
        out["legs"] = dict(crotch=round(crotchY, 4), knee=round(float(J["l-knee"][1]), 4), ankle=round(ankleY, 4), hem=round(info["hemY"], 4), top=round(info["y_top"], 4))
    if skirted:
        yy = np.concatenate([P0[:, 1], variants["A"][n_main:, 1]])
        w2 = np.array([smooth((hipY + 0.03 - y) / 0.09) for y in yy])
        out["w2"] = b64(np.round(w2 * 255).astype(np.uint8))
    for vn in ("A", "B"):
        d = dict(T=pack_bind(PX_T.bind(variants[vn])))
        if skirted: d["S"] = pack_bind(PX_S.bind(variants[vn]))
        out[vn] = d
    mask, hidden = hide_mask(variants["A"][:n_main], tris)
    out["hide"] = b64(mask)
    with open(os.path.join(OUT_DIR, "%s.%s.js" % (pid, GENDER)), "w") as fh:
        fh.write("MOON_GARMENT(" + json.dumps(out, separators=(",", ":")) + ");\n")
    log("  exported n=%d tris=%d hidden body tris=%d  (%.0fs)" % (n, len(all_tris), hidden, time.time() - t0))
    bpy.data.objects.remove(g)
log("ALL DONE")
