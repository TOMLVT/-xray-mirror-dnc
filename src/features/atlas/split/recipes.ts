// How each organ comes apart: its layers in the order anatomy describes them, which meshes belong to
// each one, and textbook colours. Names are matched in lower case, so one recipe serves both atlases.
import type { Rgb } from "../data/model";
import type { SplitSource } from "./sources";

export interface Bi {
  vi: string;
  en: string;
}
const bi = (vi: string, en: string): Bi => ({ vi, en });

/** depth: from the surface inwards. flow: along the path of food, air ... region: from head to feet. kind: by tissue. */
export type Order = "depth" | "flow" | "region" | "kind";

export interface LayerSpec {
  id: string;
  name: Bi;
  note: Bi;
  match: RegExp;
  not?: RegExp;
  color: Rgb;
  /** Colours for some of the meshes, first match wins. */
  tints?: [RegExp, Rgb][];
}

export interface Recipe {
  id: string;
  /** Structure names (without "left"/"right") this recipe is for. */
  applies: RegExp;
  order: Order;
  sources: SplitSource[];
  layers: LayerSpec[];
}

const RED: Rgb = [0.84, 0.2, 0.18];
const BLUE: Rgb = [0.27, 0.42, 0.82];
const CREAM: Rgb = [0.93, 0.86, 0.68];
const GREEN: Rgb = [0.42, 0.66, 0.3];
const FLESH: Rgb = [0.85, 0.52, 0.48];

const HEART: Recipe = {
  id: "heart",
  applies: /^heart$/,
  order: "depth",
  sources: ["heart"],
  layers: [
    { id: "coronary", name: bi("Động mạch vành", "Coronary arteries"), note: bi("Nằm ngoài cùng, trong lớp thượng tâm mạc. Mang máu nuôi cơ tim.", "Outermost, in the epicardium. They feed the heart muscle."), match: /coronary artery|interventricular artery|conus artery/, color: RED },
    { id: "veins", name: bi("Tĩnh mạch tim", "Cardiac veins"), note: bi("Cũng nằm trên bề mặt. Gom máu của cơ tim về xoang vành.", "Also on the surface. They drain the heart muscle into the coronary sinus."), match: /cardiac vein|marginal vein|coronary sinus/, color: BLUE },
    { id: "wall", name: bi("Thành tim (cơ tim)", "Heart wall (myocardium)"), note: bi("Lớp cơ dày ở giữa, thất trái dày hơn thất phải. Xanh: tim phải, máu nghèo oxy. Đỏ: tim trái, máu giàu oxy.", "The thick middle layer, thicker on the left. Blue: right heart, oxygen-poor. Red: left heart, oxygen-rich."), match: /wall of|myocardial zone|heart (left|right) ventricle|cardiac atrium|interventricular septum/, color: [0.72, 0.3, 0.27], tints: [[/right/, [0.45, 0.53, 0.82]], [/septum/, [0.68, 0.42, 0.48]]] },
    { id: "papillary", name: bi("Cơ nhú", "Papillary muscles"), note: bi("Nhô vào lòng tâm thất, kéo dây chằng van để van không lật ngược.", "They project into the ventricles and pull on the valve cords so the valves do not turn inside out."), match: /papillary muscle/, color: [0.8, 0.38, 0.3] },
    { id: "valves", name: bi("Van tim", "Heart valves"), note: bi("Được nội tâm mạc phủ. Giữ máu chảy một chiều.", "Covered by endocardium. They keep blood moving one way."), match: /cusp|leaflet|valve/, color: CREAM, tints: [[/mitral|aortic/, [0.95, 0.78, 0.62]], [/tricuspid|pulmonary/, [0.72, 0.8, 0.93]]] },
    { id: "cavity", name: bi("Buồng tâm thất", "Ventricular chambers"), note: bi("Khoang chứa máu ở trong cùng, vẽ thành khối đặc để thấy hình dạng.", "The blood-filled space at the centre, drawn as a solid cast to show its shape."), match: /cavity of/, color: RED, tints: [[/right/, BLUE]] },
  ],
};

const LUNG: Recipe = {
  id: "lung",
  applies: /^(lung|(upper|middle|lower) lobe of lung)$/,
  order: "depth",
  sources: ["lung", "lungSegment"],
  layers: [
    { id: "segments", name: bi("Phân thùy phổi", "Bronchopulmonary segments"), note: bi("Mô phổi ở ngoài. Mỗi phân thùy có phế quản và động mạch riêng nên có thể cắt bỏ riêng.", "Lung tissue on the outside. Each segment has its own bronchus and artery, so it can be removed on its own."), match: /parenchyma/, color: FLESH, tints: [[/basal|(left|right) superior/, [0.79, 0.45, 0.47]], [/lateral|medial/, [0.93, 0.68, 0.55]]] },
    { id: "veins", name: bi("Tĩnh mạch phổi", "Pulmonary veins"), note: bi("Chạy ở rìa, giữa các phân thùy. Màu đỏ vì mang máu giàu oxy về tim.", "They run along the edges, between segments. Red because they carry oxygen-rich blood to the heart."), match: /vein/, color: RED },
    { id: "arteries", name: bi("Động mạch phổi", "Pulmonary arteries"), note: bi("Đi cùng phế quản ở giữa phân thùy. Màu xanh vì mang máu nghèo oxy từ tim.", "They follow the bronchi through the centre of each segment. Blue because they carry oxygen-poor blood."), match: /artery/, not: /bronchial artery/, color: BLUE },
    { id: "bronchial", name: bi("Động mạch phế quản", "Bronchial arteries"), note: bi("Mạch nhỏ nuôi thành phế quản và mô phổi.", "Small vessels that feed the walls of the bronchi and the lung tissue."), match: /bronchial artery/, color: [0.9, 0.45, 0.2] },
    { id: "bronchi", name: bi("Cây phế quản", "Bronchial tree"), note: bi("Trục trong cùng của mỗi phân thùy, dẫn khí vào ra.", "The core of each segment, carrying air in and out."), match: /bronchus|bronchial tree/, color: [0.8, 0.87, 0.9] },
  ],
};

/** For an atlas that has the segments but not the vessels and airways inside them. */
const LUNG_LOBES: Recipe = {
  id: "lung-lobes",
  applies: /^lung$/,
  order: "region",
  sources: ["lung"],
  layers: [
    { id: "upper", name: bi("Thùy trên", "Upper lobe"), note: bi("Phổi trái có thêm phần lưỡi, tương ứng thùy giữa bên phải.", "On the left it includes the lingula, the counterpart of the right middle lobe."), match: /(apical|apicoposterior|posterior|anterior) bronchopulmonary|lingular/, not: /basal/, color: [0.89, 0.6, 0.55] },
    { id: "middle", name: bi("Thùy giữa", "Middle lobe"), note: bi("Chỉ có ở phổi phải.", "Only the right lung has one."), match: /(lateral|medial) bronchopulmonary/, not: /basal/, color: [0.93, 0.74, 0.55] },
    { id: "lower", name: bi("Thùy dưới", "Lower lobe"), note: bi("Nằm sau và dưới, tựa lên cơ hoành.", "Behind and below, resting on the diaphragm."), match: /basal|superior bronchopulmonary/, color: [0.76, 0.42, 0.45] },
    { id: "hilum", name: bi("Rốn phổi", "Hilum"), note: bi("Cửa vào của phế quản, mạch máu và thần kinh ở mặt trong phổi.", "Where the bronchi, vessels and nerves enter, on the inner face of the lung."), match: /hil(um|us)/, color: [0.6, 0.72, 0.85] },
  ],
};

const AIRWAY: Recipe = {
  id: "airway",
  applies: /^(respiratory system|tracheobronchial tree)$/,
  order: "flow",
  sources: ["airway", "lung"],
  layers: [
    { id: "larynx", name: bi("Thanh quản", "Larynx"), note: bi("Khung sụn chứa dây thanh, mở đầu đường dẫn khí dưới.", "A frame of cartilage around the vocal folds, at the top of the lower airway."), match: /cricoid|thyroid cartilage|arytenoid|corniculate|epiglott|laryn/, color: [0.62, 0.8, 0.86] },
    { id: "trachea", name: bi("Khí quản", "Trachea"), note: bi("Ống có 16–20 vòng sụn hình chữ C giữ cho lòng luôn mở.", "A tube held open by 16 to 20 C-shaped rings of cartilage."), match: /trachea/, color: [0.72, 0.85, 0.88] },
    { id: "bronchi", name: bi("Cây phế quản", "Bronchial tree"), note: bi("Chia nhánh: phế quản chính, phế quản thùy, phế quản phân thùy.", "It branches into main, lobar and segmental bronchi."), match: /bronchus|bronchial tree/, color: [0.8, 0.87, 0.9] },
    { id: "lungs", name: bi("Mô phổi", "Lung tissue"), note: bi("Nơi trao đổi khí, chia thành thùy và phân thùy.", "Where gas is exchanged, divided into lobes and segments."), match: /bronchopulmonary segment|hil(um|us)/, color: FLESH },
    { id: "arteries", name: bi("Động mạch phổi", "Pulmonary arteries"), note: bi("Mang máu nghèo oxy từ tim tới phổi.", "They carry oxygen-poor blood from the heart to the lungs."), match: /artery/, not: /bronchial artery/, color: BLUE },
    { id: "bronchial", name: bi("Động mạch phế quản", "Bronchial arteries"), note: bi("Nuôi thành phế quản và mô phổi.", "They feed the bronchi and the lung tissue."), match: /bronchial artery/, color: [0.9, 0.45, 0.2] },
    { id: "veins", name: bi("Tĩnh mạch phổi", "Pulmonary veins"), note: bi("Mang máu giàu oxy về tim trái.", "They carry oxygen-rich blood back to the left heart."), match: /vein/, color: RED },
    { id: "diaphragm", name: bi("Cơ hoành", "Diaphragm"), note: bi("Cơ hít vào chính, ngăn ngực với bụng.", "The main muscle of breathing in, between chest and abdomen."), match: /diaphragm/, color: [0.72, 0.3, 0.27] },
  ],
};

const LIVER: Recipe = {
  id: "liver",
  applies: /^liver$/,
  order: "depth",
  sources: ["liver", "liverSegment"],
  layers: [
    { id: "ligaments", name: bi("Dây chằng", "Ligaments"), note: bi("Nếp phúc mạc treo gan vào cơ hoành và thành bụng.", "Folds of peritoneum that hang the liver from the diaphragm and the abdominal wall."), match: /ligament/, color: CREAM },
    { id: "surface", name: bi("Bao gan và các mặt", "Capsule and surfaces"), note: bi("Vỏ ngoài của gan, có vết ấn của các cơ quan kề bên.", "The outer covering, marked by the organs that lie against it."), match: /capsule|surface of liver|impression|bare area/, color: [0.7, 0.42, 0.36], tints: [[/capsule/, [0.78, 0.55, 0.48]]] },
    { id: "segments", name: bi("Hạ phân thùy", "Liver segments"), note: bi("Mỗi phần có mạch máu và đường mật riêng nên có thể cắt bỏ riêng. Màu khác nhau chỉ để phân biệt.", "Each has its own vessels and bile duct, so it can be removed on its own. The colours only tell them apart."), match: /segment$|segment (ii|iii|iv|v|vi|vii|viii)\b|lobe of liver/, not: /artery|vein|duct/, color: [0.55, 0.23, 0.2], tints: [[/segment ii$|superolateral|anterolateral/, [0.78, 0.45, 0.32]], [/segment iii$/, [0.86, 0.6, 0.38]], [/segment iv$|inferomedial|superomedial|quadrate/, [0.66, 0.36, 0.42]], [/segment v$|anteroinferior/, [0.6, 0.28, 0.22]], [/segment vi$|posteroinferior/, [0.74, 0.36, 0.28]], [/segment vii$|posterosuperior/, [0.52, 0.27, 0.33]], [/segment viii$|anterosuperior/, [0.8, 0.52, 0.48]]] },
    { id: "hepatic-veins", name: bi("Tĩnh mạch gan", "Hepatic veins"), note: bi("Chạy ở ranh giới giữa các hạ phân thùy, đưa máu ra khỏi gan.", "They run along the borders between segments and take blood out of the liver."), match: /hepatic vein/, color: [0.35, 0.45, 0.75] },
    { id: "portal", name: bi("Tĩnh mạch cửa", "Portal vein"), note: bi("Vào giữa mỗi hạ phân thùy, mang máu giàu dưỡng chất từ ruột.", "It enters the centre of each segment with nutrient-rich blood from the gut."), match: /portal vein/, color: [0.5, 0.38, 0.78] },
    { id: "artery", name: bi("Động mạch gan", "Hepatic artery"), note: bi("Đi cùng tĩnh mạch cửa, mang máu giàu oxy.", "It travels with the portal vein and brings oxygen-rich blood."), match: /hepatic artery/, color: RED },
    { id: "bile", name: bi("Đường mật trong gan", "Bile ducts"), note: bi("Đi cùng hai mạch trên. Mật chảy ngược chiều máu, ra ống gan chung.", "They travel with the two vessels above. Bile flows the opposite way to blood."), match: /biliary tree|hepatic duct/, color: GREEN },
    { id: "porta", name: bi("Cửa gan", "Porta hepatis"), note: bi("Nơi động mạch gan và tĩnh mạch cửa đi vào, ống mật đi ra.", "Where the hepatic artery and portal vein enter and the bile duct leaves."), match: /porta hepatis/, color: [0.8, 0.7, 0.5] },
  ],
};

const KIDNEY: Recipe = {
  id: "kidney",
  applies: /^kidney$/,
  order: "depth",
  sources: ["kidney"],
  layers: [
    { id: "capsule", name: bi("Bao xơ", "Fibrous capsule"), note: bi("Vỏ ngoài bằng mô liên kết, giữ hình dạng và bảo vệ thận.", "An outer coat of connective tissue that holds the shape and protects the kidney."), match: /capsule/, color: [0.88, 0.7, 0.62] },
    { id: "cortex", name: bi("Vỏ thận", "Cortex"), note: bi("Vùng ngoài, chứa các cầu thận lọc máu.", "The outer region, home of the filters (glomeruli)."), match: /cortex/, color: [0.72, 0.36, 0.3] },
    { id: "columns", name: bi("Cột thận", "Renal columns"), note: bi("Phần từ vỏ đi vào giữa các tháp, là đường cho mạch máu.", "Extensions of the cortex between the pyramids; vessels run through them."), match: /column/, color: [0.82, 0.5, 0.4] },
    { id: "pyramids", name: bi("Tháp thận (tủy thận)", "Renal pyramids (medulla)"), note: bi("Vùng trong, gồm các ống cô đặc nước tiểu.", "The inner region, made of the tubules that concentrate urine."), match: /pyramid/, color: [0.6, 0.22, 0.24] },
    { id: "papillae", name: bi("Nhú thận", "Renal papillae"), note: bi("Đỉnh của tháp, nơi nước tiểu nhỏ vào đài thận.", "The tips of the pyramids, where urine drips into the calyces."), match: /papilla/, color: [0.92, 0.66, 0.42] },
    { id: "hilum", name: bi("Rốn thận", "Hilum"), note: bi("Cửa ở bờ trong, nơi mạch máu, thần kinh và niệu quản ra vào.", "The opening on the inner border for the vessels, nerves and ureter."), match: /hilum/, color: [0.9, 0.82, 0.55] },
  ],
};

const FRONTAL: Rgb = [0.86, 0.55, 0.5];
const PARIETAL: Rgb = [0.93, 0.78, 0.45];
const TEMPORAL: Rgb = [0.52, 0.72, 0.56];
const OCCIPITAL: Rgb = [0.52, 0.62, 0.84];
const BRAIN: Recipe = {
  id: "brain",
  applies: /^(brain|cerebral hemisphere|forebrain|cerebrum)$/,
  order: "depth",
  sources: ["brain"],
  layers: [
    {
      id: "cortex",
      name: bi("Vỏ não", "Cerebral cortex"),
      note: bi("Lớp chất xám ngoài cùng. Hồng: thùy trán. Vàng: thùy đỉnh. Xanh lá: thùy thái dương. Xanh dương: thùy chẩm.", "The outer sheet of grey matter. Pink: frontal lobe. Yellow: parietal. Green: temporal. Blue: occipital."),
      match: /gyrus|gyri\b|cuneus|lobule|operculum|\bpole\b|planum|insula|piriform|subcallosal area|olfactory/,
      color: [0.82, 0.66, 0.66],
      tints: [
        [/occipital (gyrus|pole|fusiform)|cuneus$|^(left |right )?cuneus|lingual/, OCCIPITAL],
        [/precuneus|parietal|postcentral|supramarginal|angular/, PARIETAL],
        [/temporal|fusiform|parahippocampal|perirhinal|planum|ambiens|piriform/, TEMPORAL],
        [/insula/, [0.72, 0.55, 0.78]],
        [/cingul|subcallosal/, [0.88, 0.68, 0.74]],
        [/frontal|precentral|orbital|rectus|straight|rostral|paracentral|olfactory/, FRONTAL],
      ],
    },
    { id: "white", name: bi("Chất trắng", "White matter"), note: bi("Các bó sợi dưới vỏ, nối các vùng não. Thể chai nối hai bán cầu.", "Fibre bundles under the cortex that link brain areas. The corpus callosum joins the two hemispheres."), match: /white matter of (forebrain|left temporal|right temporal)|internal capsule|corpus callosum|commissure|optic (radiation|tract|chiasm)|fornix/, color: [0.93, 0.91, 0.85] },
    { id: "basal", name: bi("Nhân nền và hệ viền", "Basal nuclei and limbic areas"), note: bi("Chất xám nằm sâu: điều hòa vận động, trí nhớ và cảm xúc.", "Deep grey matter for movement control, memory and emotion."), match: /caudate|putamen|pallidus|claustrum|accumbens|amygdal|hippocampus|archicortex|basal forebrain|septal nuclei|stria terminalis|basal nucleus|cortical nucleus|central nuclear group|(left|right) (lateral|medial) nucleus/, color: [0.62, 0.47, 0.76] },
    { id: "diencephalon", name: bi("Gian não", "Diencephalon"), note: bi("Đồi thị chuyển tiếp cảm giác, vùng hạ đồi giữ cân bằng cơ thể.", "The thalamus relays sensation; the hypothalamus keeps the body in balance."), match: /thalam|\bhth\b|habenul|pineal|tuber cinereum|geniculate|zona incerta|midline nuclear|ventral posterior (lateral|medial) nucleus/, color: [0.9, 0.55, 0.3] },
    { id: "ventricles", name: bi("Não thất", "Ventricles"), note: bi("Các khoang chứa dịch não tủy ở giữa não.", "The spaces at the centre of the brain that hold cerebrospinal fluid."), match: /ventricle|aqueduct|central canal/, color: [0.38, 0.72, 0.88] },
    { id: "stem", name: bi("Thân não", "Brain stem"), note: bi("Trung não, cầu não và hành não. Nối não với tủy sống, điều khiển thở và nhịp tim.", "Midbrain, pons and medulla. It joins the brain to the spinal cord and controls breathing and heart rate."), match: /midbrain|\bpons\b|pontine|medulla|colliculus|cerebral (crus|peduncle)|nigra|red nucleus|olive|pretectal/, not: /central canal/, color: [0.78, 0.62, 0.45] },
    { id: "cerebellum", name: bi("Tiểu não", "Cerebellum"), note: bi("Nằm sau thân não, giữ thăng bằng và phối hợp động tác.", "Behind the brain stem, for balance and coordination."), match: /cerebell|hindbrain/, color: [0.56, 0.6, 0.72] },
  ],
};

const EYE: Recipe = {
  id: "eye",
  applies: /^(eye|eyeball)$/,
  order: "depth",
  sources: ["eye"],
  layers: [
    { id: "adnexa", name: bi("Cơ vận nhãn, mi mắt và lệ bộ", "Eye muscles, lids and tear apparatus"), note: bi("Bao quanh nhãn cầu: xoay mắt, che chở và làm ướt mắt.", "Around the eyeball: they turn, shield and moisten it."), match: /rectus|oblique|levator|eyelid|lacrimal/, not: /conjunctiva/, color: [0.74, 0.35, 0.3], tints: [[/lacrimal/, [0.6, 0.78, 0.86]], [/eyelid/, [0.92, 0.72, 0.64]]] },
    { id: "conjunctiva", name: bi("Kết mạc", "Conjunctiva"), note: bi("Màng mỏng lót mặt trong mi mắt và phủ phần trắng của mắt.", "A thin membrane that lines the lids and covers the white of the eye."), match: /conjunctiva/, color: [0.92, 0.72, 0.66] },
    { id: "fibrous", name: bi("Lớp xơ", "Fibrous tunic"), note: bi("Lớp ngoài cùng của nhãn cầu: củng mạc trắng và giác mạc trong suốt.", "The outer coat of the eyeball: the white sclera and the clear cornea."), match: /sclera|cornea|corneoscleral|trabecular/, color: [0.92, 0.91, 0.87], tints: [[/cornea$|cornea /, [0.62, 0.82, 0.9]]] },
    { id: "vascular", name: bi("Lớp mạch", "Vascular tunic"), note: bi("Lớp giữa: hắc mạc nuôi mắt, thể mi chỉnh thể thủy tinh, mống mắt chỉnh ánh sáng.", "The middle coat: the choroid feeds the eye, the ciliary body adjusts the lens, the iris controls light."), match: /choroid|ciliary|iris|pupil/, color: [0.62, 0.26, 0.24], tints: [[/iris/, [0.35, 0.55, 0.5]], [/pupil/, [0.15, 0.15, 0.17]]] },
    { id: "neural", name: bi("Lớp thần kinh (võng mạc)", "Neural tunic (retina)"), note: bi("Lớp trong cùng, nhận ánh sáng. Hố trung tâm nhìn rõ nhất.", "The inner coat, which senses light. Vision is sharpest at the fovea."), match: /retina|macula|fovea|optic disc|ora serrata/, color: [0.93, 0.6, 0.35] },
    { id: "lens", name: bi("Thể thủy tinh và dây treo", "Lens and its ligaments"), note: bi("Hội tụ ánh sáng lên võng mạc.", "It focuses light on the retina."), match: /lens$|lens /, color: [0.75, 0.86, 0.9], tints: [[/ligament/, CREAM]] },
    { id: "humours", name: bi("Thủy dịch và dịch kính", "Aqueous and vitreous humour"), note: bi("Chất lỏng và chất gel lấp đầy mắt, vẽ thành khối đặc.", "The fluid and gel that fill the eye, drawn as solid casts."), match: /aqueous|vitreous|anterior chamber/, color: [0.55, 0.76, 0.92] },
  ],
};

const COLON: Recipe = {
  id: "large-intestine",
  applies: /^(large intestine|colon)$/,
  order: "flow",
  sources: ["gut"],
  layers: [
    { id: "cecum", name: bi("Manh tràng và ruột thừa", "Caecum and appendix"), note: bi("Đoạn đầu, nhận thức ăn đã tiêu từ hồi tràng qua van hồi manh tràng.", "The first part. It receives the contents of the ileum through the ileocaecal valve."), match: /c(a)?ecum|appendix|ileoc/, color: [0.75, 0.45, 0.42] },
    { id: "ascending", name: bi("Đại tràng lên", "Ascending colon"), note: bi("Đi lên bên phải bụng tới dưới gan.", "Up the right side of the abdomen to the liver."), match: /ascending colon|hepatic flexure/, not: /descending/, color: [0.86, 0.55, 0.48] },
    { id: "transverse", name: bi("Đại tràng ngang", "Transverse colon"), note: bi("Vắt ngang bụng từ phải sang trái.", "Across the abdomen from right to left."), match: /transverse colon|splenic flexure/, color: [0.9, 0.64, 0.52] },
    { id: "descending", name: bi("Đại tràng xuống", "Descending colon"), note: bi("Đi xuống bên trái bụng.", "Down the left side of the abdomen."), match: /descending colon/, color: [0.82, 0.5, 0.46] },
    { id: "sigmoid", name: bi("Đại tràng sigma", "Sigmoid colon"), note: bi("Đoạn cong hình chữ S trong hố chậu trái.", "The S-shaped part in the left pelvis."), match: /sigmoid/, color: [0.76, 0.42, 0.42] },
    { id: "rectum", name: bi("Trực tràng", "Rectum"), note: bi("Đoạn cuối, nằm trước xương cùng.", "The last part, in front of the sacrum."), match: /rectum|anal/, color: [0.66, 0.34, 0.36] },
    { id: "taeniae", name: bi("Dải cơ dọc", "Taeniae coli"), note: bi("Ba dải cơ chạy dọc mặt ngoài, kéo ruột thành các túi phình.", "Three bands of muscle along the outside that gather the colon into pouches."), match: /taenia/, color: CREAM },
  ],
};

const SMALL_BOWEL: Recipe = {
  id: "small-intestine",
  applies: /^small intestine$/,
  order: "flow",
  sources: ["gut"],
  layers: [
    { id: "duodenum", name: bi("Tá tràng", "Duodenum"), note: bi("Đoạn đầu và ngắn nhất, cong hình chữ C quanh đầu tụy, nhận mật và dịch tụy.", "The first and shortest part, C-shaped around the head of the pancreas. Bile and pancreatic juice enter here."), match: /duoden|hepatopancreatic/, color: [0.92, 0.7, 0.45] },
    { id: "jejunum", name: bi("Hỗng tràng", "Jejunum"), note: bi("Đoạn giữa, dài khoảng 0,9 m khi còn sống.", "The middle part, about 0.9 m long in life."), match: /jejunum/, color: [0.88, 0.55, 0.5] },
    { id: "ileum", name: bi("Hồi tràng", "Ileum"), note: bi("Đoạn cuối và dài nhất, khoảng 1,8 m, nối với manh tràng.", "The last and longest part, about 1.8 m, joining the caecum."), match: /ileum/, color: [0.74, 0.42, 0.44] },
  ],
};

const PANCREAS: Recipe = {
  id: "pancreas",
  applies: /^pancreas$/,
  order: "depth",
  sources: ["liver"],
  layers: [
    { id: "tissue", name: bi("Nhu mô tụy", "Pancreatic tissue"), note: bi("Mô tuyến tiết dịch tiêu hóa và hormon.", "Gland tissue that makes digestive juice and hormones."), match: /parenchyma/, color: [0.91, 0.76, 0.5] },
    { id: "ducts", name: bi("Ống tụy", "Pancreatic ducts"), note: bi("Nằm trong nhu mô, đưa dịch tụy xuống tá tràng.", "Inside the gland, taking its juice to the duodenum."), match: /duct/, color: GREEN },
  ],
};

const BREAST: Recipe = {
  id: "breast",
  applies: /^mammary gland$/,
  order: "depth",
  sources: ["female"],
  layers: [
    { id: "nipple", name: bi("Núm vú và quầng vú", "Nipple and areola"), note: bi("Trên bề mặt da, nơi các ống dẫn sữa mở ra.", "On the skin, where the milk ducts open."), match: /nipple|areola/, color: [0.72, 0.42, 0.4] },
    { id: "fat", name: bi("Mô mỡ", "Fat"), note: bi("Bao quanh các thùy tuyến, quyết định kích thước vú.", "Surrounds the lobes and sets the size of the breast."), match: /adipose/, color: [0.96, 0.85, 0.52] },
    { id: "ligament", name: bi("Dây chằng treo vú", "Suspensory ligaments"), note: bi("Mô liên kết nâng đỡ tuyến vú.", "Connective tissue that supports the gland."), match: /ligament/, color: CREAM },
    { id: "lobes", name: bi("Thùy tuyến", "Lobes"), note: bi("Chứa các nang tạo sữa.", "They hold the alveoli that make milk."), match: /mammary lobe/, color: [0.88, 0.5, 0.58] },
    { id: "ducts", name: bi("Ống và xoang sữa", "Milk ducts and sinuses"), note: bi("Dẫn sữa từ thùy tuyến ra núm vú.", "They take milk from the lobes to the nipple."), match: /lactiferous/, color: [0.6, 0.42, 0.72] },
  ],
};

const SKULL: Recipe = {
  id: "skull",
  applies: /^skull$/,
  order: "region",
  sources: ["skull"],
  layers: [
    { id: "vault", name: bi("Xương sọ não", "Brain case"), note: bi("Các xương ôm quanh và bảo vệ não. Mỗi xương một màu.", "The bones that surround and protect the brain, one colour each."), match: /frontal bone|parietal bone|occipital bone|temporal bone|sphenoid|ethmoid/, color: [0.89, 0.86, 0.78], tints: [[/frontal/, [0.93, 0.72, 0.55]], [/parietal/, [0.93, 0.86, 0.6]], [/occipital/, [0.65, 0.74, 0.88]], [/temporal/, [0.66, 0.82, 0.66]], [/sphenoid/, [0.86, 0.66, 0.78]], [/ethmoid/, [0.75, 0.68, 0.86]]] },
    { id: "face", name: bi("Xương mặt", "Facial bones"), note: bi("Đỡ khuôn mặt, tạo hốc mũi và hốc mắt, giữ răng hàm trên.", "They support the face, form the nose and orbits, and hold the upper teeth."), match: /maxilla|zygomatic|nasal|lacrimal bone|palatine|vomer|concha/, color: [0.89, 0.8, 0.7], tints: [[/maxilla/, [0.94, 0.78, 0.66]], [/concha|vomer/, [0.74, 0.82, 0.86]], [/palatine|lacrimal/, [0.82, 0.74, 0.88]], [/nasal/, [0.93, 0.88, 0.62]]] },
    { id: "jaw", name: bi("Xương hàm dưới", "Mandible"), note: bi("Xương sọ duy nhất cử động được rõ rệt.", "The only skull bone that moves freely."), match: /mandible|mandibular ligament/, color: [0.84, 0.84, 0.76] },
    { id: "hyoid", name: bi("Xương móng", "Hyoid bone"), note: bi("Nằm riêng ở cổ, không khớp với xương nào.", "It sits alone in the neck and joins no other bone."), match: /hyoid/, not: /ligament/, color: [0.72, 0.78, 0.86] },
    { id: "eyes", name: bi("Mắt, tuyến lệ và má", "Eyes, tear glands and cheeks"), note: bi("Phần mềm mà dữ liệu gốc xếp chung vào sọ, không phải xương.", "Soft parts that the source data files under the skull. They are not bone."), match: /lens|eyeball|cheek|choroid|cornea|iris|sclera|vitreous|lacrimal gland/, color: [0.86, 0.66, 0.6] },
  ],
};

const SPINE: Recipe = {
  id: "spine",
  applies: /^(vertebral column|vertebra)$/,
  order: "region",
  sources: ["spine"],
  layers: [
    { id: "cervical", name: bi("Đốt sống cổ (C1–C7)", "Cervical vertebrae (C1–C7)"), note: bi("Bảy đốt ở cổ, đỡ và xoay đầu.", "Seven in the neck; they carry and turn the head."), match: /cervical vertebra|^atlas|^axis|vertebral bone [12]$/, color: [0.94, 0.78, 0.6] },
    { id: "thoracic", name: bi("Đốt sống ngực (T1–T12)", "Thoracic vertebrae (T1–T12)"), note: bi("Mười hai đốt, khớp với xương sườn.", "Twelve, joined to the ribs."), match: /thoracic vertebra/, not: /disk|symphysis/, color: [0.74, 0.84, 0.72] },
    { id: "lumbar", name: bi("Đốt sống thắt lưng", "Lumbar vertebrae"), note: bi("Thường có năm đốt (L1–L5), to nhất vì chịu nhiều tải nhất.", "Usually five (L1–L5), the largest because they bear the most weight."), match: /lumbar vertebra/, color: [0.7, 0.78, 0.9] },
    { id: "sacrum", name: bi("Xương cùng và xương cụt", "Sacrum and coccyx"), note: bi("Các đốt đã dính liền, nối cột sống với khung chậu.", "Fused vertebrae that join the spine to the pelvis."), match: /sacrum|coccyx/, color: [0.86, 0.72, 0.84] },
    { id: "discs", name: bi("Đĩa đệm", "Intervertebral discs"), note: bi("Nằm giữa các đốt sống, giúp cột sống cử động và chịu lực.", "Between the vertebrae, letting the spine move and take load."), match: /symphysis|disk|disc/, color: [0.5, 0.74, 0.86] },
  ],
};

export const RECIPES: readonly Recipe[] = [HEART, LUNG, LUNG_LOBES, AIRWAY, LIVER, KIDNEY, BRAIN, EYE, COLON, SMALL_BOWEL, PANCREAS, BREAST, SKULL, SPINE];

/** A region of the body comes apart by tissue, in the order a dissection meets them. */
export const TISSUES: { cat: string; note: Bi }[] = [
  { cat: "skin", note: bi("Lớp ngoài cùng, che chở cơ thể.", "The outermost layer, which shields the body.") },
  { cat: "fascia", note: bi("Lớp mô liên kết dưới da, bọc lấy cơ.", "Connective tissue under the skin that wraps the muscles.") },
  { cat: "muscle", note: bi("Nằm dưới mạc, bám vào xương qua gân.", "Under the fascia, attached to bone by tendons.") },
  { cat: "vein", note: bi("Đưa máu về tim. Có nhánh nông dưới da và nhánh sâu đi giữa các cơ.", "They return blood to the heart; some lie under the skin, others between the muscles.") },
  { cat: "artery", note: bi("Mang máu từ tim, phần lớn đi sâu giữa các cơ.", "They carry blood from the heart, mostly deep between the muscles.") },
  { cat: "nervous", note: bi("Thần kinh thường đi cùng mạch máu.", "Nerves usually travel with the vessels.") },
  { cat: "lymph", note: bi("Mạch và hạch dẫn dịch mô, tham gia miễn dịch.", "Vessels and nodes that drain tissue fluid and help immunity.") },
  { cat: "organ", note: bi("Các cơ quan nằm trong khoang cơ thể.", "The organs inside the body cavities.") },
  { cat: "reproductive", note: bi("Cơ quan sinh dục và vú.", "Reproductive organs and breast.") },
  { cat: "pregnancy", note: bi("Bánh nhau và dây rốn.", "Placenta and umbilical cord.") },
  { cat: "ligament", note: bi("Nối xương với xương, giữ vững khớp.", "They join bone to bone and steady the joints.") },
  { cat: "cartilage", note: bi("Lót đầu xương, giúp khớp trượt êm.", "It lines the ends of bones so joints glide.") },
  { cat: "bone", note: bi("Lớp sâu nhất ở tay chân, làm khung nâng đỡ.", "The deepest layer in the limbs, the frame that supports the rest.") },
];

/** Organs modelled as one solid mesh: their layers can be described but not pulled apart. */
export interface WallText {
  applies: RegExp;
  sources: SplitSource[];
  /** From the outside in. */
  layers: Bi[];
  /** The same organ, with real layers, in another bundled atlas. */
  elsewhere?: { source: string; ids: { left: string; right: string; both: string } };
}

const SEROSA = bi("Thanh mạc: màng trơn bọc ngoài", "Serosa: the smooth outer membrane");
const SUBMUCOSA = bi("Dưới niêm mạc: mô liên kết, mạch máu, thần kinh", "Submucosa: connective tissue, vessels, nerves");
const MUCOSA = bi("Niêm mạc: lớp trong cùng, tiếp xúc thức ăn", "Mucosa: the innermost layer, in contact with food");
export const WALLS: readonly WallText[] = [
  { applies: /^stomach$/, sources: ["stomach", "gutWall"], layers: [SEROSA, bi("Lớp cơ: dọc, vòng và chéo (chỉ dạ dày có lớp chéo)", "Muscularis: longitudinal, circular and oblique (only the stomach has the oblique one)"), SUBMUCOSA, MUCOSA] },
  { applies: /^(duodenum|(ascending|transverse|descending|sigmoid) colon|jejunum|ileum)$/, sources: ["gutWall"], layers: [SEROSA, bi("Lớp cơ: dọc bên ngoài, vòng bên trong", "Muscularis: longitudinal outside, circular inside"), SUBMUCOSA, MUCOSA] },
  { applies: /^urinary bladder$/, sources: ["bladder"], layers: [bi("Cơ bàng quang (cơ detrusor): các bó cơ trơn đan chéo", "Detrusor: crisscrossing bands of smooth muscle"), bi("Biểu mô chuyển tiếp: lót bên trong, giãn được khi bàng quang đầy", "Transitional epithelium: the lining, which stretches as the bladder fills")] },
  {
    applies: /^kidney$/,
    sources: ["kidney"],
    layers: [bi("Bao xơ", "Fibrous capsule"), bi("Vỏ thận", "Cortex"), bi("Tủy thận: tháp thận và cột thận", "Medulla: pyramids and columns"), bi("Nhú thận, đài thận và bể thận", "Papillae, calyces and pelvis")],
    elsewhere: { source: "hra-vhf-lite", ids: { left: "UBERON:0004538", right: "UBERON:0004539", both: "UBERON:0002113" } },
  },
];
