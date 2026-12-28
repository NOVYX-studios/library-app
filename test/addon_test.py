"""blender -b --factory-startup --python-exit-code 1 --python test/addon_test.py"""
import hashlib
import json
import os
import sys
import tempfile

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "blender"))
import library_addon as lib

root = tempfile.mkdtemp(prefix="lib été ")
library = os.path.join(root, "library")
os.mkdir(library)


def fingerprint():
    return sorted((os.path.relpath(os.path.join(d, f), library), hashlib.md5(open(os.path.join(d, f), "rb").read()).hexdigest())
                  for d, _, fs in os.walk(library) for f in fs)


def meta(id):
    return json.load(open(os.path.join(library, id, "asset.json"), encoding="utf-8"))


def fails(kind, *a, **k):
    before = fingerprint()
    try:
        lib.save(*a, **k)
    except kind as e:
        assert fingerprint() == before and not [d for d, _, _ in os.walk(library) if ".saving-" in d], "a failed save left something behind"
        return str(e)
    raise AssertionError("should have failed")


cube = bpy.data.objects["Cube"]
wheel = bpy.data.objects.new("Roue", cube.data.copy())
bpy.context.scene.collection.objects.link(wheel)
wheel.parent = cube
wheel.location.x = 3
for frame, turn in ((1, 0), (25, 6)):
    wheel.rotation_euler.z = turn
    wheel.keyframe_insert("rotation_euler", frame=frame)
image = bpy.data.images.new("peinture", 8, 8)
image.filepath_raw = os.path.join(root, "peinture.png")
image.file_format = "PNG"
image.save()
nodes = cube.data.materials[0].node_tree
tex = nodes.nodes.new("ShaderNodeTexImage")
tex.image = image
nodes.links.new(tex.outputs[0], next(n for n in nodes.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
before = [(o.name, o.parent and o.parent.name, tuple(o.location), len(o.animation_data.nla_tracks) if o.animation_data else None) for o in bpy.data.objects]

# a first save, with accents, a child, a texture, code and a moving part
done = lib.save(library, [cube], "Van d'été", game="30 Seconds", code="print('é')\n", notes="fait à la main")
assert (done["id"], done["v"], done["clips"], done["triangles"]) == ("van-d-ete", 1, 1, 24), done
v1 = meta("van-d-ete")["versions"][0]
assert v1["clips"] == [{"id": "Animation", "name": "Animation", "seconds": 1.0}] and v1["notes"] == "fait à la main"
assert sorted(os.listdir(os.path.join(library, "van-d-ete", "v1"))) == ["code.txt", "model.glb", "picture.png", "source.blend"]
glb = open(os.path.join(library, "van-d-ete", "v1", "model.glb"), "rb").read()
assert b"image/png" in glb and b'"animations"' in glb and b"Roue" in glb
assert open(os.path.join(library, "van-d-ete", "v1", "code.txt"), encoding="utf-8").read() == "print('é')\n"

# saving again adds a version and leaves the first one as it was
old = [x for x in fingerprint() if os.sep + "v1" + os.sep in x[0]]
assert lib.save(library, [cube], "Van d'été", game="30 Seconds", step="Grey")["v"] == 2
assert [x for x in fingerprint() if os.sep + "v1" + os.sep in x[0]] == old
assert [v.get("step") for v in meta("van-d-ete")["versions"]] == [None, "Grey"]

# same name in another game: another asset
assert lib.save(library, [cube], "Van d'été", game="Fishing Star")["id"] == "van-d-ete-fishing-star"

# the open file is untouched
assert before == [(o.name, o.parent and o.parent.name, tuple(o.location), len(o.animation_data.nla_tracks) if o.animation_data else None) for o in bpy.data.objects]

# a skeleton keeps all its animations, even unused ones, and not those of other things
arm = bpy.data.objects.new("Rig", bpy.data.armatures.new("Rig"))
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
arm.data.edit_bones.new("Bras").tail = (0, 0, 1)
bpy.ops.object.mode_set(mode="OBJECT")
body = bpy.data.objects.new("Corps", cube.data)
bpy.context.scene.collection.objects.link(body)
body.modifiers.new("Armature", "ARMATURE").object = arm
body.vertex_groups.new(name="Bras").add(range(8), 1, "REPLACE")
for clip in ("Marche", "Saut2"):
    action = bpy.data.actions.new(clip)
    action.use_fake_user = True
    arm.animation_data_create().action = action
    for frame, y in ((1, 0), (13, 1)):
        arm.pose.bones["Bras"].location.y = y
        arm.pose.bones["Bras"].keyframe_insert("location", frame=frame)
assert lib.save(library, [body], "Héros")["clips"] == 2
assert [c["name"] for c in meta("heros")["versions"][0]["clips"]] == ["Marche", "Saut 2"]

# back into the open file: nothing that was there changes, and version 1 is still what was saved
count, kept = len(bpy.data.objects), {o.name for o in bpy.context.scene.objects}
got = lib.bring(library, "van-d-ete", 1)
assert len(got["objects"]) == 2 and got["version"] == 1 and kept <= {o.name for o in bpy.context.scene.objects}
back = next(bpy.data.objects[n] for n in got["objects"] if bpy.data.objects[n].parent)
assert back.parent.name in got["objects"] and [t.name for t in back.animation_data.nla_tracks] == ["Animation"]
hero = lib.bring(library, "heros")
assert {t.name for n in hero["objects"] for t in getattr(bpy.data.objects[n].animation_data, "nla_tracks", [])} == {"Marche", "Saut2"}
for bad in (("nope",), ("../library",), ("heros", 9)):
    try:
        lib.bring(library, *bad)
    except ValueError:
        continue
    raise AssertionError(bad)

# a cutscene: the whole scene as one clip, its cameras, its cuts, and what is hidden when
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, 49
second = bpy.data.objects.new("Caméra 2", bpy.data.cameras.new("Caméra 2"))
scene.collection.objects.link(second)
second.location = (0, -20, 3)
for frame, cam in ((1, scene.camera), (25, second)):
    scene.timeline_markers.new("cut", frame=frame).camera = cam
for frame, off in ((1, True), (13, False)):
    cube.hide_render = off
    cube.keyframe_insert("hide_render", frame=frame)
scene.frame_set(1)
done = lib.save(library, [], "La fuite", type="Cutscene", game="30 Seconds")
clip, = meta("la-fuite")["versions"][0]["clips"]
assert clip["seconds"] == 2.0 and clip["cuts"] == [[0.0, "Camera"], [1.0, "Caméra 2"]] and clip["hidden"] == {"Cube": [[0.0, True], [0.5, False]]}, clip
assert [x["type"] for x in clip["lights"]] == ["POINT"] and len(clip["sky"]) == 3
import struct
with open(os.path.join(done["folder"], "v1", "model.glb"), "rb") as f:
    f.seek(12)
    gltf = json.loads(f.read(4 + struct.unpack("<I", f.read(4))[0])[4:].decode())
assert [a["name"] for a in gltf["animations"]] == [clip["id"]] and len(gltf["cameras"]) == 2, (gltf["animations"][0]["name"], gltf.get("cameras"))

# failures change nothing
assert "already saved as Cutscene" in fails(ValueError, library, [cube], "La fuite", game="30 Seconds")
assert "select" in fails(ValueError, library, [], "Vide")
fails(ValueError, library, [cube], "  ")
fails(ValueError, os.path.join(root, "nope"), [cube], "Van")
with open(os.path.join(library, "heros", "asset.json"), "w") as f:
    f.write("{ broken")
fails(ValueError, library, [cube], "Héros")

import shutil
shutil.rmtree(root)
print("ADDON TESTS PASSED")
