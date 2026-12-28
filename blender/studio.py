"""Models between the library and Roblox Studio, run in a hidden Blender by studio.js.

out: a source.blend becomes the text of a ModuleScript, in the format that the MeshKit module of "30 Seconds" reads.
in:  shapes read by studio/read.luau become a new version in the library.
file: a 3D file uploaded in the app becomes a new version in the library.
"""
import base64
import json
import os
import re
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import library_addon as lib

SCALE = 3800  # positions are 16-bit whole numbers, this many per stud
TO_ROBLOX = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))  # Blender is Z up, Roblox is Y up


def srgb(c):
    return round(255 * min(1, max(0, 12.92 * c if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055)))


def linear(byte):
    c = byte / 255
    return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4


def hexed(color):
    return srgb(color[0]) << 16 | srgb(color[1]) << 8 | srgb(color[2])


def paint(material):
    """The plain color of a material, the name of its color attribute, whether it uses a picture, and whether it glows."""
    if not material:
        return 0xa3a2a5, None, False, False
    nodes = material.node_tree.nodes if material.node_tree else []
    main = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not main:
        glow = next((n for n in nodes if n.type == "EMISSION"), None)
        return hexed((glow.inputs[0] if glow else material).default_value if glow else material.diffuse_color), None, False, bool(glow)
    base, attribute, picture = main.inputs["Base Color"], None, False
    if base.links:
        source = base.links[0].from_node
        attribute = (source.layer_name if source.type == "VERTEX_COLOR" else None)
        picture = attribute is None
    glow = main.inputs["Emission Strength"].default_value > 0 and max(main.inputs["Emission Color"].default_value[:3]) > 0
    return hexed(base.default_value), attribute, picture, glow


def pack(points, normals, triangles):
    """Columns of differences, which compress twice as well."""
    out = []

    def column(values, wide):
        d = np.diff(np.asarray(values, np.int64), prepend=0) % (65536 if wide else 256)
        out.append((d % 256).astype(np.uint8).tobytes())
        if wide:
            out.append((d // 256).astype(np.uint8).tobytes())
    for table, width, wide in ((points, 3, True), (normals, 3, False), (triangles[:, :6], 6, True), (triangles[:, 6:], 3, False)):
        for a in range(width):
            column(table[:, a], wide)
    return b"".join(out)


def to_module(objects):
    """The text of the module, and what could not travel."""
    import zstandard
    graph, rows, lost = bpy.context.evaluated_depsgraph_get(), [], set()
    for ob in sorted(objects, key=lambda o: o.name):
        if ob.type not in {"MESH", "CURVE", "SURFACE", "FONT", "META"}:
            if ob.type == "ARMATURE":
                lost.add("animations")
            continue
        done = ob.evaluated_get(graph)
        mesh = done.to_mesh()
        mesh.calc_loop_triangles()
        if not mesh.loop_triangles:
            done.to_mesh_clear()
            continue
        place = TO_ROBLOX @ ob.matrix_world.to_3x3()
        turn, shift = place.inverted_safe().transposed(), TO_ROBLOX @ ob.matrix_world.translation
        points = np.array([place @ v.co + shift for v in mesh.vertices])
        center = (points.min(0) + points.max(0)) / 2
        whole = np.rint((points - center) * SCALE).astype(np.int64)
        if abs(whole).max() > 32767 or len(points) > 65535:
            raise ValueError(f'"{ob.name}" is too big for this format: a piece can be 17 studs long and have 65535 points. Split it first')
        looks = [paint(m) for m in mesh.materials] or [paint(None)]
        if any(look[2] for look in looks):
            lost.add("pictures on the surface")
        corner, normals, palette, triangles = mesh.corner_normals, {}, {}, []
        flipped = place.determinant() < 0
        for t in mesh.loop_triangles:
            color, attribute, _, _ = looks[min(t.material_index, len(looks) - 1)]
            layer = attribute is not None and mesh.color_attributes.get(attribute)
            ns, cs = [], []
            for loop, vertex in zip(t.loops, t.vertices):
                n = (turn @ corner[loop].vector).normalized()
                ns.append(normals.setdefault(tuple(round(x * 127) for x in n), len(normals)))
                c = hexed(layer.data[loop if layer.domain == "CORNER" else vertex].color) if layer else color
                cs.append(palette.setdefault(c, len(palette)))
            row = (*t.vertices, *ns, *cs)
            triangles.append(tuple(row[i] for i in (0, 2, 1, 3, 5, 4, 6, 8, 7)) if flipped else row)
        if len(palette) > 256 or len(normals) > 65535:
            raise ValueError(f'"{ob.name}" has too many colors or points for this format. Split it first')
        name = ob.get("part") or re.sub(r"\.\d+$", "", ob.name)
        if "#" not in name and all(look[3] for look in looks):
            name = f"Glow#{looks[0][0]:06x}"
        name = re.sub(r'["\\\r\n]', "", name)
        data = zstandard.ZstdCompressor(level=19).compress(pack(whole, np.array(list(normals)), np.array(triangles)))
        rows.append('\t{ name = "%s", v = %d, n = %d, t = %d, z = 1, center = Vector3.new(%.4f, %.4f, %.4f), colors = { %s }, data = "%s" },' % (
            name, len(points), len(normals), len(triangles), *center, ", ".join(f"0x{c:06x}" for c in palette), base64.b64encode(data).decode()))
        done.to_mesh_clear()
    if not rows:
        raise ValueError("This asset has no shape to send")
    return "-- Made in Blender, sent by Library.\nreturn {\n" + "\n".join(rows) + "\n}\n", sorted(lost)


def material_for(name, color, piece, attribute=None):
    material = bpy.data.materials.new(name)
    if not material.node_tree:
        material.use_nodes = True
    tree = material.node_tree
    main = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    rgba = (*(linear(color >> s & 255) for s in (16, 8, 0)), 1)
    main.inputs["Base Color"].default_value = material.diffuse_color = rgba
    main.inputs["Roughness"].default_value = .7
    if attribute:
        node = tree.nodes.new("ShaderNodeVertexColor")
        node.layer_name = attribute
        tree.links.new(node.outputs["Color"], main.inputs["Base Color"])
    if piece["material"] == "Neon":
        main.inputs["Emission Color"].default_value, main.inputs["Emission Strength"].default_value = rgba, 1
    main.inputs["Alpha"].default_value = 1 - piece["transparency"]
    return material


def simple_shape(piece):
    """Roblox's own parts, one stud wide, in Roblox axes."""
    import bmesh
    b = bmesh.new()
    if piece["shape"] == "Ball":
        bmesh.ops.create_uvsphere(b, u_segments=24, v_segments=12, radius=.5)
    elif piece["shape"] == "Cylinder":  # its axis is X
        bmesh.ops.create_cone(b, cap_ends=True, segments=24, radius1=.5, radius2=.5, depth=1, matrix=Matrix.Rotation(1.5707963, 4, "Y"))
    else:
        bmesh.ops.create_cube(b, size=1)
        if piece["shape"] == "Wedge":  # no top edge at the front
            bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.y > 0 and v.co.z < 0], context="VERTS")
            bmesh.ops.convex_hull(b, input=b.verts)
    mesh = bpy.data.meshes.new(piece["name"])
    b.to_mesh(mesh)
    b.free()
    for p in mesh.polygons:
        p.use_smooth = piece["shape"] == "Ball" or (piece["shape"] == "Cylinder" and len(p.vertices) == 4)
    return mesh


def from_piece(piece):
    size, frame = Vector(piece["size"]), piece["frame"]  # position, then the rotation row by row
    turn = Matrix((frame[3:6], frame[6:9], frame[9:12]))
    back = TO_ROBLOX.transposed()
    if piece["shape"] != "Mesh":
        mesh = simple_shape(piece)
        mesh.materials.append(material_for(piece["name"], piece["colors"][0], piece))
    else:
        mesh = bpy.data.meshes.new(piece["name"])
        points, faces = np.array(piece["points"]).reshape(-1, 3), np.array(piece["faces"]).reshape(-1, 9)
        mesh.from_pydata(points.tolist(), [], faces[:, :3].tolist())
        if len(mesh.polygons) != len(faces):
            raise ValueError(f'"{piece["name"]}" did not arrive whole')
        colors, corners = piece["colors"], faces[:, 6:]
        if len(colors) <= 32 and (corners == corners[:, :1]).all():
            for c in colors:
                mesh.materials.append(material_for(f"C_{c:06x}", c, piece))
            mesh.polygons.foreach_set("material_index", corners[:, 0])
        else:
            layer = mesh.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
            layer.data.foreach_set("color_srgb", [x for c in corners.flat for x in ((colors[c] >> 16) / 255, (colors[c] >> 8 & 255) / 255, (colors[c] & 255) / 255, 1)])
            mesh.materials.append(material_for(piece["name"], colors[0], piece, "Color"))
        normals = np.array(piece["normals"]).reshape(-1, 3)
        mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
        mesh.normals_split_custom_set(normals[faces[:, 3:6].reshape(-1)].tolist())
    mesh.transform((back @ turn @ Matrix.Diagonal(size)).to_4x4())
    mesh.transform(Matrix.Translation(back @ Vector(frame[:3])))
    ob = bpy.data.objects.new(piece["name"], mesh)
    ob["part"] = piece["name"]
    bpy.context.scene.collection.objects.link(ob)
    return ob


def open_file(path):
    """Opens or imports a 3D file, and returns what to save."""
    kind = os.path.splitext(path)[1].lower()
    if kind != ".blend":
        bpy.ops.wm.read_homefile(use_empty=True)
    try:
        {".blend": lambda filepath: bpy.ops.wm.open_mainfile(filepath=filepath, load_ui=False, use_scripts=False), ".glb": lambda filepath: bpy.ops.import_scene.gltf(filepath=filepath, disable_bone_shape=True), ".fbx": bpy.ops.wm.fbx_import, ".obj": bpy.ops.wm.obj_import, ".stl": bpy.ops.wm.stl_import}[kind](filepath=path)
    except RuntimeError:
        raise ValueError(f"{os.path.basename(path)} could not be opened. It may be damaged, or made by a newer program") from None
    return [o for o in bpy.context.view_layer.objects if not o.hide_render and o.type not in {"CAMERA", "LIGHT"}]


def main(job_path, done_path):
    with open(job_path, encoding="utf-8") as f:
        job = json.load(f)
    if job["do"] == "out":
        bpy.ops.wm.open_mainfile(filepath=job["blend"])
        text, lost = to_module(list(bpy.context.scene.objects))
        result = {"text": text, "lost": lost}
    elif job["do"] == "file":
        result = lib.save(job["library"], open_file(job["file"]), job["name"], job["type"], job["game"], notes=job["notes"], source=os.path.basename(job["file"]))
    else:
        bpy.ops.wm.read_homefile(use_empty=True)
        objects = [from_piece(p) for p in job["pieces"]]
        bpy.context.view_layer.update()
        result = lib.save(job["library"], objects, job["name"], "Model", job["game"], notes=job["notes"])
    with open(done_path, "w", encoding="utf-8") as f:
        json.dump(result, f)


if __name__ == "__main__":
    main(*sys.argv[-2:])
