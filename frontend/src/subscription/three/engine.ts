import * as THREE from "three";
import type { SubscriptionStatus, SubscriptionTemplateId } from "../types";

export interface SceneMountOptions {
  container: HTMLElement;
  template: SubscriptionTemplateId;
  status: SubscriptionStatus;
  remainingPercent: number | null;
  reducedMotion: boolean;
  onContextLost: () => void;
}

export interface SceneController {
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

function resolveStatusHex(template: SubscriptionTemplateId, status: SubscriptionStatus): number {
  if (status === "expired") return 0xf43f5e;
  if (status === "warning") return 0xf59e0b;
  if (status === "ready") return 0x38bdf8;
  switch (template) {
    case "aurora-ribbon":
      return 0x06b6d4;
    case "cyber-tunnel":
      return 0x38bdf8;
    case "porcelain-prism":
      return 0x0d9488;
    case "solar-ring":
      return 0xeab308;
    default:
      return 0x10b981;
  }
}

function resolveSecondaryHex(template: SubscriptionTemplateId, status: SubscriptionStatus): number {
  if (status === "expired") return 0xfb7185;
  if (status === "warning") return 0xfde047;
  if (status === "ready") return 0x818cf8;
  switch (template) {
    case "aurora-ribbon":
      return 0x34d399;
    case "cyber-tunnel":
      return 0x2dd4bf;
    case "porcelain-prism":
      return 0x3b82f6;
    case "solar-ring":
      return 0xfef08a;
    default:
      return 0x5eead4;
  }
}

function createStudioEnvTexture(template: SubscriptionTemplateId): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (template === "porcelain-prism") {
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(0.5, "#dbe7e4");
      bg.addColorStop(1, "#94a3b8");
    } else if (template === "solar-ring") {
      bg.addColorStop(0, "#fff8e1");
      bg.addColorStop(0.35, "#3b2a14");
      bg.addColorStop(0.7, "#160f07");
      bg.addColorStop(1, "#e5a93c");
    } else {
      bg.addColorStop(0, "#e2f7f0");
      bg.addColorStop(0.32, "#132336");
      bg.addColorStop(0.68, "#060b12");
      bg.addColorStop(1, "#10b981");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Overhead & side studio softbox highlights for authentic specular reflections
    const boxes: Array<[number, number, number, number, string]> = [
      [24, 14, 72, 22, "rgba(255,255,255,0.92)"],
      [152, 22, 64, 18, "rgba(255,255,255,0.78)"],
      [88, 66, 56, 14, template === "solar-ring" ? "rgba(254,240,138,0.68)" : "rgba(167,243,208,0.55)"],
    ];
    for (const [x, y, bw, bh, fill] of boxes) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, bw, bh);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.28, "rgba(255,255,255,0.72)");
    grad.addColorStop(0.62, "rgba(255,255,255,0.16)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSoftParticles(
  count: number,
  spreadRadius: number,
  ySpread: number,
  colorHex: number,
  texture: THREE.Texture,
  size: number,
  opacity: number,
): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + (i % 7) * 0.43;
    const r = spreadRadius * (0.62 + ((i * 37) % 100) / 145);
    const y = (((i * 53) % 100) / 100 - 0.5) * ySpread;
    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(angle) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: colorHex,
    map: texture,
    size,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  return new THREE.Points(geo, mat);
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
    }
    const disposable = obj as THREE.Mesh & THREE.Points & THREE.LineSegments;
    if (disposable.geometry) {
      disposable.geometry.dispose();
    }
    const mat = disposable.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

export function mountThreeScene(options: SceneMountOptions): SceneController {
  const { container, template, status, remainingPercent, reducedMotion, onContextLost } = options;
  const width = Math.max(200, container.clientWidth || 360);
  const height = Math.max(140, container.clientHeight || 220);

  const isLowPower =
    (typeof navigator !== "undefined" && (navigator.hardwareConcurrency || 4) <= 4) || width < 480;
  const dpr = Math.min(window.devicePixelRatio || 1, isLowPower ? 1.5 : 2);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
    stencil: false,
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = template === "porcelain-prism" ? 1.24 : 1.18;
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  renderer.domElement.setAttribute("data-webgl-active", "true");
  renderer.domElement.setAttribute("data-webgl-template", template);

  container.innerHTML = "";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
  camera.position.set(0, 0, 5.1);

  // Ultra-fast (<1ms) procedural studio HDR reflection map (zero external files, zero PMREM stall)
  let envTex: THREE.CanvasTexture | null = null;
  if (template === "obsidian-orb" || template === "porcelain-prism" || template === "solar-ring") {
    envTex = createStudioEnvTexture(template);
    scene.environment = envTex;
  }

  const spriteTex = createGlowSpriteTexture();
  const primaryHex = resolveStatusHex(template, status);
  const secondaryHex = resolveSecondaryHex(template, status);
  const pct = Math.max(0.06, Math.min(1, (remainingPercent ?? 78) / 100));
  const speedScale = status === "expired" ? 0.2 : status === "warning" ? 0.56 : 1.0;

  const pivot = new THREE.Group();
  scene.add(pivot);

  let updateScene: (elapsed: number) => void = () => {};

  if (template === "obsidian-orb") {
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(primaryHex, 10, 14);
    rimLight.position.set(-3, -1.6, 2.8);
    scene.add(rimLight);
    const topAccent = new THREE.PointLight(secondaryHex, 5.5, 12);
    topAccent.position.set(2.4, 3.2, -1.5);
    scene.add(topAccent);

    // Custom GLSL Fresnel plasma energy core
    const coreUniforms = {
      uTime: { value: 0 },
      uPrimary: { value: new THREE.Color(primaryHex) },
      uSecondary: { value: new THREE.Color(secondaryHex) },
    };
    const coreMat = new THREE.ShaderMaterial({
      uniforms: coreUniforms,
      transparent: true,
      vertexShader: `
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vNoise;
        void main() {
          vec3 p = position;
          float n = sin(p.x * 4.5 + uTime * 1.4) * cos(p.y * 4.2 - uTime * 1.1) * sin(p.z * 4.0 + uTime);
          p += normal * n * 0.06;
          vNoise = n;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vNoise;
        void main() {
          float fresnel = pow(1.0 - max(dot(vNormal, vViewDir), 0.0), 2.1);
          vec3 base = mix(uPrimary * 0.42, uSecondary, clamp(fresnel * 0.95 + vNoise * 0.25 + 0.2, 0.0, 1.0));
          float glow = 0.72 + fresnel * 0.65;
          gl_FragColor = vec4(base * glow, 0.94);
        }
      `,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.76, isLowPower ? 32 : 56, isLowPower ? 24 : 40), coreMat);
    pivot.add(core);

    // Refractive-look studio obsidian glass sphere shell (single-pass HDR clearcoat + iridescence)
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(1.22, isLowPower ? 32 : 48, isLowPower ? 24 : 36),
      new THREE.MeshPhysicalMaterial({
        color: 0x0c1522,
        metalness: 0.14,
        roughness: 0.06,
        transparent: true,
        opacity: 0.42,
        ior: 1.5,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        iridescence: 0.45,
        iridescenceIOR: 1.32,
        envMapIntensity: 1.85,
        depthWrite: false,
      }),
    );
    pivot.add(shell);

    // Double-bevelled metallic orbital gauge track + luminous remaining arc + glowing beacon tip
    const ringGroup = new THREE.Group();
    ringGroup.rotation.set(Math.PI * 0.35, 0.24, 0);

    const track = new THREE.Mesh(
      new THREE.TorusGeometry(1.66, 0.022, 16, 96),
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.85,
        roughness: 0.25,
        transparent: true,
        opacity: 0.45,
      }),
    );
    ringGroup.add(track);

    const arcAngle = Math.PI * 2 * pct;
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(1.66, 0.046, 20, 96, arcAngle),
      new THREE.MeshStandardMaterial({
        color: primaryHex,
        emissive: primaryHex,
        emissiveIntensity: 1.15,
        metalness: 0.35,
        roughness: 0.16,
      }),
    );
    ringGroup.add(arc);

    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 16),
      new THREE.MeshBasicMaterial({ color: secondaryHex }),
    );
    tip.position.set(Math.cos(arcAngle) * 1.66, Math.sin(arcAngle) * 1.66, 0);
    ringGroup.add(tip);

    // Secondary delicate outer meridian ring
    const outerHairline = new THREE.Mesh(
      new THREE.TorusGeometry(1.94, 0.008, 10, 96),
      new THREE.MeshStandardMaterial({
        color: secondaryHex,
        metalness: 0.9,
        roughness: 0.2,
        transparent: true,
        opacity: 0.35,
      }),
    );
    outerHairline.rotation.set(-0.62, 0.45, 0);
    pivot.add(ringGroup, outerHairline);

    const dust = createSoftParticles(isLowPower ? 36 : 70, 2.45, 2.2, secondaryHex, spriteTex, 0.14, 0.65);
    pivot.add(dust);

    updateScene = (elapsed) => {
      coreUniforms.uTime.value = elapsed * speedScale;
      shell.rotation.y = elapsed * 0.14 * speedScale;
      ringGroup.rotation.z = elapsed * 0.2 * speedScale;
      outerHairline.rotation.z = -elapsed * 0.11 * speedScale;
      dust.rotation.y = elapsed * 0.06 * speedScale;
    };
  } else if (template === "aurora-ribbon") {
    camera.position.set(0, 0.32, 4.3);

    const makeRibbon = (w: number, h: number, yOff: number, zOff: number, phase: number, op: number) => {
      const uniforms = {
        uTime: { value: phase },
        uPrimary: { value: new THREE.Color(primaryHex) },
        uSecondary: { value: new THREE.Color(secondaryHex) },
        uOpacity: { value: op },
        uHealth: { value: pct },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          uniform float uTime;
          varying vec2 vUv;
          varying float vWave;
          void main() {
            vUv = uv;
            vec3 pos = position;
            float w1 = sin(pos.x * 0.95 + uTime * 0.85) * 0.44;
            float w2 = cos(pos.x * 1.85 - uTime * 0.65 + pos.y * 1.4) * 0.22;
            float w3 = sin((pos.x * 0.6 + pos.y * 1.9) + uTime * 0.5) * 0.16;
            pos.z += w1 + w2 + w3;
            pos.y += sin(pos.x * 0.7 + uTime * 0.5) * 0.12;
            vWave = (w1 + w2) * 0.9;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uPrimary;
          uniform vec3 uSecondary;
          uniform float uOpacity;
          uniform float uHealth;
          varying vec2 vUv;
          varying float vWave;
          void main() {
            float fadeX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
            float fadeY = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
            float crest = smoothstep(-0.35, 0.55, vWave);
            float silk = pow(abs(sin(vUv.y * 22.0 + vWave * 2.5)), 8.0) * 0.36;
            vec3 col = mix(uPrimary, uSecondary, clamp(crest * 0.78 + vUv.x * 0.32, 0.0, 1.0));
            float a = (0.18 + crest * 0.44 + silk) * fadeX * fadeY * uOpacity * (0.72 + uHealth * 0.28);
            gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
          }
        `,
      });
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h, isLowPower ? 48 : 88, isLowPower ? 20 : 32),
        mat,
      );
      mesh.rotation.x = -0.52;
      mesh.position.set(0, yOff, zOff);
      return { mesh, uniforms };
    };

    const r1 = makeRibbon(11.5, 4.0, -0.05, 0.0, 0.0, 0.95);
    const r2 = makeRibbon(12.0, 3.6, 0.32, -0.85, 2.2, 0.62);
    const r3 = makeRibbon(10.5, 3.2, -0.35, 0.55, 4.1, 0.46);
    const stars = createSoftParticles(isLowPower ? 40 : 85, 4.8, 2.8, secondaryHex, spriteTex, 0.11, 0.55);
    pivot.add(r1.mesh, r2.mesh, r3.mesh, stars);

    updateScene = (elapsed) => {
      const t = elapsed * 0.75 * speedScale;
      r1.uniforms.uTime.value = t;
      r2.uniforms.uTime.value = t * 0.78 + 2.2;
      r3.uniforms.uTime.value = t * 1.12 + 4.1;
      stars.rotation.y = elapsed * 0.03 * speedScale;
    };
  } else if (template === "cyber-tunnel") {
    scene.fog = new THREE.FogExp2(0x05070b, 0.095);
    camera.position.set(0, 0, 4.8);
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const coreLight = new THREE.PointLight(primaryHex, 10, 18);
    coreLight.position.set(0, 0, -2.5);
    scene.add(coreLight);

    // Smooth glowing optical conduit frames (additive blending for clean fiber-optic sheen)
    const ringCount = isLowPower ? 14 : 22;
    const hexGeo = new THREE.TorusGeometry(1.78, 0.022, 10, 6);
    const hexMat = new THREE.MeshBasicMaterial({
      color: primaryHex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tunnel = new THREE.InstancedMesh(hexGeo, hexMat, ringCount);
    pivot.add(tunnel);

    // Fiber-optic laser streaks rushing toward destination core
    const streakCount = isLowPower ? 24 : 42;
    const streakGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.35, 6);
    streakGeo.rotateX(Math.PI / 2);
    const streakMat = new THREE.MeshBasicMaterial({
      color: secondaryHex,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const streaks = new THREE.InstancedMesh(streakGeo, streakMat, streakCount);
    pivot.add(streaks);

    // Central luminous connection node + halo sprite
    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.36, 0),
      new THREE.MeshStandardMaterial({
        color: secondaryHex,
        emissive: primaryHex,
        emissiveIntensity: 1.4,
        metalness: 0.4,
        roughness: 0.15,
      }),
    );
    beacon.position.z = -3.8;
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: spriteTex,
        color: primaryHex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.z = -3.8;
    halo.scale.set(2.3, 2.3, 1);
    pivot.add(beacon, halo);

    const dummy = new THREE.Object3D();
    const streakSeeds = Array.from({ length: streakCount }, (_, i) => ({
      angle: (i / streakCount) * Math.PI * 2,
      radius: 0.82 + (i % 5) * 0.24,
      offset: (i * 0.31) % 1,
    }));

    updateScene = (elapsed) => {
      const flow = elapsed * 0.26 * speedScale;
      for (let i = 0; i < ringCount; i += 1) {
        const progress = (i / ringCount + flow) % 1;
        const z = -10.5 + progress * 13.5;
        dummy.position.set(0, 0, z);
        dummy.rotation.set(0, 0, progress * 0.65 + Math.PI / 6);
        dummy.scale.setScalar(0.84 + progress * 0.34);
        dummy.updateMatrix();
        tunnel.setMatrixAt(i, dummy.matrix);
      }
      tunnel.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < streakCount; i += 1) {
        const s = streakSeeds[i];
        const p = (s.offset + flow * 1.65) % 1;
        const z = -10.5 + p * 13.8;
        dummy.position.set(Math.cos(s.angle) * s.radius, Math.sin(s.angle) * s.radius, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 0.75 + p * 0.9);
        dummy.updateMatrix();
        streaks.setMatrixAt(i, dummy.matrix);
      }
      streaks.instanceMatrix.needsUpdate = true;
      beacon.rotation.y = elapsed * 0.85 * speedScale;
      beacon.rotation.x = elapsed * 0.4 * speedScale;
      const pulse = 2.1 + Math.sin(elapsed * 2.6) * 0.28;
      halo.scale.set(pulse, pulse, 1);
    };
  } else if (template === "porcelain-prism") {
    // Apple-grade studio daylight lighting + true glass transmission & iridescence
    scene.add(new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(5, 6, 6);
    scene.add(sun);
    const coolRim = new THREE.DirectionalLight(secondaryHex, 1.1);
    coolRim.position.set(-4, -2, 3);
    scene.add(coolRim);

    const crystalGeo = new THREE.OctahedronGeometry(1.34, 0);
    const crystal = new THREE.Mesh(
      crystalGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0xf8fafc,
        metalness: 0.08,
        roughness: 0.05,
        transparent: true,
        opacity: 0.48,
        ior: 1.56,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        iridescence: 0.78,
        iridescenceIOR: 1.35,
        envMapIntensity: 1.75,
        flatShading: true,
        depthWrite: false,
      }),
    );
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(crystalGeo),
      new THREE.LineBasicMaterial({ color: primaryHex, transparent: true, opacity: 0.34 }),
    );
    crystal.add(edges);
    pivot.add(crystal);

    // Suspended inner sapphire/teal gem core
    const gem = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.56, 0),
      new THREE.MeshPhysicalMaterial({
        color: primaryHex,
        metalness: 0.18,
        roughness: 0.14,
        clearcoat: 1.0,
        envMapIntensity: 1.4,
        flatShading: true,
      }),
    );
    pivot.add(gem);

    // Brushed platinum orbital gauge + progress arc
    const ringGroup = new THREE.Group();
    ringGroup.rotation.set(Math.PI * 0.42, 0.2, 0);
    ringGroup.add(
      new THREE.Mesh(
        new THREE.TorusGeometry(1.82, 0.016, 16, 96),
        new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          metalness: 0.85,
          roughness: 0.22,
          transparent: true,
          opacity: 0.45,
        }),
      ),
    );
    ringGroup.add(
      new THREE.Mesh(
        new THREE.TorusGeometry(1.82, 0.04, 18, 96, Math.PI * 2 * pct),
        new THREE.MeshStandardMaterial({
          color: primaryHex,
          metalness: 0.45,
          roughness: 0.18,
        }),
      ),
    );
    pivot.add(ringGroup);

    // Soft studio ground contact shadow under crystal
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 2.6),
      new THREE.MeshBasicMaterial({
        map: spriteTex,
        color: 0x0f172a,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.55;
    scene.add(shadowPlane);

    updateScene = (elapsed) => {
      crystal.rotation.y = elapsed * 0.28 * speedScale;
      crystal.position.y = Math.sin(elapsed * 1.1) * 0.07;
      gem.rotation.y = -elapsed * 0.46 * speedScale;
      gem.rotation.z = elapsed * 0.24 * speedScale;
      gem.position.y = crystal.position.y;
      ringGroup.rotation.z = elapsed * 0.14 * speedScale;
    };
  } else {
    // Template 5: Solar Ring — Swiss Horological Brushed-Gold Tourbillon with HDR RoomEnvironment
    const goldKey = new THREE.DirectionalLight(0xfff8e7, 2.5);
    goldKey.position.set(5, 6, 5);
    scene.add(goldKey);
    const warmPoint = new THREE.PointLight(primaryHex, 8.5, 14);
    warmPoint.position.set(-2.8, -1.8, 3.2);
    scene.add(warmPoint);

    const brushedGold = new THREE.MeshPhysicalMaterial({
      color: primaryHex,
      metalness: 0.96,
      roughness: 0.16,
      clearcoat: 0.6,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.75,
    });
    const champagneMetal = new THREE.MeshPhysicalMaterial({
      color: secondaryHex,
      metalness: 0.92,
      roughness: 0.22,
      envMapIntensity: 1.55,
    });

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.68, 0.056, 24, 96), brushedGold);
    const bezelRing = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.012, 12, 96), champagneMetal);
    outerRing.add(bezelRing);

    const midRing = new THREE.Mesh(new THREE.TorusGeometry(1.24, 0.038, 20, 84), champagneMetal);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.028, 16, 72), brushedGold);
    midRing.rotation.x = Math.PI * 0.32;
    innerRing.rotation.y = Math.PI * 0.36;
    pivot.add(outerRing, midRing, innerRing);

    // Chronometer dial ticks lit proportionally to remaining traffic
    const tickCount = 48;
    const litTicks = Math.max(1, Math.round(tickCount * pct));
    const tickGeo = new THREE.BoxGeometry(0.022, 0.11, 0.024);
    const litMat = new THREE.MeshStandardMaterial({
      color: secondaryHex,
      emissive: primaryHex,
      emissiveIntensity: 0.95,
      metalness: 0.7,
      roughness: 0.18,
    });
    const dimMat = new THREE.MeshStandardMaterial({
      color: 0x3b2f1e,
      metalness: 0.75,
      roughness: 0.42,
      transparent: true,
      opacity: 0.48,
    });
    const litMesh = new THREE.InstancedMesh(tickGeo, litMat, litTicks);
    const dimCount = Math.max(1, tickCount - litTicks);
    const dimMesh = new THREE.InstancedMesh(tickGeo, dimMat, dimCount);
    const dummy = new THREE.Object3D();
    let litIdx = 0;
    let dimIdx = 0;
    for (let i = 0; i < tickCount; i += 1) {
      const a = (i / tickCount) * Math.PI * 2;
      const major = i % 4 === 0 ? 1.35 : 0.85;
      dummy.position.set(Math.cos(a) * 1.47, Math.sin(a) * 1.47, 0);
      dummy.rotation.set(0, 0, a - Math.PI / 2);
      dummy.scale.set(1, major, 1);
      dummy.updateMatrix();
      if (i < litTicks) {
        litMesh.setMatrixAt(litIdx++, dummy.matrix);
      } else {
        dimMesh.setMatrixAt(dimIdx++, dummy.matrix);
      }
    }
    litMesh.instanceMatrix.needsUpdate = true;
    if (dimIdx > 0) {
      dimMesh.count = dimIdx;
      dimMesh.instanceMatrix.needsUpdate = true;
      outerRing.add(dimMesh);
    } else {
      dimMesh.dispose();
      dimMat.dispose();
    }
    outerRing.add(litMesh);

    const jewel = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 36, 28),
      new THREE.MeshPhysicalMaterial({
        color: primaryHex,
        emissive: primaryHex,
        emissiveIntensity: 0.42,
        metalness: 0.88,
        roughness: 0.1,
        clearcoat: 1.0,
        envMapIntensity: 1.9,
      }),
    );
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: spriteTex,
        color: primaryHex,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.scale.set(2.0, 2.0, 1);
    const motes = createSoftParticles(isLowPower ? 24 : 46, 2.35, 1.9, secondaryHex, spriteTex, 0.1, 0.48);
    pivot.add(jewel, halo, motes);

    updateScene = (elapsed) => {
      outerRing.rotation.y = elapsed * 0.24 * speedScale;
      outerRing.rotation.x = 0.34 + Math.sin(elapsed * 0.36) * 0.11;
      midRing.rotation.x = elapsed * 0.42 * speedScale;
      midRing.rotation.y = -elapsed * 0.26 * speedScale;
      innerRing.rotation.z = elapsed * 0.52 * speedScale;
      innerRing.rotation.x = -elapsed * 0.3 * speedScale;
      motes.rotation.y = -elapsed * 0.05 * speedScale;
    };
  }

  // Smooth damped pointer interaction without intercepting vertical touch scroll
  let pointerTargetX = 0;
  let pointerTargetY = 0;
  let pointerCurX = 0;
  let pointerCurY = 0;
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === "touch") return;
    dragging = true;
    lastPointerX = ev.clientX;
    lastPointerY = ev.clientY;
  };
  const onPointerMove = (ev: PointerEvent) => {
    if (dragging) {
      const dx = ev.clientX - lastPointerX;
      const dy = ev.clientY - lastPointerY;
      pointerTargetY = Math.max(-0.9, Math.min(0.9, pointerTargetY + dx * 0.008));
      pointerTargetX = Math.max(-0.55, Math.min(0.55, pointerTargetX + dy * 0.008));
      lastPointerX = ev.clientX;
      lastPointerY = ev.clientY;
      return;
    }
    if (ev.pointerType === "mouse") {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = (ev.clientX - rect.left) / rect.width - 0.5;
        const ny = (ev.clientY - rect.top) / rect.height - 0.5;
        pointerTargetY = nx * 0.42;
        pointerTargetX = ny * 0.26;
      }
    }
  };
  const onPointerUp = () => {
    dragging = false;
  };
  const onContextLostEvent = (ev: Event) => {
    ev.preventDefault();
    stopLoop();
    onContextLost();
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown, { passive: true });
  renderer.domElement.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerUp, { passive: true });
  renderer.domElement.addEventListener("webglcontextlost", onContextLostEvent);

  let rafId = 0;
  let disposed = false;
  let elapsed = 0;
  let lastFrameTs = 0;

  const renderFrame = (now: number) => {
    if (disposed) return;
    if (document.hidden) {
      rafId = 0;
      return;
    }
    const dt = lastFrameTs ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
    lastFrameTs = now;
    elapsed += dt;

    pointerCurX += (pointerTargetX - pointerCurX) * 0.08;
    pointerCurY += (pointerTargetY - pointerCurY) * 0.08;
    pivot.rotation.x = pointerCurX;
    pivot.rotation.y = pointerCurY;

    updateScene(elapsed);
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(renderFrame);
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const onVisibilityChange = () => {
    if (disposed || reducedMotion) return;
    if (document.hidden) {
      stopLoop();
    } else if (!rafId) {
      lastFrameTs = 0;
      rafId = requestAnimationFrame(renderFrame);
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const applyCameraFit = (w: number, h: number) => {
    const aspect = Math.max(0.5, w / Math.max(1, h));
    camera.aspect = aspect;
    camera.fov = aspect < 1.1 ? 46 : 38;
    camera.position.z = aspect < 1.0 ? 5.5 : aspect > 2.2 ? 4.3 : 4.9;
    camera.updateProjectionMatrix();
  };

  applyCameraFit(width, height);
  updateScene(0.8);
  renderer.render(scene, camera);

  if (!reducedMotion && !document.hidden) {
    rafId = requestAnimationFrame(renderFrame);
  }

  return {
    resize(nextW: number, nextH: number) {
      if (disposed) return;
      const w = Math.max(200, Math.round(nextW));
      const h = Math.max(140, Math.round(nextH));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 480 ? 1.5 : 2));
      renderer.setSize(w, h, false);
      applyCameraFit(w, h);
      renderer.render(scene, camera);
    },
    dispose() {
      disposed = true;
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLostEvent);
      disposeObject3D(scene);
      spriteTex.dispose();
      envTex?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
