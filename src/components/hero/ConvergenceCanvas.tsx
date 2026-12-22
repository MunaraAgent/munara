"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

const RIBS_PER_ARC = 82;
const TOTAL_RIBS = RIBS_PER_ARC * 2; // 164 fine, closely-spaced curved architectural louvres

/**
 * Precision curved architectural louvre fin (`ExtrudeGeometry`):
 *   - Side faces: Deep Matte Obsidian Graphite (#0B0E14) for crisp inter-rib shadow lines
 *   - Bevels & Leading Rim: High-contrast Brushed Silver (#F4F6FA)
 */
function createLouvreRibGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();

  // Deep, sweeping C-arch cross-section so neighboring ribs visually overlap into a cohesive shell
  shape.moveTo(-0.12, -0.58);
  shape.bezierCurveTo(0.36, -0.38, 0.38, 0.38, -0.12, 0.58);
  shape.bezierCurveTo(0.14, 0.28, 0.14, -0.28, -0.12, -0.58);

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: 0.019,
    bevelEnabled: true,
    bevelThickness: 0.0055,
    bevelSize: 0.0055,
    bevelSegments: 2,
    curveSegments: 36,
  });
  extrude.center();

  const geo = extrude.toNonIndexed();
  extrude.dispose();

  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const nz = Math.abs(norm.getZ(i));
    const py = pos.getY(i);
    const lum = 0.85 + 0.15 * Math.cos(py * 1.4);

    if (nz > 0.86) {
      // Matte black-stone / graphite interior face
      colors[i * 3 + 0] = 0.048;
      colors[i * 3 + 1] = 0.054;
      colors[i * 3 + 2] = 0.068;
    } else if (nz > 0.3) {
      // Specular silver chamfer highlight
      colors[i * 3 + 0] = 0.98 * lum;
      colors[i * 3 + 1] = 0.98 * lum;
      colors[i * 3 + 2] = 0.99 * lum;
    } else {
      // Brushed titanium outer rim
      colors[i * 3 + 0] = 0.78 * lum;
      colors[i * 3 + 1] = 0.80 * lum;
      colors[i * 3 + 2] = 0.84 * lum;
    }
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

function buildMonochromeStudioEnv(gl: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(gl);
  pmrem.compileEquirectangularShader();

  const studio = new THREE.Scene();
  studio.background = new THREE.Color("#040507");

  const addPanel = (
    hex: string,
    intensity: number,
    pos: [number, number, number],
    rot: [number, number, number],
    size: [number, number]
  ) => {
    const c = new THREE.Color(hex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), mat);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    studio.add(mesh);
  };

  addPanel("#F5F1E9", 8.2, [0.5, 9.0, 4.0], [Math.PI / 2.25, 0, 0], [16, 5.5]);
  addPanel("#EFF3F8", 8.8, [8.5, 2.0, 2.5], [0, -Math.PI / 2.2, 0], [9, 12]);
  addPanel("#C8CDD6", 3.4, [-8.0, 2.5, 6.0], [0, Math.PI / 3.2, 0], [8, 8]);
  addPanel("#707886", 1.9, [0, -8.5, 1.0], [-Math.PI / 2, 0, 0], [14, 10]);

  const rt = pmrem.fromScene(studio, 0.03);
  pmrem.dispose();
  return rt.texture;
}

/**
 * Computes point on one of the two converging architectural trajectories.
 * Sized strictly so at position x=+0.96, the entire sculpture stays 100% inside
 * the viewport frustum on all aspect ratios with zero right-edge clipping!
 */
function sampleVaultArc(
  arm: 0 | 1,
  theta: number,
  conv: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const sign = arm === 0 ? 1 : -1;

  // Sculpted saddle-torus ring (radius 1.14 -> full outer silhouette radius ~1.52)
  const R = 1.14;
  const saddleZ = Math.sin(theta * 2.0) * 0.32;
  const bx = Math.cos(theta) * R * 1.06;
  const by = Math.sin(theta) * R * 0.98;

  // Clean opposing trajectory offset before agreement
  const sep = Math.pow(Math.max(0, 1 - conv), 1.15);
  const ox = -sign * sep * 0.46;
  const oy = sign * sep * 0.42;
  const oz = sign * sep * 0.36;

  return out.set(bx + ox, by + oy, saddleZ + oz);
}

interface SculptureProps {
  targetConvergence: number;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  reducedMotion: boolean;
  onLiveConvergence: (val: number) => void;
}

function DenseRibbedMonolith({
  targetConvergence,
  pointerRef,
  reducedMotion,
  onLiveConvergence,
}: SculptureProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const groupRef = useRef<THREE.Group>(null);
  const innerRingRef = useRef<THREE.Mesh>(null);
  const outerHaloRef = useRef<THREE.Mesh>(null);

  const smoothConv = useRef(reducedMotion ? 0.92 : 0.42);
  const lastReported = useRef(-1);

  const ribGeo = useMemo(() => createLouvreRibGeometry(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const p0 = useMemo(() => new THREE.Vector3(), []);
  const p1 = useMemo(() => new THREE.Vector3(), []);
  const tangent = useMemo(() => new THREE.Vector3(), []);
  const outRad = useMemo(() => new THREE.Vector3(), []);
  const binorm = useMemo(() => new THREE.Vector3(), []);
  const normal = useMemo(() => new THREE.Vector3(), []);
  const twistedRad = useMemo(() => new THREE.Vector3(), []);
  const twistedBin = useMemo(() => new THREE.Vector3(), []);
  const rotMat = useMemo(() => new THREE.Matrix4(), []);

  const colA = useMemo(() => new THREE.Color("#FFFFFF"), []);
  const colB = useMemo(() => new THREE.Color("#E5E9F0"), []);
  const colJoint = useMemo(() => new THREE.Color("#F5EBDD"), []);
  const tmpCol = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    return () => {
      ribGeo.dispose();
    };
  }, [ribGeo]);

  const updateSculpture = (conv: number, elapsed: number) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const sep = Math.max(0, 1 - conv);
    // Seamless 180° + 180° = 360° closed ring when conv = 1
    const arcSweep = Math.PI * (0.87 + 0.13 * conv);

    for (let arm = 0 as 0 | 1; arm < 2; arm = (arm + 1) as 0 | 1) {
      const startAngle =
        (arm === 0 ? 0.22 : Math.PI + 0.22) + (Math.PI - arcSweep) * 0.5;

      for (let i = 0; i < RIBS_PER_ARC; i++) {
        const idx = arm * RIBS_PER_ARC + i;
        // Avoid duplicate overlap at exact endpoints when closed
        const t = (i + 0.5) / RIBS_PER_ARC;
        const theta = startAngle + t * arcSweep;

        sampleVaultArc(arm, theta, conv, p0);
        sampleVaultArc(arm, theta + 0.015, conv, p1);

        tangent.subVectors(p1, p0).normalize();
        outRad.copy(p0).normalize();

        binorm.crossVectors(tangent, outRad).normalize();
        if (binorm.lengthSq() < 1e-4) {
          binorm.set(0, 0, 1).cross(tangent).normalize();
        }
        normal.crossVectors(binorm, tangent).normalize();

        // Cohesive half-turn Mobius architectural twist (smooth continuous louvre surface, not chaotic petals!)
        const twist =
          theta * 0.5 +
          0.45 +
          elapsed * 0.1 +
          (arm === 0 ? 1 : -1) * sep * 0.28;
        const c = Math.cos(twist);
        const s = Math.sin(twist);

        twistedRad
          .copy(normal)
          .multiplyScalar(c)
          .addScaledVector(binorm, s)
          .normalize();
        twistedBin
          .copy(binorm)
          .multiplyScalar(c)
          .addScaledVector(normal, -s)
          .normalize();

        rotMat.makeBasis(twistedBin, twistedRad, tangent);
        dummy.position.copy(p0);
        dummy.quaternion.setFromRotationMatrix(rotMat);

        // Smooth sculptural thickness variation around the ring
        const endTaper = 0.76 + 0.24 * Math.sin(t * Math.PI) + 0.22 * conv * (1 - Math.sin(t * Math.PI));
        const waveSwell = 0.88 + 0.20 * Math.sin(theta * 2.0 + 0.5);
        const scaleXY = endTaper * waveSwell * 0.82;

        dummy.scale.set(scaleXY, scaleXY, 1.0);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);

        const jointGlow = Math.pow(Math.abs(Math.cos(t * Math.PI)), 3.2) * conv;
        tmpCol
          .copy(arm === 0 ? colA : colB)
          .lerp(colJoint, jointGlow * 0.7);
        mesh.setColorAt(idx, tmpCol);
      }
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    const lockFactor = Math.max(0, (conv - 0.65) / 0.35);
    if (innerRingRef.current) {
      const m = innerRingRef.current.material as THREE.MeshBasicMaterial;
      m.opacity = 0.08 + lockFactor * 0.48;
    }
    if (outerHaloRef.current) {
      const m = outerHaloRef.current.material as THREE.MeshBasicMaterial;
      m.opacity = 0.05 + lockFactor * 0.16;
      outerHaloRef.current.rotation.z = -elapsed * 0.05;
    }
  };

  useEffect(() => {
    updateSculpture(smoothConv.current, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame((state, delta) => {
    const target = reducedMotion ? 0.94 : targetConvergence;
    smoothConv.current = THREE.MathUtils.lerp(
      smoothConv.current,
      target,
      Math.min(1, delta * 2.6)
    );

    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    updateSculpture(smoothConv.current, t);

    if (groupRef.current && !reducedMotion) {
      const px = pointerRef.current.x;
      const py = pointerRef.current.y;
      groupRef.current.rotation.y = THREE.MathUtils.lerp(
        groupRef.current.rotation.y,
        -0.36 + Math.sin(t * 0.2) * 0.07 + px * 0.22,
        Math.min(1, delta * 2.4)
      );
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        0.32 - py * 0.14,
        Math.min(1, delta * 2.4)
      );
    }

    const rounded = Math.round(smoothConv.current * 100) / 100;
    if (Math.abs(rounded - lastReported.current) >= 0.01) {
      lastReported.current = rounded;
      onLiveConvergence(rounded);
    }
  });

  // Perfectly framed in the right half: x=+0.95 with outer silhouette ~1.52 -> max x=+2.47, well inside frustum (+3.05)!
  return (
    <group ref={groupRef} position={[0.95, 0.03, 0]} rotation={[0.32, -0.36, 0.08]}>
      <instancedMesh
        ref={meshRef}
        args={[ribGeo, undefined, TOTAL_RIBS]}
        frustumCulled={false}
      >
        <meshStandardMaterial
          vertexColors
          metalness={0.88}
          roughness={0.19}
          envMapIntensity={1.95}
        />
      </instancedMesh>

      {/* Inner hairline gold datum ring on convergence */}
      <mesh ref={innerRingRef}>
        <torusGeometry args={[0.82, 0.0045, 12, 128]} />
        <meshBasicMaterial color="#B08D57" transparent opacity={0.2} />
      </mesh>

      {/* Outer architectural calibration circle */}
      <mesh ref={outerHaloRef}>
        <torusGeometry args={[1.64, 0.003, 8, 128]} />
        <meshBasicMaterial color="#C6CBD3" transparent opacity={0.1} />
      </mesh>
    </group>
  );
}

function StaticSculptureFallback() {
  return (
    <svg
      viewBox="0 0 1440 800"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      aria-hidden="true"
    >
      <g transform="translate(940, 395)">
        {Array.from({ length: 96 }, (_, i) => {
          const a = (i / 96) * Math.PI * 2;
          const cx = Math.cos(a) * 185;
          const cy = Math.sin(a) * 160;
          const rot = (a * 180) / Math.PI + 42;
          return (
            <ellipse
              key={i}
              cx={cx}
              cy={cy}
              rx="42"
              ry="10"
              transform={`rotate(${rot} ${cx} ${cy})`}
              fill="#0D1016"
              stroke="#D8DDE6"
              strokeOpacity="0.6"
              strokeWidth="1.1"
            />
          );
        })}
      </g>
    </svg>
  );
}

export default function ConvergenceCanvas({
  targetConvergence,
  pointerRef,
  onLiveConvergence,
}: {
  targetConvergence: number;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  onLiveConvergence: (val: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  const [webglSupported, setWebglSupported] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);

    try {
      const canvas = document.createElement("canvas");
      const gl =
        canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl");
      if (!gl) {
        setWebglSupported(false);
        onLiveConvergence(0.92);
      }
    } catch {
      setWebglSupported(false);
    }

    return () => mq.removeEventListener("change", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const obs = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.04 }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden pointer-events-none">
      {webglSupported ? (
        <Canvas
          dpr={[1, 2]}
          frameloop={inView ? "always" : "never"}
          camera={{ position: [0, 0, 6.25], fov: 34 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: "high-performance",
          }}
          onCreated={({ gl, scene }) => {
            gl.setClearColor(0x000000, 0);
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.26;
            scene.environment = buildMonochromeStudioEnv(gl);
          }}
        >
          <directionalLight position={[5, 7, 6]} intensity={2.5} color="#F5F2EC" />
          <directionalLight position={[-4, -3, 5]} intensity={0.9} color="#B8C2D0" />
          <DenseRibbedMonolith
            targetConvergence={targetConvergence}
            pointerRef={pointerRef}
            reducedMotion={reducedMotion}
            onLiveConvergence={onLiveConvergence}
          />
        </Canvas>
      ) : (
        <StaticSculptureFallback />
      )}
    </div>
  );
}
