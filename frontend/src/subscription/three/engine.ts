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
      return 0x0f766e;
    case "solar-ring":
      return 0xe5a93c;
    default:
      return 0x10b981;
  }
}

function resolveSecondaryHex(template: SubscriptionTemplateId, status: SubscriptionStatus): number {
  if (status === "expired") return 0xfb7185;
  if (status === "warning") return 0xfcd34d;
  switch (template) {
    case "aurora-ribbon":
      return 0x2dd4bf;
    case "cyber-tunnel":
      return 0x22c55e;
    case "porcelain-prism":
      return 0x2563eb;
    case "solar-ring":
      return 0xf5d487;
    default:
      return 0x6ee7b7;
  }
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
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
    antialias: !isLowPower,
    alpha: true,
    powerPreference: "high-performance",
    stencil: false,
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = template === "porcelain-prism" ? 1.15 : 1.08;
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  renderer.domElement.setAttribute("data-webgl-active", "true");
  renderer.domElement.setAttribute("data-webgl-template", template);

  container.innerHTML = "";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
  camera.position.set(0, 0, 5.2);

  const primaryHex = resolveStatusHex(template, status);
  const secondaryHex = resolveSecondaryHex(template, status);
  const pct = Math.max(0.05, Math.min(1, (remainingPercent ?? 78) / 100));
  const speedScale = status === "expired" ? 0.22 : status === "warning" ? 0.58 : 1.0;

  const pivot = new THREE.Group();
  scene.add(pivot);

  let updateScene: (elapsed: number, dt: number) => void = () => {};

  if (template === "obsidian-orb") {
    // Three-point dark studio lighting
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x050810, 0.75));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);
    const accentLight = new THREE.PointLight(primaryHex, 6.5, 14);
    accentLight.position.set(-2.6, -1.2, 2.8);
    scene.add(accentLight);

    // Outer translucent obsidian glass sphere
    const shellGeo = new THREE.SphereGeometry(1.22, isLowPower ? 28 : 44, isLowPower ? 20 : 32);
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1220,
      metalness: 0.22,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      reflectivity: 0.95,
      transparent: true,
      opacity: 0.72,
    });
    const shell = new THREE.Mesh(shellGeo, shellMat);
    pivot.add(shell);

    // Faceted glowing energy core responding to subscription state
    const coreGeo = new THREE.IcosahedronGeometry(0.68, 1);
    const coreMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      emissive: primaryHex,
      emissiveIntensity: 0.65,
      metalness: 0.45,
      roughness: 0.25,
      flatShading: true,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    pivot.add(core);

    // Wireframe meridian lattice around core
    const wireGeo = new THREE.IcosahedronGeometry(1.25, 2);
    const wireMat = new THREE.MeshBasicMaterial({
      color: secondaryHex,
      wireframe: true,
      transparent: true,
      opacity: 0.12,
    });
    pivot.add(new THREE.Mesh(wireGeo, wireMat));

    // 3D Traffic Arc Ring swept cleanly to exact remaining traffic percentage
    const trackGeo = new THREE.TorusGeometry(1.66, 0.028, 12, 72);
    const trackMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.6,
      roughness: 0.35,
      transparent: true,
      opacity: 0.42,
    });
    const ringGroup = new THREE.Group();
    ringGroup.rotation.set(Math.PI * 0.34, 0.22, 0);
    ringGroup.add(new THREE.Mesh(trackGeo, trackMat));

    const arcGeo = new THREE.TorusGeometry(1.66, 0.052, 16, 72, Math.PI * 2 * pct);
    const arcMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      emissive: primaryHex,
      emissiveIntensity: 0.9,
      metalness: 0.3,
      roughness: 0.2,
    });
    const arcMesh = new THREE.Mesh(arcGeo, arcMat);
    ringGroup.add(arcMesh);
    pivot.add(ringGroup);

    // Subtle InstancedMesh floating particles
    const particleCount = isLowPower ? 26 : 48;
    const dotGeo = new THREE.SphereGeometry(0.026, 8, 8);
    const dotMat = new THREE.MeshBasicMaterial({
      color: secondaryHex,
      transparent: true,
      opacity: 0.68,
    });
    const dots = new THREE.InstancedMesh(dotGeo, dotMat, particleCount);
    const dummy = new THREE.Object3D();
    const orbitSeeds = Array.from({ length: particleCount }, (_, i) => ({
      angle: (i / particleCount) * Math.PI * 2,
      radius: 1.85 + (i % 5) * 0.24,
      y: ((i * 37) % 100 - 50) / 38,
      speed: 0.14 + (i % 4) * 0.04,
    }));
    pivot.add(dots);

    updateScene = (elapsed) => {
      core.rotation.y = elapsed * 0.48 * speedScale;
      core.rotation.x = Math.sin(elapsed * 0.5) * 0.28;
      shell.rotation.y = -elapsed * 0.18 * speedScale;
      ringGroup.rotation.z = elapsed * 0.22 * speedScale;
      for (let i = 0; i < particleCount; i += 1) {
        const seed = orbitSeeds[i];
        const a = seed.angle + elapsed * seed.speed * speedScale;
        dummy.position.set(
          Math.cos(a) * seed.radius,
          seed.y + Math.sin(elapsed * 0.8 + i) * 0.08,
          Math.sin(a) * seed.radius,
        );
        const s = 0.75 + 0.35 * Math.sin(elapsed * 1.4 + i);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        dots.setMatrixAt(i, dummy.matrix);
      }
      dots.instanceMatrix.needsUpdate = true;
    };
  } else if (template === "aurora-ribbon") {
    camera.position.set(0, 0.55, 4.7);
    const planeGeo = new THREE.PlaneGeometry(9.4, 3.6, isLowPower ? 42 : 72, isLowPower ? 18 : 28);
    const uniforms = {
      uTime: { value: 0 },
      uPrimary: { value: new THREE.Color(primaryHex) },
      uSecondary: { value: new THREE.Color(secondaryHex) },
      uHealth: { value: pct },
    };
    const auroraMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying float vElev;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float waveA = sin(pos.x * 1.45 + uTime * 1.15) * 0.34;
          float waveB = cos(pos.y * 2.15 - uTime * 0.85 + pos.x * 0.65) * 0.22;
          float ridge = sin((pos.x - pos.y) * 1.9 + uTime * 0.7) * 0.14;
          pos.z += waveA + waveB + ridge;
          vElev = pos.z;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        uniform float uHealth;
        varying vec2 vUv;
        varying float vElev;
        void main() {
          float edgeX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          float edgeY = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float band = smoothstep(-0.35, 0.55, vElev);
          float gridLine = abs(fract(vUv.y * 10.0 - 0.5) - 0.5);
          float filament = smoothstep(0.08, 0.0, gridLine) * 0.55;
          vec3 col = mix(uPrimary, uSecondary, clamp(band * 0.85 + vUv.x * 0.25, 0.0, 1.0));
          float alpha = (0.28 + band * 0.42 + filament) * edgeX * edgeY * (0.65 + uHealth * 0.35);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
        }
      `,
    });
    const ribbon = new THREE.Mesh(planeGeo, auroraMat);
    ribbon.rotation.x = -0.58;
    pivot.add(ribbon);

    // Secondary depth ribbon for atmospheric layering
    const backGeo = new THREE.PlaneGeometry(10.0, 3.2, 36, 14);
    const backMat = auroraMat.clone();
    const backRibbon = new THREE.Mesh(backGeo, backMat);
    backRibbon.rotation.x = -0.62;
    backRibbon.position.set(0, 0.28, -0.75);
    pivot.add(backRibbon);

    updateScene = (elapsed) => {
      const t = elapsed * 0.85 * speedScale;
      uniforms.uTime.value = t;
      backMat.uniforms.uTime.value = t * 0.72 + 1.4;
      pivot.rotation.y = Math.sin(elapsed * 0.28) * 0.14;
    };
  } else if (template === "cyber-tunnel") {
    scene.fog = new THREE.FogExp2(0x05070b, 0.11);
    camera.position.set(0, 0, 5.0);
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const coreLight = new THREE.PointLight(primaryHex, 7, 16);
    coreLight.position.set(0, 0, -2.5);
    scene.add(coreLight);

    const ringCount = isLowPower ? 12 : 18;
    const hexGeo = new THREE.TorusGeometry(1.75, 0.024, 6, 6);
    const hexMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      emissive: primaryHex,
      emissiveIntensity: 0.78,
      metalness: 0.4,
      roughness: 0.25,
    });
    const tunnel = new THREE.InstancedMesh(hexGeo, hexMat, ringCount);
    pivot.add(tunnel);

    // Optical fiber streaks flying toward central connection node
    const streakCount = isLowPower ? 18 : 30;
    const streakGeo = new THREE.BoxGeometry(0.022, 0.022, 0.95);
    const streakMat = new THREE.MeshBasicMaterial({
      color: secondaryHex,
      transparent: true,
      opacity: 0.75,
    });
    const streaks = new THREE.InstancedMesh(streakGeo, streakMat, streakCount);
    pivot.add(streaks);

    // Central destination beacon
    const beaconGeo = new THREE.OctahedronGeometry(0.32, 0);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: secondaryHex,
      emissive: primaryHex,
      emissiveIntensity: 1.1,
      metalness: 0.3,
      roughness: 0.2,
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.z = -4.2;
    pivot.add(beacon);

    const dummy = new THREE.Object3D();
    const streakSeeds = Array.from({ length: streakCount }, (_, i) => ({
      angle: (i / streakCount) * Math.PI * 2,
      radius: 0.95 + (i % 4) * 0.28,
      offset: (i * 0.37) % 1,
    }));

    updateScene = (elapsed) => {
      const flow = elapsed * 0.28 * speedScale;
      for (let i = 0; i < ringCount; i += 1) {
        const progress = (i / ringCount + flow) % 1;
        const z = -9.5 + progress * 12.2;
        dummy.position.set(0, 0, z);
        dummy.rotation.set(0, 0, progress * 0.9 + Math.PI / 6);
        dummy.scale.setScalar(0.86 + progress * 0.28);
        dummy.updateMatrix();
        tunnel.setMatrixAt(i, dummy.matrix);
      }
      tunnel.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < streakCount; i += 1) {
        const s = streakSeeds[i];
        const p = (s.offset + flow * 1.45) % 1;
        const z = -9.5 + p * 12.5;
        dummy.position.set(Math.cos(s.angle) * s.radius, Math.sin(s.angle) * s.radius, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 0.7 + p * 0.8);
        dummy.updateMatrix();
        streaks.setMatrixAt(i, dummy.matrix);
      }
      streaks.instanceMatrix.needsUpdate = true;
      beacon.rotation.y = elapsed * 0.9 * speedScale;
      beacon.rotation.x = elapsed * 0.45 * speedScale;
    };
  } else if (template === "porcelain-prism") {
    // Clean bright daylight architectural lighting
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd8e0dc, 1.5));
    const sunLight = new THREE.DirectionalLight(0xffffff, 2.4);
    sunLight.position.set(4.5, 6.0, 5.0);
    scene.add(sunLight);
    const fillLight = new THREE.DirectionalLight(secondaryHex, 0.9);
    fillLight.position.set(-4.0, -2.5, 3.0);
    scene.add(fillLight);

    // Outer crystal prism with physical refraction sheen
    const prismGeo = new THREE.OctahedronGeometry(1.36, 0);
    const prismMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.05,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      ior: 1.52,
      transparent: true,
      opacity: 0.62,
      flatShading: true,
    });
    const prism = new THREE.Mesh(prismGeo, prismMat);
    pivot.add(prism);

    // Precision architectural edge wireframe
    const edgesGeo = new THREE.EdgesGeometry(prismGeo);
    const edgesMat = new THREE.LineBasicMaterial({
      color: primaryHex,
      transparent: true,
      opacity: 0.62,
    });
    prism.add(new THREE.LineSegments(edgesGeo, edgesMat));

    // Inner tinted crystal core
    const innerGeo = new THREE.OctahedronGeometry(0.66, 0);
    const innerMat = new THREE.MeshPhysicalMaterial({
      color: primaryHex,
      metalness: 0.15,
      roughness: 0.18,
      clearcoat: 0.9,
      flatShading: true,
    });
    const innerCore = new THREE.Mesh(innerGeo, innerMat);
    pivot.add(innerCore);

    // Minimal metallic orbital measurement ring
    const ringGeo = new THREE.TorusGeometry(1.78, 0.018, 12, 80);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.55,
      roughness: 0.28,
      transparent: true,
      opacity: 0.36,
    });
    const measRing = new THREE.Mesh(ringGeo, ringMat);
    measRing.rotation.set(Math.PI * 0.42, 0.18, 0);
    pivot.add(measRing);

    const progressArcGeo = new THREE.TorusGeometry(1.78, 0.038, 14, 80, Math.PI * 2 * pct);
    const progressArcMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      metalness: 0.35,
      roughness: 0.22,
    });
    const progressArc = new THREE.Mesh(progressArcGeo, progressArcMat);
    measRing.add(progressArc);

    updateScene = (elapsed) => {
      prism.rotation.y = elapsed * 0.32 * speedScale;
      prism.rotation.x = Math.sin(elapsed * 0.4) * 0.14;
      innerCore.rotation.y = -elapsed * 0.52 * speedScale;
      innerCore.rotation.z = elapsed * 0.25 * speedScale;
      measRing.rotation.z = elapsed * 0.16 * speedScale;
    };
  } else {
    // Template 5: Solar Ring (Executive 3-Axis Horological Gyroscope)
    scene.add(new THREE.HemisphereLight(0xfff4d6, 0x1a1309, 0.95));
    const goldKey = new THREE.DirectionalLight(0xfff7e2, 2.8);
    goldKey.position.set(5, 5, 5);
    scene.add(goldKey);
    const rimLight = new THREE.PointLight(primaryHex, 6.0, 14);
    rimLight.position.set(-3, -2, 3);
    scene.add(rimLight);

    const goldMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      metalness: 0.88,
      roughness: 0.22,
      emissive: primaryHex,
      emissiveIntensity: 0.16,
    });
    const champagneMat = new THREE.MeshStandardMaterial({
      color: secondaryHex,
      metalness: 0.84,
      roughness: 0.28,
    });

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.048, 16, 84), goldMat);
    const midRing = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.036, 14, 72), champagneMat);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.028, 12, 64), goldMat);
    midRing.rotation.x = Math.PI * 0.32;
    innerRing.rotation.y = Math.PI * 0.35;
    pivot.add(outerRing, midRing, innerRing);

    // Horological tick markers illuminated proportionally to remaining traffic
    const tickCount = 36;
    const litTicks = Math.max(1, Math.round(tickCount * pct));
    const tickGeo = new THREE.BoxGeometry(0.028, 0.11, 0.028);
    const litMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      emissive: primaryHex,
      emissiveIntensity: 0.8,
      metalness: 0.5,
      roughness: 0.25,
    });
    const dimMat = new THREE.MeshStandardMaterial({
      color: 0x4b3d28,
      metalness: 0.6,
      roughness: 0.45,
      transparent: true,
      opacity: 0.45,
    });
    const litMesh = new THREE.InstancedMesh(tickGeo, litMat, litTicks);
    const dimCount = Math.max(1, tickCount - litTicks);
    const dimMesh = new THREE.InstancedMesh(tickGeo, dimMat, dimCount);
    const dummy = new THREE.Object3D();
    let litIdx = 0;
    let dimIdx = 0;
    for (let i = 0; i < tickCount; i += 1) {
      const a = (i / tickCount) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 1.46, Math.sin(a) * 1.46, 0);
      dummy.rotation.set(0, 0, a - Math.PI / 2);
      dummy.scale.setScalar(1);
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
      new THREE.SphereGeometry(0.36, 28, 22),
      new THREE.MeshPhysicalMaterial({
        color: primaryHex,
        emissive: primaryHex,
        emissiveIntensity: 0.48,
        metalness: 0.72,
        roughness: 0.16,
        clearcoat: 1.0,
      }),
    );
    pivot.add(jewel);

    updateScene = (elapsed) => {
      outerRing.rotation.y = elapsed * 0.26 * speedScale;
      outerRing.rotation.x = 0.34 + Math.sin(elapsed * 0.4) * 0.12;
      midRing.rotation.x = elapsed * 0.44 * speedScale;
      midRing.rotation.y = -elapsed * 0.28 * speedScale;
      innerRing.rotation.z = elapsed * 0.56 * speedScale;
      innerRing.rotation.x = -elapsed * 0.34 * speedScale;
      jewel.scale.setScalar(1 + Math.sin(elapsed * 2.1) * 0.045);
    };
  }

  // Smooth damped pointer interaction without intercepting vertical mobile scroll
  let pointerTargetX = 0;
  let pointerTargetY = 0;
  let pointerCurX = 0;
  let pointerCurY = 0;
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === "touch") return; // keep touch scroll completely native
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
        pointerTargetX = ny * 0.28;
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

    updateScene(elapsed, dt);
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

  // Adaptive camera distance for aspect ratio (landscape mobile vs portrait vs desktop)
  const applyCameraFit = (w: number, h: number) => {
    const aspect = Math.max(0.5, w / Math.max(1, h));
    camera.aspect = aspect;
    camera.fov = aspect < 1.1 ? 48 : 40;
    camera.position.z = aspect < 1.0 ? 5.6 : aspect > 2.2 ? 4.5 : 5.0;
    camera.updateProjectionMatrix();
  };

  applyCameraFit(width, height);
  updateScene(0.6, 0.016);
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
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
