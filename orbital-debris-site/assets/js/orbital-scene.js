import * as THREE from 'three';
import { EARTH_RADIUS_KM } from './orbital-core.js';

export const WORLD_SCALE = 1.68 / EARTH_RADIUS_KM;

export function createOrbitalScene(canvas) {
  const width = Math.max(canvas.parentElement.clientWidth, 1);
  const height = Math.max(canvas.parentElement.clientHeight, 1);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030811);
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 120);
  camera.position.set(0, 2.4, 8.6);
  scene.add(new THREE.AmbientLight(0x829bb5, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.8);
  sun.position.set(-4, 3, 5);
  scene.add(sun);

  const root = new THREE.Group();
  scene.add(root);
  const earthRadius = EARTH_RADIUS_KM * WORLD_SCALE;
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(earthRadius, 72, 72),
    new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 24, specular: 0x345d79 })
  );
 const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  // Realistic Earth surface texture
  const texture = textureLoader.load(
    'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg'
  );
  texture.colorSpace = THREE.SRGBColorSpace;

  // Surface detail
  const normalTexture = textureLoader.load(
    'https://cdn.apewebapps.com/threejs/168/examples/textures/planets/earth_normal_2048.jpg'
  );

  // Ocean reflections
  const specularTexture = textureLoader.load(
    'https://cdn.apewebapps.com/threejs/168/examples/textures/planets/earth_specular_2048.jpg'
  );

  earth.material.map = texture;
  earth.material.normalMap = normalTexture;
  earth.material.normalScale.set(0.45, 0.45);
  earth.material.specularMap = specularTexture;
  earth.material.specular.set(0x444444);
  earth.material.shininess = 18;
  earth.material.needsUpdate = true;

  root.add(earth);

  // Separate rotating cloud layer
  const cloudsTexture = textureLoader.load(
    'https://cdn.apewebapps.com/threejs/168/examples/textures/planets/earth_clouds_2048.png'
  );

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(earthRadius * 1.012, 96, 96),
    new THREE.MeshPhongMaterial({
      map: cloudsTexture,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    })
  );

  root.add(clouds);
  root.add(earth);
  root.add(new THREE.Mesh(
    new THREE.SphereGeometry(earthRadius * 1.045, 64, 64),
    new THREE.MeshBasicMaterial({ color: 0x58bee8, transparent: true, opacity: 0.12, side: THREE.BackSide })
  ));

  const random = (() => {
    let seed = 42017;
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  })();
  const stars = [];
  for (let index = 0; index < 1300; index += 1) {
    const vector = new THREE.Vector3((random() - 0.5) * 36, (random() - 0.5) * 22, (random() - 0.5) * 36);
    if (vector.length() < 5) vector.multiplyScalar(2);
    stars.push(vector.x, vector.y, vector.z);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0x9eb9d1, size: 0.025, transparent: true, opacity: 0.72 })));

  const layers = new Map();
  const pickables = [];
  let onSelect = () => {};
  let dragged = false;
  let pointerDown = null;
  let rotationX = 0;
  let rotationY = 0;

  function toSceneVector(position) {
    return new THREE.Vector3(position.x * WORLD_SCALE, position.z * WORLD_SCALE, -position.y * WORLD_SCALE);
  }

  function addOrbitLine(points, color = 0x61d5e8, opacity = 0.56, parent = root, closed = false) {
    const vectors = points.map(toSceneVector).filter((point) => point.toArray().every(Number.isFinite));
    if (vectors.length < 2) return null;
    const geometry = new THREE.BufferGeometry().setFromPoints(vectors);
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const line = closed
      ? new THREE.LineLoop(geometry, material)
      : new THREE.Line(geometry, material);
    parent.add(line);
    return line;
  }

  function addLayer(name, altitudeKm, color, visible = true) {
    const radius = (EARTH_RADIUS_KM + altitudeKm) * WORLD_SCALE;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 36, 20),
      new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.1, side: THREE.DoubleSide })
    );
    mesh.name = name;
    mesh.visible = visible;
    root.add(mesh);
    layers.set(name, mesh);
    return mesh;
  }

  function addMarker(object, color = 0x70d9eb, size = 1) {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.027 * size, 14, 12),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.38, roughness: 0.38 })
    );
    marker.userData.object = object;
    marker.position.set(0, 0, 0);
    root.add(marker);
    pickables.push(marker);
    return marker;
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  canvas.addEventListener('pointerdown', (event) => {
    pointerDown = { x: event.clientX, y: event.clientY };
    dragged = false;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointerDown) return;
    const dx = event.clientX - pointerDown.x;
    const dy = event.clientY - pointerDown.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) dragged = true;
    rotationY += dx * 0.006;
    rotationX += dy * 0.004;
    pointerDown = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointerup', (event) => {
    pointerDown = null;
    if (!dragged) {
      const bounds = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickables, false)[0];
      if (hit) onSelect(hit.object.userData.object);
    }
  });
  canvas.addEventListener('pointercancel', () => { pointerDown = null; });
  canvas.addEventListener('wheel', (event) => {
    camera.position.z = THREE.MathUtils.clamp(camera.position.z + event.deltaY * 0.004, 5.2, 14);
  }, { passive: true });

  const resizeObserver = new ResizeObserver(() => {
    const nextWidth = canvas.parentElement.clientWidth;
    const nextHeight = canvas.parentElement.clientHeight;
    if (!nextWidth || !nextHeight) return;
    renderer.setSize(nextWidth, nextHeight, false);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
  });
  resizeObserver.observe(canvas.parentElement);

  function render() {
    root.rotation.x = rotationX;
    root.rotation.y = rotationY;
    clouds.rotation.y += 0.00008;
    renderer.render(scene, camera);
  }

  return {
    scene,
    root,
    camera,
    renderer,
    layers,
    toSceneVector,
    addOrbitLine,
    addLayer,
    addMarker,
    onSelect(callback) { onSelect = callback; },
    render,
    dispose() {
      texture.dispose();
normalTexture.dispose();
specularTexture.dispose();
cloudsTexture.dispose();
clouds.geometry.dispose();
clouds.material.dispose();
      starGeometry.dispose();
    }
  };
}
