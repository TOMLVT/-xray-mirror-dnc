# Hướng dẫn Tối ưu Kiến trúc X-ray Cam (TypeScript + AI VLM)

Tài liệu này tập trung vào việc khắc phục các giới hạn của mô hình đặt nội tạng cố định (hardcoded procedural organs) hiện tại, chuyển sang hệ tọa độ thích ứng theo cơ thể người thật và tích hợp mô hình AI đa phương thức (VLM/LLM) để hiệu chỉnh độ chính xác.

---

## 1. Phân tích các điểm nghẽn trong Code hiện tại

Hệ thống hiện tại đã làm tốt việc minh bạch nguồn gốc dữ liệu (`ORGAN_PROVENANCE` ghi rõ `reference_anatomy`, `not_measured`). Tuy nhiên, để nội tạng hiển thị khớp với nhiều vóc dáng và tư thế trên camera, cần xử lý 3 vấn đề kỹ thuật sau:

1. **Tọa độ tuyệt đối theo `cm`:** Các `anchor` đang chốt cứng (ví dụ `small_intestine: [0, -36.5, 2.4]`). Khi người dùng cao 1m50 và 1m85 đứng trước camera, chiều dài thân (torso) khác nhau dẫn đến nội tạng bị tụt quá thấp hoặc đẩy lên quá cao.
2. **Gộp toàn bộ nội tạng bụng vào hệ quy chiếu `chest`:** Gan, dạ dày, thận, đại tràng đều đang gắn `space: "chest"`. Khi người dùng nghiêng eo, cúi gập hoặc xoay hông, toàn bộ cụm nội tạng bụng sẽ xoay cứng đơ theo lồng ngực và bị lệch ra khỏi vùng bụng thật.
3. **Sai lệch nhỏ trong dữ liệu tĩnh:** Thận phải (`kidney_right`) về mặt giải phẫu nằm thấp hơn thận trái khoảng $1.5 - 2\text{ cm}$ do bị gan đè lên, nhưng hiện tại cả hai đang dùng chung tọa độ $y = -31.2$.

---

## 2. Tái cấu trúc Hệ tọa độ (Normalized Torso Space & Spine Blending)

Thay vì dùng `cm` cố định, hãy chuyển sang **Hệ tọa độ chuẩn hóa theo thân người** tính từ các điểm mốc (landmarks) đo được trực tiếp trên camera:

* **Trục $Y \in [0, 1]$:** Nội suy dọc theo cột sống từ trung điểm hai vai (`midShoulder`, $y = 0.0$) xuống trung điểm hai hông (`midHip`, $y = 1.0$).
* **Trục $X \in [-1, 1]$:** Tỷ lệ theo nửa bề rộng thân đo được từ độ rộng vai (`shoulderWidth`) hoặc mặt nạ phân tách cơ thể (Body Segmentation Mask).
* **Trục $Z \in [-1, 1]$:** Tỷ lệ theo độ dày lồng ngực/bụng ước lượng từ góc xoay người và tỷ lệ thân.
* **Hệ quy chiếu `abdomen` & `spineBlend`:** Thêm không gian bụng và dùng nội suy góc xoay (SLERP) giữa lồng ngực (`chest`) và xương chậu (`pelvis`) để nội tạng uốn cong tự nhiên khi người dùng nghiêng người.

### Đề xuất cấu trúc TypeScript nâng cấp

```ts
export type OrganSpace = "chest" | "abdomen" | "pelvis";

export interface OrganDef {
  id: string;
  label: string;
  system: OrganSystemKey;
  space: OrganSpace;
  /**
   * Tọa độ chuẩn hóa theo kích thước thân người thực tế:
   * x: [-1, 1] (theo nửa bề rộng thân, + trái, - phải)
   * y: [0, 1]  (0 = đường ngang vai, 1 = đường ngang hông)
   * z: [-1, 1] (độ sâu trước/sau lồng ngực)
   */
  normalizedAnchor: [number, number, number];
  /**
   * Trọng số uốn cong cột sống:
   * 0.0 = bám chặt theo góc xoay ngực (chest)
   * 0.5 = nội suy 50/50 giữa ngực và chậu (vùng bụng)
   * 1.0 = bám chặt theo góc xoay chậu (pelvis)
   */
  spineBlend: number;
  name: { en: string; vi: string };
  desc: { en: string; vi: string };
}
```

**Ví dụ quy đổi một số nội tạng chính:**
* `heart`: `space: "chest"`, `normalizedAnchor: [0.18, 0.28, 0.25]`, `spineBlend: 0.1`
* `liver`: `space: "abdomen"`, `normalizedAnchor: [-0.35, 0.52, 0.12]`, `spineBlend: 0.45`
* `stomach`: `space: "abdomen"`, `normalizedAnchor: [0.28, 0.54, 0.15]`, `spineBlend: 0.5`
* `kidney_left`: `space: "abdomen"`, `normalizedAnchor: [0.38, 0.62, -0.25]`, `spineBlend: 0.65`
* `kidney_right`: `space: "abdomen"`, `normalizedAnchor: [-0.38, 0.66, -0.25]`, `spineBlend: 0.65` *(đã chỉnh thấp hơn thận trái)*

---

## 3. Kiến trúc Lai 2 Tầng: Real-time Tracking + AI VLM

Không nên dùng LLM/VLM để dự đoán tọa độ 3D ở mỗi khung hình vì độ trễ cao và dễ bị sai số không gian. Hãy tách thành 2 tầng phối hợp:

### Tầng 1: Tracking & Hình học (Chạy cục bộ 30–60 FPS)
* **Nhiệm vụ:** Bám khung xương 3D, tách nền/đường viền cơ thể (Segmentation Mask) để đo bề ngang eo/ngực thực tế, và render mô hình 3D nội tạng mượt mà.
* **Bộ lọc làm mượt:** Áp dụng **One Euro Filter** cho các điểm vai/hông để nội tạng không bị rung giật (jitter).

### Tầng 2: AI VLM / Multimodal LLM (Chạy bất đồng bộ 1–2 giây/lần)
Sử dụng các mô hình đa phương thức như **Gemini 2.5 Flash/Pro**, **GPT-4o**, hoặc **Qwen2.5-VL** thông qua Structured Output (JSON) cho 3 tác vụ:

1. **Hiệu chỉnh vóc dáng (Body Habitus Calibration):** Nhận frame ảnh gốc từ webcam, đánh giá người dùng thuộc tạng người mảnh/trung bình/đầy đặn, có đang mặc áo khoác rộng hay không, từ đó trả về hệ số co giãn `scaleX`, `scaleZ`.
2. **Tự kiểm lỗi hiển thị (Visual Overlay QA):** Nhận ảnh *đã phủ lớp X-ray* để kiểm tra xem tim có bị lệch khỏi lồng ngực hay gan có bị trôi xuống dưới rốn không. Nếu lệch, trả về vector tinh chỉnh nhẹ (`offsetCorrection`) hoặc hạ điểm `confidenceScore`.
3. **Trợ lý giải phẫu tương tác:** Khi người dùng dùng tay chỉ vào một cơ quan trên màn hình, Tầng 1 xác định `OrganDef.id` gần đầu ngón tay nhất và gửi sang LLM để thuyết minh trực tiếp.

### Schema JSON mẫu trả về từ VLM
```json
{
  "bodyType": "average",
  "looseClothingDetected": false,
  "torsoScaleAdjustment": {
    "scaleX": 1.05,
    "scaleY": 1.0,
    "scaleZ": 0.95
  },
  "overlayAlignmentScore": 0.88,
  "correctionHint": "none",
  "userFeedback": "Tư thế chuẩn, hiển thị giải phẫu ổn định."
}
```

---

## 4. Thư viện & Tập dữ liệu Bổ trợ

### Thư viện tích hợp trực tiếp vào Web / TypeScript
1. **MediaPipe Tasks Vision (`@mediapipe/tasks-vision`)**
   * Dùng kết hợp **Pose Landmarker** (lấy 33 khớp 3D) và **Image Segmenter** (lấy mặt nạ cơ thể để đo chính xác độ rộng ngực/bụng).
   * Tài liệu: <https://ai.google.dev/edge/mediapipe/solutions/guide>
2. **Three.js (`SkinnedMesh`, `Quaternion.slerp`)**
   * Dùng để gắn các mô hình nội tạng vào hệ xương 3 đốt (Ngực – Bụng – Chậu) giúp uốn cong mượt mà.

### Nguồn dữ liệu 3D & Giải phẫu chuẩn y khoa
1. **BodyParts3D (Anatomography)**
   * Kho mô hình 3D nội tạng dựng từ MRI người thật (giấy phép CC-BY-SA). Xuất sang `.glb` nén Draco để thay thế các hình khối vẽ bằng code (`organGeometry.ts`).
   * Link: <https://lifesciencedb.jp/bp3d/?lng=en>
2. **Z-Anatomy**
   * Dự án giải phẫu 3D mã nguồn mở chi tiết, hỗ trợ tốt cho việc tách từng hệ cơ quan (hô hấp, tuần hoàn, tiêu hóa, tiết niệu).
   * GitHub: <https://github.com/LluisV/Z-Anatomy>
3. **TotalSegmentator Dataset**
   * Hơn 1.200 ảnh CT toàn thân đã gán nhãn 104+ cơ quan. Dùng để thống kê lại bảng `normalizedAnchor` chuẩn xác theo tỷ lệ nhân trắc học.
   * GitHub: <https://github.com/wasserth/totalsegmentator>

---

## 5. Checklist Triển khai Từng bước

- [ ] **Bước 1:** Cập nhật interface `OrganDef` sang hệ tọa độ chuẩn hóa `normalizedAnchor` và thêm `space: "abdomen"`, `spineBlend`.
- [ ] **Bước 2:** Sửa lại vị trí `kidney_right` thấp hơn `kidney_left` trong dữ liệu cấu hình.
- [ ] **Bước 3:** Tích hợp thêm MediaPipe **Image Segmenter** song song với Pose để đo chiều rộng thân thực tế thay vì chỉ ước lượng từ 2 điểm vai.
- [ ] **Bước 4:** Viết hàm nội suy `Quaternion.slerp(chestQuat, pelvisQuat, organ.spineBlend)` trong vòng lặp render để nội tạng bụng xoay mượt theo eo.
- [ ] **Bước 5:** Tích hợp API VLM (chạy nền 2 giây/lần) trả về JSON `torsoScaleAdjustment` và `overlayAlignmentScore` để tự động hiệu chỉnh tỷ lệ và cập nhật Detection Score trên UI.