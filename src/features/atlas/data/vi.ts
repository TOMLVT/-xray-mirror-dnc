// Vietnamese names for atlas structures, so the atlas can be searched in Vietnamese.
//
// BodyParts3D and Z-Anatomy name structures in English (FMA) and Latin only. This builds a
// Vietnamese name from a dictionary of anatomical words, using Vietnamese order: the head noun
// first, then its modifiers ("left femoral artery" -> "động mạch đùi trái"). Latin muscle names
// already put the noun first ("flexor digitorum profundus" -> "cơ gấp các ngón sâu").
// The names are for finding things; they follow Vietnamese anatomy textbook usage where it is
// settled, and are plain translations otherwise.

/** Lower case, accents dropped, đ -> d: "Động mạch" -> "dong mach". */
export function foldVi(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

// Phrases that translate as a whole (checked longest first, before single words).
const PHRASES: Record<string, string> = {
  "respiratory tract": "đường hô hấp",
  "gastrointestinal tract": "ống tiêu hóa",
  "urinary tract": "đường tiết niệu",
  "iliotibial tract": "dải chậu chày",
  "pulmonary trunk": "thân động mạch phổi",
  "pulmonary valve": "van động mạch phổi",
  "mesenteric artery": "động mạch mạc treo tràng",
  "mesenteric vein": "tĩnh mạch mạc treo tràng",
  "spinal artery": "động mạch tủy sống",
  "spinal vein": "tĩnh mạch tủy sống",
  "maxillary artery": "động mạch hàm",
  "maxillary vein": "tĩnh mạch hàm",
  "arteria princeps pollicis": "động mạch chính ngón cái",
  "princeps pollicis artery": "động mạch chính ngón cái",
  "lateral cord": "bó ngoài",
  "medial cord": "bó trong",
  "posterior cord": "bó sau",
  "tentorium cerebelli": "lều tiểu não",
  "pineal body": "thể tùng",
  "linea alba": "đường trắng",
  "rhomboid major": "cơ trám lớn",
  "rhomboid minor": "cơ trám bé",
  "spinal part": "phần gai",
  "taenia coli": "dải cơ dọc đại tràng",
  "taenia libera": "dải cơ dọc tự do",
  "taenia mesocolica": "dải cơ dọc mạc treo đại tràng",
  "taenia omentalis": "dải cơ dọc mạc nối",
  "cuneiform cartilage": "sụn chêm",
  "secondary molar tooth": "răng hàm vĩnh viễn",
  "secondary premolar tooth": "răng tiền hàm vĩnh viễn",
  "secondary canine tooth": "răng nanh vĩnh viễn",
  "secondary incisor tooth": "răng cửa vĩnh viễn",
  "secondary tooth": "răng vĩnh viễn",
  "ring finger": "ngón nhẫn",
  "dorsal carpal": "mu cổ tay",
  "spinal cord": "tủy sống",
  "small intestine": "ruột non",
  "large intestine": "ruột già",
  "urinary bladder": "bàng quang",
  "gall bladder": "túi mật",
  "vena cava": "tĩnh mạch chủ",
  "corpus callosum": "thể chai",
  "corpus spongiosum": "thể xốp",
  "corpus cavernosum": "thể hang",
  "dura mater": "màng cứng",
  "pia mater": "màng mềm",
  "white matter": "chất trắng",
  "gray matter": "chất xám",
  "grey matter": "chất xám",
  "hip bone": "xương chậu",
  "deferent duct": "ống dẫn tinh",
  "vas deferens": "ống dẫn tinh",
  "seminal vesicle": "túi tinh",
  "digiti minimi": "ngón út",
  "intervertebral disk": "đĩa gian đốt sống",
  "intervertebral disc": "đĩa gian đốt sống",
  "rib cage": "lồng ngực",
  "thoracic cage": "lồng ngực",
  "bile duct": "ống mật",
  "fasciae latae": "mạc đùi",
  "fascia lata": "mạc đùi",
  "globus pallidus": "nhân cầu nhạt",
  "substantia nigra": "chất đen",
  "septum pellucidum": "vách trong suốt",
  // Couinaud's segments
  "hepatovenous segment i": "hạ phân thùy gan I",
  "hepatovenous segment ii": "hạ phân thùy gan II",
  "hepatovenous segment iii": "hạ phân thùy gan III",
  "hepatovenous segment iv": "hạ phân thùy gan IV",
  "hepatovenous segment iva": "hạ phân thùy gan IVa",
  "hepatovenous segment ivb": "hạ phân thùy gan IVb",
  "hepatovenous segment v": "hạ phân thùy gan V",
  "hepatovenous segment vi": "hạ phân thùy gan VI",
  "hepatovenous segment vii": "hạ phân thùy gan VII",
  "hepatovenous segment viii": "hạ phân thùy gan VIII",
  "hepatovenous segment ix": "hạ phân thùy gan IX",
  "thoracic segment": "đoạn ngực",
  "abdominal segment": "đoạn bụng",
  "muscle organ": "cơ",
  "bone organ": "xương",
  "lateral ventricle": "não thất bên", // always the brain's
  "interventricular foramen": "lỗ gian não thất",
  "interatrial septum": "vách gian nhĩ",
  "trabecula carnea": "bè cơ",
  "pectinate muscle": "cơ lược",
  "crista terminalis": "mào tận",
  "supraventricular crest": "mào trên tâm thất",
  "septomarginal trabecula": "bè vách bờ",
  "atrioventricular bundle": "bó nhĩ thất",
  "conducting system": "hệ dẫn truyền",
  "dentate gyrus": "hồi răng",
  "thalamic reticular nucleus": "nhân lưới đồi thị",
  "dural venous sinus": "xoang tĩnh mạch màng cứng",
  "peripheral nerve": "thần kinh ngoại biên",
  "ansa cervicalis": "quai cổ",
  "dorsalis pedis": "mu chân",
  "palpebrae superioris": "mi trên",
  "levator palpebrae superioris": "cơ nâng mi trên",
  "levator scapulae": "cơ nâng vai",
  "levatores costarum": "cơ nâng sườn",
  "tensor fasciae latae": "cơ căng mạc đùi",
  "tensor veli palatini": "cơ căng màn khẩu cái",
  "levator veli palatini": "cơ nâng màn khẩu cái",
  "latissimus dorsi": "cơ lưng rộng",
  "erector spinae": "cơ dựng sống",
  "rectus abdominis": "cơ thẳng bụng",
  "rectus femoris": "cơ thẳng đùi",
  "biceps brachii": "cơ nhị đầu cánh tay",
  "triceps brachii": "cơ tam đầu cánh tay",
  "biceps femoris": "cơ nhị đầu đùi",
  "triceps surae": "cơ tam đầu cẳng chân",
  "pectoralis major": "cơ ngực lớn",
  "pectoralis minor": "cơ ngực bé",
  "gluteus maximus": "cơ mông lớn",
  "gluteus medius": "cơ mông nhỡ",
  "gluteus minimus": "cơ mông bé",
  "teres major": "cơ tròn lớn",
  "teres minor": "cơ tròn bé",
  "serratus anterior": "cơ răng trước",
  "serratus posterior": "cơ răng sau",
  "opponens digiti minimi": "cơ đối ngón út",
  "plantar interosseous": "cơ gian cốt gan",
  "flexor retinaculum": "mạc giữ gân gấp",
  "tarsal plate": "sụn", // of the eyelid: "sụn mi mắt"
  "posterior limb": "trụ sau",
  "polar temporal": "cực thái dương",
  "polar frontal": "cực trán",
  "posterior superior nasal": "mũi sau trên",
  "orbicularis oculi": "cơ vòng mắt",
  "orbicularis oris": "cơ vòng miệng",
  "in vivo": "",
  "of the": "",
  "heart wall": "thành tim",
  "white blood": "bạch",
  "red nucleus": "nhân đỏ",
  "hair cell": "tế bào lông",
  "lymph node": "hạch bạch huyết",
  "connective tissue": "mô liên kết",
  "body of organ": "thân cơ quan",
  // Top levels of the structure tree: names a reader sees first, so say them the textbook way.
  "human body": "cơ thể người",
  "body proper": "thân thể chính",
  "abdomen proper": "ổ bụng chính",
  "other structures": "cấu trúc khác",
  "integumentary system": "hệ da",
  "cauda equina": "đuôi ngựa",
  "falx cerebri": "liềm đại não",
  "falx cerebelli": "liềm tiểu não",
  // female anatomy (Human Reference Atlas, Visible Human Female)
  "female body": "cơ thể nữ",
  "female reproductive system": "hệ sinh dục nữ",
  "reproductive system": "hệ sinh dục",
  "fallopian tube": "vòi tử cung",
  "uterine tube": "vòi tử cung",
  "round ligament": "dây chằng tròn",
  "broad ligament": "dây chằng rộng",
  "ovarian ligament": "dây chằng riêng buồng trứng",
  "uterosacral ligament": "dây chằng tử cung cùng",
  "cardinal ligament": "dây chằng ngang cổ tử cung",
  "uterovesical pouch": "túi cùng bàng quang tử cung",
  "lower uterine segment": "đoạn dưới tử cung",
  "uterine cervix": "cổ tử cung",
  "internal cervical os": "lỗ trong cổ tử cung",
  "external cervical os": "lỗ ngoài cổ tử cung",
  "abdominal ostium": "lỗ bụng",
  "lactiferous duct": "ống dẫn sữa",
  "lactiferous sinus": "xoang sữa",
  "areolar tubercle": "củ quầng vú",
  "adipose tissue": "mô mỡ",
  "umbilical cord": "dây rốn",
  "chorionic plate": "bản màng đệm",
  "basal plate": "bản đáy",
  "placenta vessels": "mạch máu nhau thai",
  "fovea centralis": "hố trung tâm",
  "peripheral nervous system": "hệ thần kinh ngoại biên",
  "head and neck": "đầu và cổ",
  "big toe": "ngón chân cái",
  "macula lutea": "điểm vàng",
  "ora serrata": "bờ răng cưa",
  "ciliary processes": "mỏm mi",
  "trabecular meshwork": "lưới bè",
  "aqueous humor": "thủy dịch",
  "vitreous body": "dịch kính",
  "vitreous humor": "dịch kính",
  "vitreous humour": "dịch kính",
  "corneoscleral junction": "rìa giác củng mạc",
  "optic chiasma": "giao thoa thị giác",
  "optic radiation": "tia thị giác",
  "zona incerta": "vùng bất định",
  "planum temporale": "mặt phẳng thái dương",
  "planum polare": "mặt phẳng cực",
  "limen insula": "ngưỡng thùy đảo",
  "brachium conjunctivum": "cánh tay kết hợp",
  "porta hepatis": "cửa gan",
  "bare area": "vùng trần",
  "ligamentum venosum": "dây chằng tĩnh mạch",
  "hepatic flexure": "góc gan",
  "splenic flexure": "góc lách",
  "vermiform appendix": "ruột thừa",
  "appendicular artery": "động mạch ruột thừa",
  "appendicular vein": "tĩnh mạch ruột thừa",
  "mammillary body": "thể vú",
  "mamillary body": "thể vú",
  "blood vasculature": "hệ mạch máu",
  "smooth muscle": "cơ trơn",
  "kidney calyx": "đài thận",
  "minor calyx": "đài thận nhỏ",
  "major calyx": "đài thận lớn",
  "compact bone": "xương đặc",
  "spongy bone": "xương xốp",
  "plus branches": "và các nhánh",
  "mammalian cervical vertebra": "đốt sống cổ",
  "lymph node follicle": "nang hạch bạch huyết",
  "t cell domain": "vùng tế bào T",
  "distal-most point": "điểm xa nhất",
  "distal most point": "điểm xa nhất",
  "metatarsals and toe phalanges": "các xương đốt bàn và đốt ngón chân",
  "obturator externus": "cơ bịt ngoài",
  "obturator internus": "cơ bịt trong",
  "psoas major": "cơ thắt lưng lớn",
  "psoas minor": "cơ thắt lưng bé",
};

// Single words. Several English adjectives share their noun's Vietnamese word (femur/femoral -> đùi).
const WORDS: Record<string, string> = {
  // sides, position, direction
  left: "trái", right: "phải", anterior: "trước", posterior: "sau", superior: "trên", inferior: "dưới",
  lateral: "ngoài", medial: "trong", internal: "trong", external: "ngoài", middle: "giữa", median: "giữa",
  intermediate: "trung gian", central: "trung tâm", superficial: "nông", deep: "sâu", proximal: "gần",
  distal: "xa", upper: "trên", lower: "dưới", dorsal: "lưng", ventral: "bụng", apical: "đỉnh", basal: "đáy",
  transverse: "ngang", oblique: "chéo", straight: "thẳng", ascending: "lên", descending: "xuống",
  recurrent: "quặt ngược", communicating: "thông", circumflex: "mũ", accessory: "phụ", common: "chung",
  proper: "riêng", great: "lớn", greater: "lớn", lesser: "bé", big: "lớn", large: "lớn", small: "nhỏ",
  little: "út", long: "dài", short: "ngắn", major: "lớn", minor: "bé", main: "chính", principal: "chính",
  anterolateral: "trước ngoài", anteromedial: "trước trong", posterolateral: "sau ngoài",
  posteromedial: "sau trong", inferomedial: "dưới trong", superolateral: "trên ngoài", dorsomedial: "lưng trong",
  apicoposterior: "đỉnh sau", laterobasal: "đáy ngoài", mediobasal: "đáy trong", anteromedian: "trước giữa",
  marginal: "bờ", terminal: "tận", free: "tự do", fibrous: "sợi", bony: "xương", osseous: "xương",
  cartilaginous: "sụn", tendinous: "gân", membranous: "màng", vascular: "mạch", venous: "tĩnh mạch",
  arterial: "động mạch", neural: "thần kinh", nervous: "thần kinh", glandular: "tuyến", muscular: "cơ",
  skeletal: "xương", systemic: "hệ thống", segmental: "phân thùy", subsegmental: "hạ phân thùy",
  lobar: "thùy", lobular: "tiểu thùy", secondary: "thứ cấp", primary: "nguyên phát", permanent: "vĩnh viễn", digital: "ngón",
  collateral: "bên", perforating: "xuyên", sagittal: "dọc", axial: "trục", polar: "cực", irregular: "không đều",
  intrinsic: "nội tại", extrinsic: "ngoại lai", anatomical: "giải phẫu", heterogeneous: "không đồng nhất",
  cavitated: "có khoang", investing: "bọc", suspensory: "treo", variant: "biến thể", red: "đỏ", white: "trắng",
  gray: "xám", grey: "xám", inflow: "vào", outflow: "ra", intermediomedial: "trung gian trong",
  postcommunicating: "sau thông", precommunicating: "trước thông", subsuperior: "dưới trên",
  // ordinals
  first: "thứ nhất", second: "thứ hai", third: "thứ ba", fourth: "thứ tư", fifth: "thứ năm", sixth: "thứ sáu",
  seventh: "thứ bảy", eighth: "thứ tám", ninth: "thứ chín", tenth: "thứ mười", eleventh: "thứ mười một",
  twelfth: "thứ mười hai",
  // structure words
  artery: "động mạch", arteries: "các động mạch", arteria: "động mạch", vein: "tĩnh mạch",
  veins: "các tĩnh mạch", nerve: "thần kinh", nerves: "các thần kinh", muscle: "cơ", muscles: "các cơ",
  musculature: "hệ cơ", tendon: "gân", bone: "xương", bones: "các xương", cartilage: "sụn", ligament: "dây chằng",
  joint: "khớp", fascia: "mạc", membrane: "màng", capsule: "bao", gland: "tuyến", duct: "ống", canal: "ống",
  canaliculus: "tiểu quản", tract: "bó", trunk: "thân", branch: "nhánh", branches: "các nhánh", tributary: "nhánh",
  root: "rễ", plexus: "đám rối", ganglion: "hạch", nucleus: "nhân", node: "hạch", vessel: "mạch",
  sinus: "xoang", valve: "van", cusp: "lá van", leaflet: "lá van", wall: "thành", cavity: "khoang",
  chamber: "buồng", space: "khoang", septum: "vách", layer: "lớp", plate: "mảnh", lamina: "lá",
  part: "phần", segment: "phân thùy", subdivision: "phân khu", division: "nhánh chia", zone: "vùng",
  region: "vùng", sector: "vùng", compartment: "khoang", component: "thành phần", content: "nội dung",
  system: "hệ", set: "bộ", tree: "cây", cluster: "cụm", network: "mạng", entity: "thực thể", organ: "cơ quan",
  body: "thân", head: "đầu", neck: "cổ", tail: "đuôi", arch: "cung", column: "cột", cord: "dây", process: "mỏm",
  surface: "mặt", border: "bờ", margin: "bờ", angle: "góc", apex: "đỉnh", base: "đáy", fossa: "hố",
  foramen: "lỗ", notch: "khuyết", tubercle: "củ", tuberosity: "lồi củ", condyle: "lồi cầu", crest: "mào",
  line: "đường", sulcus: "rãnh", gyrus: "hồi", lobe: "thùy", lobule: "tiểu thùy", cortex: "vỏ",
  parenchyma: "nhu mô", tissue: "mô", cell: "tế bào", matter: "chất", hemisphere: "bán cầu", pole: "cực",
  commissure: "mép", fornix: "vòm", horn: "sừng", bulb: "hành", stria: "vân", taenia: "dải",
  colliculus: "gò", corona: "vành", anastomosis: "nối", circle: "vòng", ring: "vòng",
  girdle: "đai", skeleton: "bộ xương", limb: "chi", side: "bên", sac: "túi", lake: "hồ", raphe: "đường đan",
  retinaculum: "mạc giữ", crus: "trụ", conus: "nón", lens: "thủy tinh thể", cornea: "giác mạc", iris: "mống mắt",
  retina: "võng mạc", sclera: "củng mạc", choroid: "màng mạch", vitreous: "dịch kính", concha: "xoăn",
  check: "kiểm", apparatus: "bộ máy", formation: "thể", plateau: "mâm", alveolar: "huyệt răng",
  // body regions
  abdomen: "bụng", abdominal: "bụng", thorax: "ngực", thoracic: "ngực", chest: "ngực", pelvis: "chậu hông",
  pelvic: "chậu", back: "lưng", lumbar: "thắt lưng", sacral: "cùng", cervical: "cổ", cranial: "sọ",
  face: "mặt", facial: "mặt", mouth: "miệng", cheek: "má", jaw: "hàm", shoulder: "vai", arm: "cánh tay",
  brachium: "cánh tay", brachial: "cánh tay", forearm: "cẳng tay", antebrachial: "cẳng tay", elbow: "khuỷu",
  cubital: "khuỷu", wrist: "cổ tay", carpal: "cổ tay", hand: "bàn tay", palm: "gan tay", palmar: "gan tay",
  finger: "ngón tay", thumb: "ngón cái", index: "trỏ", hip: "hông", thigh: "đùi", knee: "gối", leg: "cẳng chân",
  ankle: "cổ chân", foot: "bàn chân", toe: "ngón chân", plantar: "gan chân", dorsum: "mu", perineum: "đáy chậu",
  inguinal: "bẹn", axillary: "nách", popliteal: "khoeo", gluteal: "mông", groin: "bẹn", orbit: "ổ mắt",
  orbital: "ổ mắt", nose: "mũi", nasal: "mũi", ear: "tai", auricular: "tai", mental: "cằm", buccal: "má",
  labial: "môi", lip: "môi", gingiva: "lợi", palpebral: "mi mắt", eyelid: "mi mắt", eye: "mắt", eyeball: "nhãn cầu",
  costal: "sườn", intercostal: "gian sườn", subcostal: "dưới sườn", sternocostal: "ức sườn",
  // organs
  heart: "tim", cardiac: "tim", myocardium: "cơ tim", myocardial: "cơ tim", atrium: "tâm nhĩ",
  ventricle: "tâm thất", ventricular: "thất", interventricular: "gian thất", papillary: "nhú",
  aorta: "động mạch chủ", aortic: "động mạch chủ", mitral: "hai lá", tricuspid: "ba lá", coronary: "vành",
  lung: "phổi", lungs: "phổi", pulmonary: "phổi", intrapulmonary: "trong phổi", bronchus: "phế quản",
  bronchi: "phế quản", bronchial: "phế quản", bronchopulmonary: "phế quản phổi", tracheobronchial: "khí phế quản",
  trachea: "khí quản", larynx: "thanh quản", laryngeal: "thanh quản", pharynx: "hầu", pharyngeal: "hầu",
  lingular: "lưỡi phổi", respiratory: "hô hấp", pleura: "màng phổi", pulmopleural: "phổi màng phổi",
  liver: "gan", hepatic: "gan", hemiliver: "nửa gan", hepatovenous: "tĩnh mạch gan", portal: "cửa",
  biliary: "mật", bile: "mật", gallbladder: "túi mật", stomach: "dạ dày", gastric: "vị", gastro: "vị",
  gastrointestinal: "tiêu hóa", gastroduodenal: "vị tá tràng", gastroepiploic: "vị mạc nối",
  epiploic: "mạc nối", intestine: "ruột", duodenum: "tá tràng", jejunum: "hỗng tràng", ileum: "hồi tràng",
  ileal: "hồi tràng", ileocolic: "hồi kết tràng", colon: "đại tràng", colic: "đại tràng", cecum: "manh tràng",
  cecal: "manh tràng", appendix: "ruột thừa", rectum: "trực tràng", rectal: "trực tràng", anal: "hậu môn",
  anus: "hậu môn", esophagus: "thực quản", oesophagus: "thực quản", pancreas: "tụy", pancreatic: "tụy",
  pancreaticoduodenal: "tụy tá tràng", spleen: "lách", splenic: "lách", kidney: "thận", renal: "thận",
  ureter: "niệu quản", ureteric: "niệu quản", bladder: "bàng quang", urethra: "niệu đạo", urinary: "tiết niệu",
  suprarenal: "thượng thận", adrenal: "thượng thận", mesentery: "mạc treo", mesenteric: "mạc treo",
  peritoneum: "phúc mạc", omentum: "mạc nối", celiac: "thân tạng", testis: "tinh hoàn", testicular: "tinh hoàn",
  epididymis: "mào tinh", penis: "dương vật", prostate: "tuyến tiền liệt", ovary: "buồng trứng",
  uterus: "tử cung", vagina: "âm đạo", scrotum: "bìu", thyroid: "giáp", parathyroid: "cận giáp",
  thymus: "tuyến ức", tongue: "lưỡi", lingual: "lưỡi", tooth: "răng", teeth: "răng", dental: "răng",
  incisor: "răng cửa", canine: "răng nanh", premolar: "răng tiền hàm", molar: "răng hàm", hair: "lông",
  skin: "da", mediastinum: "trung thất", diaphragm: "cơ hoành", phrenic: "hoành", musculophrenic: "cơ hoành",
  breast: "vú", mammary: "vú", lymph: "bạch huyết", lymphatic: "bạch huyết",
  // nervous system
  brain: "não", cerebral: "não", cerebrum: "đại não", cerebellum: "tiểu não", cerebellar: "tiểu não",
  brainstem: "thân não", midbrain: "trung não", forebrain: "não trước", hindbrain: "não sau",
  telencephalon: "đoan não", diencephalon: "gian não", pons: "cầu não", pontine: "cầu não",
  medulla: "hành tủy", medullary: "tủy", thalamus: "đồi thị", hypothalamus: "vùng dưới đồi",
  hypothalamic: "vùng dưới đồi", hippocampus: "hồi hải mã", hippocampal: "hải mã", amygdala: "hạnh nhân",
  insula: "thùy đảo", insular: "đảo", putamen: "bèo sẫm", caudate: "đuôi", cingulate: "đai", cuneus: "chêm",
  precuneus: "trước chêm", precuneal: "trước chêm", precentral: "trước trung tâm", postcentral: "sau trung tâm",
  paracentral: "cạnh trung tâm", prefrontal: "trước trán", supramarginal: "trên viền", fusiform: "hình thoi",
  parahippocampal: "cạnh hải mã", archicortex: "vỏ cổ", limbic: "viền", olfactory: "khứu giác", optic: "thị giác",
  oculomotor: "vận nhãn", trochlear: "ròng rọc", trigeminal: "sinh ba", abducens: "vận nhãn ngoài",
  vagus: "lang thang", spinal: "sống", neuraxis: "trục thần kinh", geniculate: "gối", mammillothalamic: "thể vú đồi thị", mamillothalamic: "thể vú đồi thị",
  interpeduncular: "gian cuống", preoptic: "trước thị", paraventricular: "cạnh não thất", choroidal: "mạch mạc",
  callosomarginal: "thể chai bờ", pericallosal: "quanh thể chai", splenial: "lồi thể chai",
  thalamogeniculate: "đồi thị gối", thalamoperforating: "đồi thị xuyên", vermis: "thùy nhộng", vermian: "thùy nhộng",
  autonomic: "tự chủ", parasympathetic: "đối giao cảm", sympathetic: "giao cảm", meningeal: "màng não",
  cutaneous: "bì", ganglionic: "hạch", frontobasal: "đáy trán", temporo: "thái dương",
  // bones
  femur: "xương đùi", femoral: "đùi", femoris: "đùi", tibia: "xương chày", tibial: "chày", fibula: "xương mác",
  fibular: "mác", peroneal: "mác", humerus: "xương cánh tay", humeral: "cánh tay", radius: "xương quay",
  radial: "quay", ulna: "xương trụ", ulnar: "trụ", clavicle: "xương đòn", clavicular: "đòn", scapula: "xương vai",
  scapular: "vai", sternum: "xương ức", patella: "xương bánh chè", rib: "xương sườn", ribs: "các xương sườn",
  vertebra: "đốt sống", vertebrae: "các đốt sống", vertebral: "đốt sống", intervertebral: "gian đốt sống",
  postvertebral: "sau đốt sống", skull: "hộp sọ", cranium: "hộp sọ", mandible: "xương hàm dưới",
  mandibular: "hàm dưới", maxilla: "xương hàm trên", maxillary: "hàm trên", sacrum: "xương cùng",
  coccyx: "xương cụt", calcaneus: "xương gót", calcaneal: "gót", talus: "xương sên", navicular: "xương ghe",
  cuboid: "xương hộp", cuneiform: "xương chêm", scaphoid: "xương thuyền", lunate: "xương nguyệt",
  triquetral: "xương tháp", pisiform: "xương đậu", trapezium: "xương thang", trapezoid: "xương thê",
  capitate: "xương cả", hamate: "xương móc", metacarpal: "đốt bàn tay", metatarsal: "đốt bàn chân",
  tarsal: "cổ chân", phalanx: "đốt ngón", phalanges: "các đốt ngón", sesamoid: "vừng", frontal: "trán",
  parietal: "đỉnh", occipital: "chẩm", temporal: "thái dương", sphenoid: "bướm", ethmoid: "sàng",
  ethmoidal: "sàng", zygomatic: "gò má", lacrimal: "lệ", palatine: "khẩu cái", vomer: "xương lá mía",
  hyoid: "móng", iliac: "chậu", ilium: "xương cánh chậu", ischium: "xương ngồi", pubis: "xương mu",
  pubic: "mu", symphysis: "khớp dính", acromial: "cùng vai", acromion: "mỏm cùng vai", coracoid: "quạ",
  manubrium: "cán ức", atlas: "đốt đội", axis: "đốt trục", disk: "đĩa", disc: "đĩa", ossicle: "xương con",
  tympanic: "nhĩ", otic: "tai", alar: "cánh", angular: "góc", sigmoid: "xích ma", arcuate: "cung",
  // vessels
  carotid: "cảnh", jugular: "cảnh", subclavian: "dưới đòn", brachiocephalic: "cánh tay đầu", basilar: "nền",
  basilic: "nền", cephalic: "đầu", saphenous: "hiển", azygos: "đơn", hemiazygos: "bán đơn", epigastric: "thượng vị",
  pudendal: "thẹn", obturator: "bịt", genicular: "gối", thoracodorsal: "ngực lưng", thoracoacromial: "cùng vai ngực",
  costocervical: "sườn cổ", thyrocervical: "giáp cổ", iliolumbar: "chậu thắt lưng", ophthalmic: "mắt",
  supratrochlear: "trên ròng rọc", infratrochlear: "dưới ròng rọc", suprascapular: "trên vai",
  subscapular: "dưới vai", masseteric: "cắn", auriculotemporal: "tai thái dương", nasociliary: "mũi mi",
  nasopalatine: "mũi khẩu cái", nasolacrimal: "lệ mũi", ciliary: "mi", infra: "dưới", infraorbital: "dưới ổ mắt",
  supra: "trên", supraorbital: "trên ổ mắt", extraocular: "ngoài nhãn cầu", prehepatic: "trước gan", thoraco: "ngực", crico: "nhẫn", thyro: "giáp", interosseous: "gian cốt", interossei: "gian cốt",
  ileocecal: "hồi manh tràng", intercavernous: "gian hang", cavernous: "hang", sublingual: "dưới lưỡi",
  submandibular: "dưới hàm", infrahyoid: "dưới móng", suprahyoid: "trên móng", suboccipital: "dưới chẩm",
  septal: "vách", circulus: "vòng", arcade: "cung",
  // muscles: actions and shapes (Latin order already matches Vietnamese)
  flexor: "gấp", extensor: "duỗi", abductor: "dạng", adductor: "khép", levator: "nâng", levatores: "nâng",
  depressor: "hạ", tensor: "căng", rotator: "xoay", pronator: "sấp", supinator: "ngửa", opponens: "đối",
  constrictor: "khít", sphincter: "thắt", dilator: "giãn", compressor: "ép", rectus: "thẳng", obliquus: "chéo",
  transversus: "ngang", longus: "dài", longi: "dài", brevis: "ngắn", breves: "ngắn", magnus: "lớn",
  maximus: "lớn", medius: "nhỡ", minimus: "bé", minimi: "út", profundus: "sâu", superficialis: "nông",
  externus: "ngoài", internus: "trong", lateralis: "ngoài", medialis: "trong", intermedius: "giữa",
  quadratus: "vuông", teres: "tròn", digitorum: "các ngón", digiti: "ngón", pollicis: "ngón tay cái",
  hallucis: "ngón chân cái", indicis: "ngón trỏ", carpi: "cổ tay", radialis: "quay", ulnaris: "trụ", brachii: "cánh tay",
  capitis: "đầu", cervicis: "cổ", colli: "cổ", thoracis: "ngực", lumborum: "thắt lưng", costarum: "sườn",
  palpebrae: "mi", superioris: "trên", scapulae: "vai", veli: "màn", palatini: "khẩu cái", oris: "miệng",
  oculi: "mắt", pedis: "chân", princeps: "chính", tertius: "ba", accessorius: "phụ", proprius: "riêng",
  biceps: "nhị đầu", triceps: "tam đầu", deltoid: "delta", trapezius: "thang", pectoralis: "ngực", pectoral: "ngực",
  serratus: "răng", gluteus: "mông", vastus: "rộng", sartorius: "may", gracilis: "thon", soleus: "dép",
  gastrocnemius: "bụng chân", plantaris: "gan chân", popliteus: "khoeo", tibialis: "chày", fibularis: "mác",
  peroneus: "mác", piriformis: "hình lê", gemellus: "sinh đôi", pectineus: "lược", iliacus: "chậu", psoas: "thắt lưng",
  iliopsoas: "thắt lưng chậu", masseter: "cắn", temporalis: "thái dương", buccinator: "mút", platysma: "bám da cổ",
  sternocleidomastoid: "ức đòn chũm", sternohyoid: "ức móng", sternothyroid: "ức giáp", thyrohyoid: "giáp móng",
  omohyoid: "vai móng", mylohyoid: "hàm móng", geniohyoid: "cằm móng", stylohyoid: "trâm móng",
  digastric: "hai bụng", genioglossus: "cằm lưỡi", hyoglossus: "móng lưỡi", styloglossus: "trâm lưỡi",
  stylopharyngeus: "trâm hầu", palatopharyngeus: "khẩu cái hầu", salpingopharyngeus: "vòi hầu",
  cricothyroid: "nhẫn giáp", arytenoid: "phễu", aryepiglotticus: "phễu nắp thanh môn", corniculate: "sừng",
  epiglottic: "nắp thanh môn", vocal: "thanh âm", vocalis: "thanh âm", pterygoid: "chân bướm",
  pterygomandibular: "chân bướm hàm", pterygopalatine: "chân bướm khẩu cái", stylomandibular: "trâm hàm",
  rhomboid: "trám", splenius: "gối", semispinalis: "bán gai", spinalis: "gai", longissimus: "dài nhất",
  iliocostalis: "chậu sườn", multifidus: "nhiều chân", interspinalis: "gian gai", intertransversarius: "gian ngang",
  scalenus: "bậc thang", subclavius: "dưới đòn", supraspinatus: "trên gai", infraspinatus: "dưới gai",
  subscapularis: "dưới vai", coracobrachialis: "quạ cánh tay", brachialis: "cánh tay", brachioradialis: "cánh tay quay",
  anconeus: "khuỷu", palmaris: "gan tay", lumbrical: "giun", lumbricals: "giun", pubococcygeus: "mu cụt",
  puborectalis: "mu trực tràng", iliococcygeus: "chậu cụt", coccygeus: "cụt", semimembranosus: "bán mạc",
  semitendinosus: "bán gân", cremaster: "bìu", latissimus: "lưng rộng", dorsi: "lưng", elasticus: "đàn hồi",
  orbicularis: "vòng", zygomaticus: "gò má", nasalis: "mũi", frontalis: "trán",
  occipitofrontalis: "chẩm trán", corrugator: "cau mày", procerus: "tháp", risorius: "cười", mentalis: "cằm",
  // Z-Anatomy terms
  nodes: "hạch", bursa: "túi hoạt dịch", bursae: "túi hoạt dịch", ligaments: "dây chằng", subtendinous: "dưới gân",
  sheath: "bao", sheaths: "bao", interphalangeal: "gian đốt ngón", intermuscular: "gian cơ", subcutaneous: "dưới da",
  pulposus: "tủy", nucleus_: "nhân", joints: "khớp", meniscus: "sụn chêm", capsules: "bao", parotid: "mang tai",
  talocalcaneal: "sên gót", meniscotibial: "sụn chêm chày", sternoclavicular: "ức đòn", tibiofibular: "chày mác",
  glenohumeral: "ổ chảo cánh tay", sulci: "rãnh", gyri: "hồi", trochanteric: "mấu chuyển", infrapatellar: "dưới bánh chè",
  acromioclavicular: "cùng đòn", cells: "tế bào", thoracolumbar: "ngực thắt lưng", quadrangular: "tứ giác",
  sacro: "cùng", semilunar: "bán nguyệt", temporomandibular: "thái dương hàm", metatarsophalangeal: "bàn ngón chân",
  peduncle: "cuống", intercuneiform: "gian chêm", aponeurosis: "cân", ant: "trước", lat: "ngoài", post: "sau",
  sciatic: "ngồi", prepatellar: "trước bánh chè", cochlear: "ốc tai", genitofemoral: "sinh dục đùi",
  iliopectineal: "chậu lược", acetabular: "ổ cối", labrum: "sụn viền", belly: "bụng", cruciate: "chéo",
  radiocarpal: "quay cổ tay", metacarpophalangeal: "bàn ngón tay", radio: "quay", bucinator: "mút",
  calcaneocuboid: "gót hộp", cuneocuboid: "chêm hộp", anguli: "góc", labii: "môi", iliofemoral: "chậu đùi",
  carpometacarpal: "cổ bàn tay", cuneonavicular: "chêm ghe", tarsometatarsal: "cổ bàn chân", flocculus: "nhung",
  salivatory: "nước bọt", tarsus: "cổ chân", sural: "bắp chân", tonsil: "hạnh nhân", radiate: "tia",
  abdominis: "bụng", malleolus: "mắt cá", fasciculus: "bó", crural: "cẳng chân", motor: "vận động",
  parieto: "đỉnh", vestibular: "tiền đình", gracile: "thon", intrarenal: "trong thận", omental: "mạc nối",
  i: "I", nuclei: "nhân", lacunar: "khuyết", amygdaloid: "hạnh nhân", annular: "vòng", auditory: "thính giác",
  tube: "vòi", circular: "vòng", conoid: "nón", coracohumeral: "quạ cánh tay", coracobrachial: "quạ cánh tay",
  supercilii: "mày", costotransverse: "sườn ngang", cricopharyngeal: "nhẫn hầu", cruciform: "chữ thập",
  digit: "ngón", digits: "các ngón", inferioris: "dưới", septi: "vách", nasi: "mũi", diaphragmatic: "hoành",
  intercarpal: "gian cổ tay", ulnocarpal: "trụ cổ tay", ductus: "ống", deferens: "dẫn tinh", ejaculatory: "phóng tinh",
  epicranial: "trên sọ", glenoid: "ổ chảo", humero: "cánh tay", ilio: "chậu", iliohypogastric: "chậu hạ vị",
  incus: "xương đe", malleus: "xương búa", stapes: "xương bàn đạp", atrioventricular: "nhĩ thất",
  infraclavicular: "dưới đòn", fat: "mỡ", pad: "đệm", interclavicular: "gian đòn", vesical: "bàng quang",
  lentiform: "bèo", nasolabial: "mũi môi", ambiguus: "mơ hồ", occipitalis: "chẩm", parasternal: "cạnh ức",
  pretracheal: "trước khí quản", retropharyngeal: "sau hầu", roots: "rễ", rotatores: "xoay",
  sacrospinous: "cùng gai", sacrotuberous: "cùng củ", synovial: "hoạt dịch", triangular: "tam giác",
  triquetrum: "xương tháp", wing: "cánh", longitudinal: "dọc", corticospinal: "vỏ gai", spinothalamic: "gai đồi thị",
  spinocerebellar: "gai tiểu não", ganglia: "hạch", olive: "trám", pyramid: "tháp", sensory: "cảm giác",
  fibres: "sợi", fibers: "sợi", viscera: "tạng", paratracheal: "cạnh khí quản", bifurcation: "chỗ chia đôi",
  intestinal: "ruột", substance: "chất", ligamenta: "dây chằng", plane: "mặt phẳng",
  // more terms
  cardinal: "chính", terminalis: "tận", ciliaris: "mi", iliotibial: "chậu chày", trochlea: "ròng rọc",
  medullaris: "tủy", subthalamic: "dưới đồi thị", subthalamus: "vùng dưới đồi thị", suprachiasmatic: "trên giao thoa", supraoptic: "trên thị",
  ventromedial: "bụng trong", vestibulocochlear: "tiền đình ốc tai", salivary: "nước bọt", mammillary: "thể vú",
  metencephalon: "hậu não", tectum: "mái", palate: "khẩu cái", orbitalis: "ổ mắt", parts: "các phần",
  patellar: "bánh chè", pericardial: "màng ngoài tim", perineal: "đáy chậu", peritoneal: "phúc mạc",
  portion: "phần", pre: "trước", visceral: "tạng", retinal: "võng mạc", striate: "vân", tentorium: "lều",
  cerebelli: "tiểu não", anastomotic: "nối", petrosal: "đá", emissary: "liên lạc", submental: "dưới cằm",
  hypophyseal: "tuyến yên", intertransversarii: "gian ngang", interspinales: "gian gai", hairs: "lông",
  subarachnoid: "dưới nhện", subcortex: "dưới vỏ", caval: "chủ", subendocardial: "dưới nội tâm mạc",
  ani: "hậu môn", tympani: "nhĩ", hypoglossal: "hạ thiệt", sphenopalatine: "bướm khẩu cái", tentorial: "lều",
  vertical: "dọc", alimentary: "tiêu hóa", boundary: "ranh giới", conduit: "ống dẫn", junction: "chỗ nối",
  structure: "cấu trúc", appendicular: "chi", articular: "khớp", atypical: "không điển hình",
  basicranial: "nền sọ", basicranium: "nền sọ", cardiovascular: "tim mạch", caudal: "đuôi", aqueduct: "cống",
  chiasmatic: "giao thoa", circumventricular: "quanh não thất", corticomedullary: "vỏ tủy", cricoid: "nhẫn",
  cystic: "túi mật", decussation: "bắt chéo", fascial: "mạc", diagonal: "chéo", endocrine: "nội tiết",
  epiglottis: "nắp thanh môn", epithalamus: "trên đồi", esophageal: "thực quản", oesophageal: "thực quản",
  extra: "ngoài", ocular: "mắt", extrahepatic: "ngoài gan", intrahepatic: "trong gan", eyebrow: "lông mày",
  false: "giả", true: "thật", falx: "liềm", cerebri: "đại não", faucial: "họng", flat: "dẹt", floating: "cụt",
  genital: "sinh dục", glans: "quy đầu", habenula: "cuống tùng", subsector: "tiểu vùng", hollow: "rỗng",
  human: "người", hyo: "móng", hypothenar: "mô út", thenar: "mô cái", immaterial: "phi vật chất",
  innermost: "trong cùng", integument: "da và phần phụ", integumentary: "vỏ bọc", intracranial: "nội sọ",
  isthmus: "eo", leaf: "lá", glossopharyngeal: "thiệt hầu", musculocutaneous: "cơ bì",
  intercostobrachial: "gian sườn cánh tay", supraclavicular: "trên đòn", loose: "lỏng", material: "vật chất",
  callosal: "thể chai", commissural: "mép", oblongata: "", mesoappendix: "mạc treo ruột thừa", mucoid: "nhầy",
  musculoskeletal: "cơ xương", neurocranium: "sọ não", viscerocranium: "sọ mặt", nonparenchymatous: "không nhu mô",
  parenchymatous: "nhu mô", nonskeletal: "không xương", nuclear: "nhân", complex: "phức hợp",
  occipitotemporal: "chẩm thái dương", chiasm: "giao thoa", pancreaticobiliary: "tụy mật", peridental: "quanh răng",
  periventricular: "quanh não thất", perpendicular: "thẳng đứng", physical: "vật lý", pineal: "tùng",
  pituitary: "tuyến yên", hypophysis: "tuyến yên", pneumatized: "có hơi", posteromedian: "sau giữa",
  prevertebral: "trước đốt sống", serous: "thanh mạc", calcarine: "cựa", collicular: "gò", half: "nửa",
  mastoid: "chũm", nasofrontal: "mũi trán", diploic: "lõi xốp", retromandibular: "sau hàm",
  sphenoparietal: "bướm đỉnh", stylomastoid: "trâm chũm", thalamostriate: "đồi thị vân", thalamotuberal: "đồi thị củ",
  scalene: "bậc thang", clusters: "các cụm", direct: "trực tiếp", regions: "các vùng", organs: "các cơ quan",
  phrenico: "hoành", confluence: "hội lưu", appendage: "phần phụ", umbilicus: "rốn", soft: "mềm", solid: "đặc",
  sternal: "ức", subaortic: "dưới động mạch chủ", curtain: "màn", incisure: "khuyết", epidermis: "biểu bì",
  epithelium: "biểu mô", laryngopharynx: "thanh hầu", supreme: "trên cùng", thymic: "tuyến ức", mesocolon: "mạc treo đại tràng",
  coeliac: "thân tạng", clivus: "dốc nền", pterygomeningeal: "chân bướm màng não", uncal: "móc", tuber: "củ",
  cinereum: "xám", typical: "điển hình", uvula: "lưỡi gà", uvular: "lưỡi gà", vasculature: "hệ mạch",
  xiphoid: "mũi kiếm", continuity: "liên tục", quadriceps: "tứ đầu", mons: "gò", linea: "đường", alba: "trắng",
  cauda: "đuôi", equina: "ngựa", coli: "đại tràng", libera: "tự do", mesocolica: "mạc treo đại tràng",
  omentalis: "mạc nối", corpus: "thể", callosum: "chai", spongiosum: "xốp", cavernosum: "hang", vena: "tĩnh mạch",
  cava: "chủ", dura: "cứng", mater: "màng", deferent: "dẫn tinh", dorsalis: "lưng", lata: "đùi", latae: "đùi",
  fasciae: "mạc", globus: "cầu", pallidus: "nhạt", connective: "liên kết", seminal: "tinh", vesicle: "túi",
  cage: "lồng", pellucidum: "trong suốt", ansa: "quai", cervicalis: "cổ", substantia: "chất", nigra: "đen",
  vivo: "", ii: "II", iii: "III", iv: "IV", v: "V", vi: "VI", vii: "VII", viii: "VIII", ix: "IX", x: "X", xi: "XI", xii: "XII",
  // misc
  to: "", with: "", in: "", and: "", the: "", of: "",
  // female anatomy (Human Reference Atlas, Visible Human Female)
  nipple: "núm vú", areola: "quầng vú", areolar: "quầng vú", lactiferous: "sữa", adipose: "mỡ",
  interlobar: "gian thùy", fovea: "hố", centralis: "trung tâm", pupil: "đồng tử", conjunctiva: "kết mạc",
  bulbar: "nhãn cầu", humor: "dịch", aqueous: "thủy", scleral: "củng mạc", corneoscleral: "giác củng mạc",
  trabecular: "bè", meshwork: "lưới", chiasma: "giao thoa", piriform: "hình lê", agranular: "không hạt",
  area: "vùng", claustrum: "nhân trước tường", group: "nhóm", basolateral: "đáy ngoài", basomedial: "đáy trong",
  cortical: "vỏ", amygdalohippocampal: "hạnh nhân hải mã", bed: "giường", mediodorsal: "lưng trong",
  medioventral: "bụng trong", reuniens: "kết nối", pulvinar: "gối sau", centromedian: "trung tâm giữa",
  parafascicular: "cạnh bó", habenular: "cuống tùng", hth: "vùng dưới đồi", tuberal: "củ", opercular: "nắp",
  operculum: "nắp", supraparietal: "trên đỉnh", heschls: "Heschl", fl: "Fl", tl: "Tl", cartilages: "các sụn", acetabulum: "ổ cối", subcallosal: "dưới thể chai",
  ambiens: "bao quanh", pretectal: "trước mái", paravermis: "cạnh thùy nhộng", tegmentum: "trần", pyramidal: "tháp",
  midline: "đường giữa", radiation: "tia", posteroventral: "bụng sau", paracingulate: "cạnh đai", rostral: "mỏ",
  frontomarginal: "bờ trán", perirhinal: "quanh khứu", fugt: "hồi thoi thái dương", reproductive: "sinh dục",
  female: "nữ", ovaries: "buồng trứng", ovarian: "buồng trứng", uterine: "tử cung", fallopian: "tử cung",
  ampulla: "bóng", fimbria: "tua", infundibulum: "phễu", pouch: "túi cùng", uterovesical: "bàng quang tử cung",
  round: "tròn", broad: "rộng", uterosacral: "tử cung cùng", mesosalpinx: "mạc treo vòi tử cung",
  mesovarium: "mạc treo buồng trứng", ostium: "lỗ", fundus: "đáy", cornua: "sừng tử cung", cervix: "cổ tử cung",
  os: "lỗ", digestive: "tiêu hóa", flexure: "góc", vermiform: "hình giun", caecum: "manh tràng",
  duodenal: "tá tràng", hepatopancreatic: "gan tụy", horizontal: "ngang", ducts: "các ống", impression: "ấn",
  couinaud: "Couinaud", superomedial: "trên trong", anterosuperior: "trước trên", posteroinferior: "sau dưới",
  posterosuperior: "sau trên", anteroinferior: "trước dưới", quadrate: "vuông", falciform: "liềm",
  hepatoduodenal: "gan tá tràng", uncinate: "móc", hilum: "rốn", hilus: "rốn", papilla: "nhú", outer: "ngoài",
  calyx: "đài", smooth: "trơn", trigone: "tam giác", orifice: "lỗ", ureteral: "niệu quản", circulatory: "tuần hoàn",
  blood: "máu", carina: "cựa", lymphoid: "lympho", follicle: "nang", afferent: "đến", efferent: "đi", domain: "vùng",
  t: "T", fused: "dính", spongy: "xốp", compact: "đặc", perichondral: "quanh sụn", epiphysis: "đầu xương",
  most: "nhất", point: "điểm", enthesis: "điểm bám", epicondylar: "trên lồi cầu", intercondylar: "gian lồi cầu",
  plus: "và", placenta: "nhau thai", chorionic: "màng đệm", vessels: "mạch", amnion: "màng ối", umbilical: "rốn",
  cervicovaginal: "cổ tử cung âm đạo", accumbens: "accumbens", incerta: "bất định", planum: "mặt phẳng",
  temporale: "thái dương", polare: "cực", limen: "ngưỡng", conjunctivum: "kết hợp", ora: "bờ", serrata: "răng cưa",
  macula: "điểm", lutea: "vàng", porta: "cửa", hepatis: "gan", bare: "trần", ligamentum: "dây chằng",
  venosum: "tĩnh mạch",
};

// Latin muscle names whose first word is the noun ("flexor ..."): keep their word order.
const LATIN_HEADS = new Set([
  "glans",
  "flexor", "extensor", "abductor", "adductor", "levator", "levatores", "depressor", "tensor", "rotator",
  "pronator", "supinator", "opponens", "constrictor", "sphincter", "dilator", "rectus", "obliquus", "transversus",
  "gluteus", "vastus", "tibialis", "fibularis", "peroneus", "biceps", "triceps", "pectoralis", "serratus",
  "latissimus", "splenius", "semispinalis", "longissimus", "iliocostalis", "spinalis", "multifidus", "scalenus",
  "palmaris", "plantaris", "gemellus", "quadratus", "teres", "interossei", "orbicularis", "zygomaticus",
  "interspinalis", "intertransversarius", "longus", "brevis",
]);

// English words that name a muscle without saying "muscle": the group holding one gets "cơ".
const MUSCLE_NOUNS = new Set([
  ...LATIN_HEADS, "deltoid", "trapezius", "sartorius", "gracilis", "soleus", "gastrocnemius", "popliteus",
  "piriformis", "pectineus", "iliacus", "psoas", "iliopsoas", "masseter", "temporalis", "buccinator", "platysma",
  "sternocleidomastoid", "sternohyoid", "sternothyroid", "thyrohyoid", "omohyoid", "mylohyoid", "geniohyoid",
  "stylohyoid", "digastric", "genioglossus", "hyoglossus", "styloglossus", "stylopharyngeus", "palatopharyngeus",
  "salpingopharyngeus", "cricothyroid", "aryepiglotticus", "vocalis", "rhomboid", "subclavius", "supraspinatus",
  "infraspinatus", "subscapularis", "coracobrachialis", "brachialis", "brachioradialis", "anconeus", "lumbrical",
  "lumbricals", "pubococcygeus", "puborectalis", "iliococcygeus", "coccygeus", "semimembranosus", "semitendinosus",
  "cremaster", "nasalis", "frontalis", "occipitofrontalis", "corrugator", "procerus", "risorius", "mentalis",
  "constrictor", "lumborum", "interosseous",
]);

// Vietnamese words that already name what the structure is: no "cơ"/"xương" prefix needed.
const HEAD_PREFIXES = ["cơ", "xương", "động mạch", "tĩnh mạch", "thần kinh", "dây chằng", "sụn", "gân", "đốt", "dải"];

const REPEATABLE = new Set(["xương", "cơ", "răng", "van", "gân", "sụn", "mạc", "tuyến", "tim", "ngón", "dịch"]);

type Piece = { vi: string; en: string; side?: boolean; ordinal?: boolean };

function pieces(words: string[], category?: string, limbEnd = false): { out: Piece[]; complete: boolean } {
  const out: Piece[] = [];
  let complete = true;
  for (let i = 0; i < words.length; ) {
    let hit = false;
    for (let n = Math.min(4, words.length - i); n >= 2; n--) {
      const ph = words.slice(i, i + n).join(" ");
      if (ph in PHRASES) {
        if (PHRASES[ph]) out.push({ vi: PHRASES[ph], en: ph });
        i += n;
        hit = true;
        break;
      }
    }
    if (hit) continue;
    const w = words[i];
    // In the brain, a ventricle is a "não thất", not a heart chamber; on hand/foot, dorsal is "mu".
    const v =
      category === "nervous" && (w === "ventricle" || w === "ventricular")
        ? "não thất"
        : limbEnd && w === "dorsal"
          ? "mu"
          : WORDS[w];
    if (v === undefined) {
      if (/^[a-z]?\d+[a-z]?$/.test(w)) out.push({ vi: w.toUpperCase(), en: w }); // T1, C7, 2
      else {
        complete = false;
        out.push({ vi: w, en: w });
      }
    } else if (v) {
      out.push({ vi: v, en: w, side: w === "left" || w === "right", ordinal: v.startsWith("thứ ") });
    }
    i++;
  }
  return { out, complete };
}

/** Translate one noun phrase (no "of"): head noun first, modifiers after it. */
function phrase(words: string[], category?: string, limbEnd = false): { text: string; complete: boolean; side: string } {
  const { out, complete } = pieces(words, category, limbEnd);
  // "branch of left X to left Y": say the side once.
  const side = [...new Set(out.filter((p) => p.side).map((p) => p.vi))].join(" ");
  const rest = out.filter((p) => !p.side);
  // "hepatic artery proper": the last word qualifies the noun before it.
  if (rest.length > 1 && rest[rest.length - 1].en === "proper") rest.unshift(rest.pop()!);
  const latin = rest.length > 0 && LATIN_HEADS.has(rest[0].en.split(" ")[0]);
  let ordered = latin ? rest : rest.slice().reverse();
  // Numbers stay at the end: "myocardial zone 4" -> "vùng cơ tim 4".
  ordered = [...ordered.filter((p) => !/^[A-Z]?\d+[A-Z]?$/.test(p.vi)), ...ordered.filter((p) => /^[A-Z]?\d+[A-Z]?$/.test(p.vi))];
  // "constrictor muscle of pharynx": the word "muscle" leads in Vietnamese.
  const m = ordered.findIndex((p) => p.en === "muscle" || p.en === "muscles");
  if (m > 0) ordered = [ordered[m], ...ordered.slice(0, m), ...ordered.slice(m + 1)];
  return { text: ordered.map((p) => p.vi).join(" "), complete, side };
}

/** "antero-medial" is one word when the dictionary knows "anteromedial", else two. */
function tokens(name: string): string[] {
  const out: string[] = [];
  // Words run together in the source data ("subdivisionof", "rightpericallosal").
  name = name.replace(/subdivisionof/gi, "subdivision of").replace(/\b(left|right)(pericallosal)/gi, "$1 $2");
  for (const chunk of name.toLowerCase().split(/[^a-z0-9-]+/)) {
    if (!chunk) continue;
    const joined = chunk.replace(/-/g, "");
    if (chunk.includes("-") && (joined in WORDS || joined in PHRASES)) out.push(joined);
    else out.push(...chunk.split("-").filter(Boolean));
  }
  return out;
}

/** Whether the dictionary has a word (for tests and coverage checks). */
export function viKnows(word: string): boolean {
  return word in WORDS || /^[a-z]?\d+[a-z]?$/.test(word);
}

export interface ViName {
  text: string;
  /** Every word was in the dictionary (otherwise some English words are left in). */
  complete: boolean;
}

/**
 * Vietnamese name for an English atlas name. `category` (bone, muscle, ...) adds "xương"/"cơ"
 * when the English name leaves it implied ("Right external oblique" -> "cơ chéo ngoài phải").
 */
export function viName(name: string, category?: string): ViName {
  const words = tokens(name);
  // "head of femur" -> "đầu xương đùi"; "X of Y of Z" -> "X Y Z".
  const groups: string[][] = [[]];
  for (const w of words) {
    if (w === "of") groups.push([]);
    else groups[groups.length - 1].push(w);
  }
  // Muscle names that leave "muscle" implied get "cơ" on the group naming the muscle.
  let muscleGroup = -1;
  if (category === "muscle" && !words.includes("muscle") && !words.includes("tendon")) {
    muscleGroup = groups.findIndex((g) => g.some((w) => MUSCLE_NOUNS.has(w)));
    if (muscleGroup < 0 && groups.length === 1) muscleGroup = 0;
  }
  const limbEnd = words.some((w) => /^(foot|hand|toe|finger|carpal|tarsal|metacarpal|metatarsal|pedis)$/.test(w));
  let complete = true;
  const sides: string[] = [];
  const own: string[] = [];
  const parts: string[] = [];
  groups.forEach((g, gi) => {
    if (!g.length) return;
    const p = phrase(g, category, limbEnd);
    complete &&= p.complete;
    if (p.side) sides.push(p.side);
    let t = p.text;
    if (gi === muscleGroup && t && !HEAD_PREFIXES.some((h) => t === h || t.startsWith(h + " "))) t = `cơ ${t}`;
    if (!t) return;
    parts.push(t);
    own.push(p.side);
  });
  // "right branch of left artery": each side stays with its own noun, or the name would say the wrong one.
  const mixed = new Set(sides).size > 1;
  if (mixed) own.forEach((side, i) => side && (parts[i] += ` ${side}`));
  // "tooth" + "molar" -> "răng răng hàm": drop the repeated head word.
  let text = parts
    .join(" ")
    .split(/\s+/)
    .filter((w, i, all) => !(i > 0 && w === all[i - 1] && REPEATABLE.has(w)))
    .join(" ")
    .replace("đốt sống đốt sống", "đốt sống") // disc of a vertebra
    .replace(/\bmu bàn (chân|tay)\b/g, "mu $1")
    .replace(/^dải đại tràng\b/, "dải cơ dọc đại tràng")
    .trim();
  if (sides.length && !mixed) text = `${text} ${sides[0]}`.trim();
  return { text: text.charAt(0).toUpperCase() + text.slice(1), complete: complete && text.length > 0 };
}
