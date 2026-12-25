// server/ and the Vercel functions load this file in plain Node: import with relative ".js" paths here, not "@/".
import type { Locale } from "../types/common.types.js";

/**
 * Reference internal organs for the full-body skeleton. Everything here is a
 * procedural, textbook-proportioned educational model placed inside the posed
 * torso — NOT segmented from a CT/MRI scan of the person in front of the
 * camera. Keep provenance explicit wherever organs are shown or described.
 */

export type OrganSystemKey = "respiratory" | "cardiovascular" | "digestive" | "urinary";

export const ORGAN_SYSTEM_KEYS: readonly OrganSystemKey[] = [
  "respiratory",
  "cardiovascular",
  "digestive",
  "urinary",
];

export interface OrganSystemInfo {
  key: OrganSystemKey;
  name: { en: string; vi: string };
  /** X-ray glow colour and solid-shading colour. */
  color: string;
  solidColor: string;
}

export const ORGAN_SYSTEMS: Record<OrganSystemKey, OrganSystemInfo> = {
  respiratory: {
    key: "respiratory",
    name: { en: "Respiratory system", vi: "Hệ hô hấp" },
    color: "#7fe3ff",
    solidColor: "#e6b0a8",
  },
  cardiovascular: {
    key: "cardiovascular",
    name: { en: "Cardiovascular system", vi: "Hệ tuần hoàn" },
    color: "#ff6b81",
    solidColor: "#c94b57",
  },
  digestive: {
    key: "digestive",
    name: { en: "Digestive system", vi: "Hệ tiêu hóa" },
    color: "#ffb347",
    solidColor: "#c28a55",
  },
  urinary: {
    key: "urinary",
    name: { en: "Urinary system", vi: "Hệ tiết niệu" },
    color: "#c39bff",
    solidColor: "#9a7ab8",
  },
};

/** Torso region that determines an organ's primary frame and default visibility. */
export type OrganSpace = "chest" | "abdomen" | "pelvis";
export const ORGAN_SPACE_KEYS: readonly OrganSpace[] = ["chest", "abdomen", "pelvis"];

/**
 * Canonical torso dimensions (cm) used only to convert between the procedural
 * geometry's centimetre authoring space and the normalized torso space.
 * Normalized anchors are independent of the person's actual height/width:
 *   x: [-1, 1] over torso half-width, + = subject's left
 *   y: [0, 1]  from shoulder line (0) down to hip line (1)
 *   z: [-1, 1] over torso half-depth, + = anterior
 */
export const TORSO_REF_NORM = {
  halfWidthCm: 19,
  lengthCm: 50,
  halfDepthCm: 12,
} as const;

export interface OrganDef {
  /** Stable slug used for geometry and UI keys. */
  id: string;
  /** Canonical English name: atlas key, HUD label and STRUCTURES entry. */
  label: string;
  system: OrganSystemKey;
  space: OrganSpace;
  /**
   * Organ centre in normalized torso space measured from live body landmarks
   * (shoulder midpoint -> hip midpoint), not fixed centimetres.
   */
  normalizedAnchor: [number, number, number];
  /**
   * 0 = follows chest orientation, 1 = follows pelvis orientation. Values
   * between (abdomen) are slerped so abdominal organs adapt to waist bending.
   */
  spineBlend: number;
  name: { en: string; vi: string };
  desc: { en: string; vi: string };
}

export const ORGANS: readonly OrganDef[] = [
  {
    id: "lung_left",
    label: "Lung (left)",
    system: "respiratory",
    space: "chest",
    normalizedAnchor: [0.43, 0.24, 0.02],
    spineBlend: 0,
    name: { en: "Lung (left)", vi: "Phổi trái" },
    desc: {
      en: "Left lung: two lobes (superior and inferior) with a notch for the heart.",
      vi: "Phổi trái: hai thùy (trên, dưới) có khuyết tim ôm tim.",
    },
  },
  {
    id: "lung_right",
    label: "Lung (right)",
    system: "respiratory",
    space: "chest",
    normalizedAnchor: [-0.43, 0.24, 0.02],
    spineBlend: 0,
    name: { en: "Lung (right)", vi: "Phổi phải" },
    desc: {
      en: "Right lung: three lobes (superior, middle, inferior), slightly wider than the left.",
      vi: "Phổi phải: ba thùy (trên, giữa, dưới), rộng hơn phổi trái một chút.",
    },
  },
  {
    id: "trachea",
    label: "Trachea and bronchi",
    system: "respiratory",
    space: "chest",
    normalizedAnchor: [0, 0.06, 0.04],
    spineBlend: 0,
    name: { en: "Trachea and bronchi", vi: "Khí quản và phế quản" },
    desc: {
      en: "Windpipe descending from the larynx, splitting into the right and left main bronchi.",
      vi: "Khí quản đi xuống từ thanh quản rồi chia thành hai phế quản chính.",
    },
  },
  {
    id: "heart",
    label: "Heart",
    system: "cardiovascular",
    space: "chest",
    normalizedAnchor: [0.18, 0.28, 0.25],
    spineBlend: 0.1,
    name: { en: "Heart", vi: "Tim" },
    desc: {
      en: "Four-chambered muscular pump sitting between the lungs, slightly left of midline.",
      vi: "Tim là khối cơ bốn buồng nằm giữa hai phổi, hơi lệch trái đường giữa.",
    },
  },
  {
    id: "aorta",
    label: "Aorta",
    system: "cardiovascular",
    space: "chest",
    normalizedAnchor: [0.05, 0.36, -0.08],
    spineBlend: 0.2,
    name: { en: "Aorta", vi: "Động mạch chủ" },
    desc: {
      en: "Largest artery: leaves the heart, arches over it and descends along the spine.",
      vi: "Động mạch chủ lớn nhất: đi lên từ tim, tạo cung rồi xuống dọc cột sống.",
    },
  },
  {
    id: "vena_cava",
    label: "Vena cava",
    system: "cardiovascular",
    space: "chest",
    normalizedAnchor: [-0.13, 0.36, -0.1],
    spineBlend: 0.2,
    name: { en: "Vena cava", vi: "Tĩnh mạch chủ" },
    desc: {
      en: "Large veins returning blood from the upper and lower body to the right atrium.",
      vi: "Tĩnh mạch chủ đưa máu từ nửa trên và nửa dưới cơ thể về tâm nhĩ phải.",
    },
  },
  {
    id: "liver",
    label: "Liver",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [-0.35, 0.52, 0.12],
    spineBlend: 0.45,
    name: { en: "Liver", vi: "Gan" },
    desc: {
      en: "Largest internal organ; fills the right upper abdomen under the diaphragm.",
      vi: "Gan là cơ quan nội tạng lớn nhất, chiếm vùng hạ sườn phải dưới cơ hoành.",
    },
  },
  {
    id: "gallbladder",
    label: "Gallbladder",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [-0.27, 0.56, 0.1],
    spineBlend: 0.45,
    name: { en: "Gallbladder", vi: "Túi mật" },
    desc: {
      en: "Small pear-shaped sac under the liver that stores and concentrates bile.",
      vi: "Túi mật nhỏ hình quả lê nằm dưới gan, dự trữ và cô đặc mật.",
    },
  },
  {
    id: "stomach",
    label: "Stomach",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [0.28, 0.54, 0.15],
    spineBlend: 0.5,
    name: { en: "Stomach", vi: "Dạ dày" },
    desc: {
      en: "J-shaped muscular pouch on the left that mixes food with gastric juices.",
      vi: "Dạ dày hình chữ J ở bên trái, nghiền trộn thức ăn với dịch vị.",
    },
  },
  {
    id: "spleen",
    label: "Spleen",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [0.52, 0.48, -0.12],
    spineBlend: 0.55,
    name: { en: "Spleen", vi: "Lách" },
    desc: {
      en: "Lymphoid organ tucked under the left ribs, behind the stomach.",
      vi: "Lách là cơ quan lympho nằm sâu dưới sườn trái, sau dạ dày.",
    },
  },
  {
    id: "pancreas",
    label: "Pancreas",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [0.08, 0.53, -0.2],
    spineBlend: 0.5,
    name: { en: "Pancreas", vi: "Tụy" },
    desc: {
      en: "Elongated gland behind the stomach that secretes insulin and digestive enzymes.",
      vi: "Tụy là tuyến dài sau dạ dày, tiết insulin và enzyme tiêu hóa.",
    },
  },
  {
    id: "colon",
    label: "Large intestine (colon)",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [0.05, 0.74, 0.06],
    spineBlend: 0.75,
    name: { en: "Large intestine (colon)", vi: "Đại tràng" },
    desc: {
      en: "Frames the abdomen (ascending, transverse, descending and sigmoid colon) and reabsorbs water.",
      vi: "Đại tràng bao quanh ổ bụng (lên, ngang, xuống, sigma) và hấp thu lại nước.",
    },
  },
  {
    id: "small_intestine",
    label: "Small intestine",
    system: "digestive",
    space: "abdomen",
    normalizedAnchor: [0, 0.75, 0.18],
    spineBlend: 0.8,
    name: { en: "Small intestine", vi: "Ruột non" },
    desc: {
      en: "Long coiled tube where most digestion and nutrient absorption take place.",
      vi: "Ruột non là ống dài cuộn khúc, nơi diễn ra phần lớn tiêu hóa và hấp thu.",
    },
  },
  {
    id: "kidney_left",
    label: "Kidney (left)",
    system: "urinary",
    space: "abdomen",
    normalizedAnchor: [0.38, 0.62, -0.25],
    spineBlend: 0.65,
    name: { en: "Kidney (left)", vi: "Thận trái" },
    desc: {
      en: "Bean-shaped organ behind the abdominal contents that filters blood and forms urine.",
      vi: "Thận hình hạt đậu nằm sau các cơ quan ổ bụng, lọc máu và tạo nước tiểu.",
    },
  },
  {
    id: "kidney_right",
    label: "Kidney (right)",
    system: "urinary",
    space: "abdomen",
    // Anatomically lower than the left kidney because the liver occupies the right upper abdomen.
    normalizedAnchor: [-0.38, 0.66, -0.25],
    spineBlend: 0.65,
    name: { en: "Kidney (right)", vi: "Thận phải" },
    desc: {
      en: "Paired retroperitoneal filter organ, slightly lower than the left kidney.",
      vi: "Thận phải nằm sau phúc mạc, thấp hơn thận trái một chút.",
    },
  },
  {
    id: "adrenals",
    label: "Adrenal glands",
    system: "urinary",
    space: "abdomen",
    normalizedAnchor: [0.35, 0.54, -0.25],
    spineBlend: 0.6,
    name: { en: "Adrenal glands", vi: "Tuyến thượng thận" },
    desc: {
      en: "Small hormone-producing glands sitting on the upper pole of each kidney.",
      vi: "Tuyến nhỏ tiết hormone nằm vắt trên cực trên của mỗi thận.",
    },
  },
  {
    id: "bladder",
    label: "Urinary bladder",
    system: "urinary",
    space: "pelvis",
    normalizedAnchor: [0, 0.96, 0.25],
    spineBlend: 1,
    name: { en: "Urinary bladder", vi: "Bàng quang" },
    desc: {
      en: "Muscular reservoir in the pelvis that stores urine before voiding.",
      vi: "Bàng quang là túi cơ trong chậu hông, chứa nước tiểu trước khi thải ra.",
    },
  },
];

export const ORGAN_BY_ID: Record<string, OrganDef> = Object.fromEntries(ORGANS.map((organ) => [organ.id, organ]));

export const ORGAN_LABELS: readonly string[] = ORGANS.map((organ) => organ.label);

export function organsOfSystem(system: OrganSystemKey): OrganDef[] {
  return ORGANS.filter((organ) => organ.system === system);
}

export function organSystemName(system: OrganSystemKey, locale: Locale): string {
  return ORGAN_SYSTEMS[system].name[locale];
}

/** Provenance/status shown in the UI — reference mode keeps every status explicit. */
export const ORGAN_PROVENANCE = {
  mode: "reference_anatomy" as const,
  model: "X-Mirror procedural reference organs v2 (normalized torso + spine blend)",
  measurementStatus: "not_measured" as const,
  registrationStatus: "not_registered" as const,
  reviewStatus: "educational_unreviewed" as const,
};
