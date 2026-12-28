import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

export const LAYERS = ['Grey', 'Color', 'Shading', 'Background'];
const KEEP = 60;
const [GREY, COLOR, SHADING, BACKGROUND] = [0, 1, 2, 3];

const DOME = {
  vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  day: `varying vec3 d; void main(){ float h=max(normalize(d).y,0.);
    vec3 c=mix(vec3(.60,.76,.87),vec3(.36,.62,.85),smoothstep(0.,.22,h)); c=mix(c,vec3(.17,.44,.74),smoothstep(.2,.7,h));
    gl_FragColor=vec4(c,1.); }`,
  night: `varying vec3 d;
    float hash(vec3 p){ return fract(sin(dot(p,vec3(12.98,78.23,37.72)))*43758.55); }
    float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 o=vec2(0,1);
      return mix(mix(mix(hash(i),hash(i+o.yxx),f.x),mix(hash(i+o.xyx),hash(i+o.yyx),f.x),f.y),mix(mix(hash(i+o.xxy),hash(i+o.yxy),f.x),mix(hash(i+o.xyy),hash(i+o.yyy),f.x),f.y),f.z); }
    void main(){ vec3 n=normalize(d); float h=max(n.y,0.);
      vec3 c=vec3(.008,.009,.028); float cloud=noise(n*3.)*.6+noise(n*7.)*.3+noise(n*15.)*.1;
      c+=vec3(.05,.07,.30)*exp(-h*3.)+vec3(.16,.20,.72)*smoothstep(.42,.78,cloud)*smoothstep(.02,.2,h);
      c+=vec3(1.,.42,.14)*(exp(-h*26.)*.30+exp(-h*170.)*.9);
      gl_FragColor=vec4(c,1.); }`,
};

function dome(fragmentShader) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 32), new THREE.ShaderMaterial({ vertexShader: DOME.vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false }));
  m.renderOrder = -10;
  return m;
}

function floor(color, line, lineAlpha, haze, hazeFar) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshLambertMaterial({ color }));
  base.receiveShadow = true;
  // Grid lines and distance haze, drawn just above so the shadow stays underneath them.
  const over = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { line: { value: new THREE.Color(line) }, lineAlpha: { value: lineAlpha }, haze: { value: new THREE.Color(haze) }, far: { value: hazeFar }, tile: { value: 5 } },
    vertexShader: 'varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: `varying vec3 w; uniform vec3 line,haze; uniform float lineAlpha,far,tile;
      void main(){ vec2 p=w.xz/tile+.5, g=abs(fract(p-.5)-.5)/fwidth(p); float l=(1.-min(min(g.x,g.y)/1.1,1.))*lineAlpha;
        float a=1.-exp(-pow(distance(w,cameraPosition)/far,2.)); l*=1.-a;
        gl_FragColor=vec4(mix(line,haze,a/max(a+l,.001)),clamp(a+l,0.,1.)); }`,
  }));
  base.rotation.x = over.rotation.x = -Math.PI / 2;
  over.position.y = .01; over.renderOrder = 2;
  g.add(base, over);
  return g;
}

function dayScene() { const g = new THREE.Group(); g.add(dome(DOME.day), floor('#4f5f80', '#26304c', .62, '#9dbfda', 90)); return g; }

function nightScene() {
  const g = new THREE.Group(), pos = [], size = [];
  for (let i = 0; i < 1500; i++) { const a = i * 2.39996, y = .03 + .97 * ((i * .7548777) % 1), r = Math.sqrt(1 - y * y); pos.push(Math.cos(a) * r * 380, y * 380, Math.sin(a) * r * 380); size.push(.8 + (i * 7 % 10) / 6); }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  const stars = new THREE.Points(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float size; varying float s; void main(){ s=size; gl_PointSize=size*2.2; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying float s; void main(){ gl_FragColor=vec4(vec3(.9,.93,1.),(1.-smoothstep(.1,.5,length(gl_PointCoord-.5)))*s*.5); }' }));
  // Wet floor: a real mirror image, faded so it reads as a reflection.
  const mirror = new Reflector(new THREE.PlaneGeometry(800, 800), { textureWidth: 1024, textureHeight: 1024, clipBias: .003,
    shader: { name: 'WetFloor', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 u; void main(){ u=textureMatrix*vec4(position,1.); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec4 u; void main(){ gl_FragColor=vec4(texture2DProj(tDiffuse,u).rgb,.34); }' } });
  mirror.material.transparent = true; mirror.material.depthWrite = false;
  mirror.rotation.x = -Math.PI / 2; mirror.position.y = .005; mirror.renderOrder = 1;
  g.add(dome(DOME.night), stars, floor('#12121b', '#6a72a8', .22, '#7a3a20', 260), mirror);
  return g;
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // No tone mapping: it shifts dark colours, and Roblox assets should show the exact colours picked.
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), .04).texture;
    this.camera = new THREE.PerspectiveCamera(32, 1, .1, 1000);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, enablePan: false, maxPolarAngle: Math.PI / 2 - .02, autoRotateSpeed: 2.2 });
    this.day = dayScene(); this.night = nightScene();
    this.sky = new THREE.HemisphereLight(); this.sun = new THREE.DirectionalLight(); this.rim = new THREE.DirectionalLight('#ff9a52', 0);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -.0004; this.sun.shadow.normalBias = .02;
    this.shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: .45 }));
    this.shadowFloor.rotation.x = -Math.PI / 2; this.shadowFloor.receiveShadow = true;
    this.scene.add(this.day, this.night, this.sky, this.sun, this.sun.target, this.rim, this.shadowFloor);
    this.models = new Map(); this.current = null;
  }

  // The models used last stay in memory. An older one is freed (model.gone) and loads again when needed.
  load(url) {
    let job = this.models.get(url);
    if (!job) {
      job = new GLTFLoader().loadAsync(url).then(gltf => this.prepare(gltf));
      job.then(() => this.trim(), () => this.models.delete(url)); // after a failure, allow another try
    }
    this.models.delete(url); this.models.set(url, job); // newest last
    return job;
  }

  async trim() {
    for (const [url, job] of [...this.models].slice(0, -KEEP)) {
      const model = await job.catch(() => null);
      if (!model || model === this.current || this.models.get(url) !== job || [...this.models.keys()].indexOf(url) >= this.models.size - KEEP) continue;
      this.models.delete(url); model.gone = true;
      model.mixer.stopAllAction(); model.mixer.uncacheRoot(model.root); this.scene.remove(model.root);
      model.stage?.traverse(o => o.dispose?.());
      for (const o of model.meshes) {
        o.geometry.dispose(); o.skeleton?.dispose();
        for (const m of o.userData.looks) { for (const t of Object.values(m)) if (t?.isTexture) t.dispose(); m.dispose(); }
      }
    }
  }

  prepare(gltf) {
    const root = gltf.scene, meshes = [];
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false; // an animated body can leave its resting bounds
      meshes.push(o);
    });
    const grey = new THREE.MeshStandardMaterial({ color: '#b9bcc4', roughness: .85 });
    for (const o of meshes) {
      const real = o.material;
      o.userData.looks = [grey, new THREE.MeshLambertMaterial({ color: real.color, map: real.map, vertexColors: real.vertexColors, transparent: real.transparent, opacity: real.opacity, side: real.side, emissive: real.emissive, emissiveMap: real.emissiveMap, emissiveIntensity: real.emissiveIntensity }), real, real];
    }
    const cameras = new Map(gltf.cameras.map(c => [c.name, c]));
    const mixer = new THREE.AnimationMixer(root), actions = new Map(gltf.animations.map(c => [c.name, mixer.clipAction(c)]));
    const model = { root, meshes, mixer, actions, cameras };
    root.visible = false; root.rotation.y = Math.PI; this.scene.add(root); // Roblox models face -Z, the camera sits at +Z
    const calm = [...actions.keys()].find(n => /idle/i.test(n)) || actions.keys().next().value;
    this.pose(model, calm, 0);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    root.position.set(-mid.x, (cameras.size ? .02 : 0) - box.min.y, -mid.z); // a cutscene has its own floor, just above ours
    return Object.assign(model, { height: size.y, reach: Math.max(size.y, Math.hypot(size.x, size.z) * .8), calm });
  }

  pose(model, clip, seconds) {
    if (model.clip !== clip) { model.mixer.stopAllAction(); model.clip = clip; model.actions.get(clip)?.play(); }
    const a = model.actions.get(clip);
    if (a) { a.time = Math.min(seconds, a.getClip().duration); model.mixer.update(0); }
  }

  // Cutscenes: hides what is hidden at this moment, and looks through the camera that films it.
  direct(model, clip, seconds, film) {
    const now = keys => keys.findLast(k => k[0] <= seconds)?.[1], find = name => THREE.PropertyBinding.sanitizeNodeName(name);
    for (const [name, keys] of Object.entries(clip?.hidden || {})) { const o = model.root.getObjectByName(find(name)); if (o) o.visible = !now(keys); }
    this.eye = film && clip?.cuts ? model.cameras.get(find(now(clip.cuts) || clip.cuts[0][1])) : null;
    if (!clip?.lights || model.stage) return;
    model.stage = new THREE.Group(); // lamp and sky strengths below were fitted to Blender's own renders of two real cutscenes
    for (const l of clip.lights) {
      const c = new THREE.Color(...l.color), to = new THREE.Vector3(...l.to);
      const light = l.type === 'SUN' ? new THREE.DirectionalLight(c, l.watts) : l.type === 'POINT' ? new THREE.PointLight(c, l.watts / (4 * Math.PI))
        : new THREE.SpotLight(c, l.type === 'AREA' ? l.watts / (2 * Math.PI) : l.watts / (4 * Math.PI), 0, l.angle || 1.45, 1);
      light.position.set(...l.at); model.stage.add(light);
      if (light.target) { light.target.position.copy(light.position).add(to); model.stage.add(light.target); }
    }
    // One shadow, from the strongest lamp: more would be slow.
    const key = model.stage.children.filter(l => l.isSpotLight).sort((a, b) => b.intensity - a.intensity)[0];
    if (key) { key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0005; key.shadow.normalBias = .03; }
    model.sky = new THREE.Color(...clip.sky); model.root.add(model.stage);
  }

  setLook({ layer, night, wire }) {
    const stage = this.current?.stage, own = layer === BACKGROUND && !!stage;
    if (stage) stage.visible = own;
    if (own) night = false;
    const scene = layer === BACKGROUND && !own, dark = scene && night;
    this.day.visible = scene && !night; this.night.visible = dark; this.shadowFloor.visible = layer === SHADING;
    this.scene.background = scene ? null : own ? this.current.sky : new THREE.Color('#15161a');
    const [skyI, sunI, env] = layer === COLOR ? [2.85, .4, 0] : dark ? [.8, 1.4, .14] : [.9, 2.5, .14];
    this.sky.color.set(layer === COLOR ? '#fff' : dark ? '#8a9cff' : '#e6eefa'); this.sky.groundColor.set(layer === COLOR ? '#fff' : dark ? '#2a1a20' : '#7a8296'); this.sky.intensity = skyI;
    this.sun.color.set(dark ? '#cfd8ff' : '#fff8f0'); this.sun.intensity = sunI; this.sun.castShadow = layer >= SHADING;
    if (own) { this.sky.color.copy(this.current.sky); this.sky.groundColor.copy(this.current.sky); this.sky.intensity = Math.PI * .6; this.sun.intensity = 0; this.sun.castShadow = false; }
    this.rim.intensity = dark ? 5 : 0; this.scene.environmentIntensity = own ? .04 : env;
    for (const o of this.current?.meshes || []) { o.material = o.userData.looks[layer]; if (o.material.wireframe !== wire) { o.material.wireframe = wire; o.material.needsUpdate = true; } }
  }

  use(model) {
    if (this.current && this.current !== model) this.current.root.visible = false;
    this.current = model; model.root.visible = true;
    const R = model.reach;
    this.sun.position.set(-R * 1.1, R * 2, R * 1.3); this.rim.position.set(R, R * .8, -R * 2);
    const c = this.sun.shadow.camera;
    if (c.top !== R * 1.7) { c.left = c.bottom = -R * 1.7; c.right = c.top = R * 1.7; c.near = .1; c.far = R * 7; c.updateProjectionMatrix(); }
  }

  // yaw 0 faces the camera; shift moves the asset left on screen, as a share of the width.
  frame(model, { yaw = .5, zoom = 1, shift = 0, lift = 0 } = {}) {
    const map = model.reach > 100, d = model.reach * (map ? 1.45 : 2.35) / zoom, h = model.height * (map ? .2 : .5); // a map is seen from higher up, and can be entered
    this.controls.target.set(0, h, 0);
    this.camera.position.set(Math.sin(yaw) * d, h + d * (map ? .75 : .13), Math.cos(yaw) * d);
    this.controls.minDistance = d * (map ? .04 : .3); this.controls.maxDistance = d * 2.2;
    this.camera.near = map ? 1 : .1; this.camera.updateProjectionMatrix(); // keeps a carpet and its floor apart from far away
    this.shift = shift; this.lift = lift; this.controls.update();
  }

  size(w, h, ratio) {
    const r = this.renderer, key = `${w} ${h} ${ratio} ${this.shift} ${this.lift}`;
    if (this.key === key) return;
    this.key = key; r.setPixelRatio(ratio); r.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, w * (this.shift || 0), h * (this.lift || 0), w, h);
  }

  // Leaving the film camera: start from where it stands, so the set is seen from its good side.
  stepOut() {
    if (!this.eye || !this.lens) return;
    const from = this.lens.position, ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(this.lens.quaternion);
    const d = Math.max(3, Math.min(from.length(), 25));
    this.camera.position.copy(from); this.controls.target.copy(from).addScaledVector(ahead, d);
    this.controls.minDistance = 1; this.controls.maxDistance = d * 5; this.controls.update();
  }

  render() {
    if (!this.eye) return this.renderer.render(this.scene, this.camera);
    const c = this.lens ||= new THREE.PerspectiveCamera(), size = new THREE.Vector3();
    this.eye.updateWorldMatrix(true, false); this.eye.matrixWorld.decompose(c.position, c.quaternion, size);
    // Keep the whole picture of the film camera, whatever the shape of the window.
    const tall = Math.tan(THREE.MathUtils.degToRad(this.eye.fov / 2)), fit = Math.max(1, this.eye.aspect / this.camera.aspect);
    Object.assign(c, { fov: THREE.MathUtils.radToDeg(2 * Math.atan(tall * fit)), aspect: this.camera.aspect, near: .1, far: 1000 });
    c.updateProjectionMatrix(); this.renderer.render(this.scene, c);
  }

  // A small picture of another asset, while the open one keeps its place and angle.
  mini(canvas, model, clip, seconds, look, yaw) {
    const c = this.controls, was = [this.camera.position.clone(), c.target.clone()], { minDistance, maxDistance } = c, { current, shift, lift } = this;
    this.tile(canvas, model, clip, seconds, look, yaw, true, 132, 88);
    this.camera.position.copy(was[0]); c.target.copy(was[1]); Object.assign(c, { minDistance, maxDistance }); Object.assign(this, { shift, lift });
    if (current) this.use(current);
  }

  tile(canvas, model, clip, seconds, look, yaw, film, w = canvas.clientWidth, h = canvas.clientHeight) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (!w || !h) return;
    this.use(model); this.pose(model, clip?.id, seconds); this.direct(model, clip, seconds, film); this.setLook(look);
    this.frame(model, { yaw, zoom: .96, lift: clip?.cuts ? 0 : .06 }); this.size(w, h, ratio); this.render();
    if (canvas.width !== this.canvas.width || canvas.height !== this.canvas.height) { canvas.width = this.canvas.width; canvas.height = this.canvas.height; }
    canvas.getContext('2d').drawImage(this.canvas, 0, 0);
  }
}
