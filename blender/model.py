"""Builds one mesh out of simple parts, using the game's axes: x right, y up, front facing +z."""
from math import radians

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

import materials


class Model:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.slots = []
        self.base = 0.0  # height at which the pattern of the walls begins

    def box(self, material, center, size, bevel=0.0, rot=(0, 0, 0)):
        part = bmesh.new()
        bmesh.ops.create_cube(part, size=1)
        for v in part.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if bevel:
            bmesh.ops.bevel(part, geom=part.edges[:], offset=bevel, segments=1, affect="EDGES")
        self._add(part, material, center, rot)

    def cylinder(self, material, center, radius, length, axis="y", radius2=None, segments=12):
        part = bmesh.new()
        bmesh.ops.create_cone(
            part, cap_ends=True, segments=segments, depth=length,
            radius1=radius, radius2=radius if radius2 is None else radius2,
        )
        turn = {"x": Matrix.Rotation(radians(90), 3, "Y"), "y": Matrix.Rotation(radians(-90), 3, "X")}
        if axis in turn:
            bmesh.ops.rotate(part, verts=part.verts[:], matrix=turn[axis])
        self._add(part, material, center, (0, 0, 0), smooth=True)

    def _add(self, part, material, center, rot, smooth=False):
        part.normal_update()
        if material not in self.slots:
            self.slots.append(material)
        slot, tile = self.slots.index(material), materials.tile_size(material)
        turn = Euler([radians(a) for a in rot]).to_matrix()
        center = Vector(center)
        # Parallel walls start at different places in the texture, so they do not mirror each other.
        shift = 1.37 if material == "wall" else 0
        verts = {}
        for v in part.verts:
            p = turn @ v.co + center
            verts[v] = self.bm.verts.new((p.x, -p.z, p.y))  # Blender is z-up
        for f in part.faces:
            face = self.bm.faces.new([verts[v] for v in f.verts])
            face.material_index = slot
            face.smooth = smooth and len(f.verts) == 4
            n = [abs(c) for c in f.normal]
            for loop, v in zip(face.loops, f.verts):
                p = v.co + center
                if n[1] >= n[0] and n[1] >= n[2]:
                    uv = (p.x, p.z)
                elif n[0] >= n[2]:
                    uv = (p.z + p.x * shift, p.y - self.base)
                else:
                    uv = (p.x + p.z * shift, p.y - self.base)
                loop[self.uv].uv = (uv[0] / tile[0], uv[1] / tile[1])
        part.free()

    def finish(self):
        """Turns the parts into a Blender object and returns its size as (width, height, depth) half-extents."""
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for name in self.slots:
            mesh.materials.append(materials.get(name))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def check_size(obj, size, tolerance=0.011):
    """Fails if the model sticks out of the size that the game uses for collisions."""
    w, h, d = size
    for v in obj.data.vertices:
        x, y, z = v.co.x, v.co.z, -v.co.y
        inside = abs(x) <= w / 2 + tolerance and -tolerance <= y <= h + tolerance and abs(z) <= d / 2 + tolerance
        if not inside:
            raise ValueError(f"{obj.name}: vertex ({x:.3f}, {y:.3f}, {z:.3f}) is outside {size}")
