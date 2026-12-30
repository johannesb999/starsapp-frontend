import * as THREE from "three";
import gsap from "gsap";
import { add, cross, dot, length, normalize, scale, sub } from "./vector";

const FAINTEST = 7.8; // schwächere Sterne sind vom Standort aus nicht mehr zu sehen
const START_FOV = 68;
const MIN_FOV = 12;
const MAX_FOV = { wide: 112, tall: 134 }; // Hochformat braucht mehr Höhe für dieselbe Breite
// Sehr breite Fenster: Der Winkel in der Breite bleibt begrenzt, sonst verzerrt der Rand und die Mitte wirkt weit weg
const START_WIDTH = 96;
const MAX_WIDTH = 126;
const FLIGHT_FOV = 60;
const ZENITH = 1.55;
const HERE = 0.02; // Parsec, näher als das ist man "auf" dem Stern

// Die Helligkeit jedes Sterns wird für den Standort der Kamera berechnet:
// scheinbare Helligkeit = absolute Helligkeit + 5 · log10(Entfernung / 10 Parsec)
const vertexShader = `
  attribute float absmag;
  attribute vec3 tint;
  uniform float pixelRatio;
  uniform float starScale;
  varying vec3 vTint;
  varying float vCore;
  varying float vPeak;
  varying float vHalo;
  varying float vSize;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    float distance = length(view.xyz);
    float magnitude = absmag + 5.0 * log(max(distance, 0.001) / 10.0) / log(10.0);
    float light = pow(10.0, -0.4 * (magnitude - 2.0));
    float visible = distance < ${HERE} ? 0.0 : 1.0 - smoothstep(7.0, ${FAINTEST}, magnitude);
    // Helle Sterne werden zu leuchtenden Scheiben, schwache bleiben Punkte
    vCore = (0.7 + 3.4 * pow(min(light, 60.0), 0.42)) * starScale;
    vPeak = min(1.0, 0.36 + 1.1 * pow(light, 0.4)) * visible;
    vHalo = 0.75 * smoothstep(0.02, 3.0, light);
    vTint = tint;
    vSize = vCore * 13.0 + 6.0;
    gl_PointSize = visible > 0.0 ? vSize * pixelRatio : 0.0;
    gl_Position = visible > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;
const fragmentShader = `
  varying vec3 vTint;
  varying float vCore;
  varying float vPeak;
  varying float vHalo;
  varying float vSize;
  void main() {
    float r = length(gl_PointCoord - 0.5) * vSize;
    float disc = 1.0 - smoothstep(vCore * 0.55, vCore * 1.1, r);
    float edge = 1.0 - smoothstep(vSize * 0.3, vSize * 0.5, r);
    float halo = vHalo * exp(-r / (vCore * 1.5)) * edge;
    // Der Hof trägt die kräftige Farbe des Sterns, die Mitte überstrahlt fast zu Weiß
    vec3 deep = vTint * vTint;
    vec3 center = mix(vTint, vec3(1.0), 0.75 * disc * vHalo);
    gl_FragColor = vec4(vPeak * (disc * center + halo * deep), 1.0);
  }
`;

// Farbe aus dem B-V-Farbindex über die Temperatur des Sterns
function starColor(ci) {
  const t = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
  const steps = [
    [33000, 0x9db4ff],
    [10000, 0xcad8ff],
    [7500, 0xf8f7ff],
    [6000, 0xfff4ea],
    [5200, 0xffd2a1],
    [3700, 0xffcc6f],
    [-Infinity, 0xff8f70],
  ];
  const hex = steps.find(([limit]) => t > limit)[1];
  return [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

const direction = (yaw, pitch) => [
  Math.cos(pitch) * Math.sin(yaw),
  Math.sin(pitch),
  Math.cos(pitch) * Math.cos(yaw),
];
const angles = (vector) => {
  const [x, y, z] = normalize(vector);
  return { yaw: Math.atan2(x, z), pitch: Math.max(-ZENITH, Math.min(ZENITH, Math.asin(y))) };
};

export function createSky({ sky, overlay, onPick, onFrame }) {
  const css = getComputedStyle(document.documentElement);
  const color = (token) => css.getPropertyValue(token).trim();
  const colors = {
    bg: color("--surface-sky"),
    line: color("--accent"),
    text: color("--text-main"),
    sun: color("--sun"),
  };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const seconds = (value) => (reducedMotion.matches ? 0.01 : value);

  const renderer = new THREE.WebGLRenderer({ canvas: sky, antialias: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color().setStyle(colors.bg, THREE.LinearSRGBColorSpace);
  const camera = new THREE.PerspectiveCamera(START_FOV, 1, 0.0001, 100000);
  const pen = overlay.getContext("2d");
  const uniforms = { pixelRatio: { value: 1 }, starScale: { value: 1 } };

  let stars = [];
  let width = 1;
  let height = 1;
  let frame = 0;
  let motion = null;
  let flying = false;
  let hovered = null;
  let basis = null;
  // Blick: Standort, Richtung und Öffnungswinkel. Beim Umkreisen folgt der Standort aus Ziel und Abstand.
  const view = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: START_FOV };
  let orbit = null;
  // Freie Fläche zwischen den Bedienfeldern, der Blick wird in ihr zentriert
  const insets = { left: 0, right: 0, top: 0, bottom: 0 };
  let insetTarget = { ...insets };
  let marks = { faint: [], selected: null, ring: null, here: null, sun: null };
  const opacity = new Map();

  const position = () => [view.x, view.y, view.z];

  function setStars(list) {
    stars = list;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(list.flatMap((s) => s.world), 3));
    geometry.setAttribute("absmag", new THREE.Float32BufferAttribute(list.map((s) => s.absmag), 1));
    geometry.setAttribute("tint", new THREE.Float32BufferAttribute(list.flatMap((s) => starColor(s.ci ?? 0.6)), 3));
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    uniforms.pixelRatio.value = ratio;
    uniforms.starScale.value = Math.max(0.8, Math.min(1.5, height / 900));
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height);
    overlay.width = width * ratio;
    overlay.height = height * ratio;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  const free = (area = insets) => ({
    x: (area.left + width - area.right) / 2,
    y: (area.top + height - area.bottom) / 2,
    width: Math.max(120, width - area.left - area.right),
    height: Math.max(120, height - area.top - area.bottom),
  });
  // Öffnungswinkel in der Höhe, der in der Breite höchstens `degrees` ergibt
  const fovForWidth = (degrees) => (Math.atan((Math.tan((degrees * Math.PI) / 360) * height) / width) * 360) / Math.PI;
  const maxFov = () => (height > width ? MAX_FOV.tall : Math.min(MAX_FOV.wide, fovForWidth(MAX_WIDTH)));
  const focal = (fov = view.fov) => height / 2 / Math.tan((fov * Math.PI) / 360);
  const fovFor = (f) => (Math.atan(height / 2 / f) * 360) / Math.PI;

  function basisFor(yaw, pitch) {
    const forward = direction(yaw, pitch);
    const right = normalize(cross(forward, [0, 1, 0]));
    return { forward, right, up: cross(right, forward) };
  }

  function updateCamera() {
    if (orbit) {
      const spot = sub(orbit.target, scale(direction(view.yaw, view.pitch), orbit.radius));
      [view.x, view.y, view.z] = spot;
    }
    basis = basisFor(view.yaw, view.pitch);
    camera.position.set(view.x, view.y, view.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(...add(position(), basis.forward));
    camera.fov = view.fov;
    camera.aspect = width / height;
    const center = free();
    camera.setViewOffset(width, height, width / 2 - center.x, height / 2 - center.y, width, height);
    camera.updateProjectionMatrix();
  }

  function toView(point) {
    const rel = sub(point, position());
    return [dot(rel, basis.right), dot(rel, basis.up), dot(rel, basis.forward)];
  }
  function toScreen([x, y, z]) {
    const center = free();
    const f = focal();
    return [center.x + (f * x) / z, center.y - (f * y) / z];
  }
  function project(point) {
    const v = toView(point);
    return v[2] > length(v) * 0.05 ? toScreen(v) : null;
  }

  // Strecke zeichnen, an den Sternen eine Lücke lassen und hinter der Kamera abschneiden
  function drawSegment(a, b, gap) {
    let [p, q] = [toView(a), toView(b)];
    const near = 0.02;
    const depth = [p[2] / (length(p) || 1), q[2] / (length(q) || 1)];
    if (length(p) < HERE || length(q) < HERE) return;
    if (depth[0] < near && depth[1] < near) return;
    const clip = (inside, outside) => {
      let [from, to] = [0, 1];
      for (let i = 0; i < 24; i++) {
        const t = (from + to) / 2;
        const m = add(inside, scale(sub(outside, inside), t));
        if (m[2] > near * length(m)) from = t;
        else to = t;
      }
      return add(inside, scale(sub(outside, inside), from));
    };
    if (depth[0] < near) p = clip(q, p);
    if (depth[1] < near) q = clip(p, q);
    const [x1, y1] = toScreen(p);
    const [x2, y2] = toScreen(q);
    const size = Math.hypot(x2 - x1, y2 - y1);
    if (size < gap * 2.4) return;
    const [dx, dy] = [((x2 - x1) / size) * gap, ((y2 - y1) / size) * gap];
    pen.moveTo(x1 + dx, y1 + dy);
    pen.lineTo(x2 - dx, y2 - dy);
  }

  function fade(key, wanted) {
    const now = opacity.get(key) ?? 0;
    const next = Math.abs(wanted - now) < 0.01 ? wanted : now + (wanted - now) * (reducedMotion.matches ? 1 : 0.07);
    if (next > 0) opacity.set(key, next);
    else opacity.delete(key);
    return next;
  }

  let placed = [];
  function label(text, x, y, { fill = colors.text, weight = 500, align = "center" } = {}) {
    const size = width < 720 ? 15 : 14;
    pen.font = `${weight} ${size}px Figtree, sans-serif`;
    const w = pen.measureText(text).width;
    const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    const box = [left - 4, y - size / 2 - 3, left + w + 4, y + size / 2 + 3];
    if (placed.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) return;
    if (box[0] < insets.left || box[2] > width - insets.right || box[1] < 4 || box[3] > height - insets.bottom) return;
    placed.push(box);
    pen.textBaseline = "middle";
    pen.textAlign = "left";
    pen.lineWidth = 4;
    pen.lineJoin = "round";
    pen.strokeStyle = colors.bg;
    pen.strokeText(text, left, y);
    pen.fillStyle = fill;
    pen.fillText(text, left, y);
  }
  function circle([x, y], radius, stroke) {
    pen.beginPath();
    pen.arc(x, y, radius, 0, Math.PI * 2);
    pen.lineWidth = 2;
    pen.strokeStyle = stroke;
    pen.stroke();
  }

  // Namen dorthin setzen, wo sie keine Linie kreuzen, möglichst auf der Außenseite der Figur
  const lastSide = new Map();
  function nameStar(star, [x, y], [cx, cy], edges) {
    pen.font = "500 14px Figtree, sans-serif";
    const w = pen.measureText(star.name).width;
    const sides = [
      { at: [x, y - 24], align: "center", left: x - w / 2, out: cy - y },
      { at: [x, y + 24], align: "center", left: x - w / 2, out: y - cy },
      { at: [x + 20, y], align: "left", left: x + 20, out: x - cx },
      { at: [x - 20, y], align: "right", left: x - 20 - w, out: cx - x },
    ];
    let best = 0;
    let bestCost = Infinity;
    sides.forEach(({ at, left, out }, i) => {
      const box = [left - 3, at[1] - 10, left + w + 3, at[1] + 10];
      const crossed = edges.filter(([a, b]) => crosses(a, b, box)).length;
      const taken = placed.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]);
      const steady = lastSide.get(star.id) === i ? 0.4 : 0;
      const cost = crossed * 2 + (taken ? 3 : 0) - Math.sign(out) * 0.3 - Math.min(1, Math.abs(out) / 400) * Math.sign(out) * 0.3 - steady;
      if (cost < bestCost) [best, bestCost] = [i, cost];
    });
    lastSide.set(star.id, best);
    label(star.name, ...sides[best].at, { align: sides[best].align });
  }
  // Läuft die Strecke a–b durch das Rechteck?
  function crosses(a, b, [x0, y0, x1, y1]) {
    let [from, to] = [0, 1];
    for (const [start, delta, min, max] of [
      [a[0], b[0] - a[0], x0, x1],
      [a[1], b[1] - a[1], y0, y1],
    ]) {
      if (Math.abs(delta) < 0.001) {
        if (start < min || start > max) return false;
        continue;
      }
      const [t0, t1] = [(min - start) / delta, (max - start) / delta];
      from = Math.max(from, Math.min(t0, t1));
      to = Math.min(to, Math.max(t0, t1));
    }
    return from <= to;
  }

  const known = new Map();
  function drawOverlay() {
    pen.clearRect(0, 0, width, height);
    placed = [];
    pen.lineCap = "round";
    const faint = new Set(marks.faint.map((c) => c.key));
    for (const c of marks.faint) known.set(c.key, c);
    if (marks.selected) known.set(marks.selected.key, marks.selected);

    for (const c of known.values()) {
      const soft = fade(`faint-${c.key}`, faint.has(c.key) ? 1 : 0);
      const strong = fade(`line-${c.key}`, marks.selected?.key === c.key && !flying ? 1 : flying && marks.selected?.key === c.key ? 0.6 : 0);
      for (const [alpha, lineWidth, gap] of [
        [soft * 0.3, 1.1, 5],
        [strong, 1.75, 10],
      ]) {
        if (!alpha) continue;
        pen.globalAlpha = alpha;
        pen.strokeStyle = colors.line;
        pen.lineWidth = lineWidth;
        pen.beginPath();
        for (const [a, b] of c.segments) drawSegment(a, b, gap);
        pen.stroke();
      }
    }
    pen.globalAlpha = 1;
    if (flying) return;

    if (marks.ring && marks.ring.id !== marks.here?.id && marks.ring.id !== marks.sun?.id) {
      const spot = project(marks.ring.world);
      if (spot) {
        circle(spot, 16, colors.line);
        placed.push([spot[0] - 16, spot[1] - 16, spot[0] + 16, spot[1] + 16]);
      }
    }
    if (marks.sun) {
      const spot = project(marks.sun.world);
      if (spot) {
        circle(spot, marks.ring?.id === marks.sun.id ? 14 : 9, colors.sun);
        label(marks.sun.name, spot[0] + 18, spot[1], { fill: colors.sun, weight: 600, align: "left" });
      }
    }
    if (hovered && hovered.id !== marks.ring?.id && hovered.id !== marks.here?.id) {
      const spot = project(hovered.world);
      if (spot) label(hovered.name, spot[0], spot[1] - 22, { weight: 600 });
    }
    if (marks.selected) {
      pen.globalAlpha = opacity.get(`line-${marks.selected.key}`) ?? 0;
      const spots = marks.selected.stars
        .filter((s) => s.proper && s.id !== marks.here?.id && s.id !== marks.ring?.id)
        .map((s) => ({ star: s, spot: project(s.world) }))
        .filter((entry) => entry.spot);
      const cx = spots.reduce((sum, e) => sum + e.spot[0], 0) / (spots.length || 1);
      const cy = spots.reduce((sum, e) => sum + e.spot[1], 0) / (spots.length || 1);
      const edges = marks.selected.segments.map((ends) => ends.map(project)).filter(([a, b]) => a && b);
      spots.sort((a, b) => a.star.mag - b.star.mag);
      for (const { star, spot } of spots) nameStar(star, spot, [cx, cy], edges);
      pen.globalAlpha = 1;
    }
    for (const c of marks.faint) {
      const spots = c.segments.flat().map(project).filter(Boolean);
      if (spots.length < c.segments.length) continue;
      const x = spots.reduce((sum, s) => sum + s[0], 0) / spots.length;
      pen.globalAlpha = opacity.get(`faint-${c.key}`) ?? 0;
      label(c.name, x, Math.max(...spots.map((s) => s[1])) + 20, { fill: colors.line });
      pen.globalAlpha = 1;
    }
  }

  function render() {
    frame = requestAnimationFrame(render);
    for (const side in insets) {
      const rest = insetTarget[side] - insets[side];
      insets[side] = Math.abs(rest) < 0.5 || reducedMotion.matches ? insetTarget[side] : insets[side] + rest * 0.14;
    }
    updateCamera();
    renderer.render(scene, camera);
    drawOverlay();
    onFrame?.();
  }

  // Kleinster Ausschnitt um alle Strahlen: Richtung und nötige Brennweite
  function frameRays(rays, area) {
    let aim = normalize(rays.reduce(add, [0, 0, 0]));
    let f = Infinity;
    for (let i = 0; i < 6; i++) {
      const { yaw, pitch } = angles(aim);
      const b = basisFor(yaw, pitch);
      if (rays.some((r) => dot(r, b.forward) < 0.12)) return { aim, f: 0 };
      const flat = rays.map((r) => [dot(r, b.right) / dot(r, b.forward), dot(r, b.up) / dot(r, b.forward)]);
      const xs = flat.map((p) => p[0]);
      const ys = flat.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      f = Math.min((area.width * 0.78) / Math.max(x1 - x0, 0.001), (area.height * 0.66) / Math.max(y1 - y0, 0.001));
      aim = normalize(add(b.forward, add(scale(b.right, (x0 + x1) * 0.4), scale(b.up, (y0 + y1) * 0.4))));
    }
    return { aim, f };
  }

  // Blick, bei dem die Punkte in die freie Fläche passen. Steht man mitten in einem Sternbild,
  // passen nicht alle ins Bild. Dann zählt die Richtung, in der die meisten Sterne liegen.
  function fit(points, from = position()) {
    let rays = points.map((p) => sub(p, from)).filter((p) => length(p) > HERE).map(normalize);
    if (!rays.length) return { ...angles([0, 0, 1]), fov: START_FOV };
    const area = free(insetTarget);
    const widest = focal(maxFov());
    let framed = frameRays(rays, area);
    if (framed.f < widest) {
      const crowd = (ray) => rays.filter((r) => dot(r, ray) > 0.7).length;
      const middle = rays.reduce((best, ray) => (crowd(ray) > crowd(best) ? ray : best));
      rays.sort((p, q) => dot(q, middle) - dot(p, middle));
      while (framed.f < widest && rays.length > 1) {
        rays = rays.slice(0, -1);
        framed = frameRays(rays, area);
      }
    }
    return { ...angles(framed.aim), fov: Math.max(28, Math.min(maxFov(), fovFor(framed.f))) };
  }

  const nearestYaw = (yaw) => view.yaw + Math.atan2(Math.sin(yaw - view.yaw), Math.cos(yaw - view.yaw));

  function stop() {
    motion?.kill();
    motion = null;
    flying = false;
  }

  // Mit `keepZoom` dreht sich nur der Blick
  function look(points, { keepZoom = false } = {}) {
    stop();
    const goal = fit(points);
    motion = gsap.timeline().to(view, {
      yaw: nearestYaw(goal.yaw),
      pitch: goal.pitch,
      fov: keepZoom ? view.fov : goal.fov,
      duration: seconds(1.4),
      ease: "power2.inOut",
    });
  }

  // Zum Ziel drehen und hinfliegen. Der Blick bleibt danach in Flugrichtung,
  // außer es sind Punkte angegeben, zu denen er sich drehen soll.
  function fly(target, points) {
    stop();
    orbit = null;
    const toTarget = angles(sub(target, position()));
    const goal = points && fit(points, target);
    const moving = length(sub(target, position())) > HERE;
    motion = gsap.timeline();
    if (moving) {
      flying = true;
      motion
        .to(view, { yaw: nearestYaw(toTarget.yaw), pitch: toTarget.pitch, duration: seconds(0.9), ease: "power2.inOut" })
        .to(view, { x: target[0], y: target[1], z: target[2], duration: seconds(2.4), ease: "power3.inOut" })
        // Ein enger Ausschnitt öffnet sich erst während der Ankunft, nicht vor dem Abflug
        .to(view, { fov: Math.max(view.fov, Math.min(FLIGHT_FOV, maxFov())), duration: seconds(1.2), ease: "power1.inOut" }, "<50%")
        .add(() => (flying = false));
    }
    if (!goal) return;
    motion.to(view, {
      yaw: () => nearestYaw(goal.yaw),
      pitch: goal.pitch,
      fov: goal.fov,
      duration: seconds(1.5),
      ease: "power2.inOut",
    });
  }

  // Von außen auf das Sternbild schauen: so weit zurück, dass alle Sterne ins Bild passen
  function startOrbit(points) {
    stop();
    const target = scale(points.reduce(add, [0, 0, 0]), 1 / points.length);
    const goal = angles(sub(target, position()));
    orbit = null;
    motion = gsap
      .timeline()
      .to(view, { yaw: nearestYaw(goal.yaw), pitch: goal.pitch, duration: seconds(0.8), ease: "power2.inOut" })
      .add(() => {
        orbit = { target, radius: length(sub(target, position())) };
        // Etwas zur Seite drehen, sonst liegen die Sterne von der Sonne aus gesehen hintereinander
        const aside = { yaw: view.yaw + 1, fov: 60, pitch: view.pitch * 0.4 };
        const b = basisFor(aside.yaw, aside.pitch);
        const area = free(insetTarget);
        const f = focal(aside.fov);
        const reach = points.map((p) => {
          const rel = sub(p, target);
          const x = (Math.abs(dot(rel, b.right)) * f) / (area.width * 0.4);
          const y = (Math.abs(dot(rel, b.up)) * f) / (area.height * 0.36);
          return Math.max(x, y) - dot(rel, b.forward);
        });
        motion.to(orbit, { radius: Math.max(1, ...reach), duration: seconds(2), ease: "power2.inOut" });
        motion.to(view, { ...aside, duration: seconds(2), ease: "power2.inOut" }, "<");
      });
  }

  // Bedienung: ziehen, Mausrad, zwei Finger, tippen
  const pointers = new Map();
  let travelled = 0;
  let pinch = 0;

  function zoom(factor) {
    if (flying) return;
    if (orbit) orbit.radius = Math.max(1, Math.min(2000, orbit.radius * factor));
    else view.fov = Math.max(MIN_FOV, Math.min(maxFov(), view.fov * factor));
  }
  function starAt(x, y, reach) {
    let best = null;
    let bestScore = Infinity;
    const eye = position();
    for (const star of stars) {
      const distance = length(sub(star.world, eye));
      if (distance < HERE) continue;
      const apparent = star.absmag + 5 * Math.log10(distance / 10);
      if (apparent > FAINTEST) continue;
      const spot = project(star.world);
      if (!spot) continue;
      const away = Math.hypot(spot[0] - x, spot[1] - y);
      const score = away + Math.max(0, apparent) * 1.2;
      if (away < reach && score < bestScore) [best, bestScore] = [star, score];
    }
    return best;
  }
  const gap = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  function down(event) {
    overlay.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) travelled = 0;
    if (pointers.size === 2) pinch = gap();
  }
  function move(event) {
    const last = pointers.get(event.pointerId);
    if (!last) {
      if (event.pointerType === "mouse" && !flying) {
        hovered = starAt(event.clientX, event.clientY, 14);
        overlay.style.cursor = hovered ? "pointer" : "grab";
      }
      return;
    }
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    travelled += Math.hypot(dx, dy);
    if (flying || travelled < 5) return;
    if (motion?.isActive()) stop();
    if (pointers.size === 2) {
      const now = gap();
      zoom(pinch / now);
      pinch = now;
      return;
    }
    hovered = null;
    overlay.style.cursor = "grabbing";
    const speed = orbit ? 0.005 : 1 / focal();
    view.yaw += dx * speed;
    view.pitch = Math.max(-ZENITH, Math.min(ZENITH, view.pitch + dy * speed));
  }
  function up(event) {
    if (!pointers.delete(event.pointerId)) return;
    overlay.style.cursor = "grab";
    if (event.type === "pointerup" && !pointers.size && travelled < 5 && !flying) {
      onPick(starAt(event.clientX, event.clientY, event.pointerType === "mouse" ? 14 : 24));
    }
  }
  function wheel(event) {
    event.preventDefault();
    if (motion?.isActive() && !flying) stop();
    zoom(Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.0022));
  }
  function key(event) {
    const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (step && !flying) {
      event.preventDefault();
      view.yaw += step[0] * 0.06;
      view.pitch = Math.max(-ZENITH, Math.min(ZENITH, view.pitch + step[1] * 0.06));
    } else if (event.key === "+") zoom(0.9);
    else if (event.key === "-") zoom(1.1);
  }

  const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, keydown: key };
  for (const name in events) overlay.addEventListener(name, events[name]);
  overlay.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("resize", resize);
  resize();
  render();

  return {
    setStars,
    setMarks: (next) => (marks = { ...marks, ...next }),
    setInsets: (next) => (insetTarget = next),
    look,
    fly,
    startOrbit,
    project,
    face(points) {
      const goal = fit(points);
      const fov = height > width ? goal.fov : Math.min(START_FOV, fovForWidth(START_WIDTH));
      Object.assign(view, { yaw: goal.yaw, pitch: goal.pitch, fov });
    },
    destroy() {
      cancelAnimationFrame(frame);
      stop();
      window.removeEventListener("resize", resize);
      renderer.dispose();
    },
  };
}
