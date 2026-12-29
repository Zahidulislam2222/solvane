"""Builds every Solvane model from models/sizes.json.

Run by tools/build-models.mjs:
  blender --background --factory-startup --python models/build_models.py -- <out folder> [product ...]

Shapes are calculated here, in millimetres, with x to the right, y up and z towards the
viewer. Every mesh is named after its part (frame, lens, strap ...): the shop recolours
parts by that name, so the names are a contract with app/three/materials.ts.
"""

import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

HERE = Path(__file__).resolve().parent
MM = 0.001


# ---------- curves ----------

def closed_spline(points, count):
    """Smooth closed curve through the points (periodic cubic), evenly spaced, counter-clockwise."""
    p = np.asarray(points, float)
    n = len(p)
    step = np.linalg.norm(np.roll(p, -1, 0) - p, axis=1) ** 0.5
    a = np.zeros((n, n))
    b = np.zeros((n, 2))
    for i in range(n):
        h0, h1 = step[i - 1], step[i]
        a[i, i - 1] = h0
        a[i, i] = 2 * (h0 + h1)
        a[i, (i + 1) % n] = h1
        b[i] = 6 * ((p[(i + 1) % n] - p[i]) / h1 - (p[i] - p[i - 1]) / h0)
    m = np.linalg.solve(a, b)
    out = []
    for i in range(n):
        h, j = step[i], (i + 1) % n
        t = np.linspace(0, h, 60, endpoint=False)[:, None]
        out.append(
            m[i] * (h - t) ** 3 / (6 * h) + m[j] * t ** 3 / (6 * h)
            + (p[i] / h - m[i] * h / 6) * (h - t) + (p[j] / h - m[j] * h / 6) * t
        )
    return resample(orient(np.vstack(out)), count)


def orient(p):
    x, y = p[:, 0], p[:, 1]
    area = np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)
    return p if area > 0 else p[::-1]


def resample(p, count):
    q = np.vstack([p, p[:1]])
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    t = np.linspace(0, d[-1], count, endpoint=False)
    return np.stack([np.interp(t, d, q[:, k]) for k in range(p.shape[1])], 1)


def smooth_closed(p, rounds):
    for _ in range(rounds):
        p = 0.5 * p + 0.25 * (np.roll(p, 1, 0) + np.roll(p, -1, 0))
    return p


def normals_2d(p):
    """Outward normals of a counter-clockwise closed curve."""
    t = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    return np.stack([t[:, 1], -t[:, 0]], 1)


def open_spline(points, count):
    """Catmull-Rom curve through 3D points."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        t = np.linspace(0, 1, 40, endpoint=False)[:, None]
        out.append(0.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t
                          + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t ** 2
                          + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    q = np.vstack(out + [p[-2:-1]])
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    t = np.linspace(0, d[-1], count)
    return np.stack([np.interp(t, d, q[:, k]) for k in range(q.shape[1])], 1)


# ---------- outline of joined shapes, from a distance field ----------

def inside(points, poly):
    x, y = points[:, 0], points[:, 1]
    result = np.zeros(len(points), bool)
    for (x0, y0), (x1, y1) in zip(poly, np.roll(poly, -1, 0)):
        if y0 == y1:
            continue
        cross = ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
        result ^= cross
    return result


def distance(points, poly):
    best = np.full(len(points), 1e9)
    for a, b in zip(poly, np.roll(poly, -1, 0)):
        ab = b - a
        t = np.clip(((points - a) @ ab) / (ab @ ab), 0, 1)
        best = np.minimum(best, np.linalg.norm(points - a - t[:, None] * ab, axis=1))
    return np.where(inside(points, poly), -best, best)


def box_distance(points, centre, half, radius, slope=0.0):
    q = points - np.asarray(centre)
    q = np.stack([q[:, 0], q[:, 1] - slope * q[:, 0]], 1)
    d = np.abs(q) - (np.asarray(half) - radius)
    return np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(1), 0) - radius


def smooth_min(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def contour(field, xs, ys):
    """The longest closed line where the field is zero (marching squares)."""
    links = {}

    def cut(i0, j0, i1, j1):
        f0, f1 = field[j0, i0], field[j1, i1]
        t = f0 / (f0 - f1)
        return (xs[i0] + (xs[i1] - xs[i0]) * t, ys[j0] + (ys[j1] - ys[j0]) * t)

    neg = field < 0
    mixed = np.argwhere((neg[:-1, :-1] ^ neg[1:, 1:]) | (neg[:-1, 1:] ^ neg[1:, :-1])
                        | (neg[:-1, :-1] ^ neg[:-1, 1:]))
    for j, i in mixed:
        corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
        cuts = []
        for k in range(4):
            (i0, j0), (i1, j1) = corners[k], corners[(k + 1) % 4]
            if neg[j0, i0] != neg[j1, i1]:
                key = tuple(sorted([(int(i0), int(j0)), (int(i1), int(j1))]))
                cuts.append((key, cut(i0, j0, i1, j1)))
        for k in range(0, len(cuts) - 1, 2):
            (ka, pa), (kb, pb) = cuts[k], cuts[k + 1]
            links.setdefault(ka, [pa, []])[1].append(kb)
            links.setdefault(kb, [pb, []])[1].append(ka)
    best, seen = [], set()
    for start in links:
        if start in seen:
            continue
        line, key, previous = [], start, None
        while key is not None and key not in seen:
            seen.add(key)
            line.append(links[key][0])
            following = [k for k in links[key][1] if k != previous and k not in seen]
            previous, key = key, following[0] if following else None
        if len(line) > len(best):
            best = line
    return orient(np.array(best))


# ---------- meshes ----------

class Mesh:
    """Points, faces and, where the shape is known exactly, the direction each point faces."""

    def __init__(self):
        self.v, self.f, self.n = [], [], None

    def directions(self):
        if self.n is not None:
            return np.asarray(self.n, float)
        v = np.asarray(self.v, float)
        out = np.zeros_like(v)
        for face in self.f:
            p = v[face]
            normal = np.sum(np.cross(p - p[0], np.roll(p, -1, 0) - p[0]), 0)
            out[face] += normal
        length = np.linalg.norm(out, axis=1)
        length[length == 0] = 1
        return out / length[:, None]

    def add(self, vertices, faces):
        base = len(self.v)
        self.v.extend(np.asarray(vertices, float).tolist())
        self.f.extend([[base + i for i in face] for face in faces])


def cap_triangles(outer, holes, spacing):
    """Even triangles over a flat shape with holes. Border points come first, unchanged."""
    loops = [outer] + holes
    border = np.vstack(loops)
    low, high = outer.min(0), outer.max(0)
    gx, gy = np.meshgrid(np.arange(low[0], high[0], spacing), np.arange(low[1], high[1], spacing * 0.87))
    gx = gx + (np.arange(gx.shape[0]) % 2)[:, None] * spacing / 2
    grid = np.stack([gx.ravel(), gy.ravel()], 1)
    keep = distance(grid, outer) < -spacing * 0.6
    for hole in holes:
        keep &= distance(grid, hole) > spacing * 0.6
    points = np.vstack([border, grid[keep]])
    edges, start = [], 0
    for loop in loops:
        n = len(loop)
        edges += [(start + i, start + (i + 1) % n) for i in range(n)]
        start += n
    verts, _, faces, origin, _, _ = delaunay_2d_cdt([Vector(p) for p in points], edges, [], 0, 1e-6)
    if len(verts) != len(points):
        size = outer.max(0) - outer.min(0)
        raise SystemExit(f"Flat shape of {size[0]:.0f} x {size[1]:.0f} mm has crossing borders "
                         f"({len(points)} points became {len(verts)}): change the sizes")
    order = [o[0] for o in origin]
    tri = np.array([[order[i] for i in f] for f in faces])
    centre = points[tri].mean(1)
    ok = inside(centre, outer)
    for hole in holes:
        ok &= ~inside(centre, hole)
    tri = tri[ok]
    a, b, c = points[tri[:, 0]], points[tri[:, 1]], points[tri[:, 2]]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    tri[area < 0] = tri[area < 0][:, ::-1]
    return points, tri


def plate(outer, holes, thickness, edge, spacing, z=0.0, segments=4):
    """A flat plate with rounded edges, before bending. Returns vertices (x, y, z) and faces."""
    loops = [outer] + [orient(h) for h in holes]
    outward = [normals_2d(outer)] + [-normals_2d(h) for h in loops[1:]]
    inset = [p - n * edge for p, n in zip(loops, outward)]
    points, tri = cap_triangles(inset[0], inset[1:], spacing)
    border = sum(len(p) for p in loops)
    half = thickness / 2
    mesh = Mesh()
    front = np.column_stack([points, np.full(len(points), z + half)])
    back = np.column_stack([points, np.full(len(points), z - half)])
    mesh.add(front, tri)
    mesh.add(back, tri[:, ::-1])
    offset_back = len(points)
    rings = []
    for k in range(1, segments + 1):
        angle = k / segments * math.pi / 2
        rings.append((edge * (1 - math.sin(angle)), half - edge * (1 - math.cos(angle))))
    rings += [(i, -h) for i, h in reversed(rings)]
    if thickness - 2 * edge < 1e-3:
        rings.pop(segments)
    border_out = np.vstack([np.column_stack([n, np.zeros(len(n))]) for n in outward])
    mesh.n = np.vstack([np.tile([0, 0, 1.0], (len(points), 1)), np.tile([0, 0, -1.0], (len(points), 1))]).tolist()
    starts = []
    for ins, h in rings:
        starts.append(len(mesh.v))
        ring = np.vstack([p - n * ins for p, n in zip(loops, outward)])
        mesh.v.extend(np.column_stack([ring, np.full(border, z + h)]).tolist())
        across = min(1.0, max(0.0, 1 - ins / edge))
        up = math.copysign(math.sqrt(1 - across * across), h) if abs(h) > 1e-9 else 0.0
        mesh.n.extend((border_out * across + np.array([0, 0, up])).tolist())
    chain = [0] + starts + [offset_back]
    first = 0
    for index, loop in enumerate(loops):
        n = len(loop)
        for a, b in zip(chain, chain[1:]):
            for i in range(n):
                j = (i + 1) % n
                quad = [a + first + i, b + first + i, b + first + j, a + first + j]
                mesh.f.append(quad if index == 0 else quad[::-1])
        first += n
    return mesh


def sweep(path, width, height, closed=False, sides=10, up=(0, 1, 0), taper=None):
    """A rounded bar along a path. width is across, height is along 'up'."""
    path = np.asarray(path, float)
    n = len(path)
    if closed:
        tangent = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    else:
        tangent = np.gradient(path, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    up = np.asarray(up, float)
    side = np.cross(tangent, up)
    weak = np.linalg.norm(side, axis=1) < 0.2
    if weak.any():
        side = np.cross(tangent, np.array([0, 0, 1.0]))
    side /= np.linalg.norm(side, axis=1)[:, None]
    vertical = np.cross(side, tangent)
    mesh = Mesh()
    angle = np.arange(sides) / sides * 2 * math.pi
    for i in range(n):
        s = 1.0 if taper is None else taper[i]
        for a in angle:
            c, d = math.cos(a), math.sin(a)
            power = 0.75
            cx = math.copysign(abs(c) ** power, c) * width / 2 * s
            cy = math.copysign(abs(d) ** power, d) * height / 2 * s
            mesh.v.append((path[i] + side[i] * cx + vertical[i] * cy).tolist())
    for i in range(n if closed else n - 1):
        k = (i + 1) % n
        for a in range(sides):
            b = (a + 1) % sides
            mesh.f.append([i * sides + a, i * sides + b, k * sides + b, k * sides + a])
    if not closed:
        mesh.f.append(list(range(sides))[::-1])
        mesh.f.append([(n - 1) * sides + a for a in range(sides)])
    return mesh


def ellipsoid(centre, radii, tilt=(0, 0), rows=8, columns=14):
    mesh = Mesh()
    ca, sa, cb, sb = math.cos(tilt[0]), math.sin(tilt[0]), math.cos(tilt[1]), math.sin(tilt[1])
    for r in range(rows + 1):
        t = math.pi * r / rows
        for c in range(columns):
            p = 2 * math.pi * c / columns
            x, y, z = radii[0] * math.sin(t) * math.cos(p), radii[1] * math.cos(t), radii[2] * math.sin(t) * math.sin(p)
            x, z = x * ca + z * sa, -x * sa + z * ca
            x, y = x * cb - y * sb, x * sb + y * cb
            mesh.v.append([centre[0] + x, centre[1] + y, centre[2] + z])
    for r in range(rows):
        for c in range(columns):
            d = (c + 1) % columns
            mesh.f.append([r * columns + c, r * columns + d, (r + 1) * columns + d, (r + 1) * columns + c])
    return mesh


def mirrored(mesh):
    out = Mesh()
    out.v = [[-x, y, z] for x, y, z in mesh.v]
    out.f = [f[::-1] for f in mesh.f]
    if mesh.n is not None:
        out.n = [[-x, y, z] for x, y, z in mesh.n]
    return out


def mapped(mesh, function):
    """Bends or moves a mesh. Directions follow exactly, from the slope of the function."""
    v = np.asarray(mesh.v, float)
    if mesh.n is not None:
        n = np.asarray(mesh.n, float)
        step = 1e-3
        slope = np.stack([(function(v + np.eye(3)[k] * step) - function(v - np.eye(3)[k] * step)) / (2 * step)
                          for k in range(3)], 2)
        turned = np.einsum("nji,nj->ni", np.linalg.inv(slope), n)
        mesh.n = (turned / np.linalg.norm(turned, axis=1)[:, None]).tolist()
        if np.median(np.linalg.det(slope)) < 0:
            mesh.f = [f[::-1] for f in mesh.f]
    mesh.v = function(v).tolist()
    return mesh


def arc(radius, crown=None):
    """Bends a flat shape round a cylinder of this radius, and a little from top to bottom."""
    def bend(v):
        x, y, z = v[:, 0], v[:, 1], v[:, 2]
        out = np.stack([(radius + z) * np.sin(x / radius), y, (radius + z) * np.cos(x / radius) - radius], 1)
        if crown:
            out[:, 2] -= y ** 2 / (2 * crown)
        return out
    return bend


def arc_point(radius, x, y, z=0.0):
    return arc(radius)(np.array([[x, y, z]], float))[0]


# ---------- Blender objects ----------

def make_object(name, meshes, uv=False):
    vertices, faces, directions = [], [], []
    for mesh in meshes:
        base = len(vertices)
        directions.extend(mesh.directions().tolist())
        vertices.extend(mesh.v)
        faces.extend([[base + i for i in f] for f in mesh.f])
    data = bpy.data.meshes.new(name)
    data.from_pydata([(x * MM, -z * MM, y * MM) for x, y, z in vertices], [], faces)
    if data.validate():
        print(f"note: {name} had faces that Blender removed")
    data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
    if uv:
        v = np.asarray(vertices)
        low, high = v.min(0), v.max(0)
        layer = data.uv_layers.new(name="UVMap")
        for loop in data.loops:
            x, y, _ = vertices[loop.vertex_index]
            layer.data[loop.index].uv = ((x - low[0]) / (high[0] - low[0]), (y - low[1]) / (high[1] - low[1]))
    data.update()
    obj = bpy.data.objects.new(name, data)
    material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    data.materials.append(material)
    bpy.context.collection.objects.link(obj)
    data.normals_split_custom_set_from_vertices([(x, -z, y) for x, y, z in directions])
    return obj


# ---------- products ----------

def lens_outline(s, count=132):
    scale = np.array([s["lensWidth"] / 2, s["lensHeight"] / 2])
    shape = closed_spline(np.array(s["outline"]) * scale, count)
    low, high = shape.min(0), shape.max(0)
    shape = (shape - (low + high) / 2) * (scale * 2 / (high - low))
    return shape


def temple_mesh(s, x_hinge, y_hinge, z_hinge, height, end_height, thickness, metal=False):
    """Side arm: straight, then down behind the ear, and slightly inwards."""
    length = s["temple"]
    bend_at = length - 46
    u = np.concatenate([np.linspace(0, bend_at, 26), np.linspace(bend_at, length, 18)[1:]])
    after = np.maximum(u - bend_at + 14, 0)
    y = -(after ** 1.75) * 0.028
    ramp = np.clip(u / 45, 0, 1)
    middle = height * 0.62
    h = height + (middle - height) * (ramp * ramp * (3 - 2 * ramp))
    grow = np.clip((u - bend_at + 10) / 45, 0, 1)
    h = h + (end_height - middle) * grow
    top, bottom = np.stack([u, y + h / 2], 1), np.stack([u, y - h / 2], 1)
    direction = np.gradient(np.stack([u, y], 1), axis=0)[-1]
    direction /= np.linalg.norm(direction)
    normal = np.array([-direction[1], direction[0]])
    angles = np.linspace(math.pi / 2, -math.pi / 2, 12)[1:-1]
    tip = [np.array([u[-1], y[-1]]) + (direction * math.cos(a) + normal * math.sin(a)) * h[-1] / 2 for a in angles]
    outline = orient(np.vstack([bottom, np.array(tip)[::-1], top[::-1]]))
    outline = smooth_closed(resample(outline, 190), 10)
    mesh = plate(outline, [], thickness, min(thickness * 0.42, 1.5), 2.6, segments=3)

    def place(v):
        along, up, across = v[:, 0], v[:, 1], v[:, 2]
        inward = 6.5 * np.clip((along - 50) / 95, 0, None) ** 2 * 2
        return np.stack([x_hinge + across - inward, y_hinge + up, z_hinge - along], 1)

    return mapped(mesh, place)


def add_lenses(s, centre_x, outline, grow, z_shift):
    meshes = []
    big = outline + normals_2d(outline) * grow
    flat = plate(big, [], 2.0, 0.6, 3.2, segments=2)
    base = arc_point(s["bend"], centre_x, 0)
    turn = centre_x / s["bend"]

    def place(v):
        x, y, z = v[:, 0], v[:, 1], v[:, 2]
        z = z - (x ** 2 + y ** 2) / (2 * s["lensBend"]) + z_shift
        return np.stack([base[0] + x * math.cos(turn) + z * math.sin(turn), y,
                         base[2] - x * math.sin(turn) + z * math.cos(turn)], 1)

    mesh = mapped(flat, place)
    meshes += [mesh, mirrored(mesh)]
    return meshes


def build_acetate(s):
    lens = lens_outline(s)
    cx = (s["bridge"] + s["lensWidth"]) / 2
    right = lens + [cx, 0]
    left = orient(np.stack([-right[:, 0], right[:, 1]], 1))
    step = 0.4
    half = s["frameWidth"] / 2
    xs = np.arange(-half - 6, half + 6, step)
    ys = np.arange(-s["lensHeight"] / 2 - 12, s["lensHeight"] / 2 + 16, step)
    gx, gy = np.meshgrid(xs, ys)
    grid = np.stack([gx.ravel(), gy.ravel()], 1)
    lift = np.clip((grid[:, 1] + 2) / (s["lensHeight"] / 2), 0, 1)
    rim = s["rim"] + s["rimTop"] * lift * lift * (3 - 2 * lift)
    field = np.minimum(distance(grid, right), distance(grid, left)) - rim
    bridge = box_distance(grid, (0, s["bridgeY"]), (s["bridge"] / 2 + 3, s["bridgeHeight"] / 2), 2.0)
    field = smooth_min(field, bridge, 6.0)
    mirrored_grid = np.stack([np.abs(grid[:, 0]), grid[:, 1]], 1)
    reach = half - (cx + s["lensWidth"] / 2) + 8
    end = box_distance(mirrored_grid, (half - reach / 2, s["endY"]), (reach / 2, s["endHeight"] / 2), 2.6,
                       slope=s["endRise"] / 14)
    field = smooth_min(field, end, 9.0)
    outer = contour(field.reshape(gx.shape), xs, ys)
    outer = smooth_closed(resample(outer, 420), 6)
    outer = resample(outer, 300)
    hole_r = lens + [cx, 0]
    hole_l = orient(np.stack([-hole_r[:, 0], hole_r[:, 1]], 1))
    front = mapped(plate(outer, [hole_r, hole_l], s["thickness"], s["edge"], 2.6), arc(s["bend"]))
    x_t = half - s["templeThickness"] / 2 - 0.4
    hinge = arc_point(s["bend"], x_t, s["endY"], -s["thickness"] / 2 + 0.8)
    temple = temple_mesh(s, x_t, s["endY"] + s["endRise"] * 0.6, hinge[2], s["templeHeight"], s["templeEnd"],
                         s["templeThickness"])
    # Pads belong to the frame: moulded, same material.
    pad_x = s["bridge"] / 2 - 0.6
    pad = ellipsoid((pad_x, -5.5, -4.4), (1.9, 6.2, 3.6), tilt=(0.5, 0.2))
    metal = []
    hinge_block = sweep([(x_t - 3.6, s["endY"] + 0.2, hinge[2] + 0.6), (x_t - 3.6, s["endY"] + 0.2, hinge[2] - 9)], 2.6, 5.0)
    metal += [hinge_block, mirrored(hinge_block)]
    if s["rivets"]:
        for dy in (-1.7, 1.7):
            p = arc_point(s["bend"], half - 6.2, s["endY"] + 0.8 + dy, s["thickness"] / 2)
            rivet = ellipsoid(p, (1.15, 1.15, 0.5), rows=5, columns=12)
            q = Mesh()
            q.v = [[x_t + s["templeThickness"] / 2 + (v[2] - p[2]), v[1] - 0.8, hinge[2] - 7 - (v[0] - p[0])] for v in rivet.v]
            q.f = rivet.f
            metal += [rivet, mirrored(rivet), q, mirrored(q)]
    make_object("frame", [front, temple, mirrored(temple), pad, mirrored(pad)])
    make_object("lens", add_lenses(s, cx, lens, 0.7, 1.0), uv=True)
    make_object("metal", metal)


def build_metal(s):
    lens = lens_outline(s)
    cx = (s["bridge"] + s["lensWidth"]) / 2
    base = arc_point(s["bend"], cx, 0)
    turn = cx / s["bend"]

    def on_front(p2, z=0.0):
        p2 = np.asarray(p2, float)
        x, y = p2[:, 0] - cx, p2[:, 1]
        return np.stack([base[0] + x * math.cos(turn) + z * math.sin(turn), y,
                         base[2] - x * math.sin(turn) + z * math.cos(turn)], 1)

    def rim_depth(p):
        return -(p[:, 0] ** 2 + p[:, 1] ** 2) / (2 * s["lensBend"])

    wire = s["wire"]
    path = lens + normals_2d(lens) * wire * 0.55
    ring = on_front(path + [cx, 0])
    ring[:, 2] += rim_depth(path)
    rim = ring_tube(ring, wire * 2.1, wire * 2.6)
    parts = [rim, mirrored(rim)]
    half = s["frameWidth"] / 2

    def on_rim(target):
        return ring[np.argmin(np.linalg.norm(path + [cx, 0] - np.asarray(target), axis=1))]

    inner = on_rim((s["bridge"] / 2, s["bridgeY"]))
    parts.append(sweep(open_spline([inner, (inner[0] * 0.45, inner[1] + s["bridgeArch"], inner[2] + 1.6),
                                    (0, inner[1] + s["bridgeArch"] * 1.25, inner[2] + 2.0),
                                    (-inner[0] * 0.45, inner[1] + s["bridgeArch"], inner[2] + 1.6),
                                    (-inner[0], inner[1], inner[2])], 28), wire * 2.0, wire * 2.6, up=(0, 1, 0)))
    if s["browBar"]:
        top = on_rim((cx - s["lensWidth"] * 0.27, s["lensHeight"] / 2))
        parts.append(sweep(open_spline([top, (top[0] * 0.5, top[1] + 0.8, top[2] + 1.0), (0, top[1] + 0.9, top[2] + 1.2),
                                        (-top[0] * 0.5, top[1] + 0.8, top[2] + 1.0), (-top[0], top[1], top[2])], 34),
                           wire * 1.9, wire * 2.3))
    outer = on_rim((cx + s["lensWidth"] / 2, s["endY"]))
    x_t = half - 1.0
    z_t = outer[2] - 4.5
    end = sweep(open_spline([outer, (outer[0] + (x_t - outer[0]) * 0.6, s["endY"] + 0.2, outer[2] + 0.4),
                             (x_t, s["endY"] + 0.2, outer[2] - 1.6), (x_t, s["endY"], z_t - 5)], 26), 1.9, 3.4)
    parts += [end, mirrored(end)]
    length = s["temple"]
    bend_at = length - 46

    def arm(u):
        after = np.maximum(u - bend_at + 14, 0)
        inward = 6.5 * np.clip((u - 50) / 95, 0, None) ** 2 * 2
        return np.stack([x_t - inward, s["endY"] - (after ** 1.75) * 0.028, z_t - u], 1)

    bar = sweep(arm(np.linspace(1, length - 40, 40)), s["templeThickness"], s["templeHeight"], sides=10)
    parts += [bar, mirrored(bar)]
    u = np.linspace(length - 62, length, 36)
    grow = 0.55 + 0.45 * np.clip((u - u[0]) / 30, 0, 1)
    grow[-4:] *= np.array([0.96, 0.86, 0.66, 0.3])
    grow[0] *= 0.8
    tip = sweep(arm(u), 3.4, 6.4, sides=14, taper=grow)
    pad = ellipsoid((s["bridge"] / 2 + 0.6, -5.0, -7.0), (1.5, 6.4, 3.4), tilt=(0.55, 0.22))
    hold = on_rim((s["bridge"] / 2 + 2, -4))
    wire_arm = sweep(open_spline([hold, (hold[0] - 1.0, -3.4, hold[2] - 3.6), (s["bridge"] / 2 + 1.0, -4.6, -6.6)], 14), 0.9, 0.9, sides=8)
    parts += [wire_arm, mirrored(wire_arm)]
    make_object("frame", parts)
    make_object("tips", [tip, mirrored(tip)])
    make_object("pads", [pad, mirrored(pad)])
    make_object("lens", add_lenses(s, cx, lens, 0.3, 0.0), uv=True)


def ring_tube(ring, depth, width, sides=10):
    """A closed rim whose section stays flat to the lens: width in the lens plane, depth across it."""
    n = len(ring)
    tangent = np.roll(ring, -1, 0) - np.roll(ring, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    centre = ring.mean(0)
    _, _, vt = np.linalg.svd(ring - centre)
    axis = vt[2] if vt[2][2] > 0 else -vt[2]
    side = np.cross(tangent, axis)
    side /= np.linalg.norm(side, axis=1)[:, None]
    vertical = np.cross(side, tangent)
    mesh = Mesh()
    for i in range(n):
        for a in range(sides):
            angle = 2 * math.pi * a / sides
            mesh.v.append((ring[i] + side[i] * math.cos(angle) * width / 2 + vertical[i] * math.sin(angle) * depth / 2).tolist())
    for i in range(n):
        k = (i + 1) % n
        for a in range(sides):
            b = (a + 1) % sides
            mesh.f.append([i * sides + a, i * sides + b, k * sides + b, k * sides + a])
    return mesh


def build_goggle(s):
    half_points = [tuple(p) for p in s["outline"]]
    full = half_points + [(-x, y) for x, y in reversed(half_points[1:-1])]
    scale = np.array([s["lensWidth"] / 2, s["lensHeight"] / 2])
    lens = closed_spline(np.array(full) * scale, 240)
    normal = normals_2d(lens)
    radius, crown = s["bend"], s["crown"]
    bend = arc(radius, crown)
    outer = resample(smooth_closed(lens + normal * s["rim"], 8), 260)
    hole = resample(lens - normal * 2.5, 220)
    frame = mapped(plate(outer, [hole], s["thickness"], s["edge"], 3.4, segments=5), bend)
    lens_mesh = mapped(plate(lens, [], 2.4, 1.0, 4.2, z=s["thickness"] / 2 - 0.2, segments=3), bend)
    foam_outer = resample(smooth_closed(lens + normal * (s["rim"] - 3.0), 8), 200)
    foam_hole = resample(smooth_closed(lens - normal * 6.0, 10), 180)
    foam = mapped(plate(foam_outer, [foam_hole], s["foam"], 4.2, 5.0, z=-(s["thickness"] + s["foam"]) / 2 + 2, segments=4), bend)

    # Dark vent slots along the top edge.
    vents = []
    count = s["vents"]
    span = s["lensWidth"] * 0.62
    top = outer[outer[:, 1] > 0]
    for i in range(count):
        x = -span / 2 + span * i / (count - 1)
        y = top[np.argmin(np.abs(top[:, 0] - x)), 1]
        slot = ellipsoid((x, y - 0.35, 0.0), (span / count * 0.33, 1.0, s["thickness"] * 0.2), rows=6, columns=18)
        vents.append(mapped(slot, bend))

    # Strap: starts at the outriggers and follows a head-shaped half ellipse.
    edge = bend(np.array([[outer[:, 0].max(), -2.0, 0.0]]))[0]
    start_x, start_z = edge[0] - 1.5, edge[2] - 6
    a = start_x + 3.0
    depth = s["strapDepth"]
    t = np.linspace(0.06, math.pi - 0.06, 88)
    path = np.stack([a * np.cos(t), np.full_like(t, -2.0), start_z + 1 - depth * np.sin(t) ** 0.94], 1)
    h, w = s["strapHeight"], 2.4
    strap = Mesh()
    tangent = np.gradient(path, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    side = np.cross(tangent, (0, 1, 0))
    section = []
    for k in range(9):
        section.append((w / 2, -h / 2 + 1 + (h - 2) * k / 8))
    section += [(w / 4, h / 2 - 0.1), (-w / 4, h / 2 - 0.1)]
    for k in range(9):
        section.append((-w / 2, h / 2 - 1 - (h - 2) * k / 8))
    section += [(-w / 4, -h / 2 + 0.1), (w / 4, -h / 2 + 0.1)]
    m = len(section)
    for i in range(len(path)):
        for across, up in section:
            strap.v.append((path[i] + side[i] * across + np.array([0, up, 0])).tolist())
    for i in range(len(path) - 1):
        for k in range(m):
            j = (k + 1) % m
            strap.f.append([i * m + k, i * m + j, (i + 1) * m + j, (i + 1) * m + k][::-1])
    strap.f.append(list(range(m)))
    strap.f.append([(len(path) - 1) * m + k for k in range(m)][::-1])

    # Outrigger: rounded plate that joins frame and strap, same colour as the frame.
    mount_shape = closed_spline([(-9, 15), (0, 20), (10, 21), (14, 12), (14, -12), (10, -21), (0, -20), (-9, -15)], 90)
    mount = plate(mount_shape, [], 5.0, 2.0, 4.0, segments=4)
    direction = path[1] - path[0]
    lean = math.atan2(direction[0], -direction[2])

    def place(v):
        u, up, across = v[:, 0], v[:, 1], v[:, 2]
        return np.stack([start_x + 1.6 + u * math.sin(lean) + across * math.cos(lean), up - 2.0,
                         start_z - 2 - u * math.cos(lean) + across * math.sin(lean)], 1)

    mount = mapped(mount, place)

    # Two sliders on the strap.
    hardware = []
    for index in (24, 63):
        p, tan, sd = path[index], tangent[index], side[index]
        ring = orient(np.array([(-7, -h / 2 - 3), (7, -h / 2 - 3), (7, h / 2 + 3), (-7, h / 2 + 3)], float))
        ring = smooth_closed(resample(ring, 100), 5)
        window = smooth_closed(resample(orient(np.array([(-3, -h / 2 + 1), (3, -h / 2 + 1), (3, h / 2 - 1), (-3, h / 2 - 1)], float)), 80), 2)
        slider = plate(ring, [window], 2.6, 1.0, 3.0, z=1.6, segments=3)
        mapped(slider, lambda v, p=p, tan=tan, sd=sd: p + v[:, :1] * tan + v[:, 1:2] * np.array([0, 1.0, 0]) + v[:, 2:] * sd)
        hardware.append(slider)

    make_object("strap", [strap])
    make_object("frame", [frame, mount, mirrored(mount)])
    make_object("foam", [foam])
    make_object("vents", vents)
    make_object("hardware", hardware)
    make_object("lens", [lens_mesh], uv=True)


BUILDERS = {"acetate": build_acetate, "metal": build_metal, "goggle": build_goggle}


def measure():
    low, high = np.full(3, 1e9), np.full(3, -1e9)
    triangles = 0
    for obj in bpy.context.collection.objects:
        points = np.array([(v.co.x, v.co.z, -v.co.y) for v in obj.data.vertices]) / MM
        low, high = np.minimum(low, points.min(0)), np.maximum(high, points.max(0))
        triangles += sum(len(p.vertices) - 2 for p in obj.data.polygons)
    return low, high, triangles


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    out = Path(args[0]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    sizes = json.loads((HERE / "sizes.json").read_text(encoding="utf-8"))["products"]
    report = {}
    for name in args[1:] or sizes:
        s = sizes[name]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        BUILDERS[s["type"]](s)
        low, high, triangles = measure()
        width = float(high[0] - low[0])
        report[name] = {"width": round(width, 1), "height": round(float(high[1] - low[1]), 1),
                        "depth": round(float(high[2] - low[2]), 1), "triangles": triangles}
        # A goggle's stated width is its frame; the strap mounts reach a little further.
        allowed = 14 if s["type"] == "goggle" else 2.5
        if abs(width - s["frameWidth"]) > allowed:
            raise SystemExit(f"{name}: model is {width:.1f} mm wide, sizes.json says {s['frameWidth']}")
        bpy.ops.export_scene.gltf(filepath=str(out / f"{name}.glb"), export_format="GLB", export_apply=True,
                                  export_yup=True, export_animations=False, export_materials="EXPORT")
    (out / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("MODELS", json.dumps(report))


if __name__ == "__main__":
    main()
