// How the layers of a structure work together: what flows from one to the next, and what holds what.
// Drawn as arrows between the layers. Each rests on the sources of its recipe (see sources.ts).
import type { Bi } from "./recipes";

/** What an arrow carries; sets its colour. */
export type LinkKind = "oxy" | "deoxy" | "portal" | "air" | "bile" | "urine" | "food" | "milk" | "signal" | "light" | "force";

/** Colour of each anatomical flow kind, shared by split view, board cards, and detail popup. */
export const LINK_COLOR: Record<LinkKind, string> = {
  oxy: "#d8402f",
  deoxy: "#4a72d6",
  portal: "#8060c4",
  air: "#1f9db8",
  bile: "#5c9c36",
  urine: "#c9971a",
  food: "#b8713a",
  milk: "#c0679a",
  signal: "#8a62c8",
  light: "#dc9a12",
  force: "#74808d",
};

export interface LinkSpec {
  from: string;
  to: string;
  kind: LinkKind;
  text: Bi;
}

const link = (from: string, to: string, kind: LinkKind, vi: string, en: string): LinkSpec => ({ from, to, kind, text: { vi, en } });

/** By recipe; layers are named by their ids. */
export const LINKS: Record<string, LinkSpec[]> = {
  heart: [
    link("coronary", "wall", "oxy", "Máu giàu oxy nuôi cơ tim", "Oxygen-rich blood feeds the muscle"),
    link("wall", "veins", "deoxy", "Máu nghèo oxy", "Oxygen-poor blood"),
    link("papillary", "valves", "force", "Giữ lá van", "Hold the flaps"),
    link("cavity", "valves", "oxy", "Thất bóp, máu qua van", "Blood is pumped out"),
  ],
  lung: [
    link("bronchi", "segments", "air", "Khí vào phế nang", "Air to the alveoli"),
    link("arteries", "segments", "deoxy", "Máu nghèo oxy từ tim", "Oxygen-poor blood from the heart"),
    link("segments", "veins", "oxy", "Máu giàu oxy", "Oxygen-rich blood"),
    link("bronchial", "bronchi", "oxy", "Nuôi phế quản", "Feed the bronchi"),
  ],
  "lung-lobes": [
    link("hilum", "upper", "air", "Phế quản, mạch máu vào thùy trên", "Bronchus and vessels, upper lobe"),
    link("hilum", "middle", "air", "Vào thùy giữa", "To the middle lobe"),
    link("hilum", "lower", "air", "Vào thùy dưới", "To the lower lobe"),
  ],
  airway: [
    link("larynx", "trachea", "air", "Khí hít vào", "Air in"),
    link("trachea", "bronchi", "air", "Chia nhánh", "Branches"),
    link("bronchi", "lungs", "air", "Tới phế nang", "To the alveoli"),
    link("arteries", "lungs", "deoxy", "Máu nghèo oxy", "Oxygen-poor blood"),
    link("lungs", "veins", "oxy", "Máu giàu oxy về tim", "Oxygen-rich blood to the heart"),
    link("diaphragm", "lungs", "force", "Co xuống, phổi nở ra", "Contracts, the lungs expand"),
  ],
  liver: [
    link("portal", "segments", "portal", "Máu giàu dưỡng chất từ ruột", "Nutrient-rich blood from the gut"),
    link("artery", "segments", "oxy", "Máu giàu oxy", "Oxygen-rich blood"),
    link("segments", "hepatic-veins", "deoxy", "Máu ra khỏi gan", "Blood leaves"),
    link("segments", "bile", "bile", "Mật do tế bào gan tiết", "Bile made by liver cells"),
  ],
  kidney: [
    link("hilum", "columns", "oxy", "Mạch máu đi vào", "Vessels enter"),
    link("columns", "cortex", "oxy", "Máu tới vỏ", "Blood to the cortex"),
    link("cortex", "pyramids", "urine", "Dịch lọc", "Filtrate"),
    link("pyramids", "papillae", "urine", "Nước tiểu", "Urine"),
    link("papillae", "hilum", "urine", "Ra đài, bể thận", "To calyces, pelvis"),
  ],
  brain: [
    link("cortex", "white", "signal", "Tín hiệu", "Signals"),
    link("basal", "diencephalon", "signal", "Điều chỉnh vận động", "Movement control"),
    link("diencephalon", "cortex", "signal", "Cảm giác qua đồi thị lên vỏ", "Sensation via the thalamus"),
    link("white", "stem", "signal", "Lệnh vận động xuống tủy", "Motor commands to the cord"),
    link("cerebellum", "stem", "signal", "Phối hợp", "Coordination"),
  ],
  eye: [
    link("adnexa", "fibrous", "force", "Cơ xoay mắt", "Muscles turn it"),
    link("fibrous", "lens", "light", "Ánh sáng qua giác mạc", "Light through the cornea"),
    link("lens", "neural", "light", "Hội tụ", "Focus"),
    link("vascular", "neural", "oxy", "Nuôi mắt", "Feeds it"),
    link("vascular", "lens", "force", "Thể mi chỉnh độ cong", "Ciliary body shapes it"),
  ],
  "large-intestine": [
    link("cecum", "ascending", "food", "Chất từ hồi tràng", "Contents from the ileum"),
    link("ascending", "transverse", "food", "Hút nước", "Water absorbed"),
    link("transverse", "descending", "food", "Đặc dần", "Thickens"),
    link("descending", "sigmoid", "food", "Phân", "Faeces"),
    link("sigmoid", "rectum", "food", "Ra ngoài", "Out"),
  ],
  "small-intestine": [
    link("duodenum", "jejunum", "food", "Đã trộn mật và dịch tụy", "Mixed with bile and pancreatic juice"),
    link("jejunum", "ileum", "food", "Dưỡng chất được hấp thu dần", "Nutrients absorbed on the way"),
  ],
  pancreas: [link("tissue", "ducts", "bile", "Dịch tụy", "Pancreatic juice")],
  breast: [
    link("ligament", "lobes", "force", "Nâng đỡ", "Support"),
    link("lobes", "ducts", "milk", "Sữa", "Milk"),
    link("ducts", "nipple", "milk", "Sữa ra núm vú", "Milk to the nipple"),
  ],
  skull: [
    link("vault", "jaw", "force", "Khớp thái dương hàm", "Temporomandibular joint"),
    link("vault", "hyoid", "force", "Dây chằng treo từ mỏm trâm", "Ligament from the styloid process"),
    link("eyes", "face", "force", "Nằm trong hốc mắt", "Sit in the orbits"),
  ],
  spine: [
    link("cervical", "thoracic", "force", "Trọng lượng cơ thể", "Body weight"),
    link("thoracic", "lumbar", "force", "Tăng dần", "Increases"),
    link("lumbar", "sacrum", "force", "Xuống khung chậu", "To the pelvis"),
  ],
};

/** For a region of the body, whose layers are its tissues. */
export const TISSUE_LINKS: LinkSpec[] = [
  link("artery", "muscle", "oxy", "Máu giàu oxy", "Oxygen-rich blood"),
  link("muscle", "vein", "deoxy", "Máu về tim", "Blood returns"),
  link("nervous", "muscle", "signal", "Lệnh co cơ", "Signals to contract"),
  link("muscle", "bone", "force", "Gân kéo xương", "Tendons pull bone"),
  link("cartilage", "bone", "force", "Lót đầu xương", "Lines the ends"),
];
