"""Builds every model. Run with `npm run models`, or `npm run models -- locker monster` for some of them.

Writes blender/out/<name>.blend (open these to edit) and public/models/<name>.glb (used by the game).
Note: running this again overwrites both, including changes made by hand.
"""
import json
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import furniture  # noqa: E402
import monster  # noqa: E402
import school  # noqa: E402
from model import Model, check_size  # noqa: E402

ROOT = HERE.parent
# Names after "--" on the command line: build only these.
ONLY = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
BLENDS, GLBS = HERE / "out", ROOT / "public" / "models"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def furnish(name, build, size=None):
    m = Model(name)
    build(m)
    obj = m.finish()
    if size:
        check_size(obj, size)
    return obj


def make(name, build):
    if ONLY and name not in ONLY:
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    obj = build()
    bpy.ops.wm.save_as_mainfile(filepath=str(BLENDS / f"{name}.blend"))
    out = GLBS / f"{name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_image_format="JPEG")
    faces = sum(len(o.data.polygons) for o in (obj if isinstance(obj, list) else [obj]))
    print(f"MODEL {name}: {faces} faces, {out.stat().st_size // 1024} KB")


BLENDS.mkdir(parents=True, exist_ok=True)
GLBS.mkdir(parents=True, exist_ok=True)
layout, sizes = read(BLENDS / "layout.json"), read(ROOT / "src" / "data" / "models.json")  # layout.json: see run.js
make("school", lambda: school.build(layout))
make("monster", monster.build)
for build in furniture.ALL:
    make(build.__name__, lambda b=build: furnish(b.__name__, b, sizes[b.__name__]))
