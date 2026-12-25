"""Furniture and equipment. Each function builds one model; sizes are listed in src/data/models.json."""


def _legs(m, material, w, d, h, r, inset=0.03):
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.cylinder(material, (sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset)), r, h, segments=8)


def desk(m):
    m.box("wood", (0, 0.735, 0), (0.65, 0.03, 0.45), 0.006)
    m.box("steel", (0, 0.60, 0), (0.55, 0.015, 0.38))
    m.box("steel", (0, 0.66, 0.185), (0.55, 0.11, 0.012))
    for sx in (-1, 1):
        m.box("steel", (sx * 0.275, 0.66, 0), (0.012, 0.11, 0.38))
        m.cylinder("steel", (sx * 0.29, 0.12, 0), 0.01, 0.36, "z", segments=8)
    _legs(m, "steel", 0.64, 0.42, 0.72, 0.013)


def chair(m):
    m.box("wood", (0, 0.43, 0.01), (0.40, 0.02, 0.38), 0.006)
    m.box("wood", (0, 0.73, -0.19), (0.38, 0.16, 0.018), 0.005)
    for sx in (-1, 1):
        m.cylinder("steel", (sx * 0.18, 0.41, -0.205), 0.011, 0.82, segments=8)
        m.cylinder("steel", (sx * 0.18, 0.21, 0.18), 0.011, 0.42, segments=8)
        m.cylinder("steel", (sx * 0.18, 0.41, -0.01), 0.010, 0.38, "z", segments=8)
        m.cylinder("steel", (sx * 0.18, 0.15, -0.01), 0.008, 0.38, "z", segments=8)


def _locker_door(m, x, z, slits):
    """One door of the locker. With `slits` one can really look out between the slats."""
    m.box("locker", (x, 0.795, z), (0.42, 1.41, 0.022), 0.004)
    m.box("locker", (x, 1.88, z), (0.42, 0.14, 0.022), 0.004)
    for sx in (-1, 1):
        m.box("locker", (x + sx * 0.19, 1.655, z), (0.04, 0.32, 0.022))
    for i in range(6):
        m.box("locker", (x, 1.525 + i * 0.052, z), (0.34, 0.017, 0.014))
    if not slits:
        m.box("black", (x, 1.655, z - 0.012), (0.36, 0.32, 0.004))
    for i in range(5):
        m.box("black", (x, 0.42 - i * 0.04, z + 0.0115), (0.26, 0.012, 0.003))


def locker(m):
    """Hollow. The half at +x has no door here: that one opens, see lockerdoor."""
    m.box("locker", (0, 1.0, -0.285), (0.9, 2.0, 0.02))
    for x in (-0.44, 0.44):
        m.box("locker", (x, 1.0, -0.01), (0.02, 2.0, 0.55))
    m.box("locker", (0, 1.0, -0.01), (0.012, 1.94, 0.53))
    m.box("locker", (0, 1.985, -0.01), (0.88, 0.03, 0.55))
    m.box("locker", (0, 0.045, -0.01), (0.88, 0.09, 0.55))
    _locker_door(m, -0.222, 0.265, slits=False)
    m.box("steel", (-0.05, 1.05, 0.285), (0.02, 0.14, 0.02), 0.003)


def lockerdoor(m):
    _locker_door(m, 0, 0, slits=True)
    m.box("steel", (-0.172, 1.05, 0.02), (0.02, 0.14, 0.02), 0.003)

def teacherdesk(m):
    m.box("wood", (0, 0.75, 0), (1.4, 0.035, 0.65), 0.006)
    m.box("locker", (0, 0.46, 0.27), (1.3, 0.54, 0.02))
    for sx in (-1, 1):
        m.box("locker", (sx * 0.5, 0.40, -0.01), (0.36, 0.665, 0.54), 0.005)
        for y in (0.60, 0.40, 0.19):
            m.box("locker", (sx * 0.5, y, -0.288), (0.32, 0.17, 0.014), 0.003)
            m.box("steel", (sx * 0.5, y + 0.03, -0.301), (0.10, 0.012, 0.014))
        m.box("steel", (sx * 0.5, 0.035, -0.01), (0.32, 0.07, 0.48))
    # A leaning pile of old papers
    for i, (dx, turn) in enumerate(((0, 4), (0.012, -7), (-0.01, 12), (0.02, -3))):
        m.box("cardboard", (0.38 + dx, 0.778 + i * 0.022, 0.05), (0.21, 0.02, 0.29), 0, (0, turn, 0))


def labtable(m):
    m.box("black", (0, 0.825, 0), (2.0, 0.05, 0.9), 0.006)
    m.box("darkwood", (0, 0.44, 0), (1.8, 0.72, 0.66), 0.006)
    m.box("black", (0, 0.04, 0), (1.74, 0.08, 0.6))
    for side in (-1, 1):
        for x in (-0.6, 0, 0.6):
            m.box("wood", (x, 0.44, side * 0.335), (0.54, 0.62, 0.016), 0.004)
            m.box("steel", (x + 0.2, 0.62, side * 0.352), (0.016, 0.1, 0.018))


def stool(m):
    m.cylinder("darkwood", (0, 0.485, 0), 0.17, 0.03, segments=20)
    _legs(m, "steel", 0.30, 0.30, 0.47, 0.011)
    for s in (-1, 1):
        m.cylinder("steel", (0, 0.17, s * 0.12), 0.008, 0.24, "x", segments=8)
        m.cylinder("steel", (s * 0.12, 0.17, 0), 0.008, 0.24, "z", segments=8)


def shelf(m):
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box("steel", (sx * 0.585, 0.95, sz * 0.185), (0.03, 1.9, 0.03))
    levels = (0.12, 0.56, 1.0, 1.44, 1.87)
    for y in levels:
        m.box("steel", (0, y, 0), (1.17, 0.025, 0.38), 0.003)
    # Books and boxes, uneven on purpose
    x, i = -0.54, 0
    colours = ("darkwood", "red", "cardboard", "locker", "rubber", "cardboard", "gate")
    while x < 0.1:
        thick, tall = 0.028 + (i * 7 % 5) * 0.007, 0.22 + (i * 5 % 4) * 0.025
        m.box(colours[i % len(colours)], (x + thick / 2, 1.0125 + tall / 2, 0.02), (thick, tall, 0.2))
        x, i = x + thick + 0.002, i + 1
    m.box("cardboard", (0.32, 0.5725 + 0.13, 0), (0.42, 0.26, 0.32), 0.004)
    m.box("cardboard", (-0.28, 0.1325 + 0.15, 0.01), (0.5, 0.30, 0.33), 0.004)
    m.cylinder("tube", (0.18, 1.4525 + 0.09, 0), 0.05, 0.18, segments=14)
    m.cylinder("tube", (0.34, 1.4525 + 0.12, 0.05), 0.04, 0.24, segments=14)
    m.cylinder("rubber", (-0.2, 1.4525 + 0.1, 0.02), 0.07, 0.20, segments=14)


def box(m):
    m.box("cardboard", (0, 0.195, 0), (0.48, 0.39, 0.38), 0.005)
    m.box("wood", (0, 0.391, 0), (0.48, 0.003, 0.05))
    for s in (-1, 1):
        m.box("black", (s * 0.2405, 0.28, 0), (0.002, 0.03, 0.09))


def blackboard(m):
    m.box("board", (0, 0.67, 0), (3.3, 1.18, 0.03))
    for y in (0.065, 1.275):
        m.box("wood", (0, y, 0.005), (3.4, 0.05, 0.06), 0.005)
    for sx in (-1, 1):
        m.box("wood", (sx * 1.675, 0.67, 0.005), (0.05, 1.2, 0.06), 0.005)
    m.box("wood", (0, 0.035, 0.035), (3.2, 0.015, 0.06))
    m.cylinder("tube", (0.4, 0.049, 0.035), 0.006, 0.07, "x", segments=8)
    m.cylinder("tube", (-0.9, 0.049, 0.04), 0.006, 0.05, "x", segments=8)
    m.box("darkwood", (0.75, 0.06, 0.035), (0.13, 0.035, 0.05), 0.004)


def fusebox(m):
    # An open cabinet with three empty fuse sockets
    m.box("steel", (0, 0.5, -0.09), (0.7, 1.0, 0.02))
    for sx in (-1, 1):
        m.box("steel", (sx * 0.34, 0.5, 0), (0.02, 1.0, 0.18))
    for y in (0.01, 0.99):
        m.box("steel", (0, y, 0), (0.66, 0.02, 0.18))
    m.box("black", (0, 0.5, -0.07), (0.62, 0.92, 0.02))
    for x in (-0.18, 0, 0.18):
        for y in (0.42, 0.66):
            m.box("steel", (x, y, -0.045), (0.07, 0.05, 0.04), 0.004)
    m.box("warning", (0, 0.86, -0.058), (0.4, 0.09, 0.006))
    m.box("steel", (0, 0.2, -0.05), (0.09, 0.09, 0.03), 0.005)
    m.cylinder("rubber", (-0.24, 0.2, -0.045), 0.012, 0.3, segments=8)
    m.cylinder("rubber", (0.24, 0.2, -0.045), 0.012, 0.3, segments=8)


def lamp(m):
    m.box("steel", (0, 0.095, 0), (1.3, 0.05, 0.22), 0.004)
    for z in (-0.06, 0.06):
        m.cylinder("tube", (0, 0.045, z), 0.018, 1.18, "x", segments=10)
        for sx in (-1, 1):
            m.box("steel", (sx * 0.6, 0.05, z), (0.03, 0.06, 0.05))


def gateleaf(m):
    """One half of the main gate. Hinges at -x, handle and electronic lock at +x."""
    m.box("gate", (0, 0.55, 0), (0.98, 1.1, 0.05), 0.005)
    m.box("gate", (0, 2.2, 0), (0.98, 0.2, 0.05), 0.005)
    for x in (-0.43, 0.43):
        m.box("gate", (x, 1.6, 0), (0.12, 1.0, 0.05))
    m.box("glass", (0, 1.6, -0.01), (0.76, 1.0, 0.01))
    for i in range(5):
        m.cylinder("steel", (-0.28 + i * 0.14, 1.6, 0.01), 0.009, 1.0, segments=8)
    m.box("steel", (0.36, 1.02, 0.045), (0.03, 0.3, 0.03), 0.005)
    m.box("rubber", (0.44, 1.02, 0.04), (0.09, 0.2, 0.035), 0.005)


def door(m):
    """Sliding classroom door with a frosted window. Looks the same from both sides."""
    m.box("wood", (0, 0.52, 0), (1.26, 1.04, 0.04), 0.004)
    m.box("wood", (0, 2.045, 0), (1.26, 0.15, 0.04), 0.004)
    for x in (-0.56, 0, 0.56):
        m.box("wood", (x, 1.505, 0), (0.14 if x else 0.05, 0.93, 0.04))
    for x in (-0.257, 0.257):
        m.box("frosted", (x, 1.505, 0), (0.466, 0.93, 0.008))
    for side in (-1, 1):
        m.box("darkwood", (0, 0.42, side * 0.0215), (1.02, 0.62, 0.005))
        for x in (-0.56, 0.56):
            m.box("black", (x, 0.98, side * 0.0205), (0.04, 0.16, 0.004))


def fuse(m):
    """Stands upright; it is laid flat where the player finds it."""
    m.cylinder("ceramic", (0, 0.095, 0), 0.018, 0.13, segments=16)
    for y in (0.0175, 0.1725):
        m.cylinder("brass", (0, y, 0), 0.022, 0.035, segments=16)
    m.box("red", (0, 0.095, 0.0175), (0.012, 0.07, 0.003))


def battery(m):
    m.cylinder("warning", (0, 0.065, 0), 0.0225, 0.06, segments=18)
    m.cylinder("black", (0, 0.0175, 0), 0.0225, 0.035, segments=18)
    m.cylinder("brass", (0, 0.1, 0), 0.009, 0.01, segments=12)


def lever(m):
    """Handle of the main switch, pointing up from its pivot."""
    m.box("steel", (0, 0.05, 0), (0.02, 0.1, 0.014), 0.002)
    m.box("red", (0, 0.13, 0), (0.05, 0.09, 0.035), 0.006)

def flashlight(m):
    # The lens faces +z
    m.cylinder("rubber", (0, 0.035, -0.03), 0.018, 0.17, "z", segments=20)
    m.cylinder("rubber", (0, 0.035, 0.07), 0.018, 0.04, "z", radius2=0.032, segments=20)
    m.cylinder("steel", (0, 0.035, 0.10), 0.034, 0.03, "z", segments=20)
    m.cylinder("tube", (0, 0.035, 0.1155), 0.028, 0.003, "z", segments=20)
    m.box("red", (0, 0.055, 0.0), (0.012, 0.006, 0.024), 0.002)


def stall(m):
    """A toilet cubicle, its door shut."""
    for x in (-0.485, 0.485):
        m.box("locker", (x, 1.05, 0), (0.03, 1.8, 1.24))
    m.box("locker", (0, 1.05, 0.62), (0.94, 1.8, 0.03))
    m.box("black", (0.0, 1.05, 0.637), (0.7, 1.74, 0.004))
    m.box("locker", (0.0, 1.05, 0.638), (0.68, 1.72, 0.02), 0.003)
    m.box("steel", (0.27, 1.05, 0.648), (0.03, 0.1, 0.004))
    for x in (-0.46, 0.46):
        m.box("steel", (x, 0.075, 0.6), (0.04, 0.15, 0.04))
    m.box("steel", (0, 1.965, 0.62), (1.0, 0.03, 0.04))


def sink(m):
    m.box("ceramic", (0, 0.8, 0.0), (0.56, 0.16, 0.42), 0.02)
    m.box("black", (0, 0.879, 0.02), (0.42, 0.004, 0.28))
    m.cylinder("ceramic", (0, 0.36, -0.06), 0.07, 0.72, segments=14)
    m.cylinder("steel", (0, 0.92, -0.16), 0.012, 0.08, segments=8)
    m.box("steel", (0, 0.945, -0.11), (0.024, 0.016, 0.12), 0.003)


def bed(m):
    """An iron bed for the sick room, its head at -z."""
    for z, tall in ((-0.96, 0.92), (0.96, 0.7)):
        for x in (-0.44, 0.44):
            m.cylinder("steel", (x, tall / 2, z), 0.016, tall, segments=8)
        m.cylinder("steel", (0, tall - 0.02, z), 0.016, 0.88, "x", segments=8)
        m.cylinder("steel", (0, tall - 0.2, z), 0.01, 0.88, "x", segments=8)
    m.box("steel", (0, 0.4, 0), (0.88, 0.04, 1.92))
    m.box("cloth", (0, 0.49, 0), (0.88, 0.14, 1.86), 0.03)
    m.box("cloth", (0.02, 0.6, -0.72), (0.56, 0.1, 0.34), 0.03, (0, 7, 0))
    m.box("cloth", (-0.05, 0.575, 0.35), (0.84, 0.05, 0.9), 0.02, (0, -5, 0))


def piano(m):
    """An upright piano, the keys towards +z."""
    m.box("darkwood", (0, 0.62, -0.14), (1.46, 1.2, 0.32), 0.008)
    m.box("darkwood", (0, 0.66, 0.13), (1.46, 0.12, 0.34), 0.006)
    m.box("darkwood", (0, 1.225, -0.13), (1.5, 0.03, 0.38), 0.005)
    m.box("ceramic", (0, 0.727, 0.18), (1.24, 0.014, 0.16))
    for i in range(36):
        if i % 7 not in (2, 6):
            m.box("black", (-0.6 + i * 0.0345, 0.742, 0.15), (0.013, 0.016, 0.1))
    for x in (-0.68, 0.68):
        m.box("darkwood", (x, 0.3, 0.24), (0.07, 0.6, 0.07), 0.006)
    m.box("darkwood", (0, 0.03, 0.05), (1.46, 0.06, 0.5))
    m.box("brass", (0, 0.07, 0.31), (0.16, 0.014, 0.02))


ALL = (stall, sink, bed, piano, desk, chair, locker, lockerdoor, teacherdesk, labtable, stool, shelf, box,
       blackboard, fusebox, lamp, gateleaf, door, fuse, battery, lever, flashlight)
