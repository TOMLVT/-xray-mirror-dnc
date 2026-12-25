// server/ and the Vercel functions load this file in plain Node: import with relative ".js" paths here, not "@/".
import { ORGAN_SYSTEM_KEYS, ORGAN_SYSTEMS, ORGANS, organsOfSystem, type OrganSystemKey } from "./organs.js";
import type { LayerKey, Locale } from "../types/common.types.js";

export interface Bilingual {
  en: string;
  vi: string;
}

export interface StructureInfo {
  name: Bilingual;
  desc: Bilingual;
}

/**
 * Short, educational descriptions for every structure label carried by the
 * BodyParts3D-derived mesh metadata (public/assets/anatomy/meta.json).
 * Keys are the canonical English label strings from that file.
 */
export const STRUCTURES: Record<string, StructureInfo> = {
  "Frontal bone": {
    name: { en: "Frontal bone", vi: "Xương trán" },
    desc: {
      en: "Bone of the forehead that forms the roof of the eye sockets and the front of the skull vault.",
      vi: "Xương trán tạo nên vòm hộp sọ phía trước và trần hốc mắt.",
    },
  },
  "Parietal bone": {
    name: { en: "Parietal bone", vi: "Xương đỉnh" },
    desc: {
      en: "Paired bones forming most of the roof and sides of the skull vault.",
      vi: "Hai xương đỉnh (trái, phải) tạo phần lớn vòm và thành bên hộp sọ.",
    },
  },
  "Temporal bone": {
    name: { en: "Temporal bone", vi: "Xương thái dương" },
    desc: {
      en: "Side bone of the skull; encloses the inner ear structures and carries the external ear canal.",
      vi: "Xương thành bên hộp sọ, che chở tai trong và tạo ống tai ngoài.",
    },
  },
  "Occipital bone": {
    name: { en: "Occipital bone", vi: "Xương chẩm" },
    desc: {
      en: "Back and base of the skull; its opening (foramen magnum) lets the brainstem pass into the spinal cord.",
      vi: "Xương phía sau và dưới hộp sọ; lỗ chẩm cho thân não đi xuống tủy sống.",
    },
  },
  "Nasal bone": {
    name: { en: "Nasal bone", vi: "Xương mũi" },
    desc: {
      en: "Small paired bones forming the bridge of the nose.",
      vi: "Cặp xương nhỏ tạo sống mũi.",
    },
  },
  "Zygomatic bone (cheekbone)": {
    name: { en: "Zygomatic bone (cheekbone)", vi: "Xương gò má" },
    desc: {
      en: "Cheekbone; forms the prominence of the cheek and the outer wall of the eye socket.",
      vi: "Xương gò má tạo bờ dưới-ngoài hốc mắt và gò mắt.",
    },
  },
  "Maxilla (upper jaw)": {
    name: { en: "Maxilla (upper jaw)", vi: "Xương hàm trên" },
    desc: {
      en: "Upper jaw bone holding the upper teeth; forms the floor of the orbit and part of the nasal cavity.",
      vi: "Xương hàm trên giữ răng trên, tạo sàn hốc mắt và một phần hốc mũi.",
    },
  },
  "Teeth": {
    name: { en: "Teeth", vi: "Răng" },
    desc: {
      en: "Hard structures anchored in the upper and lower jaw used for biting and chewing.",
      vi: "Cấu trúc cứng cố định trong xương hàm, dùng để cắn và nhai.",
    },
  },
  "Mandible (lower jaw)": {
    name: { en: "Mandible (lower jaw)", vi: "Xương hàm dưới" },
    desc: {
      en: "Lower jaw; the only movable bone of the skull, hinged at the temporomandibular joints.",
      vi: "Xương hàm dưới — xương cử động duy nhất của hộp sọ, khớp với xương thái dương.",
    },
  },
  "Eyeball": {
    name: { en: "Eyeball", vi: "Nhãn cầu" },
    desc: {
      en: "The globe of the eye, sitting in the orbit and connected to the brain by the optic nerve.",
      vi: "Cầu mắt nằm trong hốc mắt, nối với não bằng dây thần kinh thị giác.",
    },
  },
  "Frontal lobe": {
    name: { en: "Frontal lobe", vi: "Thùy trán" },
    desc: {
      en: "Front part of the cerebrum involved in movement planning, decision-making and speech.",
      vi: "Phần trước đại não, tham gia lập kế hoạch vận động, ra quyết định và ngôn ngữ.",
    },
  },
  "Parietal lobe": {
    name: { en: "Parietal lobe", vi: "Thùy đỉnh" },
    desc: {
      en: "Integrates touch, position sense and spatial awareness.",
      vi: "Tích hợp cảm giác chạm, cảm nhận vị trí cơ thể và nhận thức không gian.",
    },
  },
  "Temporal lobe": {
    name: { en: "Temporal lobe", vi: "Thùy thái dương" },
    desc: {
      en: "Processes hearing, language comprehension and forms part of the memory system.",
      vi: "Xử lý thính giác, hiểu ngôn ngữ và tham gia hệ thống trí nhớ.",
    },
  },
  "Occipital lobe": {
    name: { en: "Occipital lobe", vi: "Thùy chẩm" },
    desc: {
      en: "Back part of the cerebrum that processes visual information.",
      vi: "Phần sau đại não, đảm nhiệm xử lý thông tin thị giác.",
    },
  },
  "Cerebellum": {
    name: { en: "Cerebellum", vi: "Tiểu não" },
    desc: {
      en: "Coordinates posture, balance and precise voluntary movement.",
      vi: "Phối hợp tư thế, thăng bằng và các cử động chính xác.",
    },
  },
  "Pons (brainstem)": {
    name: { en: "Pons (brainstem)", vi: "Cầu não (thân não)" },
    desc: {
      en: "Bulging part of the brainstem that relays signals between the brain and spinal cord.",
      vi: "Phần phình của thân não, trung chuyển tín hiệu giữa não và tủy sống.",
    },
  },
  "Medulla oblongata": {
    name: { en: "Medulla oblongata", vi: "Hành não" },
    desc: {
      en: "Lowest part of the brainstem; controls automatic functions such as breathing and heart rate.",
      vi: "Phần thấp nhất của thân não, điều khiển tự động nhịp thở, nhịp tim và huyết áp.",
    },
  },
  "Frontalis": {
    name: { en: "Frontalis", vi: "Cơ trán" },
    desc: {
      en: "Forehead muscle that raises the eyebrows and wrinkles the forehead.",
      vi: "Cơ trán nâng lông mày và tạo nếp nhăn trán.",
    },
  },
  "Temporalis": {
    name: { en: "Temporalis", vi: "Cơ thái dương" },
    desc: {
      en: "Fan-shaped muscle at the side of the head that closes the jaw.",
      vi: "Cơ hình quạt ở bên đầu, tham gia đóng hàm.",
    },
  },
  "Orbicularis oculi": {
    name: { en: "Orbicularis oculi", vi: "Cơ vòng mi" },
    desc: {
      en: "Ring-shaped muscle around the eye that closes the eyelids.",
      vi: "Cơ vòng quanh mắt, khép mi mắt.",
    },
  },
  "Nasalis": {
    name: { en: "Nasalis", vi: "Cơ mũi" },
    desc: {
      en: "Small muscle over the nose that compresses the nasal opening.",
      vi: "Cơ trên sống mũi, ép hẹp lỗ mũi.",
    },
  },
  "Zygomaticus major": {
    name: { en: "Zygomaticus major", vi: "Cơ gò má lớn" },
    desc: {
      en: "Muscle running from the cheekbone to the corner of the mouth; pulls it up when smiling.",
      vi: "Cơ từ xương gò má tới góc miệng, kéo góc miệng lên khi cười.",
    },
  },
  "Masseter": {
    name: { en: "Masseter", vi: "Cơ cắn" },
    desc: {
      en: "Strong chewing muscle at the angle of the jaw.",
      vi: "Cơ nhai khỏe ở góc hàm dưới.",
    },
  },
  "Orbicularis oris": {
    name: { en: "Orbicularis oris", vi: "Cơ vòng miệng" },
    desc: {
      en: "Ring-shaped muscle around the mouth that closes and puckers the lips.",
      vi: "Cơ vòng quanh miệng, khép và chúm môi.",
    },
  },
  "Depressor anguli oris": {
    name: { en: "Depressor anguli oris", vi: "Cơ hạ góc miệng" },
    desc: {
      en: "Muscle that pulls the corner of the mouth downward.",
      vi: "Cơ kéo góc miệng đi xuống.",
    },
  },
  "Mentalis": {
    name: { en: "Mentalis", vi: "Cơ cằm" },
    desc: {
      en: "Chin muscle that raises and protrudes the lower lip.",
      vi: "Cơ cằm nâng và đẩy môi dưới ra trước.",
    },
  },
  "Distal phalanx": {
    name: { en: "Distal phalanx", vi: "Đốt ngón xa" },
    desc: { en: "Terminal bone of a finger.", vi: "Đốt xương cuối cùng của ngón tay." },
  },
  "Middle phalanx": {
    name: { en: "Middle phalanx", vi: "Đốt ngón giữa" },
    desc: { en: "Middle bone of fingers two to five.", vi: "Đốt xương giữa của ngón trỏ đến ngón út." },
  },
  "Proximal phalanx": {
    name: { en: "Proximal phalanx", vi: "Đốt ngón gần" },
    desc: { en: "First finger bone after the knuckle.", vi: "Đốt xương đầu tiên sau khớp bàn ngón." },
  },
  "Metacarpal": {
    name: { en: "Metacarpal", vi: "Xương bàn tay" },
    desc: { en: "Long bone of the palm between wrist and knuckle.", vi: "Xương dài trong lòng bàn tay nối cổ tay với khớp bàn ngón." },
  },
  "Carpal bones (wrist)": {
    name: { en: "Carpal bones (wrist)", vi: "Xương cổ tay" },
    desc: { en: "Cluster of short bones forming the wrist joint.", vi: "Nhóm xương ngắn tạo khớp cổ tay." },
  },
  "Clavicle": {
    name: { en: "Clavicle", vi: "Xương đòn" },
    desc: {
      en: "S-shaped strut between the breastbone and the shoulder blade; holds the arm away from the trunk.",
      vi: "Xương hình chữ S nối xương ức với xương bả vai, giữ cánh tay cách xa thân mình.",
    },
  },
  "Scapula": {
    name: { en: "Scapula", vi: "Xương bả vai" },
    desc: {
      en: "Flat triangular bone on the upper back; its socket (glenoid) forms the shoulder joint with the humerus.",
      vi: "Xương dẹt hình tam giác ở lưng trên; ổ chảo của nó cùng chỏm xương cánh tay tạo khớp vai.",
    },
  },
  "Sternum": {
    name: { en: "Sternum", vi: "Xương ức" },
    desc: {
      en: "Breastbone: manubrium, body and xiphoid process; the front anchor of the rib cage.",
      vi: "Xương ức gồm cán, thân và mỏm mũi kiếm; là điểm tựa phía trước của lồng ngực.",
    },
  },
  "Ribs": {
    name: { en: "Ribs", vi: "Xương sườn" },
    desc: {
      en: "Twelve pairs of curved bones that form the rib cage around the heart and lungs; ribs 11–12 are floating.",
      vi: "Mười hai đôi xương cong tạo lồng ngực bảo vệ tim và phổi; xương sườn 11–12 là xương sườn cụt.",
    },
  },
  "Costal cartilage": {
    name: { en: "Costal cartilage", vi: "Sụn sườn" },
    desc: {
      en: "Hyaline cartilage joining the front ends of the ribs to the sternum, letting the chest expand when breathing.",
      vi: "Sụn trong nối đầu trước xương sườn với xương ức, giúp lồng ngực giãn nở khi thở.",
    },
  },
  "Cervical vertebrae": {
    name: { en: "Cervical vertebrae", vi: "Đốt sống cổ" },
    desc: {
      en: "Seven small neck vertebrae (C1–C7); C1 (atlas) and C2 (axis) let the head nod and turn.",
      vi: "Bảy đốt sống cổ nhỏ (C1–C7); đốt đội (C1) và đốt trục (C2) cho phép đầu gật và xoay.",
    },
  },
  "Thoracic vertebrae": {
    name: { en: "Thoracic vertebrae", vi: "Đốt sống ngực" },
    desc: {
      en: "Twelve vertebrae (T1–T12) that each carry a pair of ribs; the spine curves backwards here (kyphosis).",
      vi: "Mười hai đốt sống (T1–T12), mỗi đốt khớp với một đôi xương sườn; cột sống cong ra sau ở đoạn này.",
    },
  },
  "Lumbar vertebrae": {
    name: { en: "Lumbar vertebrae", vi: "Đốt sống thắt lưng" },
    desc: {
      en: "Five large, load-bearing vertebrae (L1–L5) of the lower back, curving forwards (lordosis).",
      vi: "Năm đốt sống lớn chịu lực (L1–L5) ở thắt lưng, cong ra trước.",
    },
  },
  "Intervertebral discs": {
    name: { en: "Intervertebral discs", vi: "Đĩa đệm" },
    desc: {
      en: "Fibrocartilage pads between adjacent vertebral bodies that absorb shock and let the spine bend.",
      vi: "Đĩa sụn xơ nằm giữa hai thân đốt sống kề nhau, giảm chấn và cho phép cột sống uốn cong.",
    },
  },
  "Sacrum": {
    name: { en: "Sacrum", vi: "Xương cùng" },
    desc: {
      en: "Five fused vertebrae wedged between the hip bones; with the coccyx it closes the back of the pelvis.",
      vi: "Năm đốt sống dính liền nằm giữa hai xương chậu; cùng xương cụt khép kín phía sau khung chậu.",
    },
  },
  "Coccyx": {
    name: { en: "Coccyx", vi: "Xương cụt" },
    desc: {
      en: "Small tailbone below the sacrum; the lowest part of the vertebral column.",
      vi: "Xương cụt nhỏ nằm dưới xương cùng, là phần thấp nhất của cột sống.",
    },
  },
  "Hip bone (pelvis)": {
    name: { en: "Hip bone (pelvis)", vi: "Xương chậu" },
    desc: {
      en: "Ilium, ischium and pubis fused into one bone each side; its socket (acetabulum) holds the head of the femur.",
      vi: "Xương cánh chậu, xương ngồi và xương mu dính thành một xương mỗi bên; ổ cối chứa chỏm xương đùi.",
    },
  },
  "Humerus": {
    name: { en: "Humerus", vi: "Xương cánh tay" },
    desc: {
      en: "Long bone of the upper arm from the shoulder joint to the elbow.",
      vi: "Xương dài của cánh tay từ khớp vai đến khuỷu tay.",
    },
  },
  "Radius": {
    name: { en: "Radius", vi: "Xương quay" },
    desc: {
      en: "Forearm bone on the thumb side; it rolls around the ulna to turn the palm up and down.",
      vi: "Xương cẳng tay phía ngón cái; xoay quanh xương trụ để lật sấp – ngửa bàn tay.",
    },
  },
  "Ulna": {
    name: { en: "Ulna", vi: "Xương trụ" },
    desc: {
      en: "Forearm bone on the little-finger side; its olecranon is the point of the elbow.",
      vi: "Xương cẳng tay phía ngón út; mỏm khuỷu của nó là đầu nhọn của khuỷu tay.",
    },
  },
  "Femur": {
    name: { en: "Femur", vi: "Xương đùi" },
    desc: {
      en: "Thigh bone, the longest and strongest bone of the body, from hip to knee.",
      vi: "Xương đùi — xương dài và khỏe nhất cơ thể, từ khớp háng đến gối.",
    },
  },
  "Patella": {
    name: { en: "Patella", vi: "Xương bánh chè" },
    desc: {
      en: "Kneecap: a sesamoid bone in the quadriceps tendon that protects the front of the knee.",
      vi: "Xương vừng nằm trong gân cơ tứ đầu đùi, che chở mặt trước khớp gối.",
    },
  },
  "Tibia": {
    name: { en: "Tibia", vi: "Xương chày" },
    desc: {
      en: "Shin bone, the main weight-bearing bone of the lower leg; its lower end forms the inner ankle.",
      vi: "Xương chịu lực chính của cẳng chân; đầu dưới tạo mắt cá trong.",
    },
  },
  "Fibula": {
    name: { en: "Fibula", vi: "Xương mác" },
    desc: {
      en: "Slender bone on the outer side of the lower leg; its lower end forms the outer ankle.",
      vi: "Xương mảnh ở phía ngoài cẳng chân; đầu dưới tạo mắt cá ngoài.",
    },
  },
  "Tarsal bones": {
    name: { en: "Tarsal bones", vi: "Xương cổ chân" },
    desc: {
      en: "Seven short bones of the hindfoot and midfoot (calcaneus, talus, navicular, cuboid and cuneiforms).",
      vi: "Bảy xương ngắn vùng gót và giữa bàn chân (xương gót, xương sên, xương thuyền, xương hộp và xương chêm).",
    },
  },
  "Metatarsal bones": {
    name: { en: "Metatarsal bones", vi: "Xương bàn chân" },
    desc: {
      en: "Five long bones from the midfoot to the toes that carry the arches and weight of the foot.",
      vi: "Năm xương dài từ giữa bàn chân tới các ngón, nâng vòm bàn chân và truyền trọng lượng cơ thể.",
    },
  },
  "Phalanges (toes)": {
    name: { en: "Phalanges (toes)", vi: "Đốt ngón chân" },
    desc: {
      en: "Fourteen toe bones: two in the big toe and three in each of the other four toes.",
      vi: "Mười bốn xương ngón chân: hai đốt ở ngón cái và ba đốt ở mỗi ngón còn lại.",
    },
  },
};

// Reference internal organs share the same atlas dictionary as the head/body structures.
for (const organ of ORGANS) {
  STRUCTURES[organ.label] = { name: organ.name, desc: organ.desc };
}

export const HAND_STRUCTURE: StructureInfo = {
  name: { en: "Hand skeleton", vi: "Bộ xương bàn tay" },
  desc: {
    en: "Carpals, metacarpals and phalanges tracked from 21 landmarks per hand — the bones are drawn in 3D over the hand veil.",
    vi: "Xương cổ tay, xương bàn và xương ngón được dựng 3D theo 21 điểm mốc mỗi bàn tay, phủ lên lớp phủ bàn tay.",
  },
};

export const LAYER_COLORS: Record<LayerKey, string> = {
  skull: "#bfe3ff",
  brain: "#ff9fc0",
  muscles: "#ff6b5e",
  eyes: "#fff3a8",
  outline: "#6fb6ff",
  hands: "#d9f0ff",
  body: "#cfe8ff",
  respiratory: ORGAN_SYSTEMS.respiratory.color,
  cardiovascular: ORGAN_SYSTEMS.cardiovascular.color,
  digestive: ORGAN_SYSTEMS.digestive.color,
  urinary: ORGAN_SYSTEMS.urinary.color,
};

/** Organ-system layers, in atlas order. */
export const ORGAN_LAYER_KEYS: readonly OrganSystemKey[] = ORGAN_SYSTEM_KEYS;

/** Body skeleton structures (procedural, pose-driven), in atlas order. */
export const BODY_LABELS: readonly string[] = [
  "Clavicle",
  "Scapula",
  "Sternum",
  "Ribs",
  "Costal cartilage",
  "Cervical vertebrae",
  "Thoracic vertebrae",
  "Lumbar vertebrae",
  "Intervertebral discs",
  "Sacrum",
  "Coccyx",
  "Hip bone (pelvis)",
  "Humerus",
  "Radius",
  "Ulna",
  "Femur",
  "Patella",
  "Tibia",
  "Fibula",
  "Tarsal bones",
  "Metatarsal bones",
  "Phalanges (toes)",
];

export const ATLAS_GROUPS: { layer: LayerKey; labels: string[] }[] = [
  {
    layer: "skull",
    labels: [
      "Frontal bone",
      "Parietal bone",
      "Temporal bone",
      "Occipital bone",
      "Nasal bone",
      "Zygomatic bone (cheekbone)",
      "Maxilla (upper jaw)",
      "Teeth",
      "Mandible (lower jaw)",
    ],
  },
  {
    layer: "brain",
    labels: [
      "Frontal lobe",
      "Parietal lobe",
      "Temporal lobe",
      "Occipital lobe",
      "Cerebellum",
      "Pons (brainstem)",
      "Medulla oblongata",
    ],
  },
  { layer: "eyes", labels: ["Eyeball"] },
  {
    layer: "muscles",
    labels: [
      "Frontalis",
      "Temporalis",
      "Orbicularis oculi",
      "Nasalis",
      "Zygomaticus major",
      "Masseter",
      "Orbicularis oris",
      "Depressor anguli oris",
      "Mentalis",
    ],
  },
  { layer: "hands", labels: [] },
  { layer: "body", labels: [...BODY_LABELS] },
  ...ORGAN_SYSTEM_KEYS.map((system) => ({
    layer: system as LayerKey,
    labels: organsOfSystem(system).map((organ) => organ.label),
  })),
];

export function structureName(label: string, locale: Locale): string {
  return STRUCTURES[label]?.name[locale] ?? label;
}

export function structureDescription(label: string, locale: Locale): string {
  return STRUCTURES[label]?.desc[locale] ?? "";
}
