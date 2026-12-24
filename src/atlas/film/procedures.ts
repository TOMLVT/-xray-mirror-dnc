// Clinical films about procedures, each played as one correct run from start to finish.
// Every step names the sources it rests on (sources.ts); patients, vital signs and timings are invented.
import type { SourceId } from "./sources";
import type { Anchor, Choice, FilmCase, Instrument, Mark, Step, Text } from "./timeline";

export const T = (vi: string, en: string): Text => ({ vi, en });
export const choice = (right: boolean, vi: string, en: string, fvi: string, fen: string): Choice => ({ text: T(vi, en), right, feedback: T(fvi, fen) });
export const step = (from: SourceId[], name: Text, basis: Text): Step => ({ name, basis, from });
export const mark = (at: Anchor, vi: string, en: string): Mark => ({ at, text: T(vi, en) });
const off = (from: Anchor, x: number, y: number, z: number): Anchor => ({ from, by: [x, y, z] });
const along = (s: string, a: number): Anchor => ({ s, along: a });

const MOUTH: Anchor = { s: "mandible", at: [0.5, 0.95, 1] };
const THROAT: Anchor = { s: "epiglottis", at: [0.5, 1, -0.4] };
const throughMouth = [off(MOUTH, 0, 0.012, 0.045), off(MOUTH, 0, 0.01, -0.02), THROAT];
const breathingTube: Instrument = { kind: "ett", path: [...throughMouth, along("trachea", 0.95), along("trachea", 0.7), along("trachea", 0.42)] };
/** The glottis: between the arytenoids behind and the thyroid cartilage in front. */
const GLOTTIS: Anchor = { between: [{ s: "arytenoids", at: [0.5, 0.2, 1] }, { s: "thyroidCartilage", at: [0.5, 0.45, 0.6] }] };

// ======================= tracheal intubation =======================

export const intubation: FilmCase = {
  id: "tracheal-intubation",
  group: "procedure",
  title: T("Đặt ống nội khí quản", "Tracheal intubation"),
  teaser: T("Từ thở oxy trước đến xác nhận ống bằng sóng CO₂", "From preoxygenation to confirming the tube with a CO₂ waveform"),
  layers: ["bone", "skin"],
  show: ["lungRight", "lungLeft", "heart", "trachea", "oesophagus", "stomach", "epiglottis", "arytenoids", "vocalFolds", "thyroidCartilage", "cricoid", "diaphragm"],
  end: 58,
  beats: [
    {
      t: 0,
      step: step(["msdVideo", "das2015"], T("Chuẩn bị và cho thở oxy trước", "Prepare and preoxygenate"), T("MSD: chuẩn bị máy hút và đường thở thay thế; cho thở oxy 100% từ 3 đến 5 phút trước khi đặt ống. DAS 2015: oxy dự trữ làm chậm lúc bắt đầu thiếu oxy, cho thêm thời gian soi và đặt ống.", "MSD: have suction and an alternative airway ready; give 100% oxygen for 3 to 5 minutes first. DAS 2015: the oxygen reserve delays hypoxia and allows more time to intubate.")),
      caption: T("Người bệnh 61 tuổi, viêm phổi nặng, suy hô hấp. Chuẩn bị dụng cụ, máy hút, phương án dự phòng. Cho thở oxy 100% trong 3–5 phút.", "A 61-year-old with severe pneumonia and respiratory failure. Prepare equipment, suction and a backup plan. Give 100% oxygen for 3–5 minutes."),
      num: { hr: 104, sys: 128, rr: 18, vent: 0.6 },
      view: { at: along("trachea", 0.3), h: 0.62, yaw: 0.9, pitch: 0.05 },
      glow: ["lungRight", "lungLeft", "trachea"],
    },
    {
      t: 8,
      step: step(["das2015"], T("Đặt tư thế đầu và cổ", "Position the head and neck"), T("DAS 2015: với đa số người bệnh, tư thế tốt nhất để soi trực tiếp là gập cổ, ngửa đầu; người béo phì dùng tư thế kê dốc.", "DAS 2015: for most patients the best position for direct laryngoscopy is neck flexed and head extended; use a ramped position in obesity.")),
      caption: T("Gập cổ, ngửa đầu để đường nhìn từ miệng tới thanh quản thẳng hơn.", "Flex the neck and extend the head to straighten the line of sight from mouth to larynx."),
      view: { at: { s: "thyroidCartilage", at: [0.5, 0.5, 0.5] }, h: 0.5, yaw: 1.25, pitch: 0.06 },
      glow: ["trachea", "epiglottis", "thyroidCartilage"],
    },
    {
      t: 14,
      step: step(["puma", "msdIntubation"], T("Soi thanh quản, tìm đủ mốc", "Look at the larynx and find the landmarks"), T("PUMA: dùng đèn soi có video khi có thể, và nói to những cấu trúc đang thấy. MSD: nâng nắp thanh môn để thấy rõ dây thanh.", "PUMA: use a videolaryngoscope whenever feasible and say aloud which structures you see. MSD: lift the epiglottis for a clear view of the vocal folds.")),
      caption: T("Góc nhìn người đặt ống, từ phía đầu: mặt trước cổ ở phía trên khung hình.", "The operator's view from the head end: the front of the neck is at the top of the picture."),
      view: { at: GLOTTIS, h: 0.1, yaw: Math.PI, pitch: 1.38, pov: true, cutAbove: { s: "epiglottis", at: [0.5, 1, 0.5] } },
      glow: ["trachea", "oesophagus", "vocalFolds", "epiglottis"],
    },
    {
      t: 19,
      freeze: {
        marks: [
          mark({ s: "epiglottis", at: [0.5, 0.8, 0.5] }, "Nắp thanh môn: mốc đầu tiên, ở phía trước", "Epiglottis: the first landmark, in front"),
          mark(GLOTTIS, "Khe thanh môn, giữa hai dây thanh: ống đi qua đây", "Glottis, between the vocal folds: the tube passes here"),
          mark({ s: "arytenoids", at: [0.8, 0.7, 0.4] }, "Sụn phễu: bờ sau của khe thanh môn", "Arytenoids: the back edge of the glottis"),
          mark({ s: "oesophagus", along: 0.98 }, "Thực quản: nằm phía sau thanh quản", "Oesophagus: behind the larynx"),
        ],
        note: T("Nói to để cả ê-kíp cùng biết, ví dụ: “Thấy nắp thanh môn, hai dây thanh và sụn phễu.”", "Say it so the whole team knows, for example: “I can see the epiglottis, the vocal folds and the arytenoids.”"),
      },
    },
    {
      t: 21,
      step: step(["msdIntubation", "msdVideo"], T("Đưa ống qua giữa hai dây thanh", "Pass the tube between the vocal folds"), T("MSD: đẩy ống tới khi bóng chèn qua dây thanh 1–2 cm, rồi bơm bóng chèn và rút que dẫn. Áp lực bóng chèn dưới 30 cm nước.", "MSD: advance until the cuff is 1–2 cm past the vocal folds, then inflate it and remove the stylet. Cuff pressure below 30 cm water.")),
      caption: T("Nhìn ống đi qua giữa hai dây thanh. Bóng chèn qua dây thanh 1–2 cm thì dừng, bơm bóng chèn.", "Watch the tube pass between the folds. Stop when the cuff is 1–2 cm beyond them, then inflate it."),
      prop: { ...breathingTube, slide: 5 },
      view: { at: { s: "trachea", along: 0.6 }, h: 0.44, yaw: 1.05, pitch: 0.05 },
      glow: ["trachea", "vocalFolds"],
      num: { vent: 0 },
    },
    { t: 28, num: { vent: 0 } },
    {
      t: 30,
      step: step(["puma"], T("Xác nhận bằng sóng CO₂ bền vững", "Confirm with sustained exhaled CO₂"), T("PUMA: CO₂ tăng khi thở ra và giảm khi hít vào, biên độ đều hoặc tăng qua ít nhất 7 nhịp, đỉnh cao hơn đường nền trên 7,5 mmHg. Người đặt ống và người phụ cùng nói to kết quả.", "PUMA: CO₂ rises in expiration and falls in inspiration, steady or growing over at least 7 breaths, peak more than 7.5 mmHg above baseline. Operator and assistant both say the result aloud.")),
      caption: T("Bóp bóng và nhìn sóng CO₂ qua ít nhất 7 nhịp thở. “Có sóng CO₂ bền vững, SpO₂ đạt. Bạn đồng ý không?”", "Ventilate and watch the CO₂ waveform for at least 7 breaths. “Sustained CO₂ and good saturation. Do you agree?”"),
      view: { at: along("trachea", 0.15), h: 0.62, yaw: 0.6, pitch: 0.05 },
      glow: ["trachea", "lungRight", "lungLeft"],
      num: { vent: 1, rr: 14, hr: 104 },
    },
    {
      t: 38,
      step: step(["msdIntubation", "sitzwohl"], T("Kiểm tra độ sâu và hai phổi", "Check the depth and both lungs"), T("MSD: ống đúng chỗ thì ngực nở đều, nghe rõ hai phổi. Sitzwohl 2010: xem vạch ở răng cửa, nghe phổi và nhìn ngực nở, kết hợp cả ba là chắc nhất.", "MSD: a well-placed tube gives symmetric chest rise and good sounds over both lungs. Sitzwohl 2010: the mark at the teeth, listening and chest rise work best together.")),
      caption: T("Xem vạch ở răng cửa, nhìn ngực nở đều, nghe hai phổi.", "Read the mark at the front teeth, watch for equal chest rise, listen to both lungs."),
      num: { hr: 100, sys: 126 },
    },
    {
      t: 44,
      freeze: {
        marks: [
          mark({ s: "trachea", along: 0.42 }, "Đầu ống trong khí quản, phía trên chỗ chia đôi", "Tube tip in the trachea, above where it divides"),
          mark({ s: "lungLeft", at: [0.6, 0.6, 0.6] }, "Phổi trái nở cùng lúc với phổi phải", "The left lung rises together with the right"),
        ],
        note: T("Sóng CO₂ cho biết ống ở trong đường thở. Vạch ở răng cửa và hai phổi nở đều cho biết ống ở đúng độ sâu.", "The CO₂ waveform shows the tube is in the airway. The mark at the teeth and equal chest rise show its depth is right."),
      },
    },
    {
      t: 46,
      step: step(["msdIntubation", "puma"], T("Cố định và theo dõi liên tục", "Secure and keep monitoring"), T("MSD: cố định ống, chụp X-quang ngực và kiểm tra vị trí thường xuyên. PUMA: theo dõi CO₂ liên tục suốt thời gian còn ống.", "MSD: secure the tube, take a chest X-ray and check the position often. PUMA: monitor CO₂ continuously for as long as the tube is in.")),
      caption: T("Cố định ống, ghi độ sâu, chụp X-quang ngực. Theo dõi sóng CO₂ liên tục.", "Secure the tube, record its depth, take a chest X-ray. Keep the CO₂ waveform running."),
      view: { at: along("trachea", 0.2), h: 0.7, yaw: 0.35, pitch: 0.05 },
      num: { hr: 94, sys: 124 },
    },
  ],
  points: [
    T("Thở oxy trước 3–5 phút, đặt đúng tư thế, có sẵn phương án dự phòng.", "Preoxygenate for 3–5 minutes, position well, have a backup ready."),
    T("Nhìn ống đi qua giữa hai dây thanh, dừng khi bóng chèn qua dây thanh 1–2 cm.", "Watch the tube pass between the folds and stop with the cuff 1–2 cm beyond."),
    T("Xác nhận bằng sóng CO₂ qua ít nhất 7 nhịp, rồi kiểm tra độ sâu và hai phổi.", "Confirm with a CO₂ waveform over at least 7 breaths, then check depth and both lungs."),
  ],
  caution: T("Không đạt đủ tiêu chuẩn sóng CO₂ thì PUMA khuyên mặc định rút ống và thông khí bằng mặt nạ hoặc dụng cụ trên thanh môn.", "If the CO₂ criteria are not met, PUMA's default is to remove the tube and ventilate by face mask or supraglottic airway."),
  recall: [
    {
      ask: T("Dấu hiệu nào xác nhận ống nằm trong đường thở?", "Which finding confirms the tube is in the airway?"),
      choices: [
        choice(false, "Phế âm nghe đều hai bên", "Equal breath sounds", "PUMA không dùng khám lâm sàng để loại trừ ống ở thực quản.", "PUMA does not use clinical examination to exclude the oesophagus."),
        choice(true, "Sóng CO₂ thở ra bền vững qua ít nhất 7 nhịp", "Sustained exhaled CO₂ over at least 7 breaths", "Đúng, kèm biên độ đủ cao.", "Correct, with enough amplitude."),
        choice(false, "SpO₂ trên 95% ngay sau khi đặt", "SpO₂ above 95% just after placement", "Oxy dự trữ có thể giữ SpO₂ cao thêm một lúc.", "Stored oxygen can keep SpO₂ up for a while."),
      ],
    },
    {
      ask: T("So với khí quản, thực quản nằm ở đâu?", "Where is the oesophagus relative to the trachea?"),
      choices: [
        choice(false, "Phía trước", "In front", "Phía trước là thanh quản và khí quản; bạn sờ được chúng ở cổ.", "The larynx and trachea are in front; you can feel them in the neck."),
        choice(true, "Phía sau", "Behind", "Đúng. Khi soi từ phía đầu, nó ở phía dưới khung nhìn.", "Correct. Seen from the head end it is at the bottom of the view."),
        choice(false, "Bên phải", "On the right", "Thực quản nằm sau, hơi lệch trái ở đoạn cổ.", "It lies behind, slightly to the left in the neck."),
      ],
    },
  ],
  explore: ["trachea", "oesophagus", "epiglottis", "vocalFolds"],
};

// ======================= depth of the breathing tube =======================

export const tubeDepth: FilmCase = {
  id: "tube-depth",
  group: "procedure",
  title: T("Kiểm tra độ sâu ống nội khí quản", "Checking the depth of a breathing tube"),
  teaser: T("Ba dấu hiệu cho biết đầu ống nằm trên chỗ chia đôi khí quản", "Three signs that the tip sits above the division of the trachea"),
  layers: ["bone", "skin"],
  show: ["lungRight", "lungLeft", "heart", "trachea", "rightBronchus", "leftBronchus", "epiglottis", "diaphragm"],
  end: 52,
  beats: [
    {
      t: 0,
      step: step(["msdIntubation"], T("Dừng ống đúng lúc", "Stop at the right moment"), T("MSD: bóng chèn qua dây thanh 1–2 cm thì bơm bóng chèn, và nhìn lại vị trí ống trước khi rút đèn soi.", "MSD: inflate once the cuff is 1–2 cm past the vocal cords, and check the tube again before withdrawing the laryngoscope.")),
      caption: T("Người bệnh nữ 45 tuổi, đặt nội khí quản để mổ. Bóng chèn vừa qua dây thanh 1–2 cm thì dừng và bơm bóng chèn.", "A 45-year-old woman is intubated for surgery. Stop as the cuff passes 1–2 cm beyond the vocal folds and inflate it."),
      num: { hr: 82, sys: 122, rr: 14, vent: 0.2 },
      view: { at: along("trachea", 0.45), h: 0.46, yaw: 0.7, pitch: 0.04 },
      glow: ["trachea"],
      prop: { ...breathingTube, slide: 5 },
    },
    { t: 6, num: { vent: 0.2 } },
    {
      t: 8,
      step: step(["puma"], T("Có sóng CO₂ trước đã", "CO₂ waveform first"), T("PUMA: sóng CO₂ bền vững loại trừ ống ở thực quản, nhưng ống vẫn có thể nằm trong một phế quản. Vì vậy cần kiểm tra tiếp độ sâu.", "PUMA: sustained CO₂ excludes the oesophagus, but the tube may still be in a bronchus. So the depth is checked next.")),
      caption: T("Sóng CO₂ đều đặn: ống ở trong đường thở. Bước tiếp theo là kiểm tra độ sâu.", "A steady CO₂ waveform: the tube is in the airway. Next, check how deep it is."),
      view: { at: along("trachea", 0.1), h: 0.5, yaw: 0, pitch: 0.04 },
      glow: ["trachea", "lungRight", "lungLeft"],
      num: { vent: 1 },
    },
    {
      t: 15,
      step: step(["sitzwohl"], T("Đọc vạch ở răng cửa", "Read the mark at the front teeth"), T("Sitzwohl 2010 gợi ý khoảng 20–21 cm ở nữ, 22–23 cm ở nam. Riêng độ sâu ống phát hiện được 88% trường hợp ống vào một bên phổi.", "Sitzwohl 2010 suggests about 20–21 cm in women and 22–23 cm in men. Depth alone detected 88% of one-sided placements.")),
      caption: T("Vạch ở răng cửa: 21 cm. Phù hợp với người bệnh nữ (20–21 cm); ở nam khoảng 22–23 cm.", "The mark at the front teeth reads 21 cm. Right for a woman (20–21 cm); in men about 22–23 cm."),
      view: { at: along("trachea", 0.05), h: 0.28, yaw: 0, pitch: 0.04 },
      glow: ["trachea", "rightBronchus", "leftBronchus"],
    },
    {
      t: 21,
      freeze: {
        marks: [
          mark(along("trachea", 0.42), "Đầu ống: giữa khí quản", "Tube tip: mid-trachea"),
          mark(along("trachea", 0.06), "Chỗ chia đôi khí quản (carina): đầu ống nằm phía trên", "Where the trachea divides (carina): the tip stays above it"),
          mark(along("rightBronchus", 0.5), "Phế quản gốc phải: dốc và rộng hơn", "Right main bronchus: steeper and wider"),
          mark(along("leftBronchus", 0.5), "Phế quản gốc trái: ngang hơn", "Left main bronchus: more horizontal"),
        ],
        note: T("Trong thử nghiệm của Sitzwohl, vị trí đúng được đặt ở 2,5–4 cm phía trên chỗ chia đôi khí quản, để khí vào cả hai phổi.", "In Sitzwohl's trial the correct position was 2.5–4 cm above the division, so that gas reaches both lungs."),
      },
    },
    {
      t: 23,
      step: step(["msdIntubation", "sitzwohl"], T("Nghe hai phổi, nhìn ngực nở", "Listen to both lungs, watch the chest"), T("MSD: ống đúng chỗ thì ngực nở đều và nghe rõ hai phổi. Trong thử nghiệm Sitzwohl, nghe phổi phát hiện 65%, nhìn ngực 43%, nên không dùng riêng lẻ.", "MSD: symmetric chest rise and good sounds over both lungs. In Sitzwohl's trial listening detected 65% and watching 43%, so neither is used alone.")),
      caption: T("Nghe phổi trái rồi phổi phải. Nhìn và đặt tay lên ngực: hai bên nở đều.", "Listen on the left, then the right. Look and rest your hands on the chest: both sides rise equally."),
      view: { at: along("trachea", 0.02), h: 0.5, yaw: 0, pitch: 0.04 },
      glow: ["lungRight", "lungLeft"],
      num: { vent: 1.1 },
    },
    {
      t: 31,
      step: step(["sitzwohl"], T("Kết hợp cả ba dấu hiệu", "Put the three signs together"), T("Thử nghiệm ngẫu nhiên trên 160 người bệnh mổ: kết hợp độ sâu, nghe phổi và nhìn ngực đạt độ nhạy 100%.", "Randomised trial, 160 surgical patients: depth, listening and chest movement together reached 100% sensitivity.")),
      caption: T("Vạch 21 cm, nghe rõ hai phổi, ngực nở đều: cả ba khớp nhau.", "21 cm, clear sounds on both sides, equal chest rise: all three agree."),
      glow: ["trachea", "lungRight", "lungLeft"],
    },
    {
      t: 38,
      step: step(["msdIntubation"], T("Cố định, ghi lại và kiểm tra lại", "Secure, record and recheck"), T("MSD: cố định ống sau khi đã xác nhận, thường kiểm tra thêm bằng X-quang ngực, và kiểm tra vị trí thường xuyên vì ống có thể di lệch.", "MSD: secure the tube once confirmed, usually add a chest X-ray, and check the position often because tubes can be displaced.")),
      caption: T("Cố định ống ở vạch 21 cm và ghi vào hồ sơ. Kiểm tra lại mỗi khi đổi tư thế người bệnh.", "Secure the tube at 21 cm and record it. Check again whenever the patient is moved."),
      view: { at: along("trachea", 0.2), h: 0.6, yaw: 0.4, pitch: 0.04 },
      num: { hr: 78, sys: 120, vent: 1 },
    },
    { t: 46, caption: T("SpO₂ 99%, sóng CO₂ đều, hai phổi được thông khí như nhau.", "SpO₂ 99%, a steady CO₂ waveform and both lungs ventilated alike.") },
  ],
  points: [
    T("Sóng CO₂ xác nhận đường thở; độ sâu cần kiểm tra riêng.", "The CO₂ waveform confirms the airway; depth is a separate check."),
    T("Khoảng 20–21 cm ở nữ, 22–23 cm ở nam, tính từ răng cửa.", "About 20–21 cm in women and 22–23 cm in men at the front teeth."),
    T("Kết hợp vạch ống, nghe phổi và nhìn ngực nở.", "Combine the mark, breath sounds and chest rise."),
  ],
  caution: T("Các số đo là trung bình ở người lớn trong một nghiên cứu; chiều cao và tư thế cổ làm thay đổi. Xác nhận đầu ống theo quy trình đơn vị.", "The depths are adult averages from one study; height and neck position change them. Confirm the tip by your unit's protocol."),
  recall: [
    {
      ask: T("Sóng CO₂ bền vững cho biết điều gì?", "What does a sustained CO₂ waveform tell you?"),
      choices: [
        choice(true, "Ống không nằm trong thực quản", "The tube is not in the oesophagus", "Đúng. Độ sâu của ống cần kiểm tra thêm.", "Correct. Depth still has to be checked."),
        choice(false, "Ống ở đúng độ sâu", "The depth is right", "Một phổi được thông khí vẫn cho sóng CO₂.", "One ventilated lung still gives a waveform."),
        choice(false, "Bóng chèn đã đủ căng", "The cuff is full enough", "Bóng chèn được kiểm tra bằng áp kế.", "The cuff is checked with a manometer."),
      ],
    },
    {
      ask: T("Phế quản gốc nào dốc và rộng hơn?", "Which main bronchus is steeper and wider?"),
      choices: [
        choice(false, "Bên trái", "The left", "Bên trái nằm ngang và hẹp hơn.", "The left is more horizontal and narrower."),
        choice(true, "Bên phải", "The right", "Đúng. Nó gần như nối tiếp hướng của khí quản.", "Correct. It nearly continues the line of the trachea."),
        choice(false, "Hai bên như nhau", "They are the same", "Hai bên khác nhau rõ về góc và khẩu kính.", "They differ clearly in angle and calibre."),
      ],
    },
  ],
  explore: ["trachea", "rightBronchus", "leftBronchus", "lungLeft"],
};

// ======================= front-of-neck airway =======================

/** Between the lower edge of the thyroid cartilage and the arch of the cricoid, at the front of the neck. */
const MEMBRANE: Anchor = { between: [{ s: "cricoid", at: [0.5, 0.45, 1] }, { s: "thyroidCartilage", at: [0.5, 0.14, 0.75] }] };
const blade: Instrument = { kind: "blade", path: [off(MEMBRANE, 0, 0, 0.075), off(MEMBRANE, 0, 0, -0.004)], slide: 2.5 };
const bougie: Instrument = { kind: "catheter", path: [off(MEMBRANE, 0, 0.035, 0.09), off(MEMBRANE, 0, 0.004, 0.02), off(MEMBRANE, 0, -0.012, -0.006), along("trachea", 0.6), along("trachea", 0.25)], slide: 4 };
const frontTube: Instrument = { kind: "ett", path: [off(MEMBRANE, 0, 0.02, 0.055), off(MEMBRANE, 0, 0.004, 0.02), off(MEMBRANE, 0, -0.012, -0.006), along("trachea", 0.65), along("trachea", 0.45)], slide: 4 };

export const frontOfNeck: FilmCase = {
  id: "front-of-neck-airway",
  group: "procedure",
  title: T("Mở màng nhẫn giáp cấp cứu", "Emergency front-of-neck airway"),
  teaser: T("Dao, que dẫn, ống: khi không đặt được ống và không cho oxy được", "Scalpel, bougie, tube: when you can't intubate and can't oxygenate"),
  layers: ["bone", "skin"],
  show: ["lungRight", "lungLeft", "heart", "trachea", "epiglottis", "thyroidGland", "thyroidCartilage", "cricoid"],
  end: 66,
  beats: [
    {
      t: 0,
      step: step(["das2025", "das2015"], T("Tuyên bố tình huống, gọi hỗ trợ", "Declare it and call for help"), T("DAS: khi đặt ống, dụng cụ trên thanh môn và mặt nạ đều không cho oxy được thì chuyển sang kế hoạch D, mở đường thở trước cổ. Cần nhận ra và nói rõ để cả ê-kíp cùng chuyển.", "DAS: when tube, supraglottic airway and face mask all fail to oxygenate, move to Plan D, the front of the neck. Recognise it and declare it so the team moves together.")),
      caption: T("Người bệnh 52 tuổi, phù nề đường thở trên, đang gây mê. Ống, dụng cụ trên thanh môn và mặt nạ đều không cho oxy được. “Mở đường thở trước cổ.”", "A 52-year-old under anaesthesia with a swollen upper airway. Tube, supraglottic airway and mask all fail to oxygenate. “Front of neck.”"),
      num: { hr: 124, sys: 140, rr: 14, vent: 0 },
      view: { at: { s: "thyroidCartilage", at: [0.5, 0.2, 0.5] }, h: 0.5, yaw: 0.8, pitch: 0.05 },
      glow: ["trachea", "thyroidCartilage", "cricoid"],
    },
    {
      t: 9,
      step: step(["das2015", "das2025", "msdCric"], T("Ngửa cổ, giữ oxy, chuẩn bị dụng cụ", "Extend the neck, keep oxygen on, get the kit"), T("DAS: dao số 10, que dẫn đầu cong, ống có bóng chèn 6,0 mm; giãn cơ hoàn toàn; người phụ tiếp tục cho oxy từ phía trên. MSD: nằm ngửa, ngửa cổ tối đa nếu không lo chấn thương cột sống cổ.", "DAS: number 10 scalpel, angled-tip bougie, cuffed 6.0 mm tube; full muscle relaxation; an assistant keeps giving oxygen from above. MSD: supine with the neck hyperextended unless a cervical injury is a concern.")),
      caption: T("Ngửa cổ tối đa, tiếp tục cho oxy từ phía trên. Dụng cụ: dao số 10, que dẫn (bougie), ống có bóng chèn 6,0 mm.", "Extend the neck fully and keep oxygen running from above. Kit: number 10 scalpel, bougie, cuffed 6.0 mm tube."),
      view: { at: MEMBRANE, h: 0.2, yaw: 0.45, pitch: 0.1, pov: true, solid: true },
      glow: ["thyroidCartilage", "cricoid", "trachea", "thyroidGland"],
    },
    {
      t: 17,
      step: step(["das2015", "msdCric"], T("Sờ tìm màng nhẫn giáp", "Feel for the cricothyroid membrane"), T("DAS 2015: dùng cái “bắt tay thanh quản”, giữ thanh quản giữa ngón cái và ngón giữa rồi trượt xuống. MSD: màng là chỗ hõm giữa bờ dưới sụn giáp và sụn nhẫn.", "DAS 2015: use the “laryngeal handshake”, holding the larynx between thumb and middle finger and sliding down. MSD: the membrane is the step-off between the thyroid and cricoid cartilages.")),
      caption: T("Giữ thanh quản bằng ngón cái và ngón giữa, ngón trỏ tìm chỗ hõm dưới sụn giáp.", "Hold the larynx between thumb and middle finger; the index finger finds the dip below the thyroid cartilage."),
      view: { at: MEMBRANE, h: 0.13, yaw: 0, pitch: 0.02, pov: true, solid: true },
    },
    {
      t: 21,
      freeze: {
        marks: [
          mark({ s: "thyroidCartilage", at: [0.5, 0.5, 0.9] }, "Sụn giáp: khối nhô lớn nhất, sờ từ đây đi xuống", "Thyroid cartilage: the biggest bump; feel downwards from here"),
          mark(MEMBRANE, "Màng nhẫn giáp: chỗ hõm giữa hai sụn, vị trí rạch", "Cricothyroid membrane: the dip between the two cartilages, where you cut"),
          mark({ s: "cricoid", at: [0.5, 0.25, 1] }, "Sụn nhẫn: vòng cứng ngay bên dưới", "Cricoid: the firm ring just below"),
          mark({ s: "thyroidGland", at: [0.2, 0.4, 0.8] }, "Tuyến giáp: nằm thấp hơn vị trí rạch", "Thyroid gland: lower than the incision"),
        ],
        note: T("Tự sờ cổ mình theo thứ tự này: sụn giáp, chỗ hõm, sụn nhẫn. DAS khuyên tìm màng nhẫn giáp ngay khi khám trước mổ.", "Feel your own neck in this order: thyroid cartilage, dip, cricoid. DAS advises finding the membrane at the preoperative assessment."),
      },
    },
    {
      t: 23,
      step: step(["das2015"], T("Rạch ngang, xoay dao 90°", "Stab across, turn the blade 90°"), T("DAS 2015: rạch ngang qua da và màng nhẫn giáp, giữ dao vuông góc với da, xoay 90° cho lưỡi sắc hướng về phía chân, rồi kéo nhẹ dao về phía mình để giữ lỗ mở.", "DAS 2015: stab transversely through skin and membrane, keep the blade perpendicular, turn it 90° so the sharp edge points to the feet, then pull it gently towards you to hold the opening.")),
      caption: T("Rạch ngang qua da và màng nhẫn giáp. Xoay dao 90° cho lưỡi sắc hướng về chân, kéo nhẹ để giữ lỗ mở.", "Stab across through skin and membrane. Turn the blade 90° with the sharp edge towards the feet and pull gently to hold it open."),
      view: { at: MEMBRANE, h: 0.18, yaw: 0.75, pitch: 0.1, solid: true },
      prop: blade,
    },
    {
      t: 31,
      step: step(["das2015"], T("Luồn que dẫn vào khí quản", "Slide the bougie into the trachea"), T("DAS 2015: trượt đầu cong của que dẫn dọc lưỡi dao vào khí quản, xoay theo trục khí quản và đẩy nhẹ tới 10–15 cm, rồi rút dao.", "DAS 2015: slide the bougie's angled tip down the blade into the trachea, line it up and advance gently to 10–15 cm, then remove the scalpel.")),
      caption: T("Que dẫn trượt dọc lưỡi dao vào khí quản, đẩy nhẹ tới 10–15 cm. Rút dao.", "The bougie slides along the blade into the trachea, gently to 10–15 cm. Remove the scalpel."),
      view: { at: along("trachea", 0.75), h: 0.26, yaw: 1.2, pitch: 0.05 },
      prop: bougie,
      glow: ["trachea", "cricoid", "thyroidCartilage"],
    },
    {
      t: 39,
      step: step(["das2015"], T("Lồng ống 6,0 mm qua que dẫn", "Railroad the 6.0 mm tube"), T("DAS 2015: bôi trơn, vừa xoay vừa đẩy ống có bóng chèn 6,0 mm qua que dẫn, không đẩy quá sâu; rút que dẫn và bơm bóng chèn.", "DAS 2015: lubricate and rotate a cuffed 6.0 mm tube over the bougie without going too deep; remove the bougie and inflate the cuff.")),
      caption: T("Vừa xoay vừa đẩy ống 6,0 mm qua que dẫn. Rút que dẫn, bơm bóng chèn.", "Rotate the 6.0 mm tube over the bougie. Remove the bougie and inflate the cuff."),
      prop: frontTube,
      num: { vent: 0, hr: 126, sys: 134 },
    },
    {
      t: 47,
      step: step(["das2015", "msdCric"], T("Xác nhận bằng sóng CO₂", "Confirm with a CO₂ waveform"), T("DAS 2015: bơm bóng chèn và xác nhận thông khí bằng sóng CO₂. MSD: nghe phổi và đo CO₂ sau khi đã giữ chắc ống.", "DAS 2015: inflate the cuff and confirm ventilation with capnography. MSD: auscultation and capnometry once the airway is secure.")),
      caption: T("Sóng CO₂ xuất hiện, hai phổi nở, SpO₂ tăng dần.", "A CO₂ waveform appears, both lungs rise and SpO₂ climbs."),
      view: { at: along("trachea", 0.3), h: 0.5, yaw: 0.8, pitch: 0.05 },
      glow: ["trachea", "lungRight", "lungLeft"],
      num: { vent: 1 },
    },
    {
      t: 53,
      freeze: {
        marks: [
          mark(MEMBRANE, "Lối vào: màng nhẫn giáp, phía dưới chỗ phù nề", "Way in: the cricothyroid membrane, below the swelling"),
          mark(along("trachea", 0.45), "Đầu ống trong khí quản", "Tube tip in the trachea"),
        ],
        note: T("Bốn động tác cần nhớ theo DAS 2015: rạch, xoay, que dẫn, ống.", "The four moves to remember from DAS 2015: stab, twist, bougie, tube."),
      },
    },
    {
      t: 55,
      step: step(["das2015"], T("Cố định và bàn giao", "Secure and hand over"), T("DAS 2015: cố định ống; ghi kế hoạch đường thở vào hồ sơ và bàn giao bằng lời.", "DAS 2015: secure the tube; document an airway plan and hand it over verbally.")),
      caption: T("Cố định ống, ghi hồ sơ và bàn giao kế hoạch đường thở tiếp theo.", "Secure the tube, document it and hand over the airway plan."),
      num: { hr: 102, sys: 126 },
    },
  ],
  points: [
    T("Không cho oxy được bằng ba đường phía trên: tuyên bố và chuyển ngay sang trước cổ.", "All three upper routes fail to oxygenate: declare it and go to the front of the neck."),
    T("Sờ sụn giáp, chỗ hõm, sụn nhẫn để tìm màng nhẫn giáp.", "Feel the thyroid cartilage, the dip and the cricoid to find the membrane."),
    T("Rạch, xoay, que dẫn, ống 6,0 mm, rồi xác nhận bằng sóng CO₂.", "Stab, twist, bougie, 6.0 mm tube, then confirm with a CO₂ waveform."),
  ],
  caution: T("Dành cho người lớn, và phải tập trên mô hình có giảng viên. Các động tác lấy từ toàn văn DAS 2015; của bản DAS 2025 chỉ đọc được sơ đồ kế hoạch D. Sờ không thấy màng nhẫn giáp thì DAS dùng đường rạch dọc 8–10 cm trước.", "For adults, and to be practised on a model with an instructor. The moves come from the full DAS 2015 text; of DAS 2025 only the Plan D chart was read. If the membrane cannot be felt, DAS starts with an 8–10 cm vertical incision."),
  recall: [
    {
      ask: T("Màng nhẫn giáp nằm ở đâu?", "Where is the cricothyroid membrane?"),
      choices: [
        choice(false, "Trên sụn giáp", "Above the thyroid cartilage", "Đó là màng giáp móng.", "That is the thyrohyoid membrane."),
        choice(true, "Giữa sụn giáp và sụn nhẫn", "Between the thyroid cartilage and the cricoid", "Đúng. Đó là chỗ hõm sờ được ở giữa cổ.", "Correct. It is the dip you can feel in the midline."),
        choice(false, "Dưới sụn nhẫn, ngang eo tuyến giáp", "Below the cricoid, at the thyroid isthmus", "Ở đó là khí quản và eo tuyến giáp.", "The trachea and thyroid isthmus are there."),
      ],
    },
    {
      ask: T("Thứ tự các động tác theo DAS 2015?", "What is the order of the moves in DAS 2015?"),
      choices: [
        choice(true, "Rạch, xoay, que dẫn, ống", "Stab, twist, bougie, tube", "Đúng. Que dẫn trượt theo lưỡi dao vào khí quản.", "Correct. The bougie follows the blade into the trachea."),
        choice(false, "Que dẫn, rạch, ống, xoay", "Bougie, stab, tube, twist", "Cần rạch trước để có đường cho que dẫn.", "The stab comes first, to make a way for the bougie."),
        choice(false, "Rạch, ống, que dẫn, xoay", "Stab, tube, bougie, twist", "Ống được lồng qua que dẫn nên đi sau.", "The tube is passed over the bougie, so it comes after."),
      ],
    },
  ],
  explore: ["thyroidCartilage", "cricoid", "trachea", "thyroidGland"],
};

// ======================= nasogastric tube =======================

const NOSTRIL: Anchor = off({ s: "mandible", at: [0.5, 0.66, 1] }, 0.005, 0.01, 0.018);
const throughNose = [off(NOSTRIL, 0.004, -0.03, 0.03), NOSTRIL, off(THROAT, 0.003, 0.05, 0.004), THROAT];
const IN_STOMACH: Anchor = { s: "stomach", at: [0.6, 0.45, 0.5] };
const toStomach = [along("oesophagus", 0.95), along("oesophagus", 0.7), along("oesophagus", 0.45), along("oesophagus", 0.2), { s: "stomach", at: [0.5, 0.72, 0.4] } as Anchor, IN_STOMACH];

export const feedingTube: FilmCase = {
  id: "nasogastric-tube",
  group: "procedure",
  title: T("Đặt ống thông dạ dày", "Inserting a nasogastric tube"),
  teaser: T("Từ đo chiều dài ống đến đo pH trước khi cho ăn", "From measuring the tube to testing pH before feeding"),
  layers: ["bone", "skin"],
  show: ["lungRight", "lungLeft", "heart", "trachea", "rightBronchus", "leftBronchus", "oesophagus", "stomach", "epiglottis", "diaphragm"],
  end: 72,
  beats: [
    {
      t: 0,
      step: step(["msdNg"], T("Tư thế và đo chiều dài ống", "Position and measure"), T("MSD: ngồi thẳng, cổ hơi gập; chọn lỗ mũi thông hơn. Chiều dài: từ mũi tới dái tai hoặc góc hàm, xuống mũi ức, cộng thêm 15 cm.", "MSD: sit upright with the neck slightly flexed; choose the clearer nostril. Length: to the earlobe or angle of the jaw, then to the xiphoid, plus 15 cm.")),
      caption: T("Người bệnh 66 tuổi, ăn không đủ sau mổ, tỉnh táo, nuốt được. Cho ngồi thẳng, cổ hơi gập, đo và đánh dấu chiều dài ống.", "A 66-year-old who cannot eat enough after surgery, awake and able to swallow. Sit upright, neck slightly flexed; measure and mark the tube."),
      num: { hr: 80, sys: 130, rr: 16 },
      view: { at: along("oesophagus", 0.5), h: 0.72, yaw: 0.9, pitch: 0.04 },
      glow: ["oesophagus", "stomach"],
    },
    {
      t: 9,
      step: step(["msdNg"], T("Tê tại chỗ, bôi trơn, đi dọc sàn mũi", "Numb, lubricate, follow the floor of the nose"), T("MSD: xịt tê mũi và họng ít nhất 5 phút trước, bôi trơn đầu ống, đưa ống dọc sàn mũi: hướng ra sau rồi xuống dưới.", "MSD: spray anaesthetic in the nose and throat at least 5 minutes before, lubricate the tip, slide along the floor of the nose: back, then down.")),
      caption: T("Đã xịt tê và bôi trơn. Đưa ống dọc sàn mũi, ra sau rồi xuống họng.", "The nose is numbed and the tube lubricated. Slide it along the floor of the nose, back and then down to the throat."),
      prop: { kind: "ngTube", path: throughNose, slide: 5 },
      view: { at: { s: "epiglottis", at: [0.5, 0.7, 0.5] }, h: 0.36, yaw: 1.3, pitch: 0.04 },
      glow: ["oesophagus", "trachea", "epiglottis"],
    },
    {
      t: 17,
      freeze: {
        marks: [
          mark({ s: "epiglottis", at: [0.5, 0.7, 0.5] }, "Nắp thanh môn: đậy đường thở khi nuốt", "Epiglottis: covers the airway during a swallow"),
          mark(along("trachea", 0.8), "Khí quản: phía trước", "Trachea: in front"),
          mark(along("oesophagus", 0.75), "Thực quản: phía sau, đường ống cần đi", "Oesophagus: behind, the way the tube should go"),
        ],
        note: T("Đây là ngã ba giữa đường thở và đường ăn. Khi người bệnh nuốt, nắp thanh môn đậy đường thở và ống đi theo nhịp nuốt vào thực quản.", "This is the fork between airway and gullet. As the patient swallows, the epiglottis covers the airway and the tube follows into the oesophagus."),
      },
    },
    {
      t: 19,
      step: step(["msdNg"], T("Đẩy ống theo nhịp nuốt", "Advance with each swallow"), T("MSD: cho người bệnh uống từng ngụm nước qua ống hút, đẩy ống theo mỗi lần nuốt tới vạch đã đo.", "MSD: the patient sips water through a straw; advance during the swallows to the measured mark.")),
      caption: T("Người bệnh nuốt từng ngụm nước nhỏ. Mỗi lần nuốt, đẩy ống thêm, tới đúng vạch đã đánh dấu.", "The patient takes small sips of water. Advance with every swallow, up to the mark."),
      prop: { kind: "ngTube", path: [...throughNose, ...toStomach], slide: 8 },
      view: { at: along("oesophagus", 0.4), h: 0.7, yaw: 0.45, pitch: 0.04 },
      glow: ["oesophagus", "stomach"],
    },
    {
      t: 30,
      step: step(["msdNg"], T("Nhờ người bệnh nói", "Ask the patient to speak"), T("MSD: người bệnh nói được, giọng rõ, thở bình thường thì tiếp tục. Không nói được, khàn tiếng, sặc nhiều hoặc khó thở thì rút ống ngay.", "MSD: speaking in a clear voice and breathing normally, carry on. If the patient cannot speak, is hoarse, gags violently or is short of breath, remove the tube at once.")),
      caption: T("“Bác nói tên giúp cháu.” Giọng rõ, thở bình thường, không sặc.", "“Please tell me your name.” Clear voice, normal breathing, no choking."),
      glow: ["trachea", "oesophagus"],
    },
    {
      t: 37,
      step: step(["npsa"], T("Hút dịch, đo pH", "Aspirate and test pH"), T("NPSA 2011: đo pH là kiểm tra đầu tiên, khoảng an toàn từ 1 đến 5,5, dùng giấy pH dành cho dịch dạ dày. Chưa xác nhận thì không đưa bất cứ thứ gì vào ống.", "NPSA 2011: pH is the first-line test, safe range 1 to 5.5, using indicator paper made for gastric aspirate. Nothing goes down the tube until it is confirmed.")),
      caption: T("Hút dịch, nhỏ lên giấy pH: 4,0, nằm trong khoảng 1–5,5. Chưa đưa gì vào ống trước bước này.", "Draw back fluid and put it on pH paper: 4.0, inside the 1–5.5 range. Nothing has gone down the tube before this."),
      view: { at: IN_STOMACH, h: 0.42, yaw: 0.35, pitch: 0.04 },
      glow: ["stomach", "oesophagus"],
    },
    {
      t: 45,
      step: step(["npsa", "msdNg"], T("Khi cần: X-quang với bốn câu hỏi", "When needed: X-ray, four questions"), T("NPSA 2011: chụp X-quang khi không hút được dịch hoặc pH không đạt, và trả lời bốn câu hỏi trên phim. MSD: rất nên chụp X-quang nếu dùng ống để nuôi ăn.", "NPSA 2011: X-ray when there is no aspirate or the pH does not confirm, and answer four questions on the film. MSD: an X-ray is highly recommended if the tube is for feeding.")),
      caption: T("Không hút được dịch hoặc pH không đạt thì chụp X-quang. Phim ngực thẳng cho thấy cả đường đi của ống.", "With no aspirate, or a pH that does not fit, take an X-ray. The frontal film shows the whole course of the tube."),
      view: { at: along("oesophagus", 0.35), h: 0.66, yaw: 0, pitch: 0.02 },
      glow: ["trachea", "rightBronchus", "leftBronchus", "stomach"],
    },
    {
      t: 51,
      freeze: {
        marks: [
          mark(along("oesophagus", 0.75), "Ống đi theo thực quản, không theo phế quản", "The tube follows the oesophagus, not the bronchi"),
          mark(along("trachea", 0.04), "Ống đi giữa chỗ chia đôi khí quản", "It bisects the carina"),
          mark(along("oesophagus", 0.12), "Ống qua cơ hoành ở đường giữa", "It crosses the diaphragm in the midline"),
          mark(IN_STOMACH, "Thấy rõ đầu ống dưới vòm hoành trái", "The tip is clearly visible below the left diaphragm"),
        ],
        note: T("Chỉ dùng ống khi cả bốn câu trả lời đều là “có”.", "Use the tube only when all four answers are “yes”."),
      },
    },
    {
      t: 53,
      step: step(["msdNg", "npsa"], T("Cố định, ghi lại, rồi mới cho ăn", "Secure, record, then feed"), T("MSD: dán cố định ống vào mũi. NPSA 2011: ghi lại từng lần đo và kết quả.", "MSD: tape the tube to the nose. NPSA 2011: record each test and its result.")),
      caption: T("Dán cố định ống vào mũi. Ghi pH, chiều dài ống ở mũi và thời điểm. Lúc này mới bắt đầu cho ăn.", "Tape the tube to the nose. Record the pH, the length at the nose and the time. Only now does feeding start."),
      view: { at: along("oesophagus", 0.4), h: 0.72, yaw: 0.35, pitch: 0.04 },
      glow: ["oesophagus", "stomach"],
    },
    {
      t: 62,
      step: step(["npsa", "hssib"], T("Kiểm tra lại trước mỗi lần dùng", "Recheck before each use"), T("Các cảnh báo an toàn của Anh yêu cầu kiểm tra vị trí ống trước khi dùng, bằng pH hoặc X-quang, vì ống có thể di lệch.", "The English safety alerts require the position to be checked before use, by pH or X-ray, because tubes can move.")),
      caption: T("Trước mỗi lần cho ăn hoặc cho thuốc, kiểm tra lại vạch ở mũi và pH.", "Before every feed or medicine, check the mark at the nose and the pH again."),
    },
  ],
  points: [
    T("Đo và đánh dấu chiều dài, đẩy ống theo nhịp nuốt.", "Measure and mark the tube, and advance it with the swallows."),
    T("pH 1–5,5 là kiểm tra đầu tiên; X-quang khi không có dịch hoặc pH không đạt.", "pH 1–5.5 is the first check; X-ray if there is no aspirate or the pH does not fit."),
    T("Xác nhận xong mới đưa thức ăn, thuốc hoặc nước vào ống.", "Confirm first; only then give feed, medicine or water through the tube."),
  ],
  caution: T("Hai nguồn khác nhau ở một điểm: MSD vẫn nhắc cách bơm hơi rồi nghe, còn NPSA không cho dùng cách đó để xác nhận. Phim theo NPSA. Thuốc giảm acid có thể làm pH cao hơn; HSSIB lưu ý chưa thống nhất ngưỡng tốt nhất. Theo quy trình đơn vị.", "The sources differ on one point: MSD still mentions injecting air and listening, while NPSA rules it out as confirmation. The film follows NPSA. Acid-lowering drugs can raise the pH, and HSSIB notes there is no agreed best cut-off. Follow your unit's protocol."),
  recall: [
    {
      ask: T("Kiểm tra đầu tiên để xác nhận ống thông dạ dày là gì?", "What is the first check for a nasogastric tube?"),
      choices: [
        choice(false, "Nhìn màu của dịch hút", "Look at the colour of the aspirate", "NPSA không dùng hình dạng dịch hút để xác nhận.", "NPSA does not use the look of the aspirate to confirm."),
        choice(true, "Đo pH dịch hút, đạt 1 đến 5,5", "Test the pH of the aspirate: 1 to 5.5", "Đúng. Không hút được hoặc pH không đạt thì chụp X-quang.", "Correct. If there is no aspirate or the pH does not fit, X-ray."),
        choice(false, "Bơm hơi và nghe ở thượng vị", "Inject air and listen over the stomach", "NPSA không cho dùng cách này để xác nhận.", "NPSA rules this out as confirmation."),
      ],
    },
    {
      ask: T("Trên phim ngực thẳng, ống đúng chỗ khi nào?", "On a frontal film, when is the tube in the right place?"),
      choices: [
        choice(true, "Đi giữa chỗ chia đôi khí quản, đầu ống dưới vòm hoành trái", "It bisects the carina and its tip is below the left diaphragm", "Đúng, và qua cơ hoành ở đường giữa.", "Correct, and it crosses the diaphragm in the midline."),
        choice(false, "Đi theo phế quản gốc phải", "It follows the right main bronchus", "Ống dạ dày đi theo thực quản.", "A stomach tube follows the oesophagus."),
        choice(false, "Đầu ống nằm trên cơ hoành", "Its tip is above the diaphragm", "Đầu ống cần nằm dưới vòm hoành trái.", "The tip belongs below the left diaphragm."),
      ],
    },
  ],
  explore: ["oesophagus", "stomach", "trachea", "epiglottis"],
};

// ======================= jugular central line =======================

const VEIN: Anchor = along("rightJugular", 0.42);
const ARTERY: Anchor = along("rightCarotid", 0.55);
const SKIN = off(VEIN, -0.02, 0.035, 0.055);
const intoVein = [SKIN, VEIN, along("rightJugular", 0.2), along("rightJugular", 0.03), along("cavaSuperior", 0.85), along("cavaSuperior", 0.4)];

export const centralLine: FilmCase = {
  id: "jugular-central-line",
  group: "procedure",
  title: T("Đặt catheter tĩnh mạch cảnh trong", "Internal jugular central line"),
  teaser: T("Siêu âm dẫn đường từ lúc chọn mạch đến lúc xác nhận dây dẫn", "Ultrasound all the way, from choosing the vessel to confirming the wire"),
  layers: ["bone", "skin"],
  show: ["lungRight", "lungLeft", "heart", "aorta", "cavaSuperior", "trachea", "thyroidCartilage", "clavicleRight", "rightJugular", "rightCarotid"],
  end: 76,
  beats: [
    {
      t: 0,
      step: step(["msdJugular", "asaDigest", "asa"], T("Tư thế và siêu âm khảo sát", "Position and look with ultrasound"), T("MSD: nằm đầu thấp 15–20° để tĩnh mạch căng và ngừa khí vào mạch, đầu xoay nhẹ sang bên đối diện. ASA 2020: siêu âm trước khi sát khuẩn để xác định vị trí mạch và mạch có thông không.", "MSD: head down 15–20° to fill the vein and prevent air embolism, head turned slightly away. ASA 2020: ultrasound before prepping to locate the vessel and check it is open.")),
      caption: T("Người bệnh 68 tuổi, sốc nhiễm khuẩn, cần truyền thuốc vận mạch. Nằm đầu thấp, đầu xoay nhẹ sang trái, siêu âm khảo sát cổ phải.", "A 68-year-old in septic shock needs a vasopressor. Head down, turned slightly to the left; survey the right side of the neck with ultrasound."),
      num: { hr: 118, sys: 82, rr: 24 },
      view: { at: VEIN, h: 0.42, yaw: -0.45, pitch: 0.08 },
      glow: ["rightJugular", "rightCarotid", "cavaSuperior"],
    },
    {
      t: 9,
      step: step(["msdJugular"], T("Phân biệt tĩnh mạch và động mạch", "Tell the vein from the artery"), T("MSD: tĩnh mạch thường lớn hơn, thành mỏng, hình bầu dục và ấn nhẹ là xẹp; động mạch tròn, thành dày. Chọn chỗ tĩnh mạch lớn và không có động mạch nằm chồng lên.", "MSD: veins are usually larger, thin-walled, oval and flatten under gentle pressure; arteries are round and thick-walled. Choose a spot with a wide vein and no overlying artery.")),
      caption: T("Ấn nhẹ đầu dò: mạch nào xẹp là tĩnh mạch.", "Press gently with the probe: the vessel that flattens is the vein."),
      view: { at: { between: [VEIN, ARTERY] }, h: 0.2, yaw: -0.4, pitch: 0.06, pov: true, solid: true },
      glow: ["rightJugular", "rightCarotid"],
    },
    {
      t: 14,
      freeze: {
        marks: [
          mark(along("rightJugular", 0.6), "Tĩnh mạch cảnh trong: thường ở phía ngoài, ấn thì xẹp", "Internal jugular vein: usually on the outer side, flattens when pressed"),
          mark(along("rightCarotid", 0.75), "Động mạch cảnh: phía trong, đập, khó ấn xẹp", "Carotid artery: on the inner side, pulses and resists pressure"),
        ],
        note: T("Vị trí của hai mạch thay đổi theo từng người và khi xoay đầu, nên giữ hình siêu âm trong suốt lúc chọc.", "How the two vessels lie varies between people and with head rotation, so keep the ultrasound picture throughout."),
      },
    },
    {
      t: 16,
      step: step(["msdJugular"], T("Vô khuẩn và gây tê", "Sterile field and local anaesthetic"), T("MSD: sát khuẩn rộng, để khô ít nhất 1 phút; đội mũ, đeo khẩu trang, mặc áo, đi găng vô khuẩn, trải khăn lớn, bọc đầu dò; gây tê dọc đường kim đi.", "MSD: wide skin preparation, dry for at least 1 minute; sterile mask, hat, gown and gloves, a large drape and a probe cover; anaesthetise along the needle's path.")),
      caption: T("Sát khuẩn rộng và chờ khô, mặc áo găng vô khuẩn, trải khăn lớn, bọc đầu dò. Gây tê da và mô dưới da.", "Prepare the skin widely and let it dry; sterile gown and gloves, large drape, covered probe. Numb the skin and deeper tissue."),
    },
    {
      t: 24,
      step: step(["msdJugular", "asaDigest", "asa"], T("Chọc kim dưới siêu âm trực tiếp", "Needle under real-time ultrasound"), T("ASA 2020: dùng siêu âm thời gian thực khi chọc tĩnh mạch cảnh trong. MSD: kim vào da khoảng 45°, hút nhẹ khi tiến và luôn nhìn thấy đầu kim.", "ASA 2020: use real-time ultrasound for the internal jugular vein. MSD: enter at about 45° with gentle suction, keeping the tip in view.")),
      caption: T("Kim vào da khoảng 45°, vừa tiến vừa hút nhẹ, luôn thấy đầu kim trên màn hình tới khi vào lòng tĩnh mạch.", "Enter at about 45°, advance with gentle suction and keep the tip on screen until it is inside the vein."),
      prop: { kind: "needleFine", path: [SKIN, VEIN], slide: 4 },
      view: { at: VEIN, h: 0.22, yaw: -0.45, pitch: 0.06, solid: true },
      glow: ["rightJugular", "rightCarotid"],
    },
    {
      t: 32,
      step: step(["msdJugular"], T("Luồn dây dẫn", "Thread the guidewire"), T("MSD: dây dẫn phải trượt nhẹ, không đẩy mạnh; tiến 10–15 cm ở bên phải và luôn giữ chặt dây. Có ngoại tâm thu thì rút bớt.", "MSD: the wire should slide smoothly, never forced; 10–15 cm on the right side, always held. If ectopic beats appear, pull back.")),
      caption: T("Dây dẫn trượt nhẹ qua kim, vào 10–15 cm. Một tay luôn giữ dây. Rút kim.", "The wire slides easily through the needle, 10–15 cm. One hand always holds it. Remove the needle."),
      prop: { kind: "wire", path: intoVein, slide: 5 },
      view: { at: along("rightJugular", 0), h: 0.36, yaw: -0.4, pitch: 0.06 },
      glow: ["rightJugular", "cavaSuperior"],
    },
    {
      t: 40,
      step: step(["asaDigest", "asa", "msdJugular"], T("Xác nhận dây dẫn trong tĩnh mạch", "Confirm the wire is in the vein"), T("ASA 2020: xác nhận dây dẫn nằm trong tĩnh mạch trước khi nong; không dựa vào màu máu hay việc máu không phụt. MSD: máu động mạch có thể sẫm và chảy yếu khi sốc hoặc thiếu oxy.", "ASA 2020: confirm the wire is in the vein before dilating; do not rely on blood colour or lack of pulsation. MSD: arterial blood can be dark and sluggish in shock or hypoxia.")),
      caption: T("Trước khi nong: dùng siêu âm lần theo dây dẫn từ da xuống ngực. Dây nằm trong tĩnh mạch suốt đoạn cổ.", "Before dilating, follow the wire with ultrasound from the skin towards the chest. It lies inside the vein all the way."),
      view: { at: VEIN, h: 0.22, yaw: -0.4, pitch: 0.06, pov: true, solid: true },
      glow: ["rightJugular", "rightCarotid"],
    },
    {
      t: 45,
      freeze: {
        marks: [
          mark(VEIN, "Dây dẫn trong lòng tĩnh mạch cảnh trong", "Wire inside the internal jugular vein"),
          mark(ARTERY, "Động mạch cảnh: không có dây dẫn", "Carotid artery: no wire in it"),
        ],
        note: T("Đây là bước quyết định: thấy dây dẫn trong tĩnh mạch rồi mới nong.", "This is the deciding step: see the wire in the vein, and only then dilate."),
      },
    },
    {
      t: 47,
      step: step(["msdJugular"], T("Rạch da, nong, luồn catheter", "Nick, dilate, place the catheter"), T("MSD: rạch da khoảng 4 mm, đưa que nong qua dây dẫn rồi rút ra; luồn catheter qua dây, giữ chặt dây dẫn từ đầu đến cuối.", "MSD: a skin nick of about 4 mm, pass the dilator over the wire and remove it; slide the catheter over the wire, holding the wire throughout.")),
      caption: T("Rạch da khoảng 4 mm, nong qua dây dẫn, rút que nong rồi luồn catheter. Tay luôn giữ dây dẫn.", "Nick the skin about 4 mm, dilate over the wire, remove the dilator and slide in the catheter. Never let go of the wire."),
      prop: { kind: "catheter", path: intoVein, slide: 5 },
      view: { at: along("cavaSuperior", 0.8), h: 0.42, yaw: -0.35, pitch: 0.06 },
      glow: ["rightJugular", "cavaSuperior"],
    },
    {
      t: 56,
      step: step(["msdJugular", "asaDigest", "asa"], T("Rút dây dẫn, tráng rửa, cố định", "Remove the wire, flush, secure"), T("ASA 2020: kiểm tra đã thấy lại đủ dây dẫn sau thủ thuật. MSD: hút hết khí, thấy máu tĩnh mạch, bơm 20 ml nước muối mỗi nhánh; khâu và băng vô khuẩn.", "ASA 2020: verify that the whole wire has been removed. MSD: draw out air, see venous blood, flush each port with 20 mL of saline; suture and dress.")),
      caption: T("Rút dây dẫn và kiểm tra còn nguyên. Hút máu, tráng từng nhánh bằng nước muối, khâu cố định, băng vô khuẩn.", "Remove the wire and check it is complete. Draw blood, flush each port with saline, suture and dress."),
    },
    {
      t: 64,
      step: step(["msdJugular", "asaDigest", "asa"], T("Chụp X-quang xác nhận đầu catheter", "Confirm the tip with an X-ray"), T("MSD: trước khi dùng, chụp X-quang để thấy đầu catheter trong tĩnh mạch chủ trên, gần chỗ nối nhĩ phải, và không có tràn khí màng phổi. ASA 2020: xác nhận vị trí sớm nhất có thể.", "MSD: before use, X-ray to see the tip in the superior vena cava near the right atrium, and no pneumothorax. ASA 2020: confirm the position as soon as appropriate.")),
      caption: T("X-quang: đầu catheter trong tĩnh mạch chủ trên, không có tràn khí màng phổi. Bắt đầu truyền thuốc vận mạch, huyết áp lên dần.", "X-ray: the tip is in the superior vena cava and there is no pneumothorax. The vasopressor starts and the pressure rises."),
      view: { at: along("cavaSuperior", 0.5), h: 0.5, yaw: 0, pitch: 0.03 },
      num: { hr: 116, sys: 84 },
    },
    {
      t: 71,
      num: { hr: 98, sys: 112 },
      freeze: {
        marks: [
          mark(along("rightJugular", 0.3), "Catheter trong tĩnh mạch cảnh trong", "Catheter in the internal jugular vein"),
          mark(along("cavaSuperior", 0.4), "Đầu catheter trong tĩnh mạch chủ trên", "Tip in the superior vena cava"),
        ],
        note: T("MSD: đầu catheter không được nằm trong tâm nhĩ phải vì thành nhĩ mỏng.", "MSD: the tip must not lie in the right atrium, whose wall is thin."),
      },
    },
  ],
  points: [
    T("Siêu âm trước khi chọc để chọn mạch, và trực tiếp trong lúc chọc.", "Ultrasound beforehand to choose the vessel, and live during the puncture."),
    T("Thấy dây dẫn trong tĩnh mạch rồi mới nong.", "See the wire in the vein before you dilate."),
    T("Kiểm tra đã rút đủ dây dẫn và chụp X-quang trước khi dùng.", "Check that the whole wire is out, and X-ray before use."),
  ],
  caution: T("Khuyến cáo ASA 2020 được đọc qua một bản tóm lược, chưa đọc toàn văn. Theo MSD và ASA, nếu que nong hoặc catheter lớn vào động mạch ở người lớn thì để nguyên tại chỗ và hội chẩn ngoại khoa ngay.", "The ASA 2020 recommendations were read through a published digest, not the full text. MSD and ASA advise that if a dilator or large catheter enters an artery in an adult, it is left in place and surgeons are consulted at once."),
  recall: [
    {
      ask: T("Trên siêu âm, dấu hiệu nào cho biết đó là tĩnh mạch?", "On ultrasound, what marks the vein?"),
      choices: [
        choice(true, "Thành mỏng, ấn nhẹ là xẹp", "Thin wall, flattens under gentle pressure", "Đúng.", "Correct."),
        choice(false, "Tròn, thành dày, đập theo nhịp", "Round, thick-walled and pulsing", "Đó là động mạch.", "That is an artery."),
        choice(false, "Luôn nằm phía trong cổ", "Always on the inner side of the neck", "Thường ở phía ngoài, và thay đổi theo người.", "Usually on the outer side, and it varies."),
      ],
    },
    {
      ask: T("Cần xác nhận điều gì ngay trước khi nong?", "What must be confirmed just before dilating?"),
      choices: [
        choice(false, "Màu của máu chảy ra", "The colour of the blood", "ASA 2020 khuyên không dựa vào màu máu.", "ASA 2020 advises against relying on blood colour."),
        choice(true, "Dây dẫn nằm trong tĩnh mạch", "The wire is in the vein", "Đúng, bằng siêu âm dọc theo dây dẫn.", "Correct, by following the wire with ultrasound."),
        choice(false, "Đầu catheter trong tĩnh mạch chủ trên", "The catheter tip is in the superior vena cava", "Bước này đến sau, bằng X-quang.", "That comes later, with an X-ray."),
      ],
    },
  ],
  explore: ["rightJugular", "rightCarotid", "cavaSuperior"],
};

// ======================= lumbar puncture =======================

/** In the spinal canal, just behind the vertebral bodies. */
const canal = (upper: string, lower: string): Anchor => ({ between: [{ s: upper, at: [0.5, 0.25, 0.42] }, { s: lower, at: [0.5, 0.75, 0.42] }] });
const CORD_END: Anchor = along("spinalCord", 0.02);
const L34 = canal("l3", "l4");
const spinal = (back: number, slide?: number): Instrument => ({ kind: "needleFine", path: [off(L34, 0, -0.016, -0.1 - back), off(L34, 0, back > 0 ? -0.018 : 0, -back)], slide });
const FROM_BEHIND = { at: { s: "l3", at: [0.5, 0.5, 0.1] } as Anchor, h: 0.34, yaw: Math.PI, pitch: 0.03, pov: true, solid: true };

export const lumbarPuncture: FilmCase = {
  id: "lumbar-puncture",
  group: "procedure",
  title: T("Chọc dò tủy sống ở khoang L3–L4", "Lumbar puncture at L3–L4"),
  teaser: T("Đếm mốc từ mào chậu, đi dưới chỗ tủy sống kết thúc", "Count from the iliac crests and stay below the end of the cord"),
  layers: ["skin"], // ribs and arms would cover the spine from the side
  show: ["l1", "l2", "l3", "l4", "l5", "hipBones", "sacrum", "spinalCord", "caudaEquina"],
  end: 72,
  beats: [
    {
      t: 0,
      step: step(["msdLumbar"], T("Kiểm tra chống chỉ định", "Check for contraindications"), T("MSD: không chọc qua vùng da nhiễm trùng; cân nhắc khi nghi tăng áp lực nội sọ do khối choán chỗ hoặc có rối loạn đông máu. Nếu phải hoãn, bắt đầu điều trị viêm màng não nghi ngờ ngay.", "MSD: never through infected skin; weigh up suspected raised pressure from a mass, or a clotting problem. If the puncture is deferred, start treating suspected meningitis at once.")),
      caption: T("Người bệnh 34 tuổi, sốt, đau đầu, cứng gáy. Không có dấu thần kinh khu trú, đông máu bình thường, da vùng lưng lành.", "A 34-year-old with fever, headache and a stiff neck. No focal signs, normal clotting, healthy skin over the back."),
      num: { hr: 102, sys: 124, rr: 18 },
      view: { at: { s: "l3", at: [0.5, 0.5, 0.3] }, h: 0.5, yaw: Math.PI, pitch: 0.03 },
      glow: ["l3", "l4", "hipBones"],
    },
    {
      t: 9,
      step: step(["msdLumbar"], T("Nằm nghiêng, gập người", "Lie on the side, curled up"), T("MSD: nằm nghiêng tư thế bào thai để mở rộng các khoang đốt sống; lưng, vai và khung chậu vuông góc với giường. Khó sờ mốc thì có thể ngồi.", "MSD: the fetal position on one side opens the spaces between the vertebrae; back, shoulders and pelvis perpendicular to the bed. Sitting can help when landmarks are hard to feel.")),
      caption: T("Cho nằm nghiêng, gập háng và cong lưng để mở rộng các khoang đốt sống. Hình 3D vẽ cơ thể đứng thẳng để dễ nhìn mốc.", "On the side, hips flexed and back curled to open the spaces. The 3D body is drawn upright so the landmarks are easy to see."),
      view: { at: { s: "l2", at: [0.5, 0, 0.3] }, h: 0.36, yaw: 1.5, pitch: 0.03 },
      glow: ["l3", "l4", "spinalCord", "caudaEquina"],
    },
    {
      t: 17,
      step: step(["msdLumbar", "broadbent"], T("Đếm mốc, chọn khoang L3–L4", "Count and choose L3–L4"), T("MSD: đường nối hai mào chậu đi qua mỏm gai L4; chọc ở L3–L4 hoặc L4–L5, dưới chỗ tủy sống kết thúc. Broadbent 2000: sờ tay chỉ gọi đúng khoang ở 29% trường hợp, nên đếm cẩn thận.", "MSD: the line between the iliac crests crosses the L4 spinous process; use L3–L4 or L4–L5, below the end of the cord. Broadbent 2000: only 29% of spaces were named correctly by touch, so count with care.")),
      caption: T("Từ phía lưng: tìm hai mào chậu, đường nối đi qua L4. Khoang L3–L4 nằm ngay phía trên mỏm gai L4. Đánh dấu.", "From behind: find both iliac crests; the line between them crosses L4. The L3–L4 space is just above the L4 spinous process. Mark it."),
      view: FROM_BEHIND,
      glow: ["l3", "l4", "hipBones"],
    },
    {
      t: 23,
      freeze: {
        marks: [
          mark({ s: "hipBones", at: [0.17, 0.985, 0.5] }, "Mào chậu: đường nối hai bên đi qua L4", "Iliac crest: the line between the two crosses L4"),
          mark({ s: "l4", at: [0.5, 0.35, 0.05] }, "Mỏm gai L4", "L4 spinous process"),
          mark({ s: "l3", at: [0.5, 0.35, 0.05] }, "Mỏm gai L3: khoang L3–L4 nằm ngay dưới", "L3 spinous process: the L3–L4 space is just below"),
        ],
        note: T("Khó sờ mốc thì dùng siêu âm để đếm khoang.", "If the landmarks are hard to feel, count the spaces with ultrasound."),
      },
    },
    {
      t: 25,
      step: step(["msdLumbar"], T("Sát khuẩn, trải khăn, gây tê", "Clean, drape, numb"), T("MSD: sát khuẩn theo vòng tròn rộng dần tới khoảng 20 cm, để khô ít nhất 1 phút, đi găng và trải khăn vô khuẩn; gây tê da rồi mô sâu theo đường kim.", "MSD: antiseptic in widening circles to about 20 cm, dry for at least 1 minute, sterile gloves and drapes; anaesthetise the skin, then deeper along the path.")),
      caption: T("Sát khuẩn rộng khoảng 20 cm, chờ khô, đi găng, trải khăn vô khuẩn. Gây tê da và mô dưới da.", "Clean about 20 cm around, let it dry, sterile gloves and drapes. Numb the skin and deeper tissue."),
    },
    {
      t: 33,
      step: step(["msdLumbar"], T("Đưa kim vào, mỗi lần 2–3 mm", "Advance 2–3 mm at a time"), T("MSD: sờ lại mốc, hướng kim về phía rốn, chếch lên đầu khoảng 15°, tiến từng 2–3 mm; rút nòng kim giữa các lần để xem có dịch chưa.", "MSD: feel the landmarks again, aim at the umbilicus about 15° towards the head, advance 2–3 mm at a time and remove the stylet in between to look for fluid.")),
      caption: T("Kim ở đường giữa, hướng về rốn, chếch lên đầu khoảng 15°. Tiến từng 2–3 mm, rút nòng kim xem dịch rồi lắp lại trước khi tiến tiếp.", "In the midline, aimed at the umbilicus, about 15° towards the head. Advance 2–3 mm, take out the stylet to look for fluid, put it back and go on."),
      view: { at: { s: "l2", at: [0.5, 0, 0.3] }, h: 0.3, yaw: 1.5, pitch: 0.03 },
      glow: ["l3", "l4", "spinalCord", "caudaEquina"],
      prop: spinal(0.02, 5),
    },
    {
      t: 43,
      step: step(["msdLumbar"], T("Vào khoang dịch não tủy thì dừng", "Stop when fluid appears"), T("MSD: có thể cảm thấy “sựt” khi qua dây chằng vàng và màng cứng. Có dịch chảy ra thì không đẩy kim thêm.", "MSD: a pop may be felt through the ligamentum flavum and the dura. Once fluid flows, do not advance further.")),
      caption: T("Dịch não tủy trong chảy ra. Dừng kim tại đây.", "Clear cerebrospinal fluid drips out. Stop the needle here."),
      prop: spinal(0),
    },
    {
      t: 48,
      freeze: {
        marks: [
          mark(CORD_END, "Tủy sống kết thúc ở đây, cao hơn mũi kim", "The cord ends here, higher than the needle tip"),
          mark({ s: "caudaEquina", along: 0.62 }, "Chùm đuôi ngựa: các rễ thần kinh trong dịch", "Cauda equina: nerve roots lying in the fluid"),
          mark(L34, "Mũi kim ở khoang L3–L4", "Needle tip at L3–L4"),
        ],
        note: T("Theo MSD, tủy sống kết thúc khoảng T12–L1; Broadbent ghi nhận tủy kết thúc dưới L1 ở 19% người bệnh. Khoang L3–L4 nằm thấp hơn cả hai mức đó.", "MSD puts the end of the cord at about T12–L1; Broadbent found it below L1 in 19% of patients. L3–L4 is lower than both."),
      },
    },
    {
      t: 50,
      step: step(["msdLumbar"], T("Lấy dịch vào bốn ống", "Collect four tubes"), T("MSD: để dịch tự nhỏ giọt, không hút; mỗi ống 1–2 ml, đánh số theo thứ tự. Đếm tế bào ở ống 1 và 3, sinh hóa và vi sinh ở ống 2.", "MSD: let the fluid drip, never aspirate; 1–2 mL in each tube, in order. Cell counts from tubes 1 and 3, chemistry and microbiology from tube 2.")),
      caption: T("Để dịch tự nhỏ giọt vào 4 ống đánh số, mỗi ống 1–2 ml. Không dùng bơm hút.", "Let the fluid drip into 4 numbered tubes, 1–2 mL each. Do not draw it with a syringe."),
      num: { hr: 98, sys: 122 },
    },
    {
      t: 59,
      step: step(["msdLumbar"], T("Lắp nòng kim, rút kim, băng lại", "Replace the stylet, withdraw, dress"), T("MSD: lắp lại nòng kim nhưng không hết cỡ, vì rễ thần kinh có thể nằm ở miệng kim; rút kim nhẹ nhàng và băng. Không cần bắt nằm bất động để ngừa đau đầu.", "MSD: put the stylet back, but not fully, as a root may lie in the opening; withdraw gently and dress. Bed rest does not prevent headache.")),
      caption: T("Lắp lại nòng kim, chừa một đoạn. Rút kim nhẹ nhàng, băng lại. Dặn báo ngay nếu đau lưng tăng dần.", "Put the stylet most of the way back. Withdraw gently and dress the site. Ask the patient to report worsening back pain."),
      prop: spinal(0),
    },
    { t: 66, prop: "none", view: { at: { s: "l3", at: [0.5, 0.5, 0.3] }, h: 0.44, yaw: 2.3, pitch: 0.03 }, num: { hr: 92, sys: 122 } },
  ],
  points: [
    T("Ở người lớn, chọc ở L3–L4 hoặc L4–L5, dưới chỗ tủy sống kết thúc.", "In adults use L3–L4 or L4–L5, below the end of the cord."),
    T("Đếm từ đường nối hai mào chậu; khó sờ thì dùng siêu âm.", "Count from the line between the iliac crests; if hard to feel, use ultrasound."),
    T("Tiến từng 2–3 mm, có dịch thì dừng, để dịch tự nhỏ giọt.", "Advance 2–3 mm at a time, stop at the first fluid and let it drip."),
  ],
  caution: T("Không trì hoãn kháng sinh khi nghi viêm màng não mà thủ thuật bị chậm; MSD khuyên cấy máu trước khi dùng kháng sinh. Nghiên cứu Broadbent được đọc qua phần tóm tắt.", "Do not hold back antibiotics if meningitis is suspected and the puncture is delayed; MSD advises blood cultures first. The Broadbent study was read as an abstract."),
  recall: [
    {
      ask: T("Đường nối hai mào chậu đi qua mốc nào?", "What does the line between the iliac crests cross?"),
      choices: [
        choice(false, "Mỏm gai L1", "The L1 spinous process", "L1 cao hơn, gần chỗ tủy sống kết thúc.", "L1 is higher, near the end of the cord."),
        choice(true, "Mỏm gai L4", "The L4 spinous process", "Đúng. Khoang L3–L4 nằm ngay phía trên.", "Correct. The L3–L4 space is just above."),
        choice(false, "Xương cùng", "The sacrum", "Xương cùng nằm thấp hơn.", "The sacrum is lower."),
      ],
    },
    {
      ask: T("Ở khoang L3–L4, trong ống sống có gì?", "What lies in the canal at L3–L4?"),
      choices: [
        choice(true, "Các rễ chùm đuôi ngựa trong dịch não tủy", "Roots of the cauda equina in fluid", "Đúng. Tủy sống đã kết thúc ở phía trên.", "Correct. The cord has already ended above."),
        choice(false, "Tủy sống", "The spinal cord", "Ở người lớn tủy sống thường kết thúc cao hơn.", "In adults the cord usually ends higher."),
        choice(false, "Động mạch chủ", "The aorta", "Động mạch chủ nằm trước thân đốt sống.", "The aorta lies in front of the vertebral bodies."),
      ],
    },
  ],
  explore: ["spinalCord", "caudaEquina", "l3", "l4"],
};
