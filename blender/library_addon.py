"""Library: save Blender models, with their animations, into the Library app.

Used in two ways: the "Library" tab in the 3D view sidebar (N key), and save() below for Claude.
The open file is never changed. The chosen objects are written to a temporary file, and a second,
hidden Blender turns that copy into a new version in the library.
"""
bl_info = {"name": "Library", "author": "Library app", "version": (1, 1, 0), "blender": (5, 0, 0),
           "location": "3D View > Sidebar > Library", "category": "Import-Export",
           "description": "Save models and animations to the Library app"}

import datetime
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata

import bpy

TYPES = ("Model", "Map", "Animation", "Effect", "Cutscene")
STEPS = ("Grey", "Color", "Shading", "Background")


# ---- names and versions -------------------------------------------------------------------

def slug(text):
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-") or "asset"


def read_meta(asset_dir):
    """None when the asset is new. A damaged asset.json raises, so it is never replaced."""
    try:
        with open(os.path.join(asset_dir, "asset.json"), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return None


def find_asset(library, name, game):
    """Folder and current data of this asset. The same name in another game is another asset."""
    folder = os.path.join(library, slug(name))
    meta = read_meta(folder)
    if meta and slug(meta.get("game", "")) != slug(game):
        folder = os.path.join(library, f"{slug(name)}-{slug(game)}")
        meta = read_meta(folder)
    return folder, meta


def next_version(asset_dir):
    taken = [int(m[1]) for m in (re.fullmatch(r"v(\d+)", d) for d in os.listdir(asset_dir)) if m]
    return max(taken, default=0) + 1


def clip_label(action_name, prefix):
    words = re.sub(r"(?<=[a-z])(?=\d)", " ", action_name[len(prefix):].replace("_", " ")).strip()
    return words[:1].upper() + words[1:] or action_name


# ---- in the open Blender: collect, then hand over -------------------------------------------

def with_needed(objects):
    """The objects, everything parented under them, and the skeletons that move them."""
    found, todo = [], list(objects)
    while todo:
        ob = todo.pop()
        if ob in found:
            continue
        found.append(ob)
        todo += ob.children_recursive
        todo += [m.object for m in ob.modifiers if m.type == "ARMATURE" and m.object]
        if ob.parent and ob.parent.type == "ARMATURE":
            todo.append(ob.parent)
    return found


def used_actions(ob):
    data = ob.animation_data
    if not data:
        return []
    strips = [s.action for t in data.nla_tracks for s in t.strips if s.action]
    return list(dict.fromkeys(([data.action] if data.action else []) + strips))


def rig_actions(objects, prefix):
    """Which actions become clips, per skeleton: those with the prefix, or those the skeleton uses."""
    rigs = [o for o in objects if o.type == "ARMATURE"]
    if prefix and rigs:
        return {rigs[0].name: [a for a in bpy.data.actions if a.name.startswith(prefix)]}
    if len(rigs) == 1 and sum(o.type == "ARMATURE" for o in bpy.data.objects) == 1:
        paths = tuple(f'pose.bones["{b.name}"]' for b in rigs[0].data.bones)
        return {rigs[0].name: [a for a in bpy.data.actions if any(c.data_path.startswith(paths) for c in curves(a))]}
    return {r.name: used_actions(r) for r in rigs}


def hides(ob):
    action = ob.animation_data and ob.animation_data.action
    return bool(action) and any(c.data_path == "hide_render" for c in curves(action))


def film(scene):
    """What a cutscene needs besides its objects: length, picture shape, world, and which camera films when."""
    cuts = sorted([m.frame, m.camera.name] for m in scene.timeline_markers if m.camera)
    if scene.camera and (not cuts or cuts[0][0] > scene.frame_start):
        cuts.insert(0, [scene.frame_start, scene.camera.name])
    if not cuts:
        raise ValueError("A cutscene needs a camera")
    if scene.frame_end <= scene.frame_start:
        raise ValueError("A cutscene needs more than one frame")
    return {"start": scene.frame_start, "end": scene.frame_end, "cuts": cuts, "world": scene.world and scene.world.name,
            "shape": [scene.render.resolution_x, scene.render.resolution_y]}


def curves(action):
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                yield from bag.fcurves


def save(library, objects, name, type="Model", game="", step="", clips="", code="", notes="", source=""):
    """Save objects as a new version of an asset. Returns {"id", "v", "folder", "clips", "triangles"}.

    step: "" for a finished asset, or one of STEPS. clips: start of the action names to include
    ("T_"); empty finds them. A "Cutscene" is always the whole scene, with its cameras. code: the script that built or belongs to it. notes: how it was made.
    """
    name, game = name.strip(), game.strip()
    if not name:
        raise ValueError("Give the asset a name")
    if type not in TYPES or step not in ("", *STEPS):
        raise ValueError(f"Unknown type or step: {type!r}, {step!r}")
    scene = bpy.context.scene
    movie = film(scene) if type == "Cutscene" else None
    objects = [o for o in scene.objects if not o.hide_render or hides(o)] if movie else with_needed(objects)
    if not any(o.type in {"MESH", "CURVE", "SURFACE", "FONT", "META"} or o.instance_collection for o in objects):
        raise ValueError("Nothing to save: select a model first")
    if not os.path.isdir(library):
        raise ValueError(f"The library folder does not exist: {library}")
    meta = find_asset(library, name, game)[1]  # stops early if its asset.json is damaged
    if meta and meta["type"] != type:
        raise ValueError(f'"{name}" is already saved as {meta["type"]}. Use that type, or another name')

    if bpy.context.mode != "OBJECT":
        for ob in bpy.context.objects_in_mode:
            ob.update_from_editmode()  # include edits still in progress, without leaving the mode
    actions = {} if movie else rig_actions(objects, clips)
    render = scene.render
    work = tempfile.mkdtemp(prefix="library-")
    try:
        copy = os.path.join(work, "copy.blend")
        every = {a for found in actions.values() for a in found}
        bpy.data.libraries.write(copy, {*objects, *every, *([scene.world] if movie and scene.world else [])}, path_remap="ABSOLUTE")
        job = {"library": library, "copy": copy, "objects": [o.name for o in objects],
               "actions": {rig: [a.name for a in found] for rig, found in actions.items()},
               "fps": render.fps, "fps_base": render.fps_base, "name": name, "type": type, "game": game,
               "step": step, "prefix": clips, "film": movie, "code": code, "notes": notes.strip(),
               "from": source or os.path.basename(bpy.data.filepath) or "unsaved file"}
        job_path, done_path = os.path.join(work, "job.json"), os.path.join(work, "done.json")
        with open(job_path, "w", encoding="utf-8") as f:
            json.dump(job, f)
        run = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1",
                              "--python", os.path.abspath(__file__), "--", job_path, done_path],
                             capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if not os.path.exists(done_path):
            lines = [x for x in (run.stdout + run.stderr).splitlines() if "Error" in x]
            raise RuntimeError(lines[-1] if lines else "The hidden Blender stopped before saving")
        with open(done_path, encoding="utf-8") as f:
            return json.load(f)
    finally:
        shutil.rmtree(work, ignore_errors=True)


# ---- in the hidden Blender: build the version ------------------------------------------------

def make_tracks(job, objects):
    """One NLA track per clip: the glTF exporter only sees actions that an object uses."""
    clips, fps = {}, job["fps"] / job["fps_base"]

    def add(ob, track_name, action, slot=None):
        track = ob.animation_data.nla_tracks.new()
        track.name = track_name
        strip = track.strips.new(track_name, 0, action)
        if slot:
            strip.action_slot = slot
        elif strip.action_slot is None and action.slots:
            strip.action_slot = action.slots[0]
        start, end = action.frame_range
        seconds = round((end - start) / fps, 3)
        if seconds > 0:
            clips[track_name] = max(clips.get(track_name, 0), seconds)

    for ob in objects:
        data = ob.animation_data
        rig = job["actions"].get(ob.name)
        if rig is None and not (data and data.action):
            continue
        data = data or ob.animation_data_create()
        own, slot = data.action, data.action_slot
        data.action = None
        for track in list(data.nla_tracks):
            data.nla_tracks.remove(track)
        if rig is None:
            add(ob, "Animation", own, slot)  # moving parts of one object play together
        else:
            for action_name in sorted(rig):
                add(ob, action_name, bpy.data.actions[action_name])
    return [{"id": k, "name": clip_label(k, job["prefix"]), "seconds": s} for k, s in clips.items()]


def stage_lights(objects):
    """Lights as they stand halfway, in .glb axes. The .glb format has no area lights, so they travel here.
    shortcut: lights that move or flicker stay still, until a cutscene really needs it."""
    from mathutils import Vector
    bpy.context.scene.frame_set((bpy.context.scene.frame_start + bpy.context.scene.frame_end) // 2)
    found = []
    for ob in objects:
        if ob.type != "LIGHT" or ob.hide_render:
            continue
        p, d = ob.matrix_world.translation, ob.matrix_world.to_quaternion() @ Vector((0, 0, -1))
        found.append({"type": ob.data.type, "at": [round(x, 3) for x in (p.x, p.z, -p.y)], "to": [round(x, 3) for x in (d.x, d.z, -d.y)],
                      "color": [round(x, 3) for x in ob.data.color], "watts": round(ob.data.energy * 2 ** ob.data.exposure, 2),
                      **({"angle": round(ob.data.spot_size / 2, 3)} if ob.data.type == "SPOT" else {})})
    return found


def sky_color(world):
    """One average color for the world: its color ramp, or its plain color."""
    if not world:
        return [0, 0, 0]
    nodes = world.node_tree.nodes if world.node_tree else []
    ramp = next((n for n in nodes if n.type == "VALTORGB"), None)
    back = next((n for n in nodes if n.type == "BACKGROUND"), None)
    colors = [e.color for e in ramp.color_ramp.elements] if ramp else [back.inputs[0].default_value if back else world.color]
    power = back.inputs[1].default_value if back else 1
    return [round(sum(c[i] for c in colors) / len(colors) * power, 4) for i in range(3)]


def cutscene_clip(job, scene, objects):
    """The whole scene is one clip. Hiding is listed apart, because a .glb cannot animate it."""
    movie, fps = job["film"], job["fps"] / job["fps_base"]
    at = lambda frame: round(max(0, frame - movie["start"]) / fps, 3)
    hiding, hidden = [o for o in objects if hides(o)], {}
    for frame in range(movie["start"], movie["end"] + 1) if hiding else ():
        scene.frame_set(frame)
        for ob in hiding:
            keys = hidden.setdefault(ob.name, [])
            if not keys or keys[-1][1] != ob.hide_render:
                keys.append([at(frame), ob.hide_render])
    return [{"id": scene.name, "name": "Cutscene", "seconds": at(movie["end"]),
             "cuts": [[at(frame), cam] for frame, cam in movie["cuts"]],
             "lights": stage_lights(objects), "sky": sky_color(scene.world), **({"hidden": hidden} if hidden else {})}]


def bounds_and_triangles(objects):
    from mathutils import Vector
    graph = bpy.context.evaluated_depsgraph_get()
    low, high, triangles = Vector([math.inf] * 3), Vector([-math.inf] * 3), 0
    for inst in graph.object_instances:
        if inst.object.type not in {"MESH", "CURVE", "SURFACE", "FONT", "META"}:
            continue
        mesh = inst.object.to_mesh()
        if mesh:
            triangles += len(mesh.loop_triangles) or sum(len(p.vertices) - 2 for p in mesh.polygons)
            for v in mesh.vertices:
                p = inst.matrix_world @ v.co
                low, high = Vector(map(min, low, p)), Vector(map(max, high, p))
        inst.object.to_mesh_clear()
    if low.x > high.x:
        raise ValueError("These objects have no visible shape")
    return low, high, triangles


def picture(path, low, high, film_camera=None):
    """A quick picture, seen from the front of a Roblox model (+Y in Blender) or by the cutscene's camera."""
    from mathutils import Vector
    scene, mid, size = bpy.context.scene, (low + high) / 2, max((high - low).length, .01)
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = 640, 440, 100
    r.image_settings.file_format, r.filepath = "PNG", path
    scene.view_settings.view_transform = "Standard"
    if film_camera:
        r.resolution_y = 360
        scene.camera = film_camera
        bpy.ops.render.render(write_still=True)
        return
    world = bpy.data.worlds.new("picture")
    world.color = (.33, .5, .72)
    scene.world = world
    if world.node_tree:
        for n in world.node_tree.nodes:
            if n.type == "BACKGROUND":
                n.inputs[0].default_value = (.33, .5, .72, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = Vector((1.1, 1.3, 2)).to_track_quat("Z", "Y").to_euler()
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.angle, cam.data.clip_end = math.radians(35), size * 10
    cam.location = mid + Vector((-.45, .85, .3)).normalized() * size * 2.2
    cam.data.clip_start = size * .01
    cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
    for ob in (sun, cam):
        scene.collection.objects.link(ob)
    scene.camera = cam
    bpy.ops.render.render(write_still=True)


def build(job_path, done_path):
    with open(job_path, encoding="utf-8") as f:
        job = json.load(f)
    bpy.ops.wm.read_homefile(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps, scene.render.fps_base = job["fps"], job["fps_base"]
    movie = job["film"]
    with bpy.data.libraries.load(job["copy"]) as (src, dst):
        dst.objects, dst.actions, dst.worlds = list(job["objects"]), list(src.actions), list(src.worlds) if movie else []
    objects = list(dst.objects)
    home = bpy.data.collections.new(job["name"])
    scene.collection.children.link(home)
    for ob in objects:
        home.objects.link(ob)
        ob.hide_viewport = ob.hide_render = False
        ob.hide_set(False)
    if movie:
        scene.name = "Cutscene"
        scene.frame_start, scene.frame_end = movie["start"], movie["end"]
        scene.render.resolution_x, scene.render.resolution_y = movie["shape"]
        scene.world = bpy.data.worlds.get(movie["world"] or "")
        for frame, cam in movie["cuts"]:
            scene.timeline_markers.new(cam, frame=frame).camera = bpy.data.objects[cam]
        scene.camera = bpy.data.objects[movie["cuts"][0][1]]
        clips = cutscene_clip(job, scene, objects)
    else:
        clips = make_tracks(job, objects)
    scene.frame_set((movie["start"] + movie["end"]) // 2 if movie else 0)
    bpy.context.view_layer.update()
    low, high, triangles = bounds_and_triangles(objects)

    asset_dir, meta = find_asset(job["library"], job["name"], job["game"])
    os.makedirs(asset_dir, exist_ok=True)
    draft = tempfile.mkdtemp(prefix=".saving-", dir=asset_dir)
    try:
        shape_keys = any(getattr(o.data, "shape_keys", None) for o in objects)
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(draft, "model.glb"), export_format="GLB", export_apply=not shape_keys,
            export_animations=bool(clips), export_animation_mode="SCENE" if movie else "NLA_TRACKS",
            export_anim_scene_split_object=False, export_cameras=bool(movie), export_anim_slide_to_zero=True)
        try:
            bpy.ops.file.pack_all()  # textures travel inside the .blend
        except RuntimeError as e:
            print("Some textures could not be packed:", e)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(draft, "source.blend"), copy=True)
        entry = {"date": datetime.date.today().isoformat(), "from": job["from"], "model": "model.glb",
                 "blend": "source.blend", "clips": clips, "triangles": triangles,
                 "size": [round(high[i] - low[i], 2) for i in (0, 2, 1)]}
        entry.update({k: job[k] for k in ("step", "notes") if job[k]})
        if job["code"]:
            entry["code"] = "code.txt"
            with open(os.path.join(draft, "code.txt"), "w", encoding="utf-8", newline="\n") as f:
                f.write(job["code"])
        try:
            picture(os.path.join(draft, "picture.png"), low, high, scene.camera if movie else None)
            entry["picture"] = "picture.png"
        except RuntimeError as e:  # no graphics card available: the model itself is still worth saving
            print("No picture:", e)

        number = next_version(asset_dir)
        os.rename(draft, os.path.join(asset_dir, f"v{number}"))  # fails rather than replace a version
    except BaseException:
        shutil.rmtree(draft, ignore_errors=True)
        if not os.listdir(asset_dir):
            os.rmdir(asset_dir)
        raise

    meta = meta or {"versions": []}
    meta.update(name=job["name"], type=job["type"], game=job["game"])
    meta["versions"].append({"v": number, **entry})
    meta_path = os.path.join(asset_dir, "asset.json")
    with open(meta_path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    os.replace(meta_path + ".tmp", meta_path)
    with open(done_path, "w", encoding="utf-8") as f:
        json.dump({"id": os.path.basename(asset_dir), "v": number, "folder": asset_dir,
                   "clips": len(clips), "triangles": triangles}, f)


# ---- back into the open file --------------------------------------------------------------------

def bring(library, id, version=None):
    """Add a saved asset to the open scene, in its own collection. Nothing already there changes."""
    if os.path.basename(id) != id:
        raise ValueError(f"Not an asset id: {id!r}")
    meta = read_meta(os.path.join(library, id))
    if not meta:
        raise ValueError(f"No asset has the id {id!r}")
    versions = meta["versions"]
    if version is None:
        version = ([v for v in versions if not v.get("step")] or versions)[-1]["v"]
    entry = next((v for v in versions if v["v"] == version), None)
    if not entry or not entry.get("blend"):
        raise ValueError(f"{meta['name']} has no Blender file in version {version}")
    with bpy.data.libraries.load(os.path.join(library, id, f"v{version}", entry["blend"])) as (src, dst):
        dst.objects = list(src.objects)
    home = bpy.data.collections.new(meta["name"])
    bpy.context.scene.collection.children.link(home)
    for ob in dst.objects:
        home.objects.link(ob)
    return {"collection": home.name, "objects": [o.name for o in dst.objects], "version": version}


# ---- the button --------------------------------------------------------------------------------

def chosen(context):
    if context.selected_objects:
        return context.selected_objects
    active = context.collection
    return [] if active is None or active == context.scene.collection else list(active.all_objects)


def default_name(context):
    if context.selected_objects:
        ob = context.active_object if context.active_object in context.selected_objects else context.selected_objects[0]
        homes = [c for c in ob.users_collection if c != context.scene.collection]
        text = homes[0].name if homes else ob.name
    else:
        text = context.collection.name if context.collection else ""
    return re.sub(r"\.\d{3}$", "", text)


class LibraryPreferences(bpy.types.AddonPreferences):
    bl_idname = __name__
    library: bpy.props.StringProperty(name="Library folder", subtype="DIR_PATH")

    def draw(self, context):
        self.layout.prop(self, "library")


class LibraryForm(bpy.types.PropertyGroup):
    name: bpy.props.StringProperty(name="Name", description="Empty: the name of the collection")
    type: bpy.props.EnumProperty(name="Type", items=[(t, t, "") for t in TYPES])
    game: bpy.props.StringProperty(name="Game")
    step: bpy.props.EnumProperty(name="Step", items=[("DONE", "Finished", "The finished asset")] + [(s, s, f"The {s.lower()} step") for s in STEPS])
    clips: bpy.props.StringProperty(name="Animations", description='Only animations whose name starts with this, like "T_". Empty: find them')
    code: bpy.props.PointerProperty(name="Code", type=bpy.types.Text)
    notes: bpy.props.StringProperty(name="Notes", description="How it was made")


class LIBRARY_OT_save(bpy.types.Operator):
    bl_idname = "library.save"
    bl_label = "Save to Library"
    bl_description = "Save the selected objects as a new version. Your file is not changed"

    def execute(self, context):
        form, prefs = context.window_manager.library_form, context.preferences.addons[__name__].preferences
        context.window.cursor_set("WAIT")
        try:
            done = save(bpy.path.abspath(prefs.library), chosen(context), form.name or default_name(context), form.type, form.game,
                        "" if form.step == "DONE" else form.step, form.clips, form.code.as_string() if form.code else "", form.notes)
        except (ValueError, RuntimeError, OSError, subprocess.TimeoutExpired) as e:
            self.report({"ERROR"}, str(e))
            return {"CANCELLED"}
        finally:
            context.window.cursor_set("DEFAULT")
        self.report({"INFO"}, f"Saved {done['id']} version {done['v']}, {done['clips']} animations, {done['triangles']} triangles")
        return {"FINISHED"}


class LIBRARY_PT_panel(bpy.types.Panel):
    bl_label, bl_category, bl_space_type, bl_region_type = "Save to Library", "Library", "VIEW_3D", "UI"

    def draw(self, context):
        form, layout = context.window_manager.library_form, self.layout
        layout.use_property_split = True
        layout.use_property_decorate = False
        layout.prop(form, "name", placeholder=default_name(context))
        for field in ("type", "game", "step", "clips", "code", "notes"):
            layout.prop(form, field)
        whole = form.type == "Cutscene"
        count = len(context.scene.objects if whole else with_needed(chosen(context)))
        library = bpy.path.abspath(context.preferences.addons[__name__].preferences.library)
        text = "Select a model first"
        if count:
            text = f"{count} object{'s' if count > 1 else ''}, new asset"
            try:
                meta = find_asset(library, form.name or default_name(context), form.game)[1]
                if meta:
                    text = f"{count} object{'s' if count > 1 else ''}, version {meta['versions'][-1]['v'] + 1}"
            except (OSError, ValueError, KeyError, IndexError):
                text = "This asset's file is damaged"
        layout.label(text=text)
        if whole:
            layout.label(text="Saves the whole scene")
        row = layout.row()
        row.scale_y = 1.5
        row.enabled = count > 0
        row.operator("library.save", icon="FILE_TICK")


CLASSES = (LibraryPreferences, LibraryForm, LIBRARY_OT_save, LIBRARY_PT_panel)


def register():
    for c in CLASSES:
        bpy.utils.register_class(c)
    # On the window manager, not the scene, so using the panel never marks your file as changed.
    bpy.types.WindowManager.library_form = bpy.props.PointerProperty(type=LibraryForm)


def unregister():
    del bpy.types.WindowManager.library_form
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)


if __name__ == "__main__" and "--" in sys.argv:
    build(*sys.argv[sys.argv.index("--") + 1:])
