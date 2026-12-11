# MOON — причёски: пряди-ленты, уложенные в Blender по голове аватара (с учётом гравитации и столкновений).
# blender -b --python tools/bake_hair.py -- <bake_dir> <out_dir> <gender f|m> <style,style|all> [render]
# Результат: hair/<style>.<пол>.js — ленты прядей в координатах головы (центр головы, масштаб по глазам).
import bpy, json, sys, math, os, base64, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]
BAKE_DIR, OUT_DIR, GENDER, STYLES = os.path.abspath(argv[0]), os.path.abspath(argv[1]), argv[2], argv[3]
RENDER = "render" in argv[4:]
ALL = ["short", "bob", "long", "wavy", "bun", "ponytail"]

REF = json.load(open(os.path.join(BAKE_DIR, "ref_%s.json" % GENDER)))
V = np.array(REF["pos"], dtype=np.float64).reshape(-1, 3)
T = np.array(REF["body"], dtype=np.int64).reshape(-1, 3)
EY = np.unique(np.array(REF["eyes"], dtype=np.int64))
SC = REF["meas"]["height"] / (180.0 if GENDER == "m" else 168.0)
ep = V[EY]; EL = ep[ep[:, 0] > 0].mean(axis=0); ER = ep[ep[:, 0] <= 0].mean(axis=0)
ey = (EL[1] + ER[1]) / 2
HC = np.array([0.0, ey + 0.01, (EL[2] + ER[2]) / 2 - 0.075])
EYE = float(EL[0] - ER[0])
K = EYE / 0.0625  # масштаб головы
UP = np.array([0.0, 1.0, 0.0])
norm = lambda v: v / (np.linalg.norm(v) or 1.0)
tangent = lambda v, n: norm(v - n * (v @ n))
smooth = lambda t: (lambda x: x * x * (3 - 2 * x))(min(1.0, max(0.0, t)))
rng = np.random.default_rng(5)

fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
ORI = 1.0 if np.einsum("ij,ij->i", V[T[:, 0]], fn).sum() > 0 else -1.0
VN = np.zeros_like(V)
for k in range(3): np.add.at(VN, T[:, k], fn * ORI)
VN /= np.maximum(np.linalg.norm(VN, axis=1), 1e-12)[:, None]
BVH = BVHTree.FromPolygons([Vector(p) for p in V], [tuple(int(i) for i in t) for t in T])

# --- кожа головы под волосами (та же линия роста, что на сайте) ---
rel = V - HC
el = np.arctan2(rel[:, 1], np.hypot(rel[:, 0], rel[:, 2])); az = np.arctan2(rel[:, 0], rel[:, 2])
th = 0.55 * np.cos(az) + 0.24 * np.sin(az) ** 2
scalp_v = (np.linalg.norm(rel, axis=1) < 0.15 * K) & (V[:, 1] > ey - 0.075 * K) & (el > th + 0.04)
ST = T[scalp_v[T].all(axis=1)]
area = np.linalg.norm(np.cross(V[ST[:, 1]] - V[ST[:, 0]], V[ST[:, 2]] - V[ST[:, 0]]), axis=1)
TOP = float(V[np.unique(ST)][:, 1].max())
print("[hair] gender", GENDER, "scalp tris", len(ST), "HC", HC.round(3), "eye", round(EYE, 4), "top", round(TOP, 3))

def roots(n):
    ti = rng.choice(len(ST), size=n, p=area / area.sum())
    a = rng.random(n); b = rng.random(n); f = a + b > 1; a[f] = 1 - a[f]; b[f] = 1 - b[f]; c = 1 - a - b
    P = V[ST[ti, 0]] * a[:, None] + V[ST[ti, 1]] * b[:, None] + V[ST[ti, 2]] * c[:, None]
    N = VN[ST[ti, 0]] * a[:, None] + VN[ST[ti, 1]] * b[:, None] + VN[ST[ti, 2]] * c[:, None]
    N /= np.linalg.norm(N, axis=1)[:, None]
    return P, N

def collide(q, clear):
    r = BVH.find_nearest(Vector(q))
    if r[0] is None: return q, UP, False
    loc = np.array(r[0]); n = np.array(r[1]) * ORI
    d = (q - loc) @ n
    if d < clear: return loc + n * clear, n, True
    return q, n, False

def face_guard(q, side):
    # волосы не падают на лицо: спереди пряди расходятся в стороны
    if q[2] > HC[2] + 0.03 * K and ey - 0.14 * K < q[1] < ey + 0.05 * K:
        wf = 0.074 * K
        if abs(q[0]) < wf: q = np.array([side * wf, q[1], q[2]])
    return q

def resample(pts, S):
    pts = np.array(pts); seg = np.linalg.norm(np.diff(pts, axis=0), axis=1); cum = np.concatenate([[0], np.cumsum(seg)])
    if cum[-1] < 1e-6: return np.repeat(pts[:1], S + 1, axis=0)
    s = np.linspace(0, cum[-1], S + 1)
    return np.stack([np.interp(s, cum, pts[:, k]) for k in range(3)], -1)

def grow(p, n, d0, L, S, grav, stiff, lift, side, stop_y=None):
    pts = [p + n * 0.0015]; d = d0; seg = L / S
    for k in range(S):
        d = norm(d - UP * grav * min(1.0, (k + 1) / stiff))
        q = pts[-1] + d * seg
        q, nn, hit = collide(q, 0.003 + lift)
        if hit: d = norm(tangent(d, nn) + nn * 0.03)
        q = face_guard(q, side)
        pts.append(q)
        if stop_y is not None and q[1] < stop_y: break
    return pts

def gather(p, target, lift):
    pts = [p]
    for _ in range(60):
        r = BVH.find_nearest(Vector(pts[-1])); n = np.array(r[1]) * ORI
        d = tangent(target - pts[-1], n)
        q = pts[-1] + d * 0.011
        q, _, _ = collide(q, 0.0025 + lift)
        r2 = BVH.find_nearest(Vector(q)); q = np.array(r2[0]) + np.array(r2[1]) * ORI * (0.0025 + lift)
        pts.append(q)
        if np.linalg.norm(q - target) < 0.032 * K: break
    pts.append(pts[-1] + norm(target - pts[-1]) * 0.012)
    return pts

def to_mesh(cards, S):
    nC = len(cards); pos = np.zeros((nC, S + 1, 2, 3))
    for ci, (pl, w0, w1) in enumerate(cards):
        d = np.gradient(pl, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None]
        c = np.stack([np.zeros(S + 1), np.minimum(pl[:, 1], HC[1]), np.full(S + 1, HC[2] - 0.01)], -1)
        n = pl - c; n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
        w = np.cross(d, n); ln = np.linalg.norm(w, axis=1)
        w = np.where(ln[:, None] > 1e-4, w / np.maximum(ln, 1e-9)[:, None], np.array([1.0, 0, 0]))
        for k in range(1, S + 1):  # без перекручивания ленты
            if w[k] @ w[k - 1] < 0: w[k] = -w[k]
        t = np.linspace(0, 1, S + 1)
        width = (w0 + (w1 - w0) * t ** 1.5)[:, None]
        pos[ci, :, 0] = pl - w * width / 2; pos[ci, :, 1] = pl + w * width / 2
    return pos

def render(path, pos, S):
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        if o.name.startswith("hair"): bpy.data.objects.remove(o)
    nC = pos.shape[0]; verts = pos.reshape(-1, 3); faces = []
    for c in range(nC):
        for k in range(S):
            a = (c * (S + 1) + k) * 2; faces.append((a, a + 1, a + 3, a + 2))
    bl = np.stack([verts[:, 0], -verts[:, 2], verts[:, 1]], -1)
    me = bpy.data.meshes.new("hair"); me.from_pydata(bl.tolist(), [], faces); me.update()
    ob = bpy.data.objects.new("hair", me); sc.collection.objects.link(ob)
    m = bpy.data.materials.new("h"); m.diffuse_color = (0.12, 0.07, 0.04, 1); me.materials.append(m)
    if "Cam" not in bpy.data.objects:
        used = np.unique(T); remap = -np.ones(len(V), dtype=np.int64); remap[used] = np.arange(len(used))
        bv = V[used]; bme = bpy.data.meshes.new("body"); bme.from_pydata(np.stack([bv[:, 0], -bv[:, 2], bv[:, 1]], -1).tolist(), [], remap[T].tolist()); bme.update()
        bo = bpy.data.objects.new("body", bme); sc.collection.objects.link(bo)
        sm = bpy.data.materials.new("s"); sm.diffuse_color = (0.75, 0.55, 0.45, 1); bme.materials.append(sm)
        cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
        cam.data.type = "ORTHO"; cam.data.ortho_scale = 0.75
        for nm, loc, en in (("Key", (-2, -4, 4), 4.0), ("Back", (2, 4, 3), 3.0)):
            ld = bpy.data.lights.new(nm, "SUN"); ld.energy = en; lo = bpy.data.objects.new(nm, ld); sc.collection.objects.link(lo)
            lo.rotation_euler = Vector(loc).to_track_quat("Z", "Y").to_euler()
        w = bpy.data.worlds.new("W"); sc.world = w; w.color = (0.4, 0.4, 0.45)
    cam = bpy.data.objects["Cam"]
    sc.render.engine = "BLENDER_WORKBENCH"; sc.render.resolution_x = 330; sc.render.resolution_y = 380
    for nm, ang in (("q", 35), ("back", 160)):
        a = math.radians(ang)
        cam.location = (6 * math.sin(a), -6 * math.cos(a), HC[1] - 0.1)
        cam.rotation_euler = (math.radians(90), 0, a)
        sc.render.filepath = path + "_" + nm + ".png"
        try: bpy.ops.render.render(write_still=True)
        except Exception as ex: print("[hair] render failed", ex)


# ======================================================================
#  Причёска = направляющие пряди (симуляция ткани в Blender: корни закреплены,
#  гравитация, столкновение с головой и плечами) + дочерние пряди, которые
#  интерполируются между направляющими и собираются в пучки.
# ======================================================================
from mathutils.kdtree import KDTree

STYLE = {
    #          guides children segs  len(м)  w0     w1     clump  frizz  pin   bend  sim
    "short":    (620, 3800, 7,  None,  0.0110, 0.0055, 0.3, 0.0008, 0.55, 6.0, False),
    "bob":      (300, 2300, 12, None,  0.0095, 0.005, 0.45, 0.0012, 0.12, 1.2, True),
    "long":     (320, 2400, 18, 0.40,  0.0095, 0.0045, 0.55, 0.0015, 0.10, 0.8, True),
    "wavy":     (320, 2400, 20, 0.37,  0.0100, 0.005, 0.60, 0.0020, 0.10, 1.1, True),
    "bun":      (360, 1900, 12, None,  0.0100, 0.007, 0.15, 0.0006, 1.00, 1.0, False),
    "ponytail": (360, 2100, 14, 0.30,  0.0100, 0.005, 0.45, 0.0012, 0.0, 1.0, True),
}

def ribbon(pl, width=0.003):
    """Направляющая для симуляции — узкая лента (2 ряда вершин)."""
    S = len(pl) - 1
    d = np.gradient(pl, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None]
    c = np.stack([np.zeros(S + 1), np.minimum(pl[:, 1], HC[1]), np.full(S + 1, HC[2] - 0.01)], -1)
    n = pl - c; n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
    w = np.cross(d, n); w /= np.maximum(np.linalg.norm(w, axis=1), 1e-9)[:, None]
    return np.stack([pl - w * width / 2, pl + w * width / 2], 1)  # (S+1, 2, 3)

def simulate_guides(guides, pin_frac, bend, frames=40):
    """Cloth-симуляция всех направляющих разом. guides: список (S+1,3)."""
    S = len(guides[0]) - 1
    verts, faces, pin = [], [], []
    for gi, pl in enumerate(guides):
        rb = ribbon(pl); base = gi * (S + 1) * 2
        for k in range(S + 1):
            verts += [rb[k, 0], rb[k, 1]]
            if k / S <= pin_frac + 1e-6 or k <= 1: pin += [base + 2 * k, base + 2 * k + 1]
            if k < S: a = base + 2 * k; faces.append((a, a + 1, a + 3, a + 2))
    verts = np.array(verts)
    bl = np.stack([verts[:, 0], -verts[:, 2], verts[:, 1]], -1)
    me = bpy.data.meshes.new("guides"); me.from_pydata(bl.tolist(), [], faces); me.update()
    ob = bpy.data.objects.new("guides", me); bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name="pin"); vg.add(pin, 1.0, "REPLACE")
    cm = ob.modifiers.new("Cloth", "CLOTH"); s = cm.settings
    s.quality = 16; s.mass = 0.3; s.air_damping = 6.0
    s.tension_stiffness = 40; s.compression_stiffness = 40; s.shear_stiffness = 20; s.bending_stiffness = bend
    s.tension_damping = 10; s.compression_damping = 10; s.bending_damping = 1.0
    s.vertex_group_mass = "pin"; s.pin_stiffness = 1.0
    cs = cm.collision_settings; cs.use_collision = True; cs.distance_min = 0.0015; cs.collision_quality = 5; cs.use_self_collision = False
    sc = bpy.context.scene
    cm.point_cache.frame_start = 1; cm.point_cache.frame_end = frames; sc.frame_start = 1; sc.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    a = np.zeros(len(ev.data.vertices) * 3); ev.data.vertices.foreach_get("co", a); a = a.reshape(-1, 3)
    a = np.stack([a[:, 0], a[:, 2], -a[:, 1]], -1)
    bpy.data.objects.remove(ob); sc.frame_set(1)
    out = []; bad = 0
    for gi in range(len(guides)):
        base = gi * (S + 1) * 2
        pl = np.array([(a[base + 2 * k] + a[base + 2 * k + 1]) / 2 for k in range(S + 1)])
        g0 = guides[gi]
        L0 = np.linalg.norm(np.diff(g0, axis=0), axis=1).sum(); L1 = np.linalg.norm(np.diff(pl, axis=0), axis=1).sum()
        rise = (pl[:, 1] - pl[0, 1]).max() - max(0.0, (g0[:, 1] - g0[0, 1]).max())
        if not np.isfinite(pl).all() or L1 > L0 * 1.15 or rise > 0.02 or np.linalg.norm(pl - g0, axis=1).max() > 0.12:
            pl = g0.copy(); bad += 1
        for k in range(1, S + 1):
            pl[k], _, _ = collide(pl[k], 0.0025)
            pl[k] = face_guard(pl[k], 1.0 if pl[k][0] >= 0 else -1.0)
        out.append(pl)
    print("[hair]   sim: %d guides, %d replaced by rest shape" % (len(guides), bad), flush=True)
    return out

def make_guides(style, n, S, L):
    P, N = roots(n)
    out = []
    chin = ey - 0.118 * K
    crown = np.array([0.0, TOP, HC[2] - 0.012])
    for p, nn in zip(P, N):
        side = 1.0 if p[0] >= 0.012 * K else -1.0  # пробор чуть правее центра
        if style == "short":
            top = smooth((nn[1] - 0.1) / 0.6); front = smooth((nn[2] - 0.1) / 0.5)
            # зачёс назад и немного вбок; виски и затылок короче
            v = np.array([0.35, 0.15, -1.0]) * top + np.array([side * 0.15, -1.0, -0.45]) * (1 - top)
            v = v + np.array([0.2, 0.25, 0.0]) * front
            d0 = norm(tangent(v, nn) + nn * (0.18 * top + 0.04))
            # верх длиннее и с объёмом (прядь отходит от кожи), виски и затылок коротко
            Lr = (0.02 + 0.068 * top + 0.016 * front) * K * (0.85 + 0.3 * rng.random())
            pts = grow(p, nn, d0, Lr, 24, 0.04 + 0.1 * (1 - top), 3, 0.002 + 0.011 * top * (0.7 + 0.6 * rng.random()), side)
        elif style in ("bob", "long", "wavy"):
            top = smooth((nn[1] - 0.15) / 0.6)
            fwd = style != "bob" and abs(p[0]) > 0.035 * K and nn[2] > 0.15 and rng.random() < 0.45
            v = np.array([side * 0.9 * top, -1.0 + 0.85 * top, (0.25 if fwd else -0.3 - (0.5 if nn[2] > 0.45 else 0.0))])
            d0 = norm(tangent(v, nn) + nn * 0.08)
            lift = 0.004 + 0.006 * rng.random() ** 1.5
            if style == "bob":
                pts = grow(p, nn, d0, 0.34 * K, 30, 0.3, 4, lift, side, stop_y=chin + 0.006 * K * rng.standard_normal())
            else:
                pts = grow(p, nn, d0, L * K * (0.92 + 0.12 * rng.random()), 30, 0.3, 4, lift, side)
        else:  # bun / ponytail
            back = norm(np.array([0.0, 0.45 if style == "ponytail" else 0.12, -1.0]))
            r = BVH.ray_cast(Vector(HC), Vector(back), 0.3)
            target = np.array(r[0]) + back * 0.004
            pts = gather(p, target, 0.0008 + 0.0025 * rng.random())
        pl = resample(pts, S)
        if style == "wavy":  # волна — часть исходной формы, симуляция её сохраняет
            seg = np.linalg.norm(np.diff(pl, axis=0), axis=1); s_ = np.concatenate([[0], np.cumsum(seg)])
            ph = rng.random() * 0.8 + p[2] * 14
            amp = 0.012 * K * np.clip((s_ - 0.06) / 0.1, 0, 1)
            c = np.stack([np.zeros(S + 1), pl[:, 1], np.full(S + 1, HC[2])], -1)
            o = pl - c; o /= np.maximum(np.linalg.norm(o, axis=1), 1e-9)[:, None]
            tg = np.cross(o, UP)
            w = 2 * math.pi * s_ / 0.075 + ph
            pl = pl + o * (amp * np.sin(w))[:, None] + tg * (amp * 0.7 * np.cos(w))[:, None]
        out.append((p, nn, pl))
    return out

def tail_guides(style, S):
    """Хвост: пряди от резинки свободно висят (их и симулируем)."""
    back = norm(np.array([0.0, 0.45, -1.0]))
    r = BVH.ray_cast(Vector(HC), Vector(back), 0.3)
    target = np.array(r[0]) + back * 0.01
    out = []
    for _ in range(160):
        o = (rng.random(3) - 0.5) * 0.022 * K
        d0 = norm(back * 0.6 + np.array([0.0, -0.4, -0.25]) + (rng.random(3) - 0.5) * 0.3)
        pts = grow(target + o, back, d0, 0.3 * K * (0.85 + 0.3 * rng.random()), 26, 0.25, 5, 0.002 + 0.01 * rng.random(), 1.0)
        out.append((target + o, back, resample(pts, S)))
    return out, target

def bun_rings(target, S):
    back = norm(np.array([0.0, 0.12, -1.0])); cen = target + back * 0.032 * K
    u = norm(np.cross(back, np.array([1.0, 0, 0]))); w = np.cross(back, u)
    out = []
    for phi in np.linspace(-1.3, 1.3, 26):
        for rep in range(3):
            rad = (0.043 + 0.004 * rep) * K * math.cos(phi); off = 0.035 * K * math.sin(phi)
            a0 = rng.random() * 6.28
            ring = np.array([cen + back * off + rad * (math.cos(a0 + a) * u + math.sin(a0 + a) * w) for a in np.linspace(0, 2 * math.pi * 0.95, S + 1)])
            out.append(ring)
    return out

def children(guides, n, S, clump, frizz):
    """Дочерние пряди: интерполяция трёх ближайших направляющих + сбор в пучки к своей направляющей."""
    groots = np.array([g[0] for g in guides])
    kd = KDTree(len(groots))
    for i, q in enumerate(groots): kd.insert(Vector(q), i)
    kd.balance()
    P, N = roots(n)
    out = []
    t = np.linspace(0, 1, S + 1)[:, None]
    for p in P:
        near = kd.find_n(Vector(p), 4)
        side = np.sign(p[0] - 0.012 * K)
        near = [h for h in near if np.sign(groots[h[1]][0] - 0.012 * K) == side or abs(p[0] - 0.012 * K) < 0.006] or near
        ws = np.array([1.0 / (h[2] + 0.004) ** 2 for h in near]); ws /= ws.sum()
        shape = sum(w * (guides[h[1]] - guides[h[1]][0]) for w, h in zip(ws, near))
        pl = p + shape
        g0 = guides[near[0][1]]
        target = g0 + (p - g0[0]) * 0.25
        pl = pl + (target - pl) * (clump * t ** 0.8)
        pl = pl + (rng.standard_normal((S + 1, 3)) * frizz) * t
        # длина: концы неровные
        f = 0.82 + 0.18 * rng.random()
        pl = resample(pl[: max(2, int(round(S * f)) + 1)], S) if f < 0.97 else pl
        # не внутрь головы и плеч
        for k in range(1, S + 1):
            pl[k], _, _ = collide(pl[k], 0.0025)
            pl[k] = face_guard(pl[k], 1.0 if pl[k][0] >= 0 else -1.0)
        seg = np.linalg.norm(np.diff(pl, axis=0), axis=1)
        if seg.max() > 4 * np.median(seg) + 1e-4: continue
        out.append(pl)
    return out

def build2(style):
    ng, nc, S, L, w0, w1, clump, frizz, pin, bend, sim = STYLE[style]
    G = make_guides(style, ng, S, L)
    guides = [g[2] for g in G]
    extra = []
    if style == "ponytail":
        tails, target = tail_guides(style, S)
        tg = simulate_guides([t[2] for t in tails], 0.0, 1.0)
        extra = tg
    if sim:
        guides = simulate_guides(guides, pin, bend)
    kids = children(guides, nc, S, clump, frizz)
    cards = [(pl, w0 * K, w1 * K) for pl in kids] + [(pl, w0 * K * 0.9, w1 * K) for pl in guides]
    if style == "ponytail":
        tk = []
        troots = np.array([t[0] for t in extra])
        for _ in range(700):  # густота хвоста — дочерние пряди вокруг направляющих хвоста
            j = rng.integers(len(extra)); o = (rng.random(3) - 0.5) * 0.008 * K
            pl = extra[j] + o * (1 - 0.5 * np.linspace(0, 1, S + 1)[:, None])
            tk.append((pl, w0 * K, w1 * K))
        cards += [(pl, w0 * K, w1 * K) for pl in extra] + tk
    if style == "bun":
        back = norm(np.array([0.0, 0.12, -1.0])); r = BVH.ray_cast(Vector(HC), Vector(back), 0.3)
        cards += [(pl, 0.016 * K, 0.016 * K) for pl in bun_rings(np.array(r[0]) + back * 0.004, S)]
    return cards, S

bpy.ops.wm.read_factory_settings(use_empty=True)
# тело как препятствие для симуляции прядей
used = np.unique(T); remap = -np.ones(len(V), dtype=np.int64); remap[used] = np.arange(len(used))
bme = bpy.data.meshes.new("body"); bme.from_pydata(np.stack([V[used][:, 0], -V[used][:, 2], V[used][:, 1]], -1).tolist(), [], remap[T].tolist()); bme.update()
bob_ = bpy.data.objects.new("body", bme); bpy.context.scene.collection.objects.link(bob_)
bob_.modifiers.new("Collision", "COLLISION"); bob_.collision.thickness_outer = 0.0015; bob_.collision.cloth_friction = 20
os.makedirs(OUT_DIR, exist_ok=True)
for style in (list(STYLE) if STYLES == "all" else STYLES.split(",")):
    t0 = time.time()
    cards, S = build2(style)
    pos = to_mesh(cards, S)
    local = (pos - HC) / K
    shade = rng.integers(0, 256, size=len(cards)).astype(np.uint8)
    out = dict(style=style, gender=GENDER, cards=len(cards), segs=S, eye=0.0625,
               pos=base64.b64encode(np.round(np.clip(local * 40000, -32767, 32767)).astype("<i2").tobytes()).decode("ascii"),
               shade=base64.b64encode(shade.tobytes()).decode("ascii"))
    with open(os.path.join(OUT_DIR, "%s.%s.js" % (style, GENDER)), "w") as fh:
        fh.write("MOON_HAIR(" + json.dumps(out, separators=(",", ":")) + ");\n")
    print("[hair] %s %s cards=%d segs=%d (%.0fs)" % (style, GENDER, len(cards), S, time.time() - t0), flush=True)
    if RENDER: render(os.path.join(OUT_DIR, "prev_%s_%s" % (style, GENDER)), pos, S)
print("[hair] DONE")
