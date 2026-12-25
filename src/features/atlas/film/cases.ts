// The clinical films: structures they use, the two emergency-diagnosis films, and the full list.
// Each film plays the correct management from start to finish. Every step names the sources it rests on
// (sources.ts). Vital signs and timings are invented for teaching; they are not a patient's recordings.
import { T, centralLine, choice, feedingTube, frontOfNeck, intubation, lumbarPuncture, mark, step, tubeDepth } from "./procedures";
import type { Anchor, FilmCase } from "./timeline";

/**
 * Structures by role. Each entry lists ids to try in order (male atlas, then female); several entries
 * are joined together.
 */
export const STRUCTURES: Record<string, string[]> = {
  heart: ["FMA7088 UBERON:0000948"],
  leftVentricle: ["FMA7101 UBERON:0002084"],
  rightCoronary: ["FMA50039 UBERON:0001625"],
  lungRight: ["FMA7309 UBERON:0002167"],
  lungLeft: ["FMA7310 UBERON:0002168"],
  trachea: ["FMA7394 UBERON:0003126-trachea"],
  cavaSuperior: ["FMA4720"],
  cavaInferior: ["FMA10951"],
  aorta: ["FMA3734 UBERON:0000947"],
  neckVeins: ["FMA4754 FMA50818-m", "FMA4762 FMA4762-m", "FMA13111 FMA13111-m"],
  neckVeinRight: ["FMA4754 FMA50818-m"],
  oesophagus: ["FMA7131 FMA7131-m"],
  stomach: ["FMA7148 FMA7148-m"],
  diaphragm: ["FMA13295 FMA13295-m"],
  epiglottis: ["FMA55130 UBERON:0001742"],
  arytenoids: ["FMA55109 UBERON:0001740"],
  // Male atlas only: the female one borrows them from the male and they do not line up with its larynx.
  vocalFolds: ["FMA55244"],
  thyroidCartilage: ["FMA55099 UBERON:0001738"],
  cricoid: ["FMA9615 UBERON:0002375"],
  mandible: ["FMA52748 VHF-BH-SKULL_MANDIBLE"],
  clavicleRight: ["FMA13322 VHF-BH-CLAVICLE_RIGHT"],
  rib2: ["FMA7882 VHF-BH-RIB_2_RIGHT"],
  rib3: ["FMA7909 VHF-BH-RIB_3_RIGHT"],
  rib4: ["FMA7957 VHF-BH-RIB_4_RIGHT"],
  rib5: ["FMA8066 VHF-BH-RIB_5_RIGHT"],
  rightBronchus: ["FMA7395 UBERON:0002177"],
  leftBronchus: ["FMA7396 UBERON:0002178"],
  rightJugular: ["FMA50818 FMA50818-m", "FMA4754"],
  rightCarotid: ["FMA69325 FMA69325-m"],
  // Missing from the female atlas; its label is simply left out there.
  thyroidGland: ["FMA13368", "FMA13369", "FMA49178"],
  spinalCord: ["FMA7647 UBERON:0002240"],
  caudaEquina: ["FMA52590 FMA52590-m"],
  l1: ["FMA13072 UBERON:0004617"],
  l2: ["FMA13073 UBERON:0004618"],
  l3: ["FMA13074 UBERON:0004619"],
  l4: ["FMA13075 UBERON:0004620"],
  l5: ["FMA13076 UBERON:0004621"],
  hipBones: ["FMA16585 UBERON:0001273"],
  sacrum: ["FMA16202 UBERON:0003690"],
};

const FRONT = { yaw: 0, pitch: 0.04 };
const CHEST = { at: { s: "heart", at: [0.5, 0.6, 0.5] } as Anchor, h: 0.72, ...FRONT };
const SITE: Anchor = { ribs: ["rib4", "rib5"], line: "anteriorAxillary" };

const tension: FilmCase = {
  id: "tension-pneumothorax",
  group: "diagnosis",
  title: T("Tràn khí màng phổi áp lực: nhận ra và giải áp", "Tension pneumothorax: recognise and decompress"),
  teaser: T("Chẩn đoán tại giường, chọc kim, rồi dẫn lưu màng phổi", "Bedside diagnosis, needle, then chest drain"),
  layers: ["bone", "skin"],
  show: ["heart", "lungRight", "lungLeft", "trachea", "cavaSuperior", "cavaInferior", "aorta", "neckVeins", "diaphragm"],
  ddx: [
    { id: "tension", name: T("Tràn khí màng phổi áp lực", "Tension pneumothorax") },
    { id: "haemothorax", name: T("Tràn máu màng phổi lượng lớn", "Massive haemothorax") },
    { id: "tamponade", name: T("Chèn ép tim cấp", "Cardiac tamponade") },
  ],
  end: 68,
  beats: [
    {
      t: 0,
      step: step(["msdTension"], T("Đánh giá ngay: thở, mạch, huyết áp", "Assess at once: breathing, pulse, pressure"), T("MSD: chẩn đoán dựa vào dấu hiệu sinh tồn và khám ở người bệnh chấn thương ngực hoặc thở máy. Khí vào khoang màng phổi mà không ra được, làm giảm máu về tim.", "MSD: diagnosed from vital signs and examination in chest trauma or on a ventilator. Air enters the pleural space and cannot leave, so less blood returns to the heart.")),
      caption: T("Người bệnh 28 tuổi, ngực phải đập vào tay lái xe máy. Khó thở, đau ngực tăng dần. Cho thở oxy, đo mạch, huyết áp, SpO₂.", "A 28-year-old whose right chest hit the handlebars. Worsening breathlessness and chest pain. Give oxygen; measure pulse, pressure and SpO₂."),
      num: { hr: 112, sys: 118, rr: 26, collapse: 0.25, shift: 0, jvd: 0, vent: 1 },
      view: CHEST,
      glow: ["lungRight"],
    },
    {
      t: 8,
      step: step(["msdTension"], T("Nghe và gõ hai bên ngực", "Listen and percuss both sides"), T("MSD: bên bị bệnh mất rì rào phế nang và gõ vang; hai dấu hiệu này phân biệt với chèn ép tim cấp, vốn cũng gây tụt huyết áp và nổi tĩnh mạch cổ.", "MSD: absent breath sounds and hyper-resonance on the affected side tell it from tamponade, which also causes low pressure and distended neck veins.")),
      caption: T("Bên phải mất rì rào phế nang, gõ vang. Tĩnh mạch cổ nổi, huyết áp giảm.", "On the right: no breath sounds and a hyper-resonant note. The neck veins stand out and the pressure is falling."),
      num: { hr: 126, sys: 98, rr: 32, collapse: 0.6, shift: 0.35, jvd: 0.6 },
      glow: ["lungRight", "neckVeins"],
      ddx: { haemothorax: "unlikely", tamponade: "unlikely", tension: "likely" },
    },
    {
      t: 15,
      step: step(["msdTension", "lungUs"], T("Kết luận tại giường", "Decide at the bedside"), T("MSD: không trì hoãn điều trị để chờ X-quang. Siêu âm tại giường có thể làm song song: mất dấu trượt màng phổi gợi ý tràn khí.", "MSD: treatment should not wait for an X-ray. Bedside ultrasound can run alongside: absent lung sliding suggests a pneumothorax.")),
      caption: T("Huyết áp 84/54, SpO₂ 85%. Lâm sàng đủ để kết luận: tràn khí màng phổi áp lực, giải áp ngay.", "BP 84/54, SpO₂ 85%. The bedside picture is enough: tension pneumothorax, decompress now."),
      num: { hr: 136, sys: 84, rr: 36, collapse: 0.8, shift: 0.65, jvd: 1 },
      glow: ["lungRight", "neckVeins", "trachea"],
    },
    {
      t: 20,
      freeze: {
        marks: [
          mark({ s: "lungRight", at: [0.72, 0.52, 0.5] }, "Phổi phải xẹp về phía rốn phổi", "Right lung collapsed towards its hilum"),
          mark({ s: "lungRight", at: [0.1, 0.42, 0.6], still: true }, "Khí trong khoang màng phổi", "Air in the pleural space"),
          mark({ s: "neckVeinRight", along: 0.4 }, "Tĩnh mạch cổ nổi", "Distended neck veins"),
          mark({ s: "heart", at: [0.75, 0.6, 0.8] }, "Tim và trung thất bị đẩy sang trái, máu về tim giảm", "Heart and mediastinum pushed to the left; less blood returns"),
        ],
        note: T("Bốn thay đổi này giải thích vì sao vừa khó thở vừa tụt huyết áp. Không cần đủ cả bốn mới xử trí.", "These four changes explain both the breathlessness and the low pressure. You do not need all four to act."),
      },
    },
    {
      t: 22,
      step: step(["msdNeedle", "msdTension"], T("Chọn vị trí chọc kim", "Choose the needle site"), T("MSD: khoang liên sườn 4 hoặc 5, đường nách trước hoặc giữa, ít thất bại hơn vị trí cũ là khoang 2 đường giữa đòn. Đi sát bờ trên xương sườn dưới, vì mạch máu và thần kinh nằm dọc bờ dưới mỗi xương sườn.", "MSD: 4th or 5th intercostal space, anterior or mid-axillary line, fails less often than the older 2nd space, midclavicular line. Pass over the upper edge of the lower rib: vessels and nerve run under each rib.")),
      caption: T("Người bệnh nằm ngửa. Góc nhìn người làm: tìm khoang liên sườn 4, đường nách trước bên phải. Sát khuẩn nếu kịp.", "Patient on their back. The operator's view: find the 4th intercostal space in the right anterior axillary line. Clean the skin if there is time."),
      view: { at: SITE, h: 0.34, yaw: -0.95, pitch: 0.12, pov: true },
      glow: ["rib4", "rib5"],
    },
    {
      t: 28,
      freeze: {
        marks: [
          mark(SITE, "Khoang liên sườn 4, đường nách trước", "4th intercostal space, anterior axillary line"),
          mark({ ribs: ["rib2", "rib3"], line: "midclavicular" }, "Vị trí thay thế: khoang liên sườn 2, đường giữa đòn", "Alternative: 2nd intercostal space, midclavicular line"),
        ],
        note: T("Kim đi sát bờ trên của xương sườn 5, tránh bó mạch – thần kinh dưới xương sườn 4.", "The needle passes just above the 5th rib, away from the vessels and nerve under the 4th."),
      },
    },
    {
      t: 30,
      step: step(["msdTension", "msdNeedle"], T("Chọc kim giải áp", "Decompress with the needle"), T("MSD: dùng kim lớn cỡ 14 hoặc 16; vào khoang màng phổi thường thấy “sựt” hoặc nhẹ tay hẳn, khí thoát ra nhanh.", "MSD: use a large 14- or 16-gauge needle; entry is usually felt as a pop or loss of resistance, and air escapes quickly.")),
      caption: T("Kim lớn vào khoang màng phổi, khí thoát ra. Áp lực giảm, tim được đổ đầy trở lại.", "The large needle enters the pleural space and air escapes. The pressure falls and the heart fills again."),
      prop: "needle",
      num: { hr: 138, sys: 82, rr: 36, collapse: 0.82, shift: 0.7, jvd: 1 },
    },
    {
      t: 38,
      step: step(["msdTension", "statTension"], T("Đánh giá lại ngay", "Reassess at once"), T("Giải áp làm máu về tim trở lại nên mạch và huyết áp cải thiện; đáp ứng này ủng hộ chẩn đoán.", "Decompression lets blood return to the heart, so pulse and pressure improve; that response supports the diagnosis.")),
      caption: T("Huyết áp lên 106, mạch chậm lại, SpO₂ tăng.", "The systolic pressure rises to 106, the pulse slows and SpO₂ climbs."),
      num: { hr: 116, sys: 106, rr: 26, collapse: 0.5, shift: 0.15, jvd: 0.2 },
      view: CHEST,
      glow: ["lungRight", "heart"],
      ddx: { tension: "confirmed" },
    },
    {
      t: 46,
      step: step(["msdTension", "msdDrain"], T("Đặt dẫn lưu màng phổi", "Place a chest drain"), T("MSD: chọc kim chỉ biến thành tràn khí đơn thuần, nên đặt dẫn lưu ngay sau đó. Với tràn khí thường dùng khoang liên sườn 4, đường nách trước hoặc giữa, hướng ống lên đỉnh phổi, nối bình dẫn lưu kín nước.", "MSD: the needle only turns it into a simple pneumothorax, so a drain follows immediately. For air, usually the 4th space, anterior or mid-axillary line, aimed at the apex and joined to a water seal.")),
      caption: T("Gây tê, đặt dẫn lưu màng phổi ở khoang liên sườn 4, nối bình dẫn lưu kín nước.", "Local anaesthetic, a chest drain in the 4th intercostal space, connected to a water seal."),
      prop: "drain",
      num: { hr: 106, sys: 112, rr: 22, collapse: 0.4, shift: 0.08, jvd: 0.08 },
    },
    {
      t: 56,
      step: step(["msdDrain", "lungUs"], T("Xác nhận phổi nở, theo dõi", "Confirm the lung is up, keep watching"), T("Sau khi người bệnh ổn định mới chụp X-quang kiểm tra ống và phổi. Trên siêu âm, dấu trượt màng phổi trở lại cho biết phổi đã áp thành ngực.", "Once the patient is stable, X-ray to check the drain and the lung. On ultrasound, returning lung sliding shows the lung is against the chest wall again.")),
      caption: T("Phổi phải nở lại. Chụp X-quang kiểm tra vị trí ống, theo dõi mạch, huyết áp, nhịp thở.", "The right lung re-expands. X-ray to check the drain; keep watching pulse, pressure and breathing."),
      num: { hr: 94, sys: 118, rr: 18, collapse: 0.05, shift: 0, jvd: 0 },
      glow: ["lungRight", "lungLeft"],
    },
  ],
  points: [
    T("Khó thở nặng, tụt huyết áp, mất phế âm và gõ vang một bên: giải áp ngay tại giường.", "Severe breathlessness, low pressure, one silent and hyper-resonant side: decompress at the bedside."),
    T("Khoang liên sườn 4 hoặc 5, đường nách trước, sát bờ trên xương sườn dưới.", "4th or 5th intercostal space, anterior axillary line, just above the lower rib."),
    T("Sau chọc kim là dẫn lưu màng phổi, rồi mới chụp X-quang kiểm tra.", "After the needle comes a chest drain, and then the check X-ray."),
  ],
  caution: T("Các hướng dẫn khác nhau về vị trí chọc kim ưu tiên: theo quy trình của đơn vị bạn.", "Guidelines differ on the preferred needle site: follow your unit's protocol."),
  recall: [
    {
      ask: T("Vì sao huyết áp tụt trong tràn khí màng phổi áp lực?", "Why does blood pressure fall in tension pneumothorax?"),
      choices: [
        choice(true, "Máu tĩnh mạch về tim giảm do trung thất và tĩnh mạch chủ bị ép", "Less venous return, because the mediastinum and great veins are compressed", "Đúng. Giải áp giúp tim đổ đầy trở lại nên huyết áp lên.", "Correct. Decompression lets the heart fill, so the pressure recovers."),
        choice(false, "Mất máu vào khoang màng phổi", "Blood lost into the pleural space", "Đó là tràn máu màng phổi. Ở đây khoang màng phổi chứa khí.", "That is haemothorax. Here the pleural space holds air."),
        choice(false, "Cơ tim bóp yếu", "A weakly pumping heart muscle", "Tim vẫn bóp, nhưng không được đổ đầy.", "The heart still pumps, but it is not being filled."),
      ],
    },
    {
      ask: T("Vì sao kim đi sát bờ trên xương sườn dưới?", "Why does the needle pass just above the lower rib?"),
      choices: [
        choice(false, "Vì da ở đó mỏng hơn", "Because the skin is thinner there", "Độ dày da không quyết định ở đây.", "Skin thickness is not the reason."),
        choice(true, "Để tránh bó mạch – thần kinh dưới xương sườn trên", "To avoid the vessels and nerve under the upper rib", "Đúng. Bó này nằm dọc bờ dưới mỗi xương sườn.", "Correct. They run along the lower edge of each rib."),
        choice(false, "Để chạm vào phổi nhanh hơn", "To reach the lung sooner", "Đích của kim là khoang màng phổi có khí.", "The target is the air in the pleural space."),
      ],
    },
  ],
  explore: ["lungRight", "heart", "trachea", "rib5"],
};

const HEART_BELOW = { at: { s: "heart", at: [0.5, 0.35, 0.5] } as Anchor, h: 0.28, yaw: 0.2, pitch: -0.12 };

const infarct: FilmCase = {
  id: "inferior-infarction",
  group: "diagnosis",
  title: T("Đau thượng vị do nhồi máu cơ tim thành dưới", "Epigastric pain from an inferior heart attack"),
  teaser: T("Từ điện tim trong 10 phút đến mở lại mạch vành", "From an ECG within 10 minutes to reopening the artery"),
  layers: ["bone", "skin"],
  show: ["heart", "rightCoronary", "stomach", "diaphragm", "aorta", "lungRight", "lungLeft", "oesophagus"],
  ddx: [
    { id: "mi", name: T("Nhồi máu cơ tim thành dưới", "Inferior myocardial infarction") },
    { id: "gastric", name: T("Viêm loét dạ dày", "Gastritis or peptic ulcer") },
    { id: "pancreas", name: T("Viêm tụy cấp", "Acute pancreatitis") },
    { id: "dissection", name: T("Bóc tách động mạch chủ", "Aortic dissection") },
  ],
  end: 72,
  beats: [
    {
      t: 0,
      step: step(["statInferior", "msdMi"], T("Nghĩ đến tim ngay từ đầu", "Think of the heart from the start"), T("StatPearls: nhồi máu thành dưới có thể biểu hiện bằng đau thượng vị. MSD: buồn nôn và nôn hay gặp hơn ở nhồi máu thành dưới.", "StatPearls: an inferior infarct can present as epigastric pain. MSD: nausea and vomiting occur especially with inferior infarction.")),
      caption: T("Người bệnh 58 tuổi, tăng huyết áp, hút thuốc lá. Đau thượng vị 1 giờ, buồn nôn, vã mồ hôi lạnh.", "A 58-year-old smoker with high blood pressure. One hour of epigastric pain, nausea and cold sweat."),
      num: { hr: 58, sys: 112, rr: 20, ischaemia: 0.35, vent: 0.7 },
      ecg: "off",
      view: { at: { s: "diaphragm", at: [0.55, 0.6, 0.5] }, h: 0.62, ...FRONT },
      glow: ["stomach", "heart"],
    },
    {
      t: 8,
      step: step(["statInferior"], T("Khám và nhớ lại giải phẫu", "Examine, and recall the anatomy"), T("Thành dưới của tim tựa trên cơ hoành, ngay phía trên dạ dày, nên đau do tim có thể cảm nhận ở thượng vị. Bụng mềm, không đau thêm khi ấn làm bệnh trong bụng ít khả năng hơn.", "The inferior wall rests on the diaphragm just above the stomach, so cardiac pain can be felt in the epigastrium. A soft, non-tender abdomen makes an abdominal cause less likely.")),
      caption: T("Bụng mềm, ấn không đau thêm. Mạch và huyết áp hai tay đều nhau. Nhìn từ bên trái: tim và dạ dày chỉ cách nhau cơ hoành.", "The abdomen is soft and not tender. Pulses and pressures match in both arms. From the left: only the diaphragm separates heart and stomach."),
      view: { at: { s: "diaphragm", at: [0.6, 0.85, 0.6] }, h: 0.36, yaw: 0.75, pitch: 0.04 },
      glow: ["stomach", "heart", "diaphragm"],
      ddx: { pancreas: "unlikely", dissection: "unlikely" },
    },
    {
      t: 15,
      freeze: {
        marks: [
          mark({ s: "stomach", at: [0.6, 0.6, 0.7] }, "Nơi người bệnh chỉ đau: vùng thượng vị", "Where the patient points: the epigastrium"),
          mark({ s: "heart", at: [0.6, 0.12, 0.6] }, "Thành dưới của tim, tựa trên cơ hoành", "Inferior wall of the heart, resting on the diaphragm"),
        ],
        note: T("Có yếu tố nguy cơ tim mạch và vã mồ hôi lạnh: ghi điện tim trước khi làm các xét nghiệm khác.", "Cardiac risk factors and a cold sweat: record an ECG before other tests."),
      },
    },
    {
      t: 17,
      step: step(["acs2025", "msdMi"], T("Ghi điện tim 12 chuyển đạo trong 10 phút", "12-lead ECG within 10 minutes"), T("Hướng dẫn ACC/AHA 2025 và MSD: ghi điện tim càng sớm càng tốt, trong vòng 10 phút từ khi người bệnh đến.", "ACC/AHA 2025 guideline and MSD: record the ECG as soon as possible, within 10 minutes of arrival.")),
      caption: T("Điện tim 12 chuyển đạo được ghi ngay: ST chênh lên ở DII, DIII, aVF, chênh xuống ở aVL.", "A 12-lead ECG at once: ST elevation in II, III and aVF, depression in aVL."),
      ecg: "st",
      num: { hr: 56, sys: 106, ischaemia: 0.55 },
      view: HEART_BELOW,
      glow: ["heart", "rightCoronary"],
      ddx: { gastric: "unlikely", mi: "likely" },
    },
    {
      t: 24,
      step: step(["msdMi", "statInferior"], T("Đọc vùng tổn thương", "Read where the damage is"), T("MSD: ST chênh lên ở DII, DIII, aVF kèm chênh xuống ở chuyển đạo khác là nhồi máu thành dưới. StatPearls: thường do tắc động mạch vành phải.", "MSD: ST elevation in II, III and aVF with reciprocal depression elsewhere is an inferior infarct. StatPearls: usually from a blocked right coronary artery.")),
      caption: T("DII, DIII, aVF nhìn tim từ phía dưới: đây là nhồi máu thành dưới.", "II, III and aVF look at the heart from below: this is an inferior infarct."),
    },
    {
      t: 28,
      freeze: {
        marks: [
          mark({ s: "rightCoronary", at: [0.08, 0.6, 0.6] }, "Động mạch vành phải: thường nuôi thành dưới", "Right coronary artery: usually supplies the inferior wall"),
          mark({ s: "heart", at: [0.62, 0.1, 0.55] }, "Vùng thiếu máu: DII, DIII, aVF nhìn vào đây", "Ischaemic area: II, III and aVF look at it"),
        ],
        note: T("Điện tim đầu tiên chưa rõ mà người bệnh còn đau thì ghi lại nhiều lần và làm troponin.", "If the first ECG is unclear and pain persists, repeat it and measure troponin."),
      },
    },
    {
      t: 30,
      step: step(["msdMi", "statInferior"], T("Ghi thêm V4R", "Add lead V4R"), T("MSD: nghi nhồi máu thất phải thì ghi thêm V4R đến V6R. StatPearls: nhồi máu thành dưới có thể kèm thất phải, khi đó huyết áp phụ thuộc nhiều vào máu về tim.", "MSD: if right-ventricular infarction is suspected, add V4R to V6R. StatPearls: inferior infarction may involve the right ventricle, and pressure then depends on venous return.")),
      caption: T("Ghi thêm V4R để tìm nhồi máu thất phải trước khi chọn thuốc giãn mạch.", "Record V4R to look for right-ventricular infarction before choosing drugs that widen the vessels."),
    },
    {
      t: 37,
      step: step(["msdMi"], T("Aspirin, theo dõi điện tim, đường truyền", "Aspirin, monitoring, IV line"), T("MSD: aspirin 160–325 mg, nhai viên đầu tiên, nếu không chống chỉ định; đường truyền chắc chắn và theo dõi điện tim liên tục.", "MSD: aspirin 160–325 mg, first dose chewed, unless contraindicated; a reliable IV line and continuous ECG monitoring.")),
      caption: T("Nhai aspirin nếu không chống chỉ định, đặt đường truyền, gắn máy theo dõi điện tim liên tục.", "Chewed aspirin unless contraindicated, an IV line, and continuous ECG monitoring."),
    },
    {
      t: 44,
      step: step(["acs2025", "msdMi"], T("Báo động can thiệp mạch vành", "Activate the catheter lab"), T("ACC/AHA 2025: từ lúc tiếp xúc y tế đầu tiên tới khi mở mạch, mục tiêu không quá 90 phút. MSD: nếu can thiệp bị chậm nhiều thì dùng thuốc tiêu sợi huyết khi đủ tiêu chuẩn.", "ACC/AHA 2025: first medical contact to device, 90 minutes or less. MSD: if PCI will be much delayed, give fibrinolysis when criteria are met.")),
      caption: T("Báo phòng can thiệp ngay. Mục tiêu: mở mạch trong 90 phút từ lúc tiếp xúc y tế đầu tiên.", "Call the catheter lab now. Goal: the artery open within 90 minutes of first medical contact."),
      num: { hr: 58, sys: 106, ischaemia: 0.6 },
      ddx: { mi: "confirmed" },
    },
    { t: 51, num: { ischaemia: 0.55, hr: 60, sys: 108 } },
    {
      t: 52,
      step: step(["msdMi", "acs2025"], T("Mở lại mạch vành", "Reopen the artery"), T("MSD: can thiệp mạch vành cấp cứu là điều trị ưu tiên cho nhồi máu có ST chênh lên khi làm được kịp thời.", "MSD: emergency PCI is the preferred treatment of ST-elevation infarction when it can be done in time.")),
      caption: T("Động mạch vành phải được mở lại, máu trở về thành dưới của tim.", "The right coronary artery is reopened and blood returns to the inferior wall."),
      ecg: "sinus",
      num: { ischaemia: 0.3, hr: 66, sys: 112 },
    },
    {
      t: 61,
      step: step(["msdMi"], T("Theo dõi sau can thiệp", "Follow up"), T("MSD: ghi điện tim và đo troponin lặp lại; tiếp tục aspirin kèm một thuốc ức chế P2Y12, thường tới 1 năm.", "MSD: repeat ECGs and troponin; continue aspirin with a P2Y12 inhibitor, usually for up to a year.")),
      caption: T("Hết đau, đoạn ST trở về, huyết áp ổn định. Ghi lại điện tim, theo dõi troponin, tiếp tục thuốc chống tiểu cầu.", "The pain is gone, the ST segments settle and the pressure is stable. Repeat the ECG, follow troponin, continue antiplatelet drugs."),
      num: { ischaemia: 0, hr: 72, sys: 122, rr: 16 },
    },
  ],
  points: [
    T("Đau thượng vị ở người có nguy cơ tim mạch: điện tim trong 10 phút.", "Epigastric pain with cardiac risk factors: an ECG within 10 minutes."),
    T("ST chênh lên DII, DIII, aVF là thành dưới; ghi thêm V4R.", "ST elevation in II, III and aVF is the inferior wall; add V4R."),
    T("Mở mạch vành trong 90 phút từ lúc tiếp xúc y tế đầu tiên.", "Open the artery within 90 minutes of first medical contact."),
  ],
  caution: T("Còn tranh luận: StatPearls khuyên tránh nitrate khi nghi nhồi máu thất phải vì nguy cơ tụt huyết áp. Một phân tích gộp năm 2023 (Wilkinson-Stokes, EMJ) không thấy khác biệt có ý nghĩa, nhưng độ chắc chắn của bằng chứng rất thấp. Theo phác đồ của đơn vị bạn.", "Still debated: StatPearls advises avoiding nitrates when right-ventricular infarction is suspected, because of hypotension. A 2023 meta-analysis (Wilkinson-Stokes, EMJ) found no significant difference, with very low certainty. Follow your unit's protocol."),
  cautionFrom: ["nitrates"],
  recall: [
    {
      ask: T("Nhóm chuyển đạo nào nhìn vào thành dưới của tim?", "Which leads look at the inferior wall?"),
      choices: [
        choice(false, "V1 đến V4", "V1 to V4", "Đó là vùng trước vách.", "Those look at the anteroseptal wall."),
        choice(true, "DII, DIII, aVF", "II, III, aVF", "Đúng: các chuyển đạo này nhìn tim từ phía dưới.", "Correct: they view the heart from below."),
        choice(false, "DI, aVL, V5, V6", "I, aVL, V5, V6", "Đó là thành bên.", "Those look at the lateral wall."),
      ],
    },
    {
      ask: T("Vì sao nhồi máu thành dưới có thể gây đau thượng vị?", "Why can an inferior infarct cause epigastric pain?"),
      choices: [
        choice(true, "Thành dưới tim tựa trên cơ hoành, và đau do tim có thể cảm nhận ở thượng vị", "The inferior wall rests on the diaphragm, and cardiac pain can be felt in the epigastrium", "Đúng. Vì vậy cần điện tim khi đau thượng vị kèm nguy cơ tim mạch.", "Correct. That is why epigastric pain with cardiac risk needs an ECG."),
        choice(false, "Động mạch vành phải cũng nuôi dạ dày", "The right coronary artery also supplies the stomach", "Dạ dày được nuôi bởi các nhánh của động mạch thân tạng.", "The stomach is supplied by branches of the coeliac trunk."),
        choice(false, "Acid dạ dày làm ST chênh lên", "Stomach acid raises the ST segment", "ST chênh lên ở đây phản ánh tổn thương cơ tim cấp.", "The ST elevation reflects acute injury to the heart muscle."),
      ],
    },
  ],
  explore: ["heart", "rightCoronary", "stomach", "diaphragm"],
};

export const CASES: FilmCase[] = [intubation, tubeDepth, frontOfNeck, feedingTube, centralLine, lumbarPuncture, tension, infarct];

/** Why the films are built the way they are. */
export const METHOD_SOURCES = [
  { title: "Brame 2016. Effective Educational Videos. CBE Life Sci Educ", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5132380/" },
  { title: "Niekrenz & Spreckelsen 2024. Med Educ Online (systematic review)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11017999" },
];
