"""The monster: tall, starved, arms far too long, skin where a face should be.

Each part is modelled as a distance field on a grid, so that everything grows together into one skin.
A fine version of that skin is baked into textures for the light one the game uses. The game moves the
bones itself. Coordinates here are the game's: x right, y up, front facing +z.
"""
import bpy
import numpy as np
import openvdb
from mathutils import Vector, noise

# Bones: name, parent, start, end. L is the monster's own left, which is +x.
HIPS, SPINE, CHEST, NECK, HEAD, CROWN = (
    (0, 1.12, 0), (0, 1.30, 0), (0, 1.50, 0), (0, 1.86, -0.01), (0, 2.02, 0.02), (0, 2.30, 0.04))
SHOULDER, ELBOW, WRIST, KNUCKLES, TIPS = (
    (0.19, 1.77, -0.01), (0.28, 1.23, -0.02), (0.34, 0.68, 0.02), (0.36, 0.56, 0.03), (0.38, 0.30, 0.06))
HIP, KNEE, ANKLE, TOE = (0.09, 1.10, 0), (0.10, 0.60, 0.015), (0.10, 0.08, -0.01), (0.11, 0.025, 0.19)

CELL = 0.003  # size of a grid cell in metres
FAR = 1.0  # what a field holds where nothing is near
MARGIN = 0.09  # how far around a shape its distances are worked out; more than the softest joint
TRIANGLES = 28000
TEXTURE = 1024


def side(p, s):
    return (p[0] * s, p[1], p[2])


def skeleton():
    bones = [
        ("hips", None, HIPS, SPINE), ("spine", "hips", SPINE, CHEST), ("chest", "spine", CHEST, NECK),
        ("neck", "chest", NECK, HEAD), ("head", "neck", HEAD, CROWN),
    ]
    for tag, s in (("L", 1), ("R", -1)):
        for name, parent, a, b in (
            ("upperarm", "chest", SHOULDER, ELBOW), ("forearm", "upperarm" + tag, ELBOW, WRIST),
            ("hand", "forearm" + tag, WRIST, KNUCKLES), ("fingers", "hand" + tag, KNUCKLES, TIPS),
            ("thigh", "hips", HIP, KNEE), ("shin", "thigh" + tag, KNEE, ANKLE), ("foot", "shin" + tag, ANKLE, TOE),
        ):
            bones.append((name + tag, parent, side(a, s), side(b, s)))
    return bones


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


# Shapes


def step(low, high, v):
    """0 below low, 1 above high, smooth in between."""
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def melt(a, b, width):
    """The nearer of two distances, rounded off where they meet."""
    h = np.maximum(width - np.abs(a - b), 0) / width
    return np.minimum(a, b) - h * h * width / 4


def curve(rows, steps=5):
    """More rows, on a smooth line through the given ones."""
    p = np.array(rows, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.arange(steps)[:, None] / steps
    lines = [
        b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
        for a, b, c, d in zip(p, p[1:], p[2:], p[3:])]
    return np.vstack([*lines, p[-2]])


def ellipsoid(x, y, z, r):
    """Roughly the distance to an ellipsoid around the origin."""
    a = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2)
    b = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2)
    return a * (a - 1) / np.maximum(b, 1e-6)


def sway(x, y, z):
    """Where a point would be if the body were straight: it bends a little to one side and back."""
    return x + 0.0045 * np.sin(5.2 * y + 0.4) + 0.0015 * np.sin(23 * y), y, z + 0.0030 * np.sin(6.1 * y + 2.0)


class Clay:
    """A body part as a field of distances to its skin, negative inside."""

    def __init__(self, low, high):
        self.start = np.round(np.array(low) / CELL).astype(int)
        self.field = np.full(np.round(np.array(high) / CELL).astype(int) - self.start, FAR, np.float32)

    def near(self, low, high):
        """The part of the grid between two corners, and where its points are."""
        first = np.clip(np.floor(np.array(low) / CELL).astype(int) - self.start, 0, self.field.shape)
        last = np.clip(np.ceil(np.array(high) / CELL).astype(int) - self.start, 0, self.field.shape)
        x, y, z = ((np.arange(a, b) + s) * CELL for a, b, s in zip(first, last, self.start))
        x, y, z = x[:, None, None], y[None, :, None], z[None, None, :]
        return tuple(slice(a, b) for a, b in zip(first, last)), *sway(x, y, z)

    def heights(self):
        return ((np.arange(self.field.shape[1]) + self.start[1]) * CELL)[None, :, None]

    def ball(self, center, radii, blend, carve=False):
        c, r = np.array(center), np.array(radii)
        where, x, y, z = self.near(c - r - MARGIN, c + r + MARGIN)
        d = ellipsoid(x - c[0], y - c[1], z - c[2], r)
        old = self.field[where]
        self.field[where] = -melt(-old, d, blend) if carve else melt(old, d, blend)

    def tube(self, rows, blend):
        """A bent tube; rows hold x, y, z and radius."""
        rows = curve(rows)
        reach = rows[:, 3].max() + MARGIN
        where, x, y, z = self.near(rows[:, :3].min(0) - reach, rows[:, :3].max(0) + reach)
        d = FAR
        for p, q in zip(rows, rows[1:]):
            along = q[:3] - p[:3]
            t = (x - p[0]) * along[0] + (y - p[1]) * along[1] + (z - p[2]) * along[2]
            t = np.clip(t / (along @ along), 0, 1)
            gap = (x - p[0] - t * along[0]) ** 2 + (y - p[1] - t * along[1]) ** 2 + (z - p[2] - t * along[2]) ** 2
            d = np.minimum(d, np.sqrt(gap) - p[3] - t * (q[3] - p[3]))
        self.field[where] = melt(self.field[where], d, blend)

    def add(self, other, heights, softness):
        """Joins another part, more or less softly depending on the height."""
        where = tuple(slice(a, a + n) for a, n in zip(other.start - self.start, other.field.shape))
        self.field[where] = melt(self.field[where], other.field, np.interp(other.heights(), heights, softness))

    def at(self, points):
        """The field at the grid points nearest to the given ones."""
        i = np.round(points / CELL).astype(int) - self.start
        inside = np.all((i >= 0) & (i < self.field.shape), axis=1)
        values = np.full(len(points), FAR)
        values[inside] = self.field[tuple(i[inside].T)]
        return values

    def skin(self):
        """Points and four-sided faces of the surface."""
        grid = openvdb.FloatGrid(FAR)
        grid.copyFromArray(self.field)
        points, faces = grid.convertToQuads(0.0)
        return (points + self.start) * CELL, faces


def column(x, y, z, rows):
    """Distance to an upright body; rows hold height, half width, front and back."""
    rows = curve(rows, 8)
    width, front, back = (np.interp(y, rows[:, 0], rows[:, i]) for i in (1, 2, 3))
    deep = (front - back) / 2
    a = np.sqrt((x / width) ** 2 + ((z - (front + back) / 2) / deep) ** 2)
    b = np.sqrt((x / width ** 2) ** 2 + ((z - (front + back) / 2) / deep ** 2) ** 2)
    ends = np.maximum(rows[0, 0] - y, y - rows[-1, 0])
    return np.maximum(a * (a - 1) / np.maximum(b, 1e-6), ends)


def rib_cage(x, y, z):
    """The cage with skin drawn tight over the ribs, open below the breastbone."""
    cage = column(x, y, z, [
        (1.33, 0.060, 0.004, -0.054), (1.38, 0.096, 0.030, -0.070), (1.44, 0.120, 0.058, -0.082),
        (1.52, 0.137, 0.078, -0.093), (1.60, 0.146, 0.085, -0.100), (1.68, 0.143, 0.080, -0.100),
        (1.75, 0.128, 0.062, -0.090), (1.80, 0.092, 0.040, -0.074), (1.84, 0.050, 0.020, -0.058)])
    turned = np.degrees(np.arctan2(z + 0.008, np.abs(x)))  # -90 at the spine, 0 at the side, 90 in front
    lines = curve([(-90, 0.030), (-45, 0.022), (0, -0.018), (40, -0.046), (68, -0.034), (90, -0.010)])
    uneven = 0.004 * np.sin(31 * y + 2 * np.sign(x)) + 0.004 * np.sign(x) * np.sin(11 * y)
    line = (y - np.interp(turned, lines[:, 0], lines[:, 1]) - uneven - 1.462) / 0.0385
    ridge = (0.5 + 0.5 * np.cos(2 * np.pi * line)) ** 1.3
    shown = step(0.008, 0.045, np.abs(x)) * (1 - step(1.72, 1.79, y)) * (1 - 0.35 * step(1.64, 1.74, y))
    behind = 1 - step(-0.06, -0.03, z)
    shown = shown * (1 - behind * (1 - step(0.030, 0.080, np.abs(x)))) * (1 - 0.85 * behind * step(1.57, 1.64, y))
    cage = cage - (0.0095 + 0.0015 * np.sin(4 * line)) * (ridge - 0.45) * shown
    edges = curve([(-90, 1.33), (-60, 1.360), (-30, 1.392), (0, 1.415), (35, 1.450), (65, 1.520), (90, 1.572)])
    edge = np.interp(turned, edges[:, 0], edges[:, 1]) - y
    return -melt(-cage, -edge * 0.8, 0.020)


def trunk():
    m = Clay((-0.25, 1.0, -0.17), (0.25, 2.18, 0.15))
    where, x, y, z = m.near((-0.25, 1.0, -0.17), (0.25, 2.18, 0.15))
    inner = column(x, y, z, [
        (1.035, 0.040, 0.020, -0.036), (1.08, 0.086, 0.034, -0.056), (1.14, 0.106, 0.034, -0.064),
        (1.19, 0.103, 0.022, -0.062), (1.24, 0.082, 0.004, -0.058), (1.31, 0.066, -0.006, -0.056),
        (1.38, 0.071, 0.002, -0.060), (1.45, 0.088, 0.024, -0.068), (1.52, 0.110, 0.050, -0.080),
        (1.62, 0.110, 0.060, -0.085), (1.74, 0.090, 0.040, -0.075), (1.82, 0.054, 0.022, -0.060),
        (1.88, 0.038, 0.022, -0.050), (1.96, 0.031, 0.024, -0.042), (2.05, 0.032, 0.030, -0.044),
        (2.15, 0.030, 0.030, -0.050)])
    m.field[where] = melt(inner, rib_cage(x, y, z), 0.026)
    for s in (-1, 1):
        low = 0.008 if s > 0 else 0  # one shoulder hangs
        # From the neck down to the shoulder, and from the chest and the shoulder blade to the arm
        m.tube([(s * 0.014, 1.910, -0.034, 0.018), (s * 0.044, 1.856, -0.036, 0.019),
                (s * 0.105, 1.816 - low, -0.030, 0.018), (s * 0.178, 1.796 - low, -0.014, 0.020)], 0.050)
        m.tube([(s * 0.070, 1.720, 0.046, 0.018), (s * 0.130, 1.735, 0.032, 0.018),
                (s * 0.180, 1.752, 0.006, 0.020)], 0.040)
        m.tube([(s * 0.050, 1.762, 0.034, 0.016), (s * 0.115, 1.776, 0.014, 0.016),
                (s * 0.170, 1.782, -0.006, 0.018)], 0.030)
        m.ball((s * 0.104, 1.708, -0.078), (0.042, 0.072, 0.012), 0.036)
        m.tube([(s * 0.094, 1.622, -0.088, 0.010), (s * 0.128, 1.690, -0.066, 0.012),
                (s * 0.168, 1.756, -0.038, 0.022)], 0.034)
        m.tube([(s * 0.054, 1.752, -0.093, 0.008), (s * 0.110, 1.776, -0.082, 0.009),
                (s * 0.176, 1.796 - low, -0.034, 0.019)], 0.028)
        m.tube([(s * 0.056, 1.745, -0.093, 0.007), (s * 0.066, 1.680, -0.099, 0.008),
                (s * 0.092, 1.612, -0.096, 0.010)], 0.026)
        # Collarbone, with a hollow above and below
        m.tube([(s * 0.016, 1.770, 0.052, 0.011), (s * 0.060, 1.784, 0.056, 0.009), (s * 0.120, 1.805 - low, 0.031, 0.009),
                (s * 0.178, 1.812 - low, 0.000, 0.012)], 0.015)
        m.ball((s * 0.074, 1.832, 0.026), (0.034, 0.016, 0.022), 0.026, carve=True)
        m.ball((s * 0.085, 1.735, 0.092), (0.050, 0.022, 0.022), 0.030, carve=True)
        m.tube([(s * 0.033, 2.050, -0.006, 0.008), (s * 0.028, 1.940, 0.010, 0.0075),
                (s * 0.014, 1.785, 0.048, 0.007)], 0.014)
        m.ball((s * 0.028, 1.600, -0.112), (0.014, 0.150, 0.014), 0.024, carve=True)  # beside the spine
        m.ball((s * 0.026, 1.330, -0.070), (0.013, 0.120, 0.012), 0.022, carve=True)
        # Edge of the hip bone, the hollow inside it, and what is left of the seat
        m.tube([(s * 0.084, 1.152, 0.018, 0.010), (s * 0.099, 1.184, 0.004, 0.011), (s * 0.098, 1.208, -0.024, 0.010),
                (s * 0.054, 1.200, -0.054, 0.010)], 0.034)
        m.ball((s * 0.050, 1.168, 0.046), (0.024, 0.046, 0.020), 0.034, carve=True)
        m.ball((s * 0.048, 1.085, -0.046), (0.042, 0.050, 0.026), 0.045)
    for i in range(18):  # spine
        height = 1.135 + i * 0.0475
        behind = np.interp(height, [1.12, 1.30, 1.45, 1.60, 1.72, 1.86, 1.95],
                           [-0.062, -0.058, -0.070, -0.098, -0.100, -0.064, -0.044])
        m.ball((0, height, behind), (0.0095, 0.018, 0.011), 0.022)
    m.ball((0, 1.915, 0.022), (0.009, 0.020, 0.010), 0.024)  # throat
    m.ball((0, 1.806, 0.048), (0.012, 0.014, 0.014), 0.016, carve=True)
    return m


def head():
    m = Clay((-0.12, 1.92, -0.13), (0.12, 2.34, 0.17))
    m.ball((0, 2.198, 0.006), (0.069, 0.104, 0.092), 0.01)
    m.ball((0.002, 2.090, 0.038), (0.053, 0.122, 0.064), 0.070)
    m.ball((0.005, 1.984, 0.054), (0.020, 0.016, 0.026), 0.050)  # chin
    m.tube([(-0.046, 2.176, 0.070, 0.008), (0, 2.186, 0.090, 0.007), (0.046, 2.166, 0.068, 0.008)], 0.045)  # brow
    m.tube([(0.001, 2.160, 0.094, 0.005), (0.004, 2.116, 0.096, 0.004)], 0.034)  # where a nose should be
    for s in (-1, 1):
        low = 0.007 if s > 0 else 0
        m.tube([(s * 0.036, 2.104 - low, 0.074, 0.007), (s * 0.050, 2.116 - low, 0.044, 0.007),
                (s * 0.056, 2.132, 0.005, 0.006)], 0.040)
        m.ball((s * 0.080, 2.180, 0.046), (0.010, 0.042, 0.032), 0.040, carve=True)  # temple
        m.ball((s * 0.066, 2.054, 0.046), (0.013, 0.038, 0.030), 0.040, carve=True)  # cheek
    for center, radii, soft in HOLLOWS:
        m.ball(center, radii, soft, carve=True)
    return m


# Where the face is pressed in: two shallow sockets, one lower, and a long mouth.
HOLLOWS = (
    ((-0.031, 2.147, 0.102), (0.019, 0.022, 0.026), 0.030),
    ((0.035, 2.128, 0.098), (0.022, 0.038, 0.028), 0.030),
    ((0.004, 2.042, 0.110), (0.020, 0.057, 0.034), 0.018),
)


def along(p, q, s, *places):
    """Rows for a tube between two joints. Places hold how far along, radius, and how far outwards and forwards."""
    return [(*(p + (q - p) * t + (s * dx, 0, dz)), r) for t, r, dx, dz in places]


def arm(s):
    a, b, c, d = (np.array(side(p, s)) for p in (SHOULDER, ELBOW, WRIST, KNUCKLES))
    low, high = ((0.10, 0.26, -0.10), (0.43, 1.87, 0.17))
    m = Clay((min(low[0] * s, high[0] * s), *low[1:]), (max(low[0] * s, high[0] * s), *high[1:]))

    m.tube(along(a, b, s, (0, 0.035, 0.002, 0), (0.12, 0.034, 0.004, 0), (0.35, 0.028, 0, 0), (0.62, 0.022, 0, 0),
                          (0.86, 0.020, 0, 0), (1, 0.022, 0, 0)), 0.02)
    m.tube(along(a, b, s, (0.10, 0.013, 0, 0.022), (0.42, 0.014, 0, 0.016), (0.80, 0.007, 0, 0.014),
                          (0.98, 0.005, 0, 0.016)), 0.018)
    m.tube(along(a, b, s, (0.12, 0.014, 0.004, -0.020), (0.45, 0.013, 0.003, -0.015), (0.92, 0.007, 0, -0.018)), 0.018)
    m.ball(a + (s * 0.006, 0.030, 0.004), (0.018, 0.012, 0.018), 0.022)
    m.ball(b + (0, 0.008, -0.013), (0.009, 0.026, 0.012), 0.026)  # elbow
    m.tube(along(b, c, s, (0, 0.016, 0.006, 0.004), (0.22, 0.019, 0.005, 0.006), (0.55, 0.013, 0.004, 0.008),
                          (0.9, 0.011, 0, 0.011), (1, 0.013, 0, 0.012)), 0.016)
    m.tube(along(b, c, s, (0, 0.015, -0.004, -0.010), (0.22, 0.016, -0.004, -0.012), (0.55, 0.011, 0, -0.010),
                          (0.9, 0.010, 0.002, -0.011), (1, 0.012, 0.004, -0.013)), 0.012)
    m.ball(c + (s * 0.009, 0.012, -0.013), (0.008, 0.013, 0.009), 0.018)

    # Hand: the palm faces the body, the thumb points forward
    m.ball(c + (d - c) * 0.55, (0.013, 0.058, 0.034), 0.016)
    for dz, length, crook in (
            (0.036, 0.215, 0.004), (0.013, 0.262, -0.003), (-0.011, 0.250, 0.003), (-0.034, 0.200, -0.005)):
        base = d + (0, 0.012 - abs(dz) * 0.25, dz)
        m.tube([(*(c + (0, -0.004, dz * 0.45)), 0.009), (*(c + (base - c) * 0.6 + (s * 0.004, 0, 0)), 0.0075),
                (*base, 0.0105)], 0.010)
        joints = [base + (s * x, -length * t, dz * 1.15 * t + 0.020 * t * t + crook * w) for t, x, w in (
            (0, 0.003, 0), (0.22, 0.012, 0.4), (0.42, 0.021, 1), (0.58, 0.021, 0.6), (0.72, 0.017, 0),
            (0.88, 0.006, -0.4), (1, -0.008, -0.6))]
        m.tube([(*p, r) for p, r in zip(joints, (0.0112, 0.0068, 0.0097, 0.0062, 0.0080, 0.0050, 0.0024))], 0.006)
    m.tube([(*(d + (s * out, up, ahead)), r) for out, up, ahead, r in (
        (-0.004, 0.100, -0.010, 0.0120), (-0.008, 0.030, 0.052, 0.0100), (-0.006, 0.004, 0.068, 0.0104),
        (-0.010, -0.034, 0.078, 0.0066), (-0.012, -0.052, 0.081, 0.0084), (-0.020, -0.082, 0.081, 0.0054),
        (-0.032, -0.112, 0.076, 0.0024))], 0.014)
    return m


def leg(s):
    a, b, c, d = (np.array(side(p, s)) for p in (HIP, KNEE, ANKLE, TOE))
    m = Clay((min(0.0, 0.19 * s), -0.03, -0.12), (max(0.0, 0.19 * s), 1.22, 0.24))

    m.tube(along(a, b, s, (0, 0.046, 0, -0.004), (0.25, 0.041, 0, 0), (0.55, 0.032, 0, 0), (0.85, 0.027, 0, 0),
                          (1, 0.030, 0, 0)), 0.02)
    m.tube(along(a, b, s, (0.02, 0.018, 0.006, 0.032), (0.35, 0.019, 0.004, 0.026), (0.70, 0.013, 0, 0.022),
                          (0.93, 0.009, 0, 0.026)), 0.022)
    m.tube(along(a, b, s, (0.05, 0.020, -0.004, -0.030), (0.40, 0.016, -0.010, -0.022), (0.75, 0.009, -0.016, -0.022),
                          (1.04, 0.007, -0.016, -0.018)), 0.020)
    m.tube([(s * 0.024, 1.075, -0.004, 0.022), (s * 0.052, 1.000, -0.002, 0.024), (s * 0.074, 0.860, 0, 0.018),
            (s * 0.086, 0.700, -0.004, 0.011)], 0.034)  # inner thigh
    m.tube(along(a, b, s, (0.05, 0.016, 0.030, -0.012), (0.40, 0.013, 0.022, -0.012), (0.75, 0.009, 0.018, -0.018),
                          (1.04, 0.007, 0.018, -0.018)), 0.020)
    m.ball(a + (s * 0.030, -0.018, -0.006), (0.014, 0.036, 0.020), 0.040)
    m.ball(b + (0, 0.008, 0.027), (0.016, 0.021, 0.011), 0.018)  # kneecap
    for dx in (-0.020, 0.020):
        m.ball(b + (dx * 0.85, 0.014, 0.003), (0.014, 0.026, 0.020), 0.026)
        m.ball(b + (dx * 0.75, -0.026, 0.002), (0.013, 0.020, 0.018), 0.026)
    m.tube(along(b, c, s, (0, 0.024, 0, 0), (0.12, 0.019, 0, 0.006), (0.45, 0.0145, 0, 0.006), (0.85, 0.013, 0, 0.002),
                          (1, 0.017, 0, 0)), 0.018)
    m.ball(b + (0, -0.052, 0.022), (0.010, 0.016, 0.008), 0.016)
    m.tube(along(b, c, s, (0.02, 0.012, 0, -0.012), (0.22, 0.021, 0.002, -0.022), (0.42, 0.016, 0, -0.019),
                          (0.70, 0.010, 0, -0.016), (0.92, 0.009, 0, -0.022), (1.08, 0.013, 0, -0.027)), 0.022)
    for dx, up in ((-0.016, 0.008), (0.017, 0)):
        m.ball(c + (dx * 0.9, up, -0.002), (0.008, 0.015, 0.011), 0.020)
    m.tube([(c[0], 0.024, c[2] - 0.026, 0.021), (c[0], 0.024, 0.035, 0.013),
            (c[0] + s * 0.004, 0.022, 0.100, 0.014)], 0.040)  # heel and sole
    m.tube([(c[0], 0.062, -0.006, 0.020), (c[0] + s * 0.002, 0.050, 0.045, 0.016),
            (c[0] + s * 0.004, 0.026, 0.105, 0.016)], 0.024)
    for i in range(4):
        out = (i - 1.5) * s
        long = (0.012, 0.016, 0.004, -0.012)[i]
        m.tube([(c[0] + out * 0.007, 0.060, 0.030, 0.007), (c[0] + s * 0.003 + out * 0.012, 0.036, 0.085, 0.0075),
                (d[0] + out * 0.017, 0.016, 0.130, 0.0105),
                (d[0] + out * 0.019, 0.017, 0.155 + long * 0.5, 0.0085),
                (d[0] + out * 0.020, 0.012, 0.176 + long, 0.0085),
                (d[0] + out * 0.020, 0.005, 0.192 + long, 0.0045)], 0.009)
    m.field = -melt(-m.field, m.heights(), 0.008)  # flat soles
    return m


# Skin


def rough(p, *scale):
    """Smooth noise from about -1 to 1; scale is how many waves per metre in x, y and z."""
    return np.array([noise.noise(q) for q in (p * scale).tolist()])


def relax(values, edges, times):
    """Averages values with those of the neighbouring points."""
    a, b, n = edges[:, 0], edges[:, 1], len(values)
    count = np.bincount(edges.ravel(), minlength=n)
    for _ in range(times):
        around = [np.bincount(a, v[b], n) + np.bincount(b, v[a], n) for v in values.T]
        values = 0.5 * values + 0.5 * np.column_stack(around) / count[:, None]
    return values


def read(items, name, size, kind=float):
    values = np.empty(len(items) * size, np.float32 if kind is float else np.int32)
    items.foreach_get(name, values)
    return values.reshape(-1, size).astype(kind)


def game_axes(v):
    return np.column_stack([v[:, 0], v[:, 2], -v[:, 1]])


def blender_axes(v):
    return np.column_stack([v[:, 0], -v[:, 2], v[:, 1]])


def veins(p):
    """1 on thin branching lines that mostly run along the limbs, 0 elsewhere."""
    bent = p + 0.012 * np.column_stack([rough(p + k, 17, 17, 17) for k in (0, 5, 9)])
    big = np.abs(rough(bent, 19, 5, 19)) / 0.045
    small = np.abs(rough(bent + 3, 34, 11, 34)) / 0.07
    return np.maximum(np.clip(1 - big, 0, 1), 0.6 * np.clip(1 - small, 0, 1))


def hollow_gaps(p):
    """Distance to each of the hollows in the face."""
    x, y, z = sway(*p.T)
    return [ellipsoid(x - c[0], y - c[1], z - c[2], radii) for c, radii, _ in HOLLOWS]


def wrinkle(p):
    """How far the skin is raised, in metres."""
    x, y, z = sway(*p.T)
    raised = 0.0012 * rough(p, 38, 38, 38) + 0.0016 * rough(p, 70, 7, 70) + 0.0008 * veins(p)
    folds = 1 - 2 * np.abs(rough(p, 22, 90, 22))
    near_joint = np.min([np.abs(y - height) for height in (1.23, 0.60, 1.94, 0.56, 0.46)], axis=0)
    raised += 0.0007 * folds * (1 - step(0.01, 0.07, near_joint))
    for (center, _, _), gap in zip(HOLLOWS, hollow_gaps(p)):  # skin puckers around the hollows
        around = np.arctan2(y - center[1], x - center[0]) * 13 + 3 * rough(p, 30, 30, 30)
        raised += 0.0007 * np.cos(around) * step(0.000, 0.006, gap) * (1 - step(0.008, 0.026, gap)) * step(0.03, 0.06, z)
    mouth = 1 - step(0.002, 0.012, gap)
    seam = np.exp(-((x - 0.004 - 0.0035 * np.sin(70 * y)) / 0.0022) ** 2)
    strands = np.cos(2 * np.pi * (x + 0.003 * rough(p, 30, 30, 30)) / 0.0090)
    return raised + mouth * (0.0020 * strands - 0.0030 * seam)


PALE, WAXY, LIVID = np.array((0.078, 0.086, 0.073)), np.array((0.088, 0.081, 0.050)), np.array((0.040, 0.030, 0.040))
GRIME, SOOT, WORN = np.array((0.017, 0.015, 0.012)), np.array((0.0055, 0.0055, 0.0060)), np.array((0.016, 0.016, 0.015))


def soot_line(p):
    """Height above which the skin is no longer black."""
    return np.where(np.abs(p[:, 0]) > 0.17, 0.90, 0.46)


def tone(p):
    """The broad colour, kept in the points of the mesh: pale above, black towards hands and feet."""
    clean = step(-0.25, 0.42, p[:, 1] - soot_line(p))[:, None]
    return 0.020 + (np.array((0.115, 0.120, 0.100)) - 0.020) * clean


def skin_colour(p, hollow, crease, edge):
    """The colour seen in the end. hollow, crease and edge are 1 in wide dents, narrow dents and on ridges."""
    def mix(colour, other, amount):
        return colour + (other - colour) * np.clip(amount, 0, 1)[:, None]

    x, y, z = sway(*p.T)
    vein = veins(p)
    cloud = np.array([noise.fractal(q, 0.7, 2.0, 5) for q in (p * 7).tolist()])
    net = 1 - np.abs(rough(p + 0.01 * rough(p + 2, 25, 25, 25)[:, None], 42, 30, 42)) / 0.22
    streak = rough(p + 4, 55, 9, 55)
    colour = np.broadcast_to(PALE, p.shape)
    colour = mix(colour, WAXY, step(0.0, 0.7, rough(p + 7, 8, 5, 8)))
    colour = mix(colour, LIVID, 0.65 * step(-0.05, 0.7, cloud))
    colour = mix(colour, LIVID, 0.55 * np.clip(net, 0, 1) * step(-0.25, 0.35, cloud + 0.3 * streak))
    colour = mix(colour, LIVID * 0.6, 0.6 * vein)
    colour = mix(colour, GRIME, 0.65 * step(0.0, 0.9, streak + 0.6 * cloud))
    colour = mix(colour, GRIME * 0.7, 0.9 * hollow)
    colour = mix(colour, GRIME * 0.6, 0.75 * crease)
    height = y - soot_line(p) + 0.20 * rough(p, 13, 3, 13) + 0.10 * rough(p, 48, 8, 48)
    colour = mix(colour, GRIME, 0.8 * (1 - step(0.0, 0.32, height)))
    colour = mix(colour, mix(np.broadcast_to(SOOT, p.shape), WORN, edge), 1 - step(-0.02, 0.05, height - 0.22 * vein))
    for center, radii, _ in HOLLOWS:  # black in the hollows, and run down from them
        across, below, ahead = (x - center[0]) / radii[0], center[1] - y, step(0.015, 0.045, z)
        run = np.exp(-(across / 0.9) ** 2) * step(0, 0.03, below) * (1 - step(0.04, 0.17, below)) * ahead
        colour = mix(colour, GRIME * 0.5, run * (0.35 + 1.5 * streak))
        spot = np.hypot(across, below / radii[1]) + 0.3 * streak + 0.35 * rough(p, 35, 35, 35)
        inside = mix(np.broadcast_to(SOOT * 0.8, p.shape), GRIME * 2, edge)
        colour = mix(colour, inside, 0.98 * ahead * (1 - step(0.25, 1.65, spot)))
    return colour


def surface(p, colours):
    """What the third texture holds: nothing in red, how rough it is in green, how metallic in blue.

    Anything that is not metal mirrors a few percent of the light, enough to turn black skin grey in a
    flashlight beam. Black "metal" mirrors nothing.
    """
    black = 1 - step(0.006, 0.026, colours[:, 1])
    damp = step(-0.1, 0.5, rough(p + 11, 16, 10, 16) + 0.5 * rough(p, 60, 25, 60))
    dull = 0.78 - 0.20 * damp
    return np.column_stack([np.zeros(len(p)), dull + (0.70 - dull) * black, black])


def bind(obj, rig, bones, parts):
    """Lets every point follow the bones of the body part it lies on."""
    ends = {name: (np.array(a), np.array(b)) for name, _, a, b in bones}
    p = game_axes(read(obj.data.vertices, "co", 3))
    gaps = np.column_stack([part.at(p) for part, *_ in parts])
    nearness = np.exp(-(gaps - gaps.min(1, keepdims=True)) / 0.010)
    nearness /= nearness.sum(1, keepdims=True)
    weights = dict.fromkeys(ends, 0)
    for (_, chain, *_), left in zip(parts, nearness.T):
        for name, following in zip(chain, (*chain[1:], None)):
            passed = 0
            if following:
                a, joint, b = ends[name][0], ends[following][0], ends[following][1]
                across = (joint - a) / np.linalg.norm(joint - a) + (b - joint) / np.linalg.norm(b - joint)
                reach = BEND[following.rstrip("LR")]
                passed = step(-reach, reach, (p - joint) @ (across / np.linalg.norm(across)))
            weights[name] = left * (1 - passed)
            left = left * passed
    weights = relax(np.column_stack(list(weights.values())), read(obj.data.edges, "vertices", 2, int), 22)
    fourth = np.sort(weights, axis=1)[:, -4:-3]
    weights[(weights < fourth) | (weights < 0.01)] = 0
    weights /= weights.sum(1, keepdims=True)
    for name, share in zip(ends, weights.T):
        group = obj.vertex_groups.new(name=name)
        for i in np.flatnonzero(share).tolist():
            group.add([i], float(share[i]), "REPLACE")
    obj.parent = rig
    obj.modifiers.new("Skeleton", "ARMATURE").object = rig


# How far from a joint the skin starts to bend, in metres.
BEND = {
    "spine": 0.080, "chest": 0.090, "neck": 0.060, "forearm": 0.045, "hand": 0.030, "fingers": 0.022,
    "shin": 0.050, "foot": 0.035,
}


# Blender objects


def make_object(name, points, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(blender_axes(points), [], faces)
    mesh.validate()
    mesh.shade_smooth()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def put_colour(mesh, name, colours):
    layer = mesh.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", np.column_stack([colours, np.ones(len(colours))]).astype(np.float32).ravel())


def thinned(obj, ratio):
    """A copy with fewer triangles."""
    modifier = obj.modifiers.new("Fewer", "DECIMATE")
    modifier.ratio = ratio
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    obj.modifiers.remove(modifier)
    copy = bpy.data.objects.new("monster", mesh)
    mesh.name = "monster"
    bpy.context.scene.collection.objects.link(copy)
    return copy


def new_material(name):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    colour = nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "Color"
    return mat, nodes, links, colour.outputs["Color"], next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs


def unfold(obj, parts):
    """Cuts every part into a front and a back and lays them out flat for the textures."""
    mesh = obj.data
    edges = read(mesh.edges, "vertices", 2, int)
    p = game_axes(read(mesh.vertices, "co", 3))
    facing = relax(game_axes(read(mesh.vertices, "normal", 3)), edges, 15)
    part = np.argmin([clay.at(p) for clay, *_ in parts], axis=0)
    part[(part == 0) & (p[:, 1] > 1.79)] = len(parts)  # the neck apart from the rest of the trunk
    ahead = np.where(np.abs(p[:, 0]) > 0.17, facing[:, 0], facing[:, 2] + 0.5 * facing[:, 1] * (p[:, 1] < 0.1))
    label = 2 * part + (ahead > 0)
    of_face = [int(np.bincount(label[list(face.vertices)]).argmax()) for face in mesh.polygons]
    used = {}
    for face in mesh.polygons:
        for key in face.edge_keys:
            used.setdefault(key, set()).add(of_face[face.index])
    for edge in mesh.edges:
        edge.use_seam = len(used[edge.key]) > 1
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED")
    bpy.ops.object.mode_set(mode="OBJECT")
    # The face is what the player sees up close, so the head gets more of the texture
    places = read(mesh.uv_layers.active.uv, "vector", 2)
    of_corner = np.repeat(of_face, [face.loop_total for face in mesh.polygons])
    places[of_corner // 2 == 1] *= 1.7
    mesh.uv_layers.active.uv.foreach_set("vector", places.astype(np.float32).ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")


def pores():
    """Material of the fine skin, speckled and pitted finer than its points can show.

    Also returns a function that chooses what it glows with, for baking.
    """
    mat, nodes, links, colour, inputs = new_material("fine")
    speck, place = nodes.new("ShaderNodeTexNoise"), nodes.new("ShaderNodeNewGeometry")
    links.new(place.outputs["Position"], speck.inputs["Vector"])
    speck.inputs["Scale"].default_value = 240
    speck.inputs["Detail"].default_value = 4
    speck.inputs["Roughness"].default_value = 0.7
    grey = nodes.new("ShaderNodeMapRange")
    grey.inputs["From Min"].default_value, grey.inputs["From Max"].default_value = 0.36, 0.60
    grey.inputs["To Min"].default_value = 0.70
    links.new(speck.outputs[0], grey.inputs["Value"])
    inputs["Emission Strength"].default_value = 1
    pits = nodes.new("ShaderNodeBump")
    pits.inputs["Distance"].default_value = 0.0007
    links.new(speck.outputs[0], pits.inputs["Height"])
    links.new(pits.outputs["Normal"], inputs["Normal"])
    surface_colour = nodes.new("ShaderNodeVertexColor")
    surface_colour.layer_name = "Surface"

    def show(what):
        source = times(nodes, links, colour, grey.outputs["Result"]) if what == "skin" else surface_colour.outputs["Color"]
        links.new(source, inputs["Emission Color"])
    return mat, show


def times(nodes, links, a, b):
    """Two colours multiplied."""
    mix = nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    first, second = (socket for socket in mix.inputs if socket.type == "RGBA")
    links.new(a, first)
    links.new(b, second)
    return next(socket for socket in mix.outputs if socket.type == "RGBA")


def bake(obj, fine):
    """Gives obj its material, with the colour, surface and bumps of the fine skin as textures."""
    mat, nodes, links, colour, inputs = new_material("skin")
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    fine_mat, show = pores()
    fine.data.materials.append(fine_mat)

    scene = bpy.context.scene
    engine, scene.render.engine = scene.render.engine, "CYCLES"
    scene.cycles.samples = 4
    fine.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    pictures = {}
    for name, kind in (("skin", "EMIT"), ("surface", "EMIT"), ("bumps", "NORMAL")):
        show(name)
        picture = nodes.new("ShaderNodeTexImage")
        picture.image = bpy.data.images.new(name, TEXTURE, TEXTURE)
        if name != "skin":
            picture.image.colorspace_settings.name = "Non-Color"
        nodes.active = picture
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.006, max_ray_distance=0.02, margin=32)
        picture.image.pack()
        pictures[name] = picture
    scene.render.engine = engine
    bpy.data.materials.remove(fine_mat)

    links.new(times(nodes, links, pictures["skin"].outputs["Color"], colour), inputs["Base Color"])
    bumps = nodes.new("ShaderNodeNormalMap")
    links.new(pictures["bumps"].outputs["Color"], bumps.inputs["Color"])
    links.new(bumps.outputs["Normal"], inputs["Normal"])
    channels = nodes.new("ShaderNodeSeparateColor")
    links.new(pictures["surface"].outputs["Color"], channels.inputs["Color"])
    links.new(channels.outputs["Green"], inputs["Roughness"])
    links.new(channels.outputs["Blue"], inputs["Metallic"])


def build_rig(bones):
    rig = bpy.data.objects.new("rig", bpy.data.armatures.new("rig"))
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, a, b in bones:
        bone = rig.data.edit_bones.new(name)
        bone.head, bone.tail = to_blender(a), to_blender(b)
        if parent:
            bone.parent = rig.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def build():
    # Every part with its bones, and how softly it joins the others at which heights
    parts = [
        (trunk(), ("hips", "spine", "chest", "neck"), (0, 1), (0.001, 0.001)),
        (head(), ("head",), (0, 1), (0.030, 0.030)),
    ]
    for tag, s in (("L", 1), ("R", -1)):
        arm_bones = [name + tag for name in ("upperarm", "forearm", "hand", "fingers")]
        leg_bones = [name + tag for name in ("thigh", "shin", "foot")]
        parts.append((arm(s), arm_bones, (1.62, 1.75), (0.006, 0.040)))
        parts.append((leg(s), leg_bones, (1.00, 1.08), (0.006, 0.040)))
    whole = Clay((-0.45, -0.04, -0.18), (0.45, 2.36, 0.25))
    for part, _, heights, softness in parts:
        whole.add(part, heights, softness)

    points, faces = whole.skin()
    fine = make_object("fine", points, faces)
    edges = read(fine.data.edges, "vertices", 2, int)
    points = relax(points, edges, 2)
    fine.data.vertices.foreach_set("co", blender_axes(points).astype(np.float32).ravel())
    fine.data.update()
    body = thinned(fine, TRIANGLES / 2 / len(faces))
    put_colour(body.data, "Color", tone(game_axes(read(body.data.vertices, "co", 3))))
    unfold(body, parts)

    normals = game_axes(read(fine.data.vertices, "normal", 3))
    raised = points + normals * wrinkle(points)[:, None]
    fine.data.vertices.foreach_set("co", blender_axes(raised).astype(np.float32).ravel())
    fine.data.update()
    narrow = relax(raised, edges, 6)
    dent = ((narrow - raised) * normals).sum(1)
    hollow = ((relax(narrow, edges, 60) - raised) * normals).sum(1)
    colours = skin_colour(points, step(0, 0.0034, hollow), step(0.0001, 0.0009, dent), step(0.0002, 0.0012, -dent))
    put_colour(fine.data, "Color", np.clip(colours / tone(points), 0, 1))
    put_colour(fine.data, "Surface", surface(points, colours))
    bake(body, fine)
    bpy.data.objects.remove(fine)

    bones = skeleton()
    bind(body, build_rig(bones), bones, parts)
    return body
