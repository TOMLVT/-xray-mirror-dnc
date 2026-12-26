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
    { id: "coronary", name: bi("Động mạch vành", "Coronary arteries"), note: bi("Nằm ngoài cùng trong rãnh vành và lớp thượng tâm mạc, xuất phát từ xoang động mạch chủ lên. Cấp máu giàu oxy nuôi toàn bộ cơ tim; tắc nghẽn gây nhồi máu cơ tim cấp.", "Outermost in the epicardium and coronary sulci, arising from the aortic sinuses. Supply oxygenated blood to the myocardium; occlusion causes acute myocardial infarction."), match: /coronary artery|interventricular artery|conus artery/, color: RED },
    { id: "veins", name: bi("Tĩnh mạch tim", "Cardiac veins"), note: bi("Chạy song hành với động mạch vành trên bề mặt thượng tâm mạc. Thu gom máu nghèo oxy từ mao mạch cơ tim đổ về xoang vành ở mặt sau tim rồi vào tâm nhĩ phải.", "Run alongside the coronary arteries on the epicardial surface. Drain deoxygenated blood from the myocardium via the coronary sinus into the right atrium."), match: /cardiac vein|marginal vein|coronary sinus/, color: BLUE },
    { id: "wall", name: bi("Thành tim (cơ tim)", "Heart wall (myocardium)"), note: bi("Lớp cơ tim vân đặc biệt dày ở giữa, co bóp tạo lực bơm máu. Thành thất trái dày gấp 2–3 lần thất phải do phải thắng áp lực vòng tuần hoàn lớn. Xanh: tim phải (máu nghèo oxy); Đỏ: tim trái (máu giàu oxy).", "Thick middle muscular layer generating contractile force. The left ventricular wall is 2–3× thicker than the right to overcome systemic resistance. Blue: right heart (deoxygenated); Red: left heart (oxygenated)."), match: /wall of|myocardial zone|heart (left|right) ventricle|cardiac atrium|interventricular septum/, color: [0.72, 0.3, 0.27], tints: [[/right/, [0.45, 0.53, 0.82]], [/septum/, [0.68, 0.42, 0.48]]] },
    { id: "papillary", name: bi("Cơ nhú", "Papillary muscles"), note: bi("Các khối cơ hình nón nhô từ thành trong tâm thất vào lòng buồng tim. Co đồng thời với tâm thất để kéo căng thừng gân (chordae tendineae), ngăn lá van nhĩ–thất lật ngược về tâm nhĩ trong thì tâm thu.", "Conical muscular projections from the inner ventricular walls. Contract during systole to tense the chordae tendineae, preventing eversion of the atrioventricular valve leaflets."), match: /papillary muscle/, color: [0.8, 0.38, 0.3] },
    { id: "valves", name: bi("Van tim", "Heart valves"), note: bi("Gồm van nhĩ–thất (hai lá, ba lá) và van bán nguyệt (động mạch chủ, động mạch phổi), cấu tạo từ mô liên kết xơ phủ nội tâm mạc. Đóng mở thụ động theo chênh áp để duy trì dòng máu chảy một chiều.", "Comprises atrioventricular (mitral, tricuspid) and semilunar (aortic, pulmonary) valves of endocardium-covered fibrous tissue. Open and close passively with pressure gradients to ensure unidirectional flow."), match: /cusp|leaflet|valve/, color: CREAM, tints: [[/mitral|aortic/, [0.95, 0.78, 0.62]], [/tricuspid|pulmonary/, [0.72, 0.8, 0.93]]] },
    { id: "cavity", name: bi("Buồng tâm thất", "Ventricular chambers"), note: bi("Không gian lòng buồng chứa máu ở trung tâm tim (mô phỏng dạng khối đặc để quan sát thể tích và hình thái). Thất phải bơm máu lên phổi; thất trái bơm máu qua van động mạch chủ đi nuôi toàn thân.", "Central blood-filled cavities rendered as a solid cast to show chamber geometry. The right ventricle pumps blood to the pulmonary circulation; the left ventricle ejects blood into the systemic aorta."), match: /cavity of/, color: RED, tints: [[/right/, BLUE]] },
  ],
};

const LUNG: Recipe = {
  id: "lung",
  applies: /^(lung|(upper|middle|lower) lobe of lung)$/,
  order: "depth",
  sources: ["lung", "lungSegment"],
  layers: [
    { id: "segments", name: bi("Phân thùy phổi", "Bronchopulmonary segments"), note: bi("Đơn vị giải phẫu–chức năng độc lập của nhu mô phổi (phổi phải có 10 phân thùy, phổi trái thường 8–10). Mỗi phân thùy có phế quản và nhánh động mạch riêng, cho phép phẫu thuật cắt phân thùy chọn lọc. Lưu ý: mô hình phổi phải chưa có nhu mô phân thùy đáy trong.", "Functionally independent anatomical units of lung parenchyma (10 segments in the right lung, typically 8–10 in the left). Each has its own segmental bronchus and artery, enabling selective segmentectomy. Note: the right lung model does not include the parenchyma of the medial basal segment."), match: /parenchyma/, color: FLESH, tints: [[/basal|(left|right) superior/, [0.79, 0.45, 0.47]], [/lateral|medial/, [0.93, 0.68, 0.55]]] },
    { id: "veins", name: bi("Tĩnh mạch phổi", "Pulmonary veins"), note: bi("Chạy ở mặt phẳng gian phân thùy (vùng rìa), là mốc giải phẫu quan trọng khi bóc tách phổi. Màu đỏ vì dẫn máu giàu oxy sau trao đổi khí về tâm nhĩ trái.", "Run within intersegmental planes along segment borders, serving as surgical landmarks. Coloured red as they return oxygenated blood to the left atrium."), match: /vein/, color: RED },
    { id: "arteries", name: bi("Động mạch phổi", "Pulmonary arteries"), note: bi("Đi kèm và phân nhánh song song với cây phế quản ở trung tâm mỗi phân thùy. Màu xanh vì dẫn máu nghèo oxy từ tâm thất phải tới lưới mao mạch phế nang.", "Branch alongside the bronchi through the centre of each segment. Coloured blue as they carry deoxygenated blood from the right ventricle to alveolar capillaries."), match: /artery/, not: /bronchial artery/, color: BLUE },
    { id: "bronchial", name: bi("Động mạch phế quản", "Bronchial arteries"), note: bi("Hệ tuần hoàn dinh dưỡng xuất phát từ động mạch chủ ngực, cung cấp máu giàu oxy nuôi thành khí–phế quản, mô liên kết và màng phổi tạng.", "Systemic nutrient vessels arising from the thoracic aorta, supplying oxygenated blood to the bronchial walls, connective stroma, and visceral pleura."), match: /bronchial artery/, color: [0.9, 0.45, 0.2] },
    { id: "bronchi", name: bi("Cây phế quản", "Bronchial tree"), note: bi("Trục dẫn khí trung tâm của từng phân thùy, phân chia từ phế quản chính → thùy → phân thùy → tiểu phế quản, lót biểu mô trụ giả tầng có lông chuyển.", "Central conducting airway axis of each segment, branching from main → lobar → segmental bronchi → bronchioles, lined by ciliated pseudostratified epithelium."), match: /bronchus|bronchial tree/, color: [0.8, 0.87, 0.9] },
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
    { id: "ligaments", name: bi("Dây chằng", "Ligaments"), note: bi("Các nếp phúc mạc (dây chằng liềm, vành, tam giác) cố định gan vào cơ hoành và thành bụng trước, đồng thời phân chia ranh giới bề mặt thùy phải–trái.", "Peritoneal folds (falciform, coronary, triangular ligaments) anchoring the liver to the diaphragm and anterior abdominal wall."), match: /ligament/, color: CREAM },
    { id: "surface", name: bi("Bao gan và các mặt", "Capsule and surfaces"), note: bi("Bao xơ Glisson bọc sát nhu mô gan (giàu sợi thần kinh cảm giác đau khi gan to cấp), tiếp xúc cơ hoành ở mặt hoành và mang vết ấn tạng lân cận ở mặt tạng.", "Glisson's fibrous capsule investing the parenchyma (sensitive to stretch pain), showing diaphragmatic and visceral organ impressions."), match: /capsule|surface of liver|impression|bare area/, color: [0.7, 0.42, 0.36], tints: [[/capsule/, [0.78, 0.55, 0.48]]] },
    { id: "segments", name: bi("Hạ phân thùy", "Liver segments"), note: bi("Phân chia theo Couinaud thành 8 hạ phân thùy độc lập về cuống mạch–mật (bộ ba cửa ở trung tâm, tĩnh mạch gan ở ranh giới), là nền tảng của phẫu thuật cắt gan giải phẫu.", "Couinaud's 8 functionally independent segments, each served by a central portal triad and bordered by hepatic veins—the basis of anatomical liver resection."), match: /segment$|segment (ii|iii|iv|v|vi|vii|viii)\b|lobe of liver/, not: /artery|vein|duct/, color: [0.55, 0.23, 0.2], tints: [[/segment ii$|superolateral|anterolateral/, [0.78, 0.45, 0.32]], [/segment iii$/, [0.86, 0.6, 0.38]], [/segment iv$|inferomedial|superomedial|quadrate/, [0.66, 0.36, 0.42]], [/segment v$|anteroinferior/, [0.6, 0.28, 0.22]], [/segment vi$|posteroinferior/, [0.74, 0.36, 0.28]], [/segment vii$|posterosuperior/, [0.52, 0.27, 0.33]], [/segment viii$|anterosuperior/, [0.8, 0.52, 0.48]]] },
    { id: "hepatic-veins", name: bi("Tĩnh mạch gan", "Hepatic veins"), note: bi("Ba tĩnh mạch gan (phải, giữa, trái) chạy ở ranh giới giữa các phân thùy, dẫn lưu máu sau chuyển hóa trực tiếp vào tĩnh mạch chủ dưới.", "Right, middle, and left hepatic veins running in intersegmental planes to drain processed blood directly into the inferior vena cava."), match: /hepatic vein/, color: [0.35, 0.45, 0.75] },
    { id: "portal", name: bi("Tĩnh mạch cửa", "Portal vein"), note: bi("Cung cấp ~75% lưu lượng máu tới gan, mang máu giàu dưỡng chất hấp thu từ ống tiêu hóa và lách vào trung tâm từng hạ phân thùy để chuyển hóa và giải độc.", "Supplies ~75% of hepatic blood flow, delivering nutrient-rich venous blood from the GI tract and spleen to each segment for metabolism and detoxification."), match: /portal vein/, color: [0.5, 0.38, 0.78] },
    { id: "artery", name: bi("Động mạch gan", "Hepatic artery"), note: bi("Đi cùng tĩnh mạch cửa trong cuống Glisson, cung cấp ~25% lưu lượng máu nhưng đảm nhiệm phần lớn oxy nuôi tế bào gan và đường mật.", "Travels with the portal vein inside the Glissonian pedicle, providing ~25% of flow yet supplying most of the oxygen to hepatocytes and biliary epithelium."), match: /hepatic artery/, color: RED },
    { id: "bile", name: bi("Đường mật trong gan", "Bile ducts"), note: bi("Hệ ống mật hợp lưu dần từ tiểu quản mật → ống gan phải/trái → ống gan chung; dịch mật chảy ngược chiều dòng máu cửa để xuống tá tràng nhũ tương hóa lipid.", "Biliary tree converging from canaliculi to right/left and common hepatic ducts; bile flows countercurrent to portal blood toward the duodenum for lipid emulsification."), match: /biliary tree|hepatic duct/, color: GREEN },
    { id: "porta", name: bi("Cửa gan", "Porta hepatis"), note: bi("Rãnh ngang ở mặt tạng gan, là cửa ngõ giải phẫu nơi động mạch gan riêng và tĩnh mạch cửa đi vào, còn ống gan và mạch bạch huyết đi ra.", "Transverse fissure on the visceral surface forming the hilum where the hepatic artery and portal vein enter and the hepatic ducts exit."), match: /porta hepatis/, color: [0.8, 0.7, 0.5] },
  ],
};

const KIDNEY: Recipe = {
  id: "kidney",
  applies: /^kidney$/,
  order: "depth",
  sources: ["kidney"],
  layers: [
    { id: "capsule", name: bi("Bao xơ", "Fibrous capsule"), note: bi("Lớp mô liên kết đặc mỏng bọc sát bề mặt thận, duy trì hình thái, chống nhiễm khuẩn lan rộng và dễ bóc tách trên thận bình thường.", "Thin, tough dense connective tissue coat protecting the kidney, maintaining its contour, and resisting infection spread."), match: /capsule/, color: [0.88, 0.7, 0.62] },
    { id: "cortex", name: bi("Vỏ thận", "Cortex"), note: bi("Vùng nhu mô ngoại vi giàu mạch máu, chứa toàn bộ tiểu cầu thận (glomeruli), ống lượn gần và ống lượn xa—nơi diễn ra siêu lọc huyết tương.", "Vascular outer parenchyma housing renal corpuscles (glomeruli) and convoluted tubules—the primary site of plasma ultrafiltration."), match: /cortex/, color: [0.72, 0.36, 0.3] },
    { id: "columns", name: bi("Cột thận", "Renal columns"), note: bi("Các dải vỏ thận (cột Bertin) lách sâu vào giữa các tháp tủy, tạo hành lang giải phẫu cho động–tĩnh mạch gian thùy đi ra vùng vỏ.", "Cortical extensions (columns of Bertin) projecting between medullary pyramids, providing corridors for interlobar blood vessels."), match: /column/, color: [0.82, 0.5, 0.4] },
    { id: "pyramids", name: bi("Tháp thận (tủy thận)", "Renal pyramids (medulla)"), note: bi("Các khối hình nón tạo bởi quai Henle và ống góp xếp song song, thiết lập bậc thang thẩm thấu để tái hấp thu nước và cô đặc nước tiểu.", "Conical medullary structures formed by parallel loops of Henle and collecting ducts that establish the osmotic gradient to concentrate urine."), match: /pyramid/, color: [0.6, 0.22, 0.24] },
    { id: "papillae", name: bi("Nhú thận", "Renal papillae"), note: bi("Đỉnh của mỗi tháp thận có diện sàng (area cribrosa), nơi các ống nhú mở vào đài thận nhỏ để dẫn nước tiểu ra bể thận.", "Apices of the renal pyramids bearing the area cribrosa, where papillary ducts empty urine into the minor calyces."), match: /papilla/, color: [0.92, 0.66, 0.42] },
    { id: "hilum", name: bi("Rốn thận", "Hilum"), note: bi("Khe lõm ở bờ trong hướng về cột sống (thứ tự trước–sau: tĩnh mạch thận, động mạch thận, bể thận/niệu quản) cùng đám rối thần kinh và bạch huyết.", "Medial concavity transmitting the renal pedicle (anterior to posterior: renal vein, renal artery, renal pelvis/ureter) plus nerves and lymphatics."), match: /hilum/, color: [0.9, 0.82, 0.55] },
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
      note: bi("Lớp chất xám dày 2–4 mm xếp nếp tạo các hồi và rãnh não, đảm nhiệm nhận thức, vận động chủ ý và giác quan. Hồng: thùy trán; Vàng: thùy đỉnh; Xanh lá: thùy thái dương; Xanh dương: thùy chẩm.", "Folded 2–4 mm outer sheet of grey matter mediating cognition, voluntary movement, and sensation. Pink: frontal; Yellow: parietal; Green: temporal; Blue: occipital."),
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
    { id: "white", name: bi("Chất trắng", "White matter"), note: bi("Gồm các bó sợi trục có myelin (bó liên hợp, bó mép như thể chai nối hai bán cầu, và bó phóng chiếu như bao trong), dẫn truyền xung thần kinh tốc độ cao.", "Myelinated axonal tracts—association, commissural (corpus callosum), and projection (internal capsule) fibres—enabling rapid neural conduction."), match: /white matter of (forebrain|left temporal|right temporal)|internal capsule|corpus callosum|commissure|optic (radiation|tract|chiasm)|fornix/, color: [0.93, 0.91, 0.85] },
    { id: "basal", name: bi("Nhân nền và hệ viền", "Basal nuclei and limbic areas"), note: bi("Các nhân chất xám sâu (nhân đuôi, bèo sẫm, cầu nhạt) phối hợp tinh chỉnh vận động; hệ viền (hải mã, hạch hạnh nhân) chi phối trí nhớ và đáp ứng cảm xúc.", "Deep grey nuclei (caudate, putamen, globus pallidus) refine motor planning, while limbic structures (hippocampus, amygdala) govern memory and emotion."), match: /caudate|putamen|pallidus|claustrum|accumbens|amygdal|hippocampus|archicortex|basal forebrain|septal nuclei|stria terminalis|basal nucleus|cortical nucleus|central nuclear group|(left|right) (lateral|medial) nucleus/, color: [0.62, 0.47, 0.76] },
    { id: "diencephalon", name: bi("Gian não", "Diencephalon"), note: bi("Đồi thị là trạm trung chuyển cảm giác lên vỏ não (trừ khứu giác); vùng hạ đồi điều hòa nội môi, thân nhiệt, nhịp sinh học và trục nội tiết hạ đồi–tuyến yên.", "The thalamus relays sensory pathways to the cortex (except olfaction); the hypothalamus regulates homeostasis, temperature, circadian rhythms, and endocrine axes."), match: /thalam|\bhth\b|habenul|pineal|tuber cinereum|geniculate|zona incerta|midline nuclear|ventral posterior (lateral|medial) nucleus/, color: [0.9, 0.55, 0.3] },
    { id: "ventricles", name: bi("Não thất", "Ventricles"), note: bi("Hệ thống khoang thông nhau (não thất bên, III, cống não, IV) chứa dịch não tủy do đám rối mạch mạc tiết ra, giúp giảm chấn và trao đổi chuyển hóa cho não.", "Interconnected cavities (lateral, third, aqueduct, fourth ventricles) filled with cerebrospinal fluid produced by the choroid plexus to cushion and nourish the brain."), match: /ventricle|aqueduct|central canal/, color: [0.38, 0.72, 0.88] },
    { id: "stem", name: bi("Thân não", "Brain stem"), note: bi("Gồm trung não, cầu não và hành não; là nơi xuất phát của hầu hết các dây thần kinh sọ (III–XII) và chứa các trung khu sinh tồn điều hòa hô hấp, tuần hoàn và thức tỉnh.", "Midbrain, pons, and medulla oblongata; houses most cranial nerve nuclei (III–XII) and vital autonomic centres controlling respiration, heart rate, and consciousness."), match: /midbrain|\bpons\b|pontine|medulla|colliculus|cerebral (crus|peduncle)|nigra|red nucleus|olive|pretectal/, not: /central canal/, color: [0.78, 0.62, 0.45] },
    { id: "cerebellum", name: bi("Tiểu não", "Cerebellum"), note: bi("Nằm ở hố sọ sau, phía sau cầu–hành não. Điều phối độ chính xác, nhịp điệu vận động, giữ thăng bằng tư thế và học kỹ năng vận động.", "Located in the posterior cranial fossa behind the pons and medulla. Coordinates motor precision, timing, postural balance, and motor learning."), match: /cerebell|hindbrain/, color: [0.56, 0.6, 0.72] },
  ],
};

const EYE: Recipe = {
  id: "eye",
  applies: /^(eye|eyeball)$/,
  order: "depth",
  sources: ["eye"],
  layers: [
    { id: "adnexa", name: bi("Cơ vận nhãn, mi mắt và lệ bộ", "Eye muscles, lids and tear apparatus"), note: bi("Hệ phụ thuộc nhãn cầu: 6 cơ ngoại nhãn điều khiển vận động đồng vận hai mắt, mi mắt che chắn cơ học và tuyến lệ duy trì phim nước mắt bảo vệ giác mạc.", "Ocular adnexa: six extraocular muscles govern conjugate gaze, eyelids provide mechanical protection, and the lacrimal apparatus maintains the corneal tear film."), match: /rectus|oblique|levator|eyelid|lacrimal/, not: /conjunctiva/, color: [0.74, 0.35, 0.3], tints: [[/lacrimal/, [0.6, 0.78, 0.86]], [/eyelid/, [0.92, 0.72, 0.64]]] },
    { id: "conjunctiva", name: bi("Kết mạc", "Conjunctiva"), note: bi("Màng niêm mạc mỏng giàu mạch máu lót mặt sau mi mắt (kết mạc mi) và phủ củng mạc trước tới rìa giác mạc (kết mạc nhãn cầu), tiết chất nhầy bôi trơn.", "Thin vascular mucous membrane lining the inner eyelids (palpebral) and anterior sclera to the limbus (bulbar), secreting lubricating mucin."), match: /conjunctiva/, color: [0.92, 0.72, 0.66] },
    { id: "fibrous", name: bi("Lớp xơ", "Fibrous tunic"), note: bi("Lớp vỏ bền chắc ngoài cùng giữ hình dạng nhãn cầu: củng mạc trắng đục ở 5/6 sau làm chỗ bám cơ vận nhãn và giác mạc trong suốt ở 1/6 trước đảm nhiệm ~2/3 công suất khúc xạ.", "Tough outermost coat preserving globe integrity: opaque posterior sclera for muscle attachment and transparent anterior cornea providing ~2/3 of refractive power."), match: /sclera|cornea|corneoscleral|trabecular/, color: [0.92, 0.91, 0.87], tints: [[/cornea$|cornea /, [0.62, 0.82, 0.9]]] },
    { id: "vascular", name: bi("Lớp mạch", "Vascular tunic"), note: bi("Lớp màng bồ đào giàu mạch máu ở giữa: hắc mạc nuôi dưỡng lớp ngoài võng mạc, thể mi tiết thủy dịch và điều tiết thể thủy tinh, mống mắt điều chỉnh đường kính đồng tử.", "Middle uveal tract: choroid nourishes the outer retina, ciliary body secretes aqueous humour and mediates accommodation, and iris regulates pupil aperture."), match: /choroid|ciliary|iris|pupil/, color: [0.62, 0.26, 0.24], tints: [[/iris/, [0.35, 0.55, 0.5]], [/pupil/, [0.15, 0.15, 0.17]]] },
    { id: "neural", name: bi("Lớp thần kinh (võng mạc)", "Neural tunic (retina)"), note: bi("Lớp cảm thụ ánh sáng trong cùng chứa tế bào que và nón chuyển quang năng thành xung thần kinh; hố trung tâm hoàng điểm (fovea) cho thị lực sắc nét nhất.", "Innermost photosensitive layer of rods and cones transducing light into neural signals; visual acuity peaks at the central fovea of the macula."), match: /retina|macula|fovea|optic disc|ora serrata/, color: [0.93, 0.6, 0.35] },
    { id: "lens", name: bi("Thể thủy tinh và dây treo", "Lens and its ligaments"), note: bi("Thấu kính hai mặt lồi trong suốt, vô mạch, treo vào thể mi qua dây chằng Zinn; thay đổi độ cong giúp hội tụ chính xác hình ảnh lên võng mạc ở mọi cự ly.", "Transparent, avascular biconvex lens suspended by zonular fibres; alters curvature during accommodation to focus images sharply onto the retina."), match: /lens$|lens /, color: [0.75, 0.86, 0.9], tints: [[/ligament/, CREAM]] },
    { id: "humours", name: bi("Thủy dịch và dịch kính", "Aqueous and vitreous humour"), note: bi("Môi trường chiết quang lấp đầy khoang nhãn cầu: thủy dịch ở tiền–hậu phòng duy trì nhãn áp và nuôi giác mạc/thể thủy tinh; dịch kính dạng gel giữ áp sát võng mạc.", "Refractive media filling the globe: aqueous humour maintains intraocular pressure and nourishes anterior structures; gel-like vitreous supports the retina."), match: /aqueous|vitreous|anterior chamber/, color: [0.55, 0.76, 0.92] },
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
    { id: "duodenum", name: bi("Tá tràng", "Duodenum"), note: bi("Đoạn đầu và ngắn nhất (khoảng 25–30 cm), cong hình chữ C quanh đầu tụy, nhận mật và dịch tụy.", "The first and shortest part (about 25–30 cm), C-shaped around the head of the pancreas. Bile and pancreatic juice enter here."), match: /duoden|hepatopancreatic/, color: [0.92, 0.7, 0.45] },
    { id: "jejunum", name: bi("Hỗng tràng", "Jejunum"), note: bi("Đoạn giữa, dài khoảng 0,9 m ở người sống (khoảng 2/5 phần ruột non có mạc treo).", "The middle part, about 0.9 m long in life (about two-fifths of the mesenteric small intestine)."), match: /jejunum/, color: [0.88, 0.55, 0.5] },
    { id: "ileum", name: bi("Hồi tràng", "Ileum"), note: bi("Đoạn cuối và dài nhất, khoảng 1,8 m ở người sống (khoảng 3/5 phần ruột non có mạc treo), nối với manh tràng.", "The last and longest part, about 1.8 m long in life (about three-fifths of the mesenteric small intestine), joining the caecum."), match: /ileum/, color: [0.74, 0.42, 0.44] },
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
    { id: "vault", name: bi("Xương sọ não", "Brain case"), note: bi("Khối hộp sọ bảo vệ não bộ gồm 8 xương (trán, 2 đỉnh, chẩm, 2 thái dương, bướm, sàng) liên kết chặt qua các đường khớp bất động (sutures).", "Neurocranium enclosing the brain: 8 bones (frontal, paired parietal and temporal, occipital, sphenoid, ethmoid) interlocked by fibrous sutures."), match: /frontal bone|parietal bone|occipital bone|temporal bone|sphenoid|ethmoid/, color: [0.89, 0.86, 0.78], tints: [[/frontal/, [0.93, 0.72, 0.55]], [/parietal/, [0.93, 0.86, 0.6]], [/occipital/, [0.65, 0.74, 0.88]], [/temporal/, [0.66, 0.82, 0.66]], [/sphenoid/, [0.86, 0.66, 0.78]], [/ethmoid/, [0.75, 0.68, 0.86]]] },
    { id: "face", name: bi("Xương mặt", "Facial bones"), note: bi("Khối sọ mặt gồm 14 xương tạo nền hốc mắt, hốc mũi, vòm miệng cứng và cung huyệt răng hàm trên, đồng thời là điểm bám của các cơ biểu cảm khuôn mặt.", "Viscerocranium of 14 bones shaping the orbits, nasal cavity, hard palate, and upper dental arch while anchoring facial expression muscles."), match: /maxilla|zygomatic|nasal|lacrimal bone|palatine|vomer|concha/, color: [0.89, 0.8, 0.7], tints: [[/maxilla/, [0.94, 0.78, 0.66]], [/concha|vomer/, [0.74, 0.82, 0.86]], [/palatine|lacrimal/, [0.82, 0.74, 0.88]], [/nasal/, [0.93, 0.88, 0.62]]] },
    { id: "jaw", name: bi("Xương hàm dưới", "Mandible"), note: bi("Xương lớn nhất và khỏe nhất của khối mặt, đồng thời là xương sọ duy nhất cử động tự do qua khớp thái dương–hàm để thực hiện chức năng nhai và phát âm.", "Largest, strongest facial bone and the only freely mobile skull bone, articulating at the temporomandibular joint for mastication and speech."), match: /mandible|mandibular ligament/, color: [0.84, 0.84, 0.76] },
    { id: "hyoid", name: bi("Xương móng", "Hyoid bone"), note: bi("Xương hình chữ U nằm tự do ở vùng cổ trước (ngang C3–C4), không khớp trực tiếp với xương nào; là điểm tựa cho cơ sàn miệng, lưỡi và thanh quản khi nuốt.", "U-shaped bone suspended in the anterior neck (C3–C4) articulating with no other bone; anchors the tongue, floor of mouth, and larynx during swallowing."), match: /hyoid/, not: /ligament/, color: [0.72, 0.78, 0.86] },
    { id: "eyes", name: bi("Mắt, tuyến lệ và má", "Eyes, tear glands and cheeks"), note: bi("Các cấu trúc mô mềm vùng đầu–mặt (nhãn cầu, tuyến lệ, mô má) được phân nhóm đi kèm khung sọ trong bộ dữ liệu giải phẫu gốc.", "Soft-tissue structures of the craniofacial region (eyeballs, lacrimal glands, cheek tissue) grouped with the skull in the source dataset."), match: /lens|eyeball|cheek|choroid|cornea|iris|sclera|vitreous|lacrimal gland/, color: [0.86, 0.66, 0.6] },
  ],
};

const SPINE: Recipe = {
  id: "spine",
  applies: /^(vertebral column|vertebra)$/,
  order: "region",
  sources: ["spine"],
  layers: [
    { id: "cervical", name: bi("Đốt sống cổ (C1–C7)", "Cervical vertebrae (C1–C7)"), note: bi("7 đốt sống nhỏ và linh hoạt nhất, đặc trưng bởi lỗ mỏm ngang cho động mạch đốt sống đi lên não; C1 (đốt đội) và C2 (đốt trục) chuyên biệt cho cử động gật và xoay đầu.", "Seven smallest, most mobile vertebrae featuring transverse foramina for the vertebral arteries; C1 (atlas) and C2 (axis) specialize in head nodding and rotation."), match: /cervical vertebra|^atlas|^axis|vertebral bone [12]$/, color: [0.94, 0.78, 0.6] },
    { id: "thoracic", name: bi("Đốt sống ngực (T1–T12)", "Thoracic vertebrae (T1–T12)"), note: bi("12 đốt sống có diện khớp sườn trên thân và mỏm ngang để khớp với 12 đôi xương sườn, tạo thành lồng ngực vững chắc bảo vệ tim và phổi.", "Twelve vertebrae bearing costal facets on their bodies and transverse processes to articulate with the ribs, forming the protective thoracic cage."), match: /thoracic vertebra/, not: /disk|symphysis/, color: [0.74, 0.84, 0.72] },
    { id: "lumbar", name: bi("Đốt sống thắt lưng", "Lumbar vertebrae"), note: bi("5 đốt sống (L1–L5) có thân đốt rộng và dày nhất nhằm chịu toàn bộ tải trọng phần thân trên, cho phép cúi–ngửa tốt nhưng hạn chế xoay để bảo vệ đĩa đệm.", "Five vertebrae (L1–L5) with massive, kidney-shaped bodies built to bear upper-body weight, permitting flexion–extension while limiting axial torsion."), match: /lumbar vertebra/, color: [0.7, 0.78, 0.9] },
    { id: "sacrum", name: bi("Xương cùng và xương cụt", "Sacrum and coccyx"), note: bi("5 đốt cùng hợp nhất thành khối tam giác khớp với xương chậu qua khớp cùng–chậu, truyền tải trọng từ cột sống xuống hai chi dưới; dưới cùng là 3–5 đốt cụt thoái hóa.", "Five fused sacral vertebrae forming a wedge that transmits axial load to the pelvic girdle via the sacroiliac joints, ending in the rudimentary coccyx."), match: /sacrum|coccyx/, color: [0.86, 0.72, 0.84] },
    { id: "discs", name: bi("Đĩa đệm", "Intervertebral discs"), note: bi("Cấu tạo gồm vòng xơ (annulus fibrosus) dai bền bên ngoài và nhân nhầy (nucleus pulposus) đàn hồi bên trong, đóng vai trò giảm chấn và tạo độ cong sinh lý cột sống.", "Composed of a tough outer annulus fibrosus and elastic inner nucleus pulposus, acting as shock absorbers and enabling spinal flexibility."), match: /symphysis|disk|disc/, color: [0.5, 0.74, 0.86] },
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
