"""The building, generated from the same layout (src/data/school.js) that the game uses for collisions.

One object per storey, each with its own floor at height 0, and one staircase that is used twice.
"""
from math import atan2, cos, degrees, hypot, sin

from model import Model

SLAB = 0.15


def build(layout):
    objects = []
    for i, storey in enumerate(layout["storeys"]):
        m = Model(f"floor{i + 1}")
        _storey(m, layout, storey, top=i == len(layout["storeys"]) - 1)
        objects.append(m.finish())
    for name, part in (("stairs", _stairs), ("yard", _yard)):
        m = Model(name)
        part(m, layout)
        objects.append(m.finish())
    return objects


def _storey(m, layout, storey, top):
    b, h, t = layout["bounds"], layout["wallHeight"], layout["wallThickness"]
    s = layout["stairs"]
    end, side = b["maxX"] + t / 2, b["maxZ"] + t / 2
    inner = s["centers"][1] - s["half"] - t / 2
    # The slab leaves out the stairwells.
    parts = [(-end, end, -1.5, side), (-inner, inner, -side, -1.5)]
    parts += [(-end, -inner, s["start"], -1.5), (inner, end, s["start"], -1.5)]
    for x0, x1, z0, z1 in parts:
        middle, size = ((x0 + x1) / 2, (z0 + z1) / 2), (x1 - x0, z1 - z0)
        m.box("floor", (middle[0], -SLAB / 2, middle[1]), (size[0], SLAB, size[1]))
        m.box("ceiling", (middle[0], h + SLAB / 2, middle[1]), (size[0], SLAB, size[1]))
    for wall in storey["walls"]:
        if wall.get("shaft"):
            continue
        _wall(m, wall, h, t)
        if wall.get("outer"):  # the edge of the slab, seen from outside and in the stairwell
            _band(m, wall, h, layout["storey"] - h, t + 0.06)
            if top:
                _band(m, wall, layout["storey"], 0.5, t)


def _band(m, wall, y, height, thick):
    middle, length = (wall["from"] + wall["to"]) / 2, wall["to"] - wall["from"]
    if wall["axis"] == "x":
        m.box("ground", (middle, y + height / 2, wall["at"]), (length, height, thick))
    else:
        m.box("ground", (wall["at"], y + height / 2, middle), (thick, height, length))


def _yard(m, layout):
    """The ground around the building. Not below it: the stairs to the basement go down there."""
    b = layout["bounds"]
    x, z, far = b["maxX"] + 0.1, b["maxZ"] + 0.1, 46
    for x0, x1, z0, z1 in ((x, far, -far, far), (-far, -x, -far, far), (-x, x, -far, -z), (-x, x, z, far)):
        m.box("ground", ((x0 + x1) / 2, -0.12, (z0 + z1) / 2), (x1 - x0, 0.2, z1 - z0))


def _wall(m, wall, h, t):
    along_x = wall["axis"] == "x"

    def put(material, along, y, off, length, height, thick, bevel=0.0, roll=0.0):
        """Box placed by its position along the wall, its height and its offset from the wall's centre."""
        if along_x:
            m.box(material, (along, y, wall["at"] + off), (length, height, thick), bevel, (0, 0, roll))
        else:
            m.box(material, (wall["at"] + off, y, along), (thick, height, length), bevel, (roll, 0, 0))

    cursor = wall["from"]
    for o in sorted(wall["openings"], key=lambda o: o["center"]):
        left, right = o["center"] - o["width"] / 2, o["center"] + o["width"] / 2
        if left > cursor:
            put("wall", (cursor + left) / 2, h / 2, 0, left - cursor, h, t)
        if o["bottom"] > 0:
            put("wall", o["center"], o["bottom"] / 2, 0, o["width"], o["bottom"], t)
        put("wall", o["center"], (o["top"] + h) / 2, 0, o["width"], h - o["top"], t)
        if o["type"] == "window":
            _window(put, o, -1 if wall["at"] > 0 else 1)
        else:
            _frame(put, o, t)
        if o["type"] == "door":
            middle = o["center"] + o["slide"] * 0.6
            put("steel", middle, o["top"] + 0.045, o["side"] * 0.155, 2.5, 0.05, 0.06)
        cursor = right
    put("wall", (cursor + wall["to"]) / 2, h / 2, 0, wall["to"] - cursor, h, t)


def _frame(put, o, t):
    c, w, top, f = o["center"], o["width"], o["top"], 0.06
    for side in (-1, 1):
        put("darkwood", c + side * (w / 2 + f / 2 - 0.02), (top + f) / 2, 0, f, top + f, t + 0.05, 0.005)
    put("darkwood", c, top + f / 2 - 0.02, 0, w, f, t + 0.05, 0.005)


def _window(put, o, inward):
    c, w, lo, hi = o["center"], o["width"], o["bottom"], o["top"]
    mid, tall = (lo + hi) / 2, hi - lo
    put("glass", c, mid, -inward * 0.02, w, tall, 0.01)
    bars = (lo + 0.02, hi - 0.02, lo + tall * 0.62) if tall > 1 else (lo + 0.02, hi - 0.02)
    for y in bars:
        put("steel", c, y, 0, w, 0.04, 0.07)
    for x in (c - w / 2 + 0.02, c, c + w / 2 - 0.02):
        put("steel", x, mid, 0, 0.04, tall, 0.06)
    put("darkwood", c, lo - 0.015, inward * 0.12, w + 0.16, 0.03, 0.14, 0.005)
    if o.get("boarded"):
        for y, roll in ((lo + 0.25, 4), (lo + 0.72, -7), (lo + 1.15, 3)):
            put("wood", c, y, inward * 0.125, w + 0.35, 0.17, 0.025, 0.004, roll)


def _stairs(m, layout):
    """One staircase around x 0, from the basement's landing to the one below the roof."""
    s, storey, t = layout["stairs"], layout["storey"], layout["wallThickness"]
    floors, h = len(layout["storeys"]), layout["wallHeight"]
    half, gap, start, landing, end = s["half"], s["gap"], s["start"], s["landing"], s["end"]
    width, middle = half - gap, (half + gap) / 2
    for k in range(floors):
        _flight(m, -middle, width, k * storey, start, landing, storey / 2, s["steps"], -gap)
        _flight(m, middle, width, (k - 0.5) * storey, landing, start, storey / 2, s["steps"], gap)
        _guard(m, gap, k * storey, start)
    for k in range(-1, floors):
        y = (k + 0.5) * storey
        m.box("floor", (0, y - 0.1, (landing + end) / 2 - 0.05), (2 * half + 0.1, 0.2, landing - end + 0.1))
        _guard(m, gap, y, landing)
        # The north wall in pieces that start at the landings, with a window for the moon
        m.base = y
        openings = [{"type": "window", "center": 0, "width": 1.8, "bottom": 1.0, "top": 2.4}] if 0 <= k < floors - 1 else []
        wall = {"axis": "x", "at": -8.5, "from": -half - t, "to": half + t, "openings": openings}
        _wall(_Raised(m, y), wall, h, t)
        _band(m, wall, y + h, storey - h, t + 0.06)
        m.base = 0
    # The shaft below the ground floor and above the top floor
    bottom, top = -0.5 * storey - 0.2, (floors + 0.45) * storey
    depth, center = start + 0.1 - end, (start + 0.1 + end) / 2
    for y0, y1 in ((bottom, 0.0), (floors * storey, top)):
        for x in (-half - t / 2, half + t / 2):
            m.box("wall", (x, (y0 + y1) / 2, center), (t, y1 - y0, depth))
    m.box("wall", (0, (bottom - SLAB) / 2, start + 0.1), (2 * half, -SLAB - bottom, 0.2))
    roof = floors * storey - SLAB
    m.box("wall", (0, (roof + top) / 2, start + 0.1), (2 * half + 2 * t, top - roof, 0.2))
    m.box("ceiling", (0, top + 0.1, center), (2 * half + 2 * t, 0.2, depth + 0.4))
    _grille(m, gap, half, start)


class _Raised:
    """Passes boxes on to a model, some metres higher."""

    def __init__(self, m, y):
        self.m, self.y = m, y

    def box(self, material, center, size, bevel=0.0, rot=(0, 0, 0)):
        self.m.box(material, (center[0], center[1] + self.y, center[2]), size, bevel, rot)


def _flight(m, x, width, base, z0, z1, rise, steps, rail_x):
    """Stairs from z0 up to z1, starting at height `base`, with a railing at rail_x."""
    run, up = (z1 - z0) / steps, rise / steps
    for i in range(steps):
        z = z0 + (i + 0.5) * run
        m.box("ground", (x, base + (i + 0.5) * up, z), (width, up, abs(run)))
        m.box("rubber", (x, base + (i + 1) * up + 0.002, z0 + i * run + (0.03 if run > 0 else -0.03)), (width, 0.006, 0.05))
    length, slope = hypot(z1 - z0, rise), atan2(rise, abs(z1 - z0))
    turn = degrees(slope) * (1 if z1 < z0 else -1)
    towards = 1 if z1 > z0 else -1
    # The slab below the steps
    m.box("ground", (x, base + rise / 2 - 0.08 * cos(slope), (z0 + z1) / 2 + towards * 0.08 * sin(slope)), (width, 0.16, length), 0, (turn, 0, 0))
    for lift, thick in ((0.95, 0.05), (0.55, 0.02), (0.25, 0.02)):
        material = "darkwood" if lift > 0.9 else "steel"
        m.box(material, (rail_x, base + rise / 2 + lift, (z0 + z1) / 2), (thick, thick, length), 0, (turn, 0, 0))
    for i in range(7):
        part = (i + 0.35) / 6.7
        m.box("steel", (rail_x, base + part * rise + 0.475, z0 + part * (z1 - z0)), (0.025, 0.95, 0.025))


def _guard(m, gap, y, z):
    """The short railing across the open well."""
    for lift, thick, material in ((0.95, 0.05, "darkwood"), (0.55, 0.02, "steel"), (0.25, 0.02, "steel")):
        m.box(material, (0, y + lift, z), (2 * gap, thick, thick))


def _grille(m, gap, half, z):
    """The locked iron grille in front of the stairs to the basement."""
    z -= 0.06
    for y in (0.06, 1.1, 2.3):
        m.box("steel", ((gap + half) / 2, y, z), (half - gap, 0.05, 0.05))
    x = gap + 0.03
    while x < half:
        m.box("steel", (x, 1.18, z), (0.022, 2.26, 0.022))
        x += 0.118
    m.box("locker", (gap + 0.2, 1.1, z + 0.04), (0.16, 0.2, 0.05), 0.005)
    m.box("brass", (gap + 0.2, 0.93, z + 0.06), (0.07, 0.08, 0.03), 0.004)
