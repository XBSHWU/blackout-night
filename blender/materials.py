"""Procedural materials. Every texture is computed here, nothing is downloaded.

Arrays are indexed [row, column] with row 0 at the bottom, like Blender images.
"""
from functools import lru_cache

import bpy
import numpy as np


def _noise(n, fx, fy, rng):
    grid = rng.random((fy, fx))

    def axis(freq):
        p = np.arange(n) / n * freq
        i = np.floor(p).astype(int)
        t = p - i
        return i % freq, (i + 1) % freq, t * t * (3 - 2 * t)

    x0, x1, tx = axis(fx)
    y0, y1, ty = axis(fy)
    ty = ty[:, None]
    low = grid[y0][:, x0] * (1 - tx) + grid[y0][:, x1] * tx
    high = grid[y1][:, x0] * (1 - tx) + grid[y1][:, x1] * tx
    return low * (1 - ty) + high * ty


def fbm(n, fx, octaves=5, seed=0, fy=None):
    """Tileable fractal noise, 0..1."""
    rng = np.random.default_rng(seed)
    fy = fy or fx
    total, amp, weight = np.zeros((n, n)), 1.0, 0.0
    for _ in range(octaves):
        total += amp * _noise(n, fx, fy, rng)
        weight += amp
        amp *= 0.5
        fx, fy = min(fx * 2, n), min(fy * 2, n)
    return total / weight


def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def blend(rgb, other, mask):
    return rgb * (1 - mask[..., None]) + np.array(other) * mask[..., None]


def solid(n, rgb):
    return np.ones((n, n, 3)) * np.array(rgb)


def shade(rgb, factor):
    return rgb * factor[..., None]


def wall():
    # Covers 6 x 3 metres, so horizontal noise frequencies are doubled.
    n = 2048
    y = (np.arange(n) / n * 3.0)[:, None] * np.ones((1, n))
    large, fine = fbm(n, 6, 6, 1, fy=3), fbm(n, 96, 3, 2, fy=48)
    drips = fbm(n, 96, 3, 3, fy=2)
    peel = step(fbm(n, 9, 7, 4, fy=5), 0.60, 0.625)
    rgb = blend(solid(n, (0.60, 0.58, 0.50)), (0.24, 0.33, 0.28), (y < 1.15).astype(float))
    rgb = shade(rgb, (0.55 + 0.8 * large) * (0.9 + 0.2 * fine))
    rgb = blend(rgb, (0.20, 0.15, 0.09), 0.55 * step(drips, 0.52, 0.72) * step(large, 0.35, 0.65))
    rgb = blend(rgb, (0.38, 0.36, 0.33), 0.9 * peel)
    rgb = blend(rgb, (0.12, 0.08, 0.06), ((y > 1.12) & (y < 1.17)).astype(float) * 0.8 * (1 - peel))
    rgb = shade(rgb, 1 - 0.65 * np.exp(-y / 0.16) - 0.3 * np.exp(-(3 - y) / 0.2))
    return rgb, 0.6 * (1 - peel) + 0.25 * fine


def tiles(n, count, seed, base, spread):
    """Square tiles with grout. Returns colour, height and the grout mask."""
    rng = np.random.default_rng(seed)
    idx = np.arange(n) * count // n
    tone = 1 + (rng.random((count, count)) - 0.5) * spread
    p = (np.arange(n) / n * count) % 1
    edge = np.minimum(p, 1 - p)
    grout = (np.minimum(edge[None, :], edge[:, None]) < 0.012).astype(float)
    return shade(solid(n, base), tone[idx][:, idx]), 1 - grout, grout


def floor():
    n = 1024
    rgb, height, grout = tiles(n, 4, 5, (0.40, 0.38, 0.34), 0.25)
    large, speck = fbm(n, 4, 6, 6), fbm(n, 160, 2, 7)
    rgb = shade(rgb, (0.5 + 0.85 * large) * (0.8 + 0.4 * speck))
    rgb = blend(rgb, (0.10, 0.08, 0.06), 0.65 * step(fbm(n, 6, 6, 8), 0.56, 0.72))
    rgb = blend(rgb, (0.07, 0.06, 0.05), grout * 0.85)
    return rgb, height * 0.7 + 0.1 * speck


def ceiling():
    n = 1024
    rgb, height, grout = tiles(n, 4, 9, (0.50, 0.49, 0.44), 0.12)
    rgb = shade(rgb, 0.6 + 0.6 * fbm(n, 5, 5, 10))
    rgb = blend(rgb, (0.24, 0.17, 0.09), 0.7 * step(fbm(n, 3, 6, 11), 0.55, 0.68))
    rgb = blend(rgb, (0.12, 0.11, 0.10), grout * 0.8)
    return rgb, height * 0.6


def wood(base):
    n = 512
    grain = fbm(n, 2, 5, 12, fy=40)
    rgb = shade(solid(n, base), 0.5 + 0.95 * grain)
    rgb = blend(rgb, (0.06, 0.04, 0.03), 0.6 * step(fbm(n, 5, 6, 13), 0.58, 0.75))
    scratches = step(fbm(n, 3, 3, 14, fy=120), 0.70, 0.76)
    return blend(rgb, (0.55, 0.45, 0.32), 0.3 * scratches), grain * 0.5 - 0.3 * scratches


def paint(base, rust):
    n = 512
    rgb = shade(solid(n, base), 0.7 + 0.55 * fbm(n, 4, 6, 15))
    spots = step(fbm(n, 7, 6, 16), 0.66 - rust, 0.70 - rust)
    rgb = blend(rgb, (0.23, 0.11, 0.05), 0.85 * spots)
    return rgb, 0.4 * (1 - spots) + 0.2 * fbm(n, 60, 2, 17) * spots


def ground():
    n = 1024
    rgb = shade(solid(n, (0.30, 0.30, 0.30)), (0.5 + 0.8 * fbm(n, 4, 7, 22)) * (0.75 + 0.5 * fbm(n, 200, 2, 23)))
    cracks = 1 - step(np.abs(fbm(n, 4, 6, 24) - 0.5), 0.0, 0.012)
    return blend(rgb, (0.05, 0.05, 0.05), 0.8 * cracks), 0.4 * (1 - cracks) + 0.2 * fbm(n, 200, 2, 23)


def board():
    n = 512
    rgb = shade(solid(n, (0.09, 0.17, 0.13)), 0.7 + 0.6 * fbm(n, 4, 5, 18))
    return blend(rgb, (0.45, 0.48, 0.45), 0.25 * step(fbm(n, 2, 6, 19, fy=5), 0.5, 0.8)), None


def cardboard():
    n = 512
    rgb = shade(solid(n, (0.40, 0.29, 0.18)), 0.7 + 0.5 * fbm(n, 4, 5, 20))
    return rgb, 0.3 * fbm(n, 3, 4, 21, fy=90)


def cloth():
    n = 512
    folds = fbm(n, 3, 5, 25, fy=7)
    rgb = shade(solid(n, (0.52, 0.51, 0.47)), 0.65 + 0.55 * folds)
    return blend(rgb, (0.27, 0.20, 0.12), 0.6 * step(fbm(n, 4, 5, 26), 0.58, 0.72)), folds


# name: (texture function or flat colour, metres per repeat, roughness, metallic, bump strength)
SPECS = {
    "wall": (wall, (6.0, 3.0), 0.85, 0.0, 5.0),
    "floor": (floor, 2.4, 0.5, 0.0, 3.0),
    "ceiling": (ceiling, 2.4, 0.95, 0.0, 3.0),
    "wood": (lambda: wood((0.46, 0.31, 0.18)), 1.0, 0.65, 0.0, 2.0),
    "darkwood": (lambda: wood((0.25, 0.16, 0.10)), 1.0, 0.7, 0.0, 2.0),
    "locker": (lambda: paint((0.30, 0.37, 0.36), 0.05), 1.0, 0.55, 0.2, 3.0),
    "gate": (lambda: paint((0.34, 0.20, 0.17), 0.08), 1.0, 0.6, 0.3, 3.0),
    "steel": (lambda: paint((0.30, 0.31, 0.32), 0.06), 0.5, 0.45, 0.6, 2.0),
    "ground": (ground, 4.0, 0.95, 0.0, 3.0),
    "board": (board, 2.0, 0.8, 0.0, 0.0),
    "cardboard": (cardboard, 0.6, 0.95, 0.0, 1.0),
    "cloth": (cloth, 1.2, 0.95, 0.0, 5.0),
    "black": ((0.02, 0.02, 0.02), 1.0, 0.6, 0.0, 0.0),
    "rubber": ((0.06, 0.06, 0.065), 1.0, 0.5, 0.1, 0.0),
    "tube": ((0.55, 0.57, 0.55), 1.0, 0.35, 0.0, 0.0),
    "warning": ((0.55, 0.38, 0.05), 1.0, 0.6, 0.0, 0.0),
    "brass": ((0.62, 0.45, 0.20), 1.0, 0.35, 0.7, 0.0),
    "ceramic": ((0.72, 0.70, 0.64), 1.0, 0.3, 0.0, 0.0),
    "frosted": ((0.045, 0.06, 0.065), 1.0, 0.6, 0.0, 0.0),
    "red": ((0.45, 0.04, 0.03), 1.0, 0.5, 0.0, 0.0),
    "glass": ((0.05, 0.07, 0.10), 1.0, 0.25, 0.0, 0.0),
}
GLOW = {"glass": ((0.16, 0.24, 0.38), 0.22)}


@lru_cache(maxsize=None)
def _pixels(name):
    rgb, height = SPECS[name][0]()
    normal = None
    if height is not None and SPECS[name][4] > 0:
        k = SPECS[name][4]
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * k
        dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * k
        v = np.dstack([-dx, -dy, np.ones_like(dx)])
        normal = v / np.linalg.norm(v, axis=2, keepdims=True) * 0.5 + 0.5
    return np.clip(rgb, 0, 1), normal


def _image(name, rgb, data):
    n = rgb.shape[0]
    img = bpy.data.images.new(name, n, n, alpha=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    rgba = np.dstack([rgb, np.ones((n, n))]).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()
    return img


def tile_size(name):
    size = SPECS[name][1]
    return size if isinstance(size, tuple) else (size, size)


def get(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    source, _, rough, metallic, _ = SPECS[name]
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    if name in GLOW:
        colour, strength = GLOW[name]
        bsdf.inputs["Emission Color"].default_value = (*colour, 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    if not callable(source):
        bsdf.inputs["Base Color"].default_value = (*source, 1)
        return mat
    rgb, normal = _pixels(name)
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = _image(name, rgb, data=False)
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if normal is not None:
        ntex = nodes.new("ShaderNodeTexImage")
        ntex.image = _image(name + "_normal", normal, data=True)
        nmap = nodes.new("ShaderNodeNormalMap")
        links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat
