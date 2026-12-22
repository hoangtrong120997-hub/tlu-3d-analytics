"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  ContactShadows,
  Edges,
  Environment,
  Lightformer,
  OrbitControls,
  useContextBridge,
} from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import {
  memo,
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ComponentRef, ReactNode } from "react";
import { MathUtils } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Mesh,
  Object3D,
  RingGeometry,
  Vector3,
} from "three";
import type { Camera, InstancedMesh } from "three";
import type { AnalyticsData } from "../lib/analytics";

type SceneProps = { data: AnalyticsData };
type Point3 = [number, number, number];
type HoverObservation = { label: string; value: string };
type HoverInsight = {
  value: string;
  valueLabel: string;
  summary: string;
  observations: HoverObservation[];
  progress: number;
  progressLabel: string;
};
type HoverInfo = HoverInsight & {
  id: string;
  title: string;
  detail: string;
  position: Point3;
  color: string;
  compactTitle?: string;
  compactDetail?: string;
};
type ActiveHoverInfo = HoverInfo & { scene: number; generation: number };
type LabelRegistration = {
  id: string;
  position: Point3;
  content: ReactNode;
  className: string;
};
type LabelContextValue = {
  register: (label: LabelRegistration) => void;
  unregister: (id: string) => void;
};

type HoverContextValue = {
  scene: number;
  generation: number;
  hoveredId: { current: string | null };
  selectedId: { current: string | null };
  setHover: (info: HoverInfo | null, sourceId: string) => void;
  selectItem: (info: HoverInfo, sourceId: string) => void;
};

const LabelContext = createContext<LabelContextValue | null>(null);
const HoverContext = createContext<HoverContextValue>({
  scene: -1,
  generation: 0,
  hoveredId: { current: null },
  selectedId: { current: null },
  setHover: () => {
    throw new Error("Scene tooltips require a hover layer.");
  },
  selectItem: () => {
    throw new Error("Scene selection requires a selection layer.");
  },
});

const palette = {
  edge: "#94a3b8",
  mint: "#10B981",
  lime: "#38BDF8",
  blue: "#06B6D4",
  peach: "#F43F5E",
  orange: "#F97316",
  amber: "#F59E0B",
  lilac: "#38BDF8",
  grey: "#475569",
};

const hoverBoxGeometry = new RoundedBoxGeometry(1, 1, 1, 3, 0.025);
const hoverCylinderGeometry = new CylinderGeometry(0.5, 0.5, 1, 32, 1, false);
const hoverTaperedCylinderGeometry = new CylinderGeometry(0.32, 0.5, 1, 32, 1, false);
const selectionRingGeometry = new RingGeometry(0.43, 0.5, 48);
const thresholdPlaneGeometry = new RoundedBoxGeometry(9.4, 0.025, 4.1, 3, 0.01);
const pedestalPadGeometry = new RoundedBoxGeometry(1, 1, 1, 3, 0.025);
const correlationNeutralColor = new Color("#334155");
const correlationPositiveStart = new Color("#06B6D4");
const correlationPositiveEnd = new Color("#10B981");
const correlationNegativeStart = new Color("#F97316");
const correlationNegativeEnd = new Color("#F43F5E");

function Label({
  position,
  children,
  className = "",
}: {
  position: Point3;
  children: ReactNode;
  className?: string;
}) {
  const context = useContext(LabelContext);
  const id = useId();

  if (!context) throw new Error("Scene labels require a label layer.");

  const { register, unregister } = context;
  const [x, y, z] = position;
  useEffect(() => {
    register({ id, position: [x, y, z], content: children, className });
    return () => unregister(id);
  }, [children, className, id, register, unregister, x, y, z]);

  return null;
}

function PedestalPad({
  position,
  size,
  color,
}: {
  position: Point3;
  size: Point3;
  color: string;
}) {
  return (
    <mesh
      geometry={pedestalPadGeometry}
      position={position}
      scale={size}
      renderOrder={1}
    >
      <meshPhysicalMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.24}
        roughness={0.22}
        metalness={0.65}
        clearcoat={0.6}
        clearcoatRoughness={0.18}
        transparent
        opacity={0.62}
      />
    </mesh>
  );
}

function HoverBox({
  position,
  size,
  color,
  title,
  detail,
  id = title,
  emissive = color,
  opacity = 1,
  growDelay = 0,
  animateGrow = true,
  growAxis = "y",
  shape = "box",
  footprintScale = 0.62,
  insight,
  compactTitle,
  compactDetail,
}: {
  position: Point3;
  size: Point3;
  color: string;
  title: string;
  detail: string;
  id?: string;
  emissive?: string;
  opacity?: number;
  growDelay?: number;
  animateGrow?: boolean;
  growAxis?: "x" | "y";
  shape?: "box" | "cylinder" | "tapered-cylinder";
  footprintScale?: number;
  insight: HoverInsight;
  compactTitle?: string;
  compactDetail?: string;
}) {
  const { scene, generation, hoveredId, selectedId, setHover, selectItem } =
    useContext(HoverContext);
  const meshRef = useRef<Mesh | null>(null);
  const materialRef = useRef<MeshPhysicalMaterial | null>(null);
  const selectionRingRef = useRef<Mesh | null>(null);
  const selectionRingMaterialRef = useRef<MeshBasicMaterial | null>(null);
  const growth = useRef(animateGrow ? 0.001 : 1);
  const elapsed = useRef(0);
  const hoverLift = useRef(0);
  const ringElapsed = useRef(0);
  const baseColor = useMemo(() => new Color(color).multiplyScalar(0.52), [color]);
  const dimColor = useMemo(() => new Color("#17212e"), []);
  const scopedId = `${scene}:${generation}:${id}`;
  const initialGrowth = animateGrow ? 0.001 : 1;
  const ringScale =
    (growAxis === "x" ? size[2] : Math.max(size[0], size[2])) * footprintScale * 1.35;
  const createHoverInfo = (point: Vector3): HoverInfo => ({
    ...insight,
    id,
    title,
    detail,
    position: [point.x, point.y, point.z],
    color,
    compactTitle,
    compactDetail,
  });

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    const material = materialRef.current;
    if (!mesh || !material) return;

    if (animateGrow && growth.current < 0.999) {
      elapsed.current += Math.min(delta, 0.05);
      const target = MathUtils.clamp((elapsed.current - growDelay) / 0.62, 0, 1);
      growth.current = MathUtils.lerp(growth.current, target, Math.min(1, delta * 9));
    }

    const focusedId = selectedId.current ?? hoveredId.current;
    const isFocused = focusedId === scopedId;
    const hasFocused = focusedId?.startsWith(`${scene}:${generation}:`) ?? false;
    if (growAxis === "x") {
      const barWidth = size[0] * growth.current;
      mesh.scale.x = barWidth;
      mesh.scale.y = size[1] * footprintScale;
      mesh.scale.z = size[2] * footprintScale;
      mesh.position.x = position[0] - size[0] / 2 + barWidth / 2;
      mesh.position.y = position[1];
    } else {
      const barHeight = size[1] * growth.current;
      mesh.scale.x = size[0] * footprintScale;
      mesh.scale.y = barHeight;
      mesh.scale.z = size[2] * footprintScale;
      mesh.position.x = position[0];
      mesh.position.y = position[1] - size[1] / 2 + barHeight / 2;
    }
    hoverLift.current = MathUtils.lerp(
      hoverLift.current,
      isFocused ? 0.1 : 0,
      Math.min(1, delta * 10),
    );
    mesh.position.y += hoverLift.current;
    material.color.lerpColors(baseColor, dimColor, hasFocused && !isFocused ? 0.48 : 0);
    material.emissiveIntensity = MathUtils.lerp(
      material.emissiveIntensity,
      isFocused ? 0.42 : hasFocused ? 0.018 : 0.045,
      Math.min(1, delta * 8),
    );

    const selectionRing = selectionRingRef.current;
    const ringMaterial = selectionRingMaterialRef.current;
    if (selectionRing && ringMaterial) {
      const isSelected = selectedId.current === scopedId;
      selectionRing.visible = isSelected;
      selectionRing.position.y =
        position[1] - size[1] / 2 + 0.025 + (isFocused ? hoverLift.current : 0);
      if (isSelected) {
        ringElapsed.current += Math.min(delta, 0.05);
        const pulse = (Math.sin(ringElapsed.current * 2.2) + 1) / 2;
        const scale = ringScale * (0.96 + pulse * 0.1);
        selectionRing.scale.set(scale, scale, scale);
        ringMaterial.opacity = 0.65 + pulse * 0.28;
      }
    }
  });

  return (
    <group>
      <mesh
        ref={meshRef}
        position={position}
        scale={[
          size[0] * (growAxis === "x" ? 1 : footprintScale),
          size[1] * (growAxis === "x" ? footprintScale : initialGrowth),
          size[2] * footprintScale,
        ]}
        onPointerOver={(event) => {
          event.stopPropagation();
          setHover(createHoverInfo(event.point), id);
        }}
        onPointerOut={() => {
          setHover(null, id);
        }}
        onClick={(event) => {
          event.stopPropagation();
          selectItem(createHoverInfo(event.point), id);
        }}
      >
        <primitive
          object={
            shape === "cylinder"
              ? hoverCylinderGeometry
              : shape === "tapered-cylinder"
                ? hoverTaperedCylinderGeometry
                : hoverBoxGeometry
          }
          attach="geometry"
        />
        <meshPhysicalMaterial
          ref={materialRef}
          color={baseColor}
          emissive={emissive}
          emissiveIntensity={0.045}
          roughness={0.22}
          metalness={0.65}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
          transparent={opacity < 1}
          opacity={opacity}
        />
      </mesh>
      <mesh
        ref={selectionRingRef}
        position={[position[0], position[1] - size[1] / 2 + 0.025, position[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[ringScale, ringScale, ringScale]}
        visible={false}
        raycast={() => null}
      >
        <primitive object={selectionRingGeometry} attach="geometry" />
        <meshBasicMaterial
          ref={selectionRingMaterialRef}
          color={color}
          transparent
          opacity={0.85}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function AxisTicks({
  values,
  position,
  yForValue,
  formatValue,
}: {
  values: number[];
  position: [number, number];
  yForValue: (value: number) => number;
  formatValue: (value: number) => string;
}) {
  const [x, z] = position;
  const firstY = yForValue(values[0]);
  const lastY = yForValue(values[values.length - 1]);
  return (
    <group>
      <mesh position={[x, (firstY + lastY) / 2, z]}>
        <boxGeometry args={[0.012, lastY - firstY, 0.012]} />
        <meshBasicMaterial color="#64748b" transparent opacity={0.5} />
      </mesh>
      {values.map((value) => {
        const y = yForValue(value);
        return (
          <group key={value}>
            <mesh position={[x + 0.1, y, z]}>
              <boxGeometry args={[0.2, 0.012, 0.012]} />
              <meshBasicMaterial color="#94a3b8" transparent opacity={0.62} />
            </mesh>
            <Label position={[x - 0.24, y, z]} className="scene-axis-label">
              {formatValue(value)}
            </Label>
          </group>
        );
      })}
    </group>
  );
}

function PulseRing({
  position,
  color,
  radius = 0.74,
}: {
  position: Point3;
  color: string;
  radius?: number;
}) {
  const meshRef = useRef<Mesh | null>(null);
  const materialRef = useRef<MeshBasicMaterial | null>(null);
  const elapsed = useRef(0);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    const material = materialRef.current;
    if (!mesh || !material) return;
    elapsed.current += delta;
    const pulse = (Math.sin(elapsed.current * 2.2) + 1) / 2;
    const scale = 0.86 + pulse * 0.28;
    mesh.scale.set(scale, scale, scale);
    material.opacity = 0.24 + pulse * 0.44;
  });

  return (
    <mesh
      ref={meshRef}
      position={[position[0], 0.018, position[2]]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      <ringGeometry args={[radius * 0.82, radius, 48]} />
      <meshBasicMaterial
        ref={materialRef}
        color={color}
        transparent
        opacity={0.5}
        side={DoubleSide}
        toneMapped={false}
      />
    </mesh>
  );
}

type OverlayElements = {
  labels: Map<string, HTMLDivElement>;
  tooltip: HTMLDivElement | null;
};

function placeOverlayElement(
  element: HTMLDivElement,
  position: Point3,
  vector: Vector3,
  camera: Camera,
  width: number,
  height: number,
  tooltip = false,
) {
  vector.set(...position).project(camera);
  element.style.display = vector.z > 1 ? "none" : "block";
  const anchor = tooltip ? "translate(-50%, calc(-100% - 12px))" : "translate(-50%, -50%)";
  const pixelX = Math.round(((vector.x + 1) * width) / 2);
  const pixelY = Math.round(((1 - vector.y) * height) / 2);
  element.style.transform =
    `translate3d(${pixelX}px, ${pixelY}px, 0) ${anchor}`;
}

function setOverlayLabelElement(
  elements: OverlayElements,
  labelId: string,
  element: HTMLDivElement | null,
) {
  if (element) elements.labels.set(labelId, element);
  else elements.labels.delete(labelId);
}

function setOverlayTooltipElement(elements: OverlayElements, element: HTMLDivElement | null) {
  elements.tooltip = element;
}

function SceneProjection({
  labels,
  hovered,
  elements,
}: {
  labels: LabelRegistration[];
  hovered: HoverInfo | null;
  elements: React.RefObject<OverlayElements>;
}) {
  const { camera, size } = useThree();
  const vector = useMemo(() => new Vector3(), []);

  useFrame(() => {
    for (const label of labels) {
      const element = elements.current.labels.get(label.id);
      if (!element) continue;
      placeOverlayElement(element, label.position, vector, camera, size.width, size.height);
    }
    const tooltip = elements.current.tooltip;
    if (!tooltip || !hovered) return;
    placeOverlayElement(tooltip, hovered.position, vector, camera, size.width, size.height, true);
  });

  return null;
}

function SceneOverlay({
  labels,
  hovered,
  elements,
}: {
  labels: LabelRegistration[];
  hovered: HoverInfo | null;
  elements: React.RefObject<OverlayElements>;
}) {
  return (
    <div className="scene-html-overlay" aria-hidden="true">
      {labels.map((label) => (
        <div
          className={`scene-html-label ${label.className}`}
          key={label.id}
          ref={(element) => {
            setOverlayLabelElement(elements.current, label.id, element);
          }}
        >
          {label.content}
        </div>
      ))}
      {hovered && (
        <div
          className="scene-tooltip"
          ref={(element) => {
            setOverlayTooltipElement(elements.current, element);
          }}
        >
          <strong>{hovered.title}</strong>
          {hovered.detail}
        </div>
      )}
    </div>
  );
}

function Stage() {
  return (
    <>
      <mesh position={[0, 0, 0]} receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial color="#080f18" roughness={0.88} metalness={0.22} />
      </mesh>
      <pointLight position={[0, 0.38, 0]} color="#0E7490" intensity={0.65} distance={11} decay={2} />
      <group position={[0, 0.012, 0]}>
        <mesh position={[0, 0, -4.35]}>
          <boxGeometry args={[10.5, 0.012, 0.012]} />
          <meshBasicMaterial color="#0E7490" transparent opacity={0.22} />
        </mesh>
        <mesh position={[0, 0, 4.35]}>
          <boxGeometry args={[10.5, 0.012, 0.012]} />
          <meshBasicMaterial color="#0E7490" transparent opacity={0.22} />
        </mesh>
        <mesh position={[-5.25, 0, 0]}>
          <boxGeometry args={[0.012, 0.012, 8.7]} />
          <meshBasicMaterial color="#14B8A6" transparent opacity={0.16} />
        </mesh>
        <mesh position={[5.25, 0, 0]}>
          <boxGeometry args={[0.012, 0.012, 8.7]} />
          <meshBasicMaterial color="#14B8A6" transparent opacity={0.16} />
        </mesh>
      </group>
      <ContactShadows
        position={[0, 0.005, 0]}
        opacity={0.22}
        scale={11}
        blur={2.8}
        far={3.5}
        resolution={256}
        color="#050810"
      />
    </>
  );
}

function StageGrid() {
  return (
    <group position={[0, 0.012, 0]}>
      {Array.from({ length: 17 }, (_, index) => (
        <mesh key={`x-${index}`} position={[-5.2 + index * 0.65, 0, 0]}>
          <boxGeometry args={[0.006, 0.006, 8.4]} />
          <meshBasicMaterial color="#0E7490" transparent opacity={0.12} />
        </mesh>
      ))}
      {Array.from({ length: 13 }, (_, index) => (
        <mesh key={`z-${index}`} position={[0, 0, -3.9 + index * 0.65]}>
          <boxGeometry args={[10.4, 0.006, 0.006]} />
          <meshBasicMaterial color="#14B8A6" transparent opacity={0.1} />
        </mesh>
      ))}
    </group>
  );
}

function SceneOne({ data }: SceneProps) {
  return (
    <group>
      <Stage />
      <StageGrid />
      <AxisTicks
        values={[0, 2, 4, 6, 8, 10]}
        position={[-5.05, -3.65]}
        yForValue={(value) => 0.04 + value * 0.42}
        formatValue={(value) => `${value}%`}
      />
      {data.top10_fail.map((item, index) => {
        const x = (index % 5 - 2) * 1.85;
        const z = index < 5 ? 1.35 : -2;
        const failRate = item.ty_le_truot * 100;
        const height = failRate * 0.42;
        const color = index < 3 ? palette.peach : index < 6 ? palette.orange : palette.amber;
        return (
          <group key={item.ma_hp}>
            {index === 0 && (
              <>
                <PedestalPad position={[x, 0.02, z]} size={[0.78, 0.035, 0.78]} color={color} />
                <PedestalPad
                  position={[x, height + 0.07, z]}
                  size={[0.7, 0.025, 0.7]}
                  color={color}
                />
              </>
            )}
            <HoverBox
              position={[x, height / 2 + 0.04, z]}
              size={[1.08, height, 1.06]}
              color={color}
              title={`${index + 1}. ${item.ma_hp} · ${(item.ty_le_truot * 100).toFixed(1)}%`}
              detail={`${item.ten_hp} · Điểm TB ${item.diem_tb.toFixed(2)} · ${item.loai_hp}`}
              growDelay={index * 0.045}
              compactTitle={item.ma_hp}
              compactDetail={`${(item.ty_le_truot * 100).toFixed(1)}%`}
              insight={{
                value: `${(item.ty_le_truot * 100).toFixed(1)}%`,
                valueLabel: `Tỷ lệ trượt · hạng #${index + 1}/10`,
                summary: `${item.ma_hp} — ${item.ten_hp} có tỷ lệ trượt ${(item.ty_le_truot * 100).toFixed(1)}%.`,
                observations: [
                  { label: "Điểm TB", value: item.diem_tb.toFixed(3) },
                  { label: "Mã học phần", value: item.ma_hp },
                  { label: "Khối kiến thức", value: item.loai_hp },
                  { label: "Xếp hạng", value: `#${index + 1} / 10` },
                ],
                progress: item.ty_le_truot * 100,
                progressLabel: "Tỷ lệ trượt",
              }}
            />
            <Label position={[x, height + 0.42, z]} className="scene-value-pill">
              {(item.ty_le_truot * 100).toFixed(1)}%
            </Label>
            <Label position={[x, 0.015, z + 0.62]} className="scene-label-foot">
              <strong>{item.ma_hp}</strong>
            </Label>
          </group>
        );
      })}
      <PulseRing position={[-3.7, 0, 1.35]} color={palette.peach} radius={0.58} />
    </group>
  );
}

function SceneTwo({ data }: SceneProps) {
  const thresholdY = 0.3;
  const gpaHeight = (gpa: number) => Math.max(0.08, (gpa - 2) * 6.2);
  const spacing = 1.78;
  return (
    <group>
      <Stage />
      <StageGrid />
      <mesh position={[0, thresholdY, 0]} renderOrder={1}>
        <primitive object={thresholdPlaneGeometry} attach="geometry" />
        <meshStandardMaterial
          color={palette.blue}
          emissive={palette.blue}
          emissiveIntensity={0.16}
          transparent
          opacity={0.3}
          depthWrite={false}
          metalness={0.65}
          roughness={0.22}
          side={DoubleSide}
        />
        <Edges threshold={15} color={palette.blue} />
      </mesh>
      <AxisTicks
        values={[2, 2.2, 2.4, 2.6, 2.8]}
        position={[-4.85, -2.55]}
        yForValue={(value) => thresholdY + (value - 2) * 6.2}
        formatValue={(value) => value.toFixed(1)}
      />
      <Label position={[4.5, thresholdY + 0.22, 1.9]} className="scene-threshold-label">
        GPA 2.0
      </Label>
      {data.by_major.map((item, index) => {
        const x = (index - 2) * spacing;
        const height = gpaHeight(item.gpa_4_tb);
        const color =
          item.gpa_4_tb < 2.4
            ? palette.peach
            : item.gpa_4_tb < 2.6
              ? palette.amber
              : palette.mint;
        return (
          <group key={item.nganh}>
            <PedestalPad
              position={[x, thresholdY - 0.025, 0]}
              size={[0.74, 0.035, 0.82]}
              color={color}
            />
            {item.nganh === "Trí tuệ nhân tạo" && (
              <PedestalPad
                position={[x, thresholdY + height + 0.035, 0]}
                size={[0.68, 0.025, 0.68]}
                color={color}
              />
            )}
            <HoverBox
              position={[x, thresholdY + height / 2, 0]}
              size={[0.94, height, 0.94]}
              color={color}
              shape="cylinder"
              title={item.nganh}
              detail={`GPA ${item.gpa_4_tb.toFixed(3)} · ${item.so_sv} sinh viên · Cảnh báo ${(item.ty_le_canh_bao * 100).toFixed(1)}% · Tự học ${item.tu_hoc_tb.toFixed(1)}h/tuần`}
              growDelay={index * 0.08}
              insight={{
                value: item.gpa_4_tb.toFixed(2),
                valueLabel: "GPA trung bình · thang 4",
                summary: `${item.nganh} có GPA trung bình ${item.gpa_4_tb.toFixed(3)} trên ${item.so_sv.toLocaleString("vi-VN")} sinh viên.`,
                observations: [
                  { label: "Số sinh viên", value: item.so_sv.toLocaleString("vi-VN") },
                  { label: "GPA trung bình", value: item.gpa_4_tb.toFixed(3) },
                  { label: "Tự học TB", value: `${item.tu_hoc_tb.toFixed(3)} giờ/tuần` },
                  { label: "Tỷ lệ cảnh báo", value: `${(item.ty_le_canh_bao * 100).toFixed(1)}%` },
                ],
                progress: (item.gpa_4_tb / 4) * 100,
                progressLabel: "GPA · thang 4",
              }}
            />
            <Label position={[x, thresholdY + height + 0.34, 0]} className="scene-value-pill">
              {item.gpa_4_tb.toFixed(2)}
            </Label>
            <Label position={[x, 0.04, 1.35]} className="scene-label-foot">
              {item.nganh === "Mạng máy tính và TTDL"
                ? "Mạng & TTDL"
                : item.nganh.replace("Công nghệ thông tin", "CNTT").replace("Khoa học máy tính", "KHMT").replace("Hệ thống thông tin", "HTTT").replace("Trí tuệ nhân tạo", "AI")}
            </Label>
            {item.nganh === "Trí tuệ nhân tạo" && (
              <PulseRing position={[x, 0, 0]} color={color} radius={0.82} />
            )}
          </group>
        );
      })}
    </group>
  );
}

function createRibbonGeometry(
  values: number[],
  heightForValue: (value: number) => number,
  zStart: number,
  zEnd: number,
) {
  const curve = new CatmullRomCurve3(
    values.map(
      (value, index) =>
        new Vector3(
          -4 + index * (8 / (values.length - 1)),
          heightForValue(value),
          (zStart + zEnd) / 2,
        ),
    ),
  );
  const segments = (values.length - 1) * 8;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let index = 0; index <= segments; index += 1) {
    const point = curve.getPoint(index / segments);
    positions.push(point.x, point.y, zStart, point.x, point.y, zEnd);
  }
  for (let index = 0; index < segments; index += 1) {
    const start = index * 2;
    indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, curve };
}

function SceneThree({ data }: SceneProps) {
  const { scoreRibbon, passRibbon } = useMemo(() => {
    const scores = data.by_semester.map((item) => item.diem_tb);
    const passRates = data.by_semester.map((item) => item.ty_le_qua);
    const scoreMin = Math.min(...scores);
    const scoreRange = Math.max(...scores) - scoreMin || 1;
    const passMin = Math.min(...passRates);
    const passRange = Math.max(...passRates) - passMin || 1;
    return {
      scoreRibbon: createRibbonGeometry(
        scores,
        (value) => 0.28 + ((value - scoreMin) / scoreRange) * 1.2,
        -1.05,
        -0.08,
      ),
      passRibbon: createRibbonGeometry(
        passRates,
        (value) => 0.28 + ((value - passMin) / passRange) * 1.2,
        0.08,
        1.05,
      ),
    };
  }, [data]);
  useEffect(
    () => () => {
      scoreRibbon.geometry.dispose();
      passRibbon.geometry.dispose();
    },
    [passRibbon.geometry, scoreRibbon.geometry],
  );
  const latestScorePoint = scoreRibbon.curve.getPoint(1);
  return (
    <group>
      <Stage />
      <StageGrid />
      <mesh geometry={scoreRibbon.geometry} receiveShadow>
        <meshStandardMaterial
          color={palette.mint}
          emissive="#064e3b"
          emissiveIntensity={0.12}
          roughness={0.34}
          metalness={0.12}
          side={DoubleSide}
        />
        <Edges threshold={22} color={palette.edge} />
      </mesh>
      <mesh geometry={passRibbon.geometry} receiveShadow>
        <meshStandardMaterial
          color={palette.blue}
          emissive="#164e63"
          emissiveIntensity={0.14}
          roughness={0.34}
          metalness={0.12}
          side={DoubleSide}
        />
        <Edges threshold={22} color="#67e8f9" />
      </mesh>
      <mesh>
        <tubeGeometry args={[scoreRibbon.curve, 64, 0.025, 8, false]} />
        <meshStandardMaterial color={palette.lime} emissive={palette.lime} emissiveIntensity={0.5} />
      </mesh>
      <mesh>
        <tubeGeometry args={[passRibbon.curve, 64, 0.025, 8, false]} />
        <meshStandardMaterial color={palette.blue} emissive={palette.blue} emissiveIntensity={0.38} />
      </mesh>
      {data.by_semester.map((item, index) => {
        const amount = index / (data.by_semester.length - 1);
        const scorePoint = scoreRibbon.curve.getPoint(amount);
        const passPoint = passRibbon.curve.getPoint(amount);
        return (
          <group key={item.hoc_ky}>
            <HoverBox
              id={`${item.hoc_ky}-score`}
              position={[scorePoint.x, scorePoint.y + 0.04, scorePoint.z]}
              size={[0.2, 0.2, 0.2]}
              color={palette.lime}
              animateGrow={false}
              title={item.hoc_ky.replace("_", " · ")}
              detail={`Điểm TB ${item.diem_tb.toFixed(4)}`}
              insight={{
                value: item.diem_tb.toFixed(2),
                valueLabel: "Điểm trung bình · thang 10",
                summary: `${item.hoc_ky.replace("_", " · ")} có điểm trung bình ${item.diem_tb.toFixed(4)}.`,
                observations: [
                  { label: "Học kỳ", value: item.hoc_ky.replace("_", " · ") },
                  { label: "Điểm TB", value: item.diem_tb.toFixed(4) },
                  { label: "Tỷ lệ qua môn", value: `${(item.ty_le_qua * 100).toFixed(2)}%` },
                ],
                progress: (item.diem_tb / 10) * 100,
                progressLabel: "Điểm TB · thang 10",
              }}
            />
            <HoverBox
              id={`${item.hoc_ky}-pass-rate`}
              position={[passPoint.x, passPoint.y + 0.04, passPoint.z]}
              size={[0.2, 0.2, 0.2]}
              color={palette.blue}
              animateGrow={false}
              title={item.hoc_ky.replace("_", " · ")}
              detail={`Tỷ lệ qua môn ${(item.ty_le_qua * 100).toFixed(2)}%`}
              insight={{
                value: `${(item.ty_le_qua * 100).toFixed(2)}%`,
                valueLabel: "Tỷ lệ qua môn",
                summary: `${item.hoc_ky.replace("_", " · ")} có tỷ lệ qua môn ${(item.ty_le_qua * 100).toFixed(2)}%.`,
                observations: [
                  { label: "Học kỳ", value: item.hoc_ky.replace("_", " · ") },
                  { label: "Tỷ lệ qua môn", value: `${(item.ty_le_qua * 100).toFixed(2)}%` },
                  { label: "Điểm TB", value: item.diem_tb.toFixed(4) },
                ],
                progress: item.ty_le_qua * 100,
                progressLabel: "Tỷ lệ qua môn",
              }}
            />
            <Label position={[scorePoint.x, 0.04, 1.55]}>{item.hoc_ky.slice(0, 4) + " HK" + item.hoc_ky.slice(-1)}</Label>
          </group>
        );
      })}
      <Label position={[0, 2.35, -0.65]}>ĐIỂM TRUNG BÌNH / 10</Label>
      <Label position={[0, 2.35, 0.65]}>TỶ LỆ QUA MÔN</Label>
      <Label position={[0, 0.2, 2.9]}>8 HỌC KỲ · SỐ LIỆU CHÍNH XÁC KHI DI CHUỘT</Label>
      <PulseRing position={[latestScorePoint.x, 0, latestScorePoint.z]} color={palette.mint} />
    </group>
  );
}

function SceneFour({ data }: SceneProps) {
  const workGroups = ["Không", "Dưới 10h/tuần", "10-20h/tuần", "Trên 20h/tuần"] as const;
  const width = 1.52;
  const highest = data.study_vs_work
    .flatMap((row, rowIndex) =>
      workGroups.map((work, columnIndex) => ({
        gpa: row[work],
        x: (columnIndex - 1.5) * 1.9,
        z: (rowIndex - 1.5) * 1.8,
      })),
    )
    .reduce((current, candidate) => candidate.gpa > current.gpa ? candidate : current);
  return (
    <group>
      <Stage />
      <StageGrid />
      <PedestalPad
        position={[highest.x, 0.025, highest.z]}
        size={[1.58, 0.05, 1.58]}
        color={palette.mint}
      />
      {data.study_vs_work.map((row, rowIndex) =>
        workGroups.map((work, columnIndex) => {
          const gpa = row[work];
          const height = 0.35 + Math.max(0, gpa - 1) * 2.25;
          const x = (columnIndex - 1.5) * 1.9;
          const z = (rowIndex - 1.5) * 1.8;
          const color = gpa < 2 ? palette.peach : gpa < 2.5 ? palette.amber : palette.mint;
          return (
            <group key={`${row.nhom_tu_hoc}-${work}`}>
              <HoverBox
                id={`${row.nhom_tu_hoc}-${work}`}
                position={[x, height / 2 + 0.05, z]}
                size={[width, height, width]}
                color={color}
                title={`GPA ${gpa.toFixed(2)}`}
                detail={`Tự học: ${row.nhom_tu_hoc} · Làm thêm: ${work}`}
                growDelay={(rowIndex * 4 + columnIndex) * 0.018}
                insight={{
                  value: gpa.toFixed(2),
                  valueLabel: "GPA trung bình · thang 4",
                  summary: `Nhóm ${row.nhom_tu_hoc} tự học và ${work.toLowerCase()} làm thêm có GPA trung bình ${gpa.toFixed(2)}.`,
                  observations: [
                    { label: "Tự học", value: row.nhom_tu_hoc },
                    { label: "Làm thêm", value: work },
                    { label: "GPA", value: gpa.toFixed(2) },
                  ],
                  progress: (gpa / 4) * 100,
                  progressLabel: "GPA · thang 4",
                }}
              />
              <Label position={[x, height + 0.22, z]} className="scene-value-pill">
                {gpa.toFixed(2)}
              </Label>
            </group>
          );
        }),
      )}
      {data.study_vs_work.map((row, index) => (
        <Label key={row.nhom_tu_hoc} position={[-4.6, 0.04, (index - 1.5) * 1.8]}>
          {row.nhom_tu_hoc}
        </Label>
      ))}
      {workGroups.map((work, index) => (
        <Label key={work} position={[(index - 1.5) * 1.9, 0.04, 3.55]}>
          {work.replace("/tuần", "")}
        </Label>
      ))}
      <Label position={[0, 0.2, -3.8]}>TỰ HỌC / TUẦN</Label>
      <Label position={[0, 0.2, 4.05]}>LÀM THÊM / TUẦN</Label>
      <PulseRing position={[highest.x, 0, highest.z]} color={palette.mint} />
    </group>
  );
}

const factorLabels: Record<string, string> = {
  gpa_4: "GPA / 4",
  gpa_10: "GPA / 10",
  so_mon_no: "Môn nợ",
  vang_tb: "Vắng TB",
  diem_dau_vao: "Đầu vào",
  gio_tu_hoc_tuan: "Tự học",
  gio_game_mxh_ngay: "Game / MXH",
  gio_ngu_dem: "Ngủ đêm",
};

const factorAxisLabels: Record<string, string> = {
  gpa_4: "GPA4",
  gpa_10: "GPA10",
  so_mon_no: "Nợ",
  vang_tb: "Vắng",
  diem_dau_vao: "Đầu vào",
  gio_tu_hoc_tuan: "Tự học",
  gio_game_mxh_ngay: "Game/MXH",
  gio_ngu_dem: "Giấc ngủ",
};

function correlationColor(value: number) {
  const color = new Color();
  if (value > 0) {
    color.copy(correlationPositiveStart).lerp(correlationPositiveEnd, MathUtils.clamp(value, 0, 1));
  } else if (value < 0) {
    color.copy(correlationNegativeStart).lerp(
      correlationNegativeEnd,
      MathUtils.clamp(Math.abs(value), 0, 1),
    );
  } else {
    color.copy(correlationNeutralColor);
  }
  return `#${color.getHexString()}`;
}

function SceneFive({ data }: SceneProps) {
  const correlationMatrix = data.corr_matrix;
  const factors = useMemo(
    () => Object.keys(correlationMatrix) as (keyof typeof correlationMatrix)[],
    [correlationMatrix],
  );
  const spacing = 0.98;
  const cells = useMemo(
    () =>
      factors.flatMap((rowKey, rowIndex) =>
        factors.map((columnKey, columnIndex) => {
          const correlation = correlationMatrix[rowKey][columnKey];
          const height = (0.1 + Math.abs(correlation) * 0.72) * 1.6;
          return {
            id: `${rowKey}-${columnKey}`,
            rowKey,
            columnKey,
            correlation,
            height,
            x: (columnIndex - 3.5) * spacing,
            z: (rowIndex - 3.5) * spacing,
          };
        }),
      ),
    [correlationMatrix, factors],
  );
  const boxGeometry = useMemo(
    () => new RoundedBoxGeometry(0.48, 1, 0.48, 3, 0.025),
    [],
  );
  const material = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: "#ffffff",
        vertexColors: false,
        roughness: 0.22,
        metalness: 0.65,
        clearcoat: 0.6,
        clearcoatRoughness: 0.18,
      }),
    [],
  );
  const instanceRef = useRef<InstancedMesh | null>(null);
  const transform = useMemo(() => new Object3D(), []);
  const selectionRingRef = useRef<Mesh | null>(null);
  const selectionRingMaterialRef = useRef<MeshBasicMaterial | null>(null);
  const lastHoveredCell = useRef<(typeof cells)[number] | null>(null);
  const growth = useRef<number[]>([]);
  const elapsed = useRef(0);
  const lastVisualHover = useRef<string | null>(null);
  const { scene, generation, hoveredId, selectedId, setHover, selectItem } =
    useContext(HoverContext);
  const cellsById = useMemo(() => new Map(cells.map((cell) => [cell.id, cell])), [cells]);
  const cellColors = useMemo(
    () => cells.map((cell) => new Color(correlationColor(cell.correlation))),
    [cells],
  );
  const fadedColors = useMemo(
    () => cellColors.map((color) => color.clone().multiplyScalar(0.3)),
    [cellColors],
  );
  const scratchColor = useMemo(() => new Color(), []);
  const standoutCell = useMemo(
    () =>
      cells
        .filter((cell) => cell.rowKey !== cell.columnKey)
        .reduce((best, cell) =>
          Math.abs(cell.correlation) > Math.abs(best.correlation) ? cell : best,
        ),
    [cells],
  );

  useLayoutEffect(() => {
    const mesh = instanceRef.current;
    if (!mesh) return;

    elapsed.current = 0;
    growth.current = cells.map(() => 0.001);
    cells.forEach((cell, index) => {
      transform.position.set(cell.x, cell.height / 2 + 0.03, cell.z);
      transform.scale.set(1, cell.height, 1);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
      mesh.setColorAt(index, cellColors[index]);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    mesh.computeBoundingSphere();
    cells.forEach((cell, index) => {
      const height = cell.height * growth.current[index];
      transform.position.set(cell.x, height / 2 + 0.03, cell.z);
      transform.scale.set(1, height, 1);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    });
    lastVisualHover.current = null;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [cellColors, cells, transform]);

  useFrame((_, delta) => {
    const mesh = instanceRef.current;
    if (!mesh) return;
    const hoverPrefix = `${scene}:${generation}:`;
    const scopedSelectedId = selectedId.current;
    const cellSelectedId = scopedSelectedId?.startsWith(hoverPrefix)
      ? scopedSelectedId.slice(hoverPrefix.length)
      : null;
    const scopedHoverId = hoveredId.current;
    const cellHoveredId = scopedHoverId?.startsWith(hoverPrefix)
      ? scopedHoverId.slice(hoverPrefix.length)
      : null;
    const activeCellId = cellSelectedId ?? cellHoveredId;
    const hoverChanged = activeCellId !== lastVisualHover.current;
    const isGrowing = growth.current.some((value) => value < 0.999);
    const selectionRing = selectionRingRef.current;
    const ringMaterial = selectionRingMaterialRef.current;
    const selectedCell = cellSelectedId ? cellsById.get(cellSelectedId) : undefined;
    if (selectionRing && ringMaterial) {
      selectionRing.visible = Boolean(selectedCell);
      if (selectedCell) {
        selectionRing.position.set(selectedCell.x, 0.025, selectedCell.z);
        elapsed.current += Math.min(delta, 0.05);
        const pulse = (Math.sin(elapsed.current * 2.2) + 1) / 2;
        const scale = 0.72 * (0.96 + pulse * 0.1);
        selectionRing.scale.set(scale, scale, scale);
        ringMaterial.opacity = 0.65 + pulse * 0.28;
      }
    }
    if (!hoverChanged && !isGrowing) return;

    if (isGrowing) {
      elapsed.current += Math.min(delta, 0.05);
      cells.forEach((cell, index) => {
        const target = MathUtils.clamp((elapsed.current - index * 0.008) / 0.58, 0, 1);
        growth.current[index] = MathUtils.lerp(
          growth.current[index],
          target,
          Math.min(1, delta * 9),
        );
        const height = cell.height * growth.current[index];
        transform.position.set(cell.x, height / 2 + 0.03, cell.z);
        transform.scale.set(1, height, 1);
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }

    if (hoverChanged) {
      cells.forEach((cell, index) => {
        const color =
          activeCellId && cell.id !== activeCellId ? fadedColors[index] : cellColors[index];
        scratchColor.copy(color);
        mesh.setColorAt(index, scratchColor);
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      });
      lastVisualHover.current = activeCellId;
    }
  });

  useEffect(
    () => () => {
      boxGeometry.dispose();
      material.dispose();
    },
    [boxGeometry, material],
  );

  function createCellHoverInfo(cell: (typeof cells)[number], point: Vector3): HoverInfo {
    const value = cell.correlation;
    const direction = value > 0 ? "cùng chiều" : value < 0 ? "ngược chiều" : "gần 0";
    return {
      id: cell.id,
      title: `${factorLabels[cell.rowKey]} × ${factorLabels[cell.columnKey]}`,
      detail: `Hệ số tương quan: ${value.toFixed(2)} · ${direction}`,
      position: [point.x, point.y, point.z],
      color: correlationColor(value),
      value: `${value > 0 ? "+" : ""}${value.toFixed(2)}`,
      valueLabel: `Tương quan · ${direction}`,
      summary: `${factorLabels[cell.rowKey]} và ${factorLabels[cell.columnKey]} có hệ số tương quan ${value.toFixed(2)} (${direction}); đây không phải kết luận nhân quả.`,
      observations: [
        { label: "Yếu tố hàng", value: factorLabels[cell.rowKey] },
        { label: "Yếu tố cột", value: factorLabels[cell.columnKey] },
        { label: "Hệ số Pearson", value: value.toFixed(2) },
      ],
      progress: Math.abs(value) * 100,
      progressLabel: "Độ lớn tương quan",
    };
  }

  function handleCellHover(event: ThreeEvent<PointerEvent>) {
    if (event.instanceId === undefined) return;
    const cell = cells[event.instanceId];
    if (!cell) return;
    event.stopPropagation();
    lastHoveredCell.current = cell;
    setHover(createCellHoverInfo(cell, event.point), cell.id);
  }

  function handleCellSelect(event: ThreeEvent<MouseEvent>) {
    if (event.instanceId === undefined) return;
    const cell = cells[event.instanceId];
    if (!cell) return;
    event.stopPropagation();
    lastHoveredCell.current = cell;
    selectItem(createCellHoverInfo(cell, event.point), cell.id);
  }

  return (
    <group>
      <Stage />
      <StageGrid />
      <PedestalPad
        position={[standoutCell.x, 0.0125, standoutCell.z]}
        size={[0.82, 0.035, 0.82]}
        color={correlationColor(standoutCell.correlation)}
      />
      <instancedMesh
        ref={instanceRef}
        args={[boxGeometry, material, cells.length]}
        onPointerOver={handleCellHover}
        onPointerMove={handleCellHover}
        onClick={handleCellSelect}
        onPointerOut={() => {
          const cell = lastHoveredCell.current;
          if (!cell) return;
          setHover(null, cell.id);
          lastHoveredCell.current = null;
        }}
      />
      <mesh
        ref={selectionRingRef}
        position={[0, 0.025, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.72, 0.72, 0.72]}
        visible={false}
        raycast={() => undefined}
      >
        <primitive object={selectionRingGeometry} attach="geometry" />
        <meshBasicMaterial
          ref={selectionRingMaterialRef}
          color={palette.blue}
          transparent
          opacity={0.85}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {factors.map((factor, index) => (
        <Label
          key={`row-${factor}`}
          position={[-4.75, 0.04, (index - 3.5) * spacing]}
          className="scene-matrix-axis"
        >
          {factorAxisLabels[factor]}
        </Label>
      ))}
      {factors.map((factor, index) => (
        <Label
          key={`col-${factor}`}
          position={[(index - 3.5) * spacing, 0.04, 4.55]}
          className="scene-matrix-axis"
        >
          {factorAxisLabels[factor]}
        </Label>
      ))}
      <Label position={[0, 0.2, -4.35]}>YẾU TỐ</Label>
      <PulseRing position={[standoutCell.x, 0, standoutCell.z]} color={palette.blue} radius={0.42} />
    </group>
  );
}

function SceneSix({ data }: SceneProps) {
  const colors = [palette.mint, palette.blue, palette.amber, palette.peach];
  const highestWarningRate = Math.max(...data.risk_groups.map((group) => group.ty_le_canh_bao));
  return (
    <group>
      <Stage />
      <StageGrid />
      {data.risk_groups.map((group, index) => {
        const x = (index - 1.5) * 2.2;
        const height = 0.65 + group.ty_le_canh_bao * 3.5;
        const color = colors[index];
        return (
          <group key={group.muc_rui_ro}>
            <mesh position={[x, 0.085, 0]}>
              <cylinderGeometry args={[0.43, 0.47, 0.16, 32]} />
              <meshPhysicalMaterial
                color="#17212e"
                roughness={0.22}
                metalness={0.65}
                clearcoat={0.6}
                clearcoatRoughness={0.18}
              />
            </mesh>
            <PedestalPad position={[x, 0.02, 0]} size={[0.86, 0.035, 0.86]} color={color} />
            {group.ty_le_canh_bao === highestWarningRate && (
              <PedestalPad
                position={[x, 0.18 + height, 0]}
                size={[0.6, 0.025, 0.6]}
                color={color}
              />
            )}
            <HoverBox
              position={[x, height / 2 + 0.165, 0]}
              size={[0.68, height, 0.68]}
              color={color}
              emissive={color}
              shape="cylinder"
              footprintScale={0.68}
              title={`${group.muc_rui_ro} · ${(group.ty_le_canh_bao * 100).toFixed(1)}%`}
              detail={`${group.so_sv} sinh viên · GPA ${group.gpa_4_tb.toFixed(3)} · ${group.so_mon_no_tb.toFixed(2)} môn nợ TB`}
              growDelay={index * 0.1}
              insight={{
                value: `${(group.ty_le_canh_bao * 100).toFixed(1)}%`,
                valueLabel: `Tỷ lệ cảnh báo · ${group.muc_rui_ro}`,
                summary: `Nhóm ${group.muc_rui_ro} có ${group.so_sv.toLocaleString("vi-VN")} sinh viên; tỷ lệ cảnh báo là ${(group.ty_le_canh_bao * 100).toFixed(1)}%.`,
                observations: [
                  { label: "Số sinh viên", value: group.so_sv.toLocaleString("vi-VN") },
                  { label: "GPA trung bình", value: group.gpa_4_tb.toFixed(3) },
                  { label: "Môn nợ TB", value: group.so_mon_no_tb.toFixed(3) },
                  { label: "Tỷ lệ cảnh báo", value: `${(group.ty_le_canh_bao * 100).toFixed(1)}%` },
                ],
                progress: group.ty_le_canh_bao * 100,
                progressLabel: "Tỷ lệ cảnh báo",
              }}
            />
            <mesh position={[x, height + 0.4, 0]}>
              <sphereGeometry args={[0.16, 20, 16]} />
              <meshPhysicalMaterial
                color={color}
                emissive={color}
                emissiveIntensity={group.ty_le_canh_bao === highestWarningRate ? 0.8 : 0.3}
                roughness={0.22}
                metalness={0.65}
                clearcoat={0.6}
                clearcoatRoughness={0.18}
              />
            </mesh>
            <Label position={[x, height + 0.67, 0]} className="scene-value-pill">
              {(group.ty_le_canh_bao * 100).toFixed(1)}%
            </Label>
            <Label position={[x, 0.015, 1.05]} className="scene-label-foot">
              {group.muc_rui_ro}
            </Label>
            {group.ty_le_canh_bao === highestWarningRate && (
              <PulseRing position={[x, 0, 0]} color={color} radius={0.88} />
            )}
          </group>
        );
      })}
      <Label position={[0, 0.2, 2.7]}>TỶ LỆ CẢNH BÁO THEO MỨC RỦI RO</Label>
    </group>
  );
}

const featureLabels: Record<string, string> = {
  "lam_them_Dưới 10h/tuần": "Làm thêm · dưới 10h/tuần",
  lam_them_Không: "Không làm thêm",
  "lam_them_Trên 20h/tuần": "Làm thêm · trên 20h/tuần",
  gio_ngu_dem: "Giờ ngủ đêm",
  gio_game_mxh_ngay: "Game / mạng xã hội mỗi ngày",
  gio_tu_hoc_tuan: "Giờ tự học mỗi tuần",
  no_hk1: "Môn nợ · HK1",
  diem_dau_vao: "Điểm đầu vào",
  vang_hk1: "Số buổi vắng · HK1",
  gpa_hk1: "GPA · HK1",
};

function SceneSeven({ data }: SceneProps) {
  const sorted = [...data.rf_importance].sort((a, b) => b.importance - a.importance);
  return (
    <group>
      <Stage />
      <StageGrid />
      {sorted.map((item, index) => {
        const length = 0.3 + (item.importance / sorted[0].importance) * 4.65;
        const z = (index - 4.5) * 0.69;
        const color = index < 3 ? palette.blue : palette.mint;
        return (
          <group key={item.feature}>
            {index === 0 && (
              <PedestalPad
                position={[-2.5 + length / 2, 0.027, z]}
                size={[length + 0.08, 0.045, 0.52]}
                color={color}
              />
            )}
            <HoverBox
              position={[-2.5 + length / 2, 0.22, z]}
              size={[length, 0.34, 0.43]}
              color={color}
              title={featureLabels[item.feature] ?? item.feature}
              detail={`Importance Random Forest: ${(item.importance * 100).toFixed(2)}% · Thứ hạng ${index + 1}/10`}
              growDelay={index * 0.045}
              growAxis="x"
              insight={{
                value: `${(item.importance * 100).toFixed(2)}%`,
                valueLabel: `Importance · xếp hạng #${index + 1}/10`,
                summary: `${featureLabels[item.feature] ?? item.feature} có importance ${(item.importance * 100).toFixed(2)}% trong mô hình Random Forest.`,
                observations: [
                  { label: "Yếu tố", value: featureLabels[item.feature] ?? item.feature },
                  { label: "Importance", value: `${(item.importance * 100).toFixed(2)}%` },
                  { label: "Xếp hạng", value: `#${index + 1} / ${sorted.length}` },
                ],
                progress: item.importance * 100,
                progressLabel: "Importance",
              }}
            />
            <Label position={[-4.4, 0.04, z]}>{featureLabels[item.feature] ?? item.feature}</Label>
            <Label
              position={[-2.5 + length + 0.38, 0.45, z]}
              className="scene-value-pill"
            >
              {(item.importance * 100).toFixed(2)}%
            </Label>
            {index === 0 && (
              <PulseRing position={[-2.5 + length / 2, 0, z]} color={color} radius={0.5} />
            )}
          </group>
        );
      })}
      <Label position={[0, 0.2, 3.65]}>IMPORTANCE · RANDOM FOREST</Label>
    </group>
  );
}

function SceneEight({ data }: SceneProps) {
  const topFeatures = [...data.rf_importance].sort((a, b) => b.importance - a.importance).slice(0, 3);
  const featureColors = [palette.lime, palette.peach, palette.amber];
  return (
    <group>
      <Stage />
      <StageGrid />
      <mesh position={[0, 0.17, 0]} castShadow>
        <cylinderGeometry args={[1.25, 1.45, 0.42, 32]} />
        <meshPhysicalMaterial
          color="#17212e"
          roughness={0.22}
          metalness={0.65}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <PedestalPad
        position={[0, -0.0025, 0]}
        size={[2.2, 0.045, 2.2]}
        color={palette.peach}
      />
      <HoverBox
        position={[0, 1.12, 0]}
        size={[1.34, 1.5, 1.34]}
        color={palette.peach}
        emissive={palette.peach}
        shape="tapered-cylinder"
        title={`${data.overview.early_warning_count} sinh viên · p ≥ 70%`}
        detail="Nhóm K33–K35 đã học từ 4 học kỳ trở lên"
        insight={{
          value: data.overview.early_warning_count.toLocaleString("vi-VN"),
          valueLabel: "Sinh viên nguy cơ cao · p ≥ 70%",
          summary: `${data.overview.early_warning_count.toLocaleString("vi-VN")} sinh viên thuộc nhóm K33–K35 đã học từ 4 học kỳ trở lên.`,
          observations: [
            { label: "Phạm vi", value: "K33–K35 · từ 4 học kỳ" },
            { label: "Accuracy Random Forest", value: `${(data.overview.rf_accuracy * 100).toFixed(0)}%` },
            { label: "Recall nguy cơ", value: `${(data.overview.rf_recall_risk * 100).toFixed(0)}%` },
          ],
          progress: data.overview.rf_recall_risk * 100,
          progressLabel: "Recall nguy cơ",
        }}
      />
      <Label position={[0, 2.08, 0]} className="scene-value-pill">
        {data.overview.early_warning_count} SINH VIÊN
      </Label>
      <Label position={[0, 1.75, 0]}>CẦN THEO DÕI</Label>
      {topFeatures.map((feature, index) => {
        const x = (index - 1) * 2.65;
        const height = 0.55 + (feature.importance / topFeatures[0].importance) * 1.42;
        const color = featureColors[index];
        return (
          <group key={feature.feature}>
            <PedestalPad
              position={[x, 0.095, -2.5]}
              size={[1.4, 0.05, 1.2]}
              color={color}
            />
            <HoverBox
              position={[x, height / 2 + 0.12, -2.5]}
              size={[1.34, height, 1.15]}
              color={color}
              title={featureLabels[feature.feature] ?? feature.feature}
              detail={`Importance Random Forest: ${(feature.importance * 100).toFixed(2)}%`}
              growDelay={index * 0.09}
              insight={{
                value: `${(feature.importance * 100).toFixed(2)}%`,
                valueLabel: `Importance · xếp hạng #${index + 1}`,
                summary: `${featureLabels[feature.feature] ?? feature.feature} là một trong ba tín hiệu importance cao nhất.`,
                observations: [
                  { label: "Yếu tố", value: featureLabels[feature.feature] ?? feature.feature },
                  { label: "Importance", value: `${(feature.importance * 100).toFixed(2)}%` },
                  { label: "Xếp hạng", value: `#${index + 1} / ${data.rf_importance.length}` },
                  { label: "Nhóm đang theo dõi", value: `${data.overview.early_warning_count} sinh viên` },
                ],
                progress: feature.importance * 100,
                progressLabel: "Importance",
              }}
            />
            <Label position={[x, height + 0.35, -2.5]} className="scene-value-pill">
              {(feature.importance * 100).toFixed(2)}%
            </Label>
            <Label position={[x, 0.04, -3.35]} className="scene-label-foot">
              {featureLabels[feature.feature] ?? feature.feature}
            </Label>
          </group>
        );
      })}
      <PulseRing position={[0, 0, 2.1]} color={palette.blue} radius={1.48} />
      <Label position={[0, 0.2, 3.0]}>
        K33–K35 · ≥4 HỌC KỲ · p ≥ 70%
      </Label>
      <Label position={[0, 0.2, -4.05]}>TÍN HIỆU DỰ BÁO NỔI BẬT · HK1</Label>
    </group>
  );
}

const scenes = [
  memo(SceneOne),
  memo(SceneTwo),
  memo(SceneThree),
  memo(SceneFour),
  memo(SceneFive),
  memo(SceneSix),
  memo(SceneSeven),
  memo(SceneEight),
];

type SceneCanvasProps = {
  data: AnalyticsData;
  scene: number;
  generation: number;
  autoRotate: boolean;
  resetVersion: number;
  onHoverChange: (hover: ActiveHoverInfo | null) => void;
  selectedItem: ActiveHoverInfo | null;
  onSelectionChange: (item: ActiveHoverInfo | null) => void;
};

export type SceneHover = ActiveHoverInfo;

type OrbitControlsInstance = ComponentRef<typeof OrbitControls>;

const cameraPresets: Point3[] = [
  [10, 7.4, 11],
  [10.5, 7.8, 11.5],
  [10, 7.5, 11.5],
  [10.3, 8, 11],
  [10, 12.2, 10],
  [10.5, 7.8, 11.5],
  [10, 7.4, 11],
  [10.5, 7.7, 11.5],
];

const cameraTargets: Point3[] = [
  [0, 0.72, 0],
  [0, 0.72, 0],
  [0, 0.72, 0],
  [0, 0.72, 0],
  [0, 0.3, 0],
  [0, 0.72, 0],
  [0, 0.72, 0],
  [0, 0.72, 0],
];

function CameraRig({
  scene,
  resetVersion,
  controlsRef,
  transitionRef,
}: {
  scene: number;
  resetVersion: number;
  controlsRef: React.RefObject<OrbitControlsInstance | null>;
  transitionRef: { current: boolean };
}) {
  const { camera } = useThree();
  const destination = useRef(new Vector3(10, 7.4, 11));
  const target = useRef(new Vector3(0, 0.72, 0));

  useEffect(() => {
    destination.current.set(...(cameraPresets[scene] ?? cameraPresets[0]));
    target.current.set(...(cameraTargets[scene] ?? cameraTargets[0]));
    transitionRef.current = true;
  }, [resetVersion, scene, transitionRef]);

  useFrame((_, delta) => {
    if (!transitionRef.current) return;
    const damping = 1 - Math.exp(-6 * delta);
    camera.position.lerp(destination.current, damping);
    const controls = controlsRef.current;
    if (!controls) return;
    controls.target.lerp(target.current, damping);
    if (
      camera.position.distanceToSquared(destination.current) < 0.0004 &&
      controls.target.distanceToSquared(target.current) < 0.0004
    ) {
      camera.position.copy(destination.current);
      controls.target.copy(target.current);
      transitionRef.current = false;
    }
  });

  return null;
}

type SceneCanvasContentProps = {
  data: AnalyticsData;
  scene: number;
  resetVersion: number;
  autoRotate: boolean;
  labels: LabelRegistration[];
  hovered: ActiveHoverInfo | null;
  selectedItem: ActiveHoverInfo | null;
  overlayElements: React.RefObject<OverlayElements>;
  labelContextValue: LabelContextValue;
  hoverContextValue: HoverContextValue;
  onBackgroundClick: () => void;
};

function SceneCanvasContent({
  data,
  scene,
  resetVersion,
  autoRotate,
  labels,
  hovered,
  selectedItem,
  overlayElements,
  labelContextValue,
  hoverContextValue,
  onBackgroundClick,
}: SceneCanvasContentProps) {
  const ActiveScene = scenes[scene] ?? SceneOne;
  const ContextBridge = useContextBridge(LabelContext, HoverContext);
  const controlsRef = useRef<OrbitControlsInstance | null>(null);
  const isTransitioning = useRef(false);
  const orbitTarget = useMemo<Point3>(() => [0, 0.72, 0], []);
  const displayedHover =
    scene === 0 && selectedItem && hovered
      ? {
          ...hovered,
          title: hovered.compactTitle ?? hovered.title,
          detail: hovered.compactDetail ?? "",
        }
      : hovered;
  const cancelCameraTransition = useCallback(() => {
    isTransitioning.current = false;
  }, []);
  const handleBackgroundClick = useCallback(() => {
    onBackgroundClick();
  }, [onBackgroundClick]);

  return (
    <div className="scene-canvas-wrap">
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        camera={{ position: [10, 7.4, 11], fov: 38, near: 0.1, far: 60 }}
        gl={{ antialias: true, alpha: false }}
        onCreated={({ gl }) => {
          gl.setClearColor("#050810", 1);
        }}
      >
        <fog attach="fog" args={["#050810", 11, 28]} />
        <ambientLight intensity={0.34} color="#94a3b8" />
        <directionalLight
          castShadow
          position={[7, 8, 5]}
          intensity={3.1}
          color="#22D3EE"
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-8}
          shadow-camera-right={8}
          shadow-camera-top={8}
          shadow-camera-bottom={-8}
        />
        <directionalLight position={[-7, 7, -5]} intensity={2.8} color="#F97316" />
        <directionalLight position={[0, 8, 3]} intensity={0.72} color="#cbd5e1" />
        <Environment resolution={128} frames={1}>
          <Lightformer
            intensity={2.1}
            color="#22D3EE"
            position={[5, 7, 3]}
            scale={[0.65, 8]}
          />
          <Lightformer
            intensity={1.8}
            color="#F97316"
            position={[-5, 6, -3]}
            rotation={[0, -Math.PI / 5, 0]}
            scale={[0.55, 7]}
          />
          <Lightformer
            intensity={1.25}
            color="#F43F5E"
            position={[0, 8, -5]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[6, 0.38]}
          />
        </Environment>
        <CameraRig
          scene={scene}
          resetVersion={resetVersion}
          controlsRef={controlsRef}
          transitionRef={isTransitioning}
        />
        {createElement(
          ContextBridge,
          null,
          <LabelContext.Provider value={labelContextValue}>
            <HoverContext.Provider value={hoverContextValue}>
              <group onClick={handleBackgroundClick}>
                <ActiveScene data={data} />
              </group>
              <SceneProjection
                labels={labels}
                hovered={displayedHover}
                elements={overlayElements}
              />
            </HoverContext.Provider>
          </LabelContext.Provider>,
        )}
        <OrbitControls
          ref={controlsRef}
          makeDefault
          target={orbitTarget}
          enableDamping
          dampingFactor={0.08}
          rotateSpeed={0.7}
          autoRotate={autoRotate}
          autoRotateSpeed={0.6}
          onStart={cancelCameraTransition}
          minDistance={8}
          maxDistance={19}
          maxPolarAngle={Math.PI / 2.04}
          minPolarAngle={0.25}
        />
      </Canvas>
      <SceneOverlay labels={labels} hovered={displayedHover} elements={overlayElements} />
    </div>
  );
}

function SceneCanvas({
  data,
  scene,
  generation,
  autoRotate,
  resetVersion,
  onHoverChange,
  selectedItem,
  onSelectionChange,
}: SceneCanvasProps) {
  const [labels, setLabels] = useState<LabelRegistration[]>([]);
  const [hovered, setHovered] = useState<ActiveHoverInfo | null>(null);
  const overlayElements = useRef<OverlayElements>({
    labels: new Map(),
    tooltip: null,
  });
  const hoveredId = useRef<string | null>(null);
  const selectedId = useRef<string | null>(null);
  useEffect(() => {
    selectedId.current =
      selectedItem?.scene === scene && selectedItem.generation === generation
        ? `${scene}:${generation}:${selectedItem.id}`
        : null;
  }, [generation, scene, selectedItem]);
  const setSceneHover = useCallback(
    (info: HoverInfo | null, sourceId: string) => {
      const scopedId = `${scene}:${generation}:${sourceId}`;
      if (info) {
        if (hoveredId.current === scopedId) return;
        hoveredId.current = scopedId;
        const activeHover = { ...info, scene, generation };
        setHovered(activeHover);
        onHoverChange(activeHover);
      } else if (hoveredId.current === scopedId) {
        hoveredId.current = null;
        setHovered(null);
        onHoverChange(null);
      }
    },
    [generation, onHoverChange, scene],
  );
  const selectSceneItem = useCallback(
    (info: HoverInfo, sourceId: string) => {
      const scopedId = `${scene}:${generation}:${sourceId}`;
      if (selectedId.current === scopedId) {
        selectedId.current = null;
        onSelectionChange(null);
        return;
      }
      selectedId.current = scopedId;
      const activeSelection = { ...info, scene, generation };
      hoveredId.current = scopedId;
      setHovered(activeSelection);
      onHoverChange(activeSelection);
      onSelectionChange(activeSelection);
    },
    [generation, onHoverChange, onSelectionChange, scene],
  );
  const clearSceneSelection = useCallback(() => {
    selectedId.current = null;
    hoveredId.current = null;
    setHovered(null);
    onHoverChange(null);
    onSelectionChange(null);
  }, [onHoverChange, onSelectionChange]);
  const registerLabel = useCallback((label: LabelRegistration) => {
    setLabels((current) => [...current, label]);
  }, []);
  const unregisterLabel = useCallback((id: string) => {
    setLabels((current) => current.filter((label) => label.id !== id));
  }, []);
  const labelContextValue = useMemo(
    () => ({ register: registerLabel, unregister: unregisterLabel }),
    [registerLabel, unregisterLabel],
  );
  const hoverContextValue = useMemo(
    () => ({
      scene,
      generation,
      hoveredId,
      selectedId,
      setHover: setSceneHover,
      selectItem: selectSceneItem,
    }),
    [generation, scene, selectSceneItem, setSceneHover],
  );
  const visibleHover =
    hovered?.scene === scene && hovered.generation === generation ? hovered : null;

  return (
    <LabelContext.Provider value={labelContextValue}>
      <HoverContext.Provider value={hoverContextValue}>
        <SceneCanvasContent
          data={data}
          scene={scene}
          resetVersion={resetVersion}
          autoRotate={autoRotate}
          labels={labels}
          hovered={visibleHover}
          selectedItem={
            selectedItem?.scene === scene && selectedItem.generation === generation
              ? selectedItem
              : null
          }
          overlayElements={overlayElements}
          labelContextValue={labelContextValue}
          hoverContextValue={hoverContextValue}
          onBackgroundClick={clearSceneSelection}
        />
      </HoverContext.Provider>
    </LabelContext.Provider>
  );
}

export default memo(SceneCanvas);
