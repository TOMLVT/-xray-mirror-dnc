# X-Ray Mirror

**Gương giải phẫu thực tế hỗn hợp chạy ngay trên trình duyệt.** Camera theo dõi khuôn mặt, bàn tay và **toàn thân** theo thời gian thực; mô hình 3D giải phẫu (xương sọ, não, cơ, mắt, xương bàn tay), **bộ xương toàn thân** (cột sống cổ–ngực–thắt lưng, lồng ngực, xương ức, đòn, bả vai, chậu, cùng, xương tay, chân, bàn chân) và **nội tạng** (tham chiếu theo tỷ lệ chuẩn hoặc **theo từng người từ CT/MRI**) được ghim và khớp lên cơ thể người dùng. Ngoài Level A reference anatomy, dự án đã có **pipeline Level C**: NIfTI CT/MRI → TotalSegmentator → GLB giữ toạ độ bệnh nhân DICOM LPS → đăng ký landmark cứng → TRE trên landmark kiểm tra độc lập → cổng chất lượng trước khi hiển thị.

Dự án được xây dựng lại chuyên nghiệp từ mẫu một file `X-Ray Mirror.html`: cùng bộ mô hình BodyParts3D, cùng shader X-quang/Đặc, cùng bố cục điều khiển, nhưng tách thành kiến trúc TypeScript module hoá, có kiểm thử, song ngữ Việt/Anh, tài nguyên chạy offline và **trợ lý AI suy luận + thị giác** giúp căn chỉnh lớp X-quang đúng với thực trạng cơ thể hơn.

![X-Ray Mirror với trợ lý AI](docs/screenshot-ai.png)

![Nội tạng tham chiếu và nhãn giải phẫu](docs/reference-organs.png)

**Bản đang chạy (Vercel):** <https://xray-mirror-dnc.vercel.app>

## Tính năng

- **Theo dõi trực tiếp**: MediaPipe Face Landmarker (478 điểm, ma trận biến đổi khuôn mặt, độ mở hàm) + Hand Landmarker (21 điểm/bàn tay, tối đa 2 tay) + **Pose Landmarker full** (33 điểm toàn thân + mặt nạ phân đoạn cơ thể), chạy hoàn toàn trong trình duyệt.
- **Xương toàn thân** (`src/engine/BodyRig.ts`, `bodyGeometry.ts`): bộ xương dựng theo tỉ lệ nhân trắc người trưởng thành (cm), từng xương đặt theo khung toạ độ riêng — khung ngực từ hai vai, khung chậu từ hai hông, xương dài nối hai khớp (lồi cầu xương cánh tay theo trục gập khuỷu, xương quay phía ngón cái, xương mác phía ngoài, xương bánh chè phía trước), đốt sống cổ/thắt lưng dọc đường cong sinh lý, bàn chân từ gót–mắt cá–mũi chân; bàn tay thô từ pose khi Hand Landmarker không bắt được tay. Chỉ vẽ phần cơ thể thật sự nằm trong khung hình (chỉ thân trên khi ngồi trước webcam).
- **Nhìn nhận chính xác hơn** (`src/engine/bodyMath.ts`): lọc **One-Euro** theo kích thước cơ thể (khử rung khi đứng yên, ít trễ khi chuyển động nhanh); ngưỡng hiển thị có **trễ (hysteresis)** chống nhấp nháy; **sửa độ sâu theo chiều dài xương** (z = ±√(L² − d²), L học dần và kẹp trong biên nhân trắc); **đơn vị cơ thể** bền khi xoay nghiêng/cúi; **đầu dự phòng từ pose** (khớp tương tự Horn 9 điểm mặt) khi đứng xa và Face Landmarker mất mặt; lớp phủ tối theo **mặt nạ phân đoạn** cơ thể.
- **Lớp giải phẫu**: Xương sọ, Não, Cơ, Mắt, Viền đầu, Xương bàn tay, Xương toàn thân; preset một chạm (Xương sọ / Não / Cơ / Toàn thân / Nội tạng / Tất cả); nhãn chú thích theo giải phẫu, màu theo hệ cơ quan (bật/tắt).
- **Nội tạng tham chiếu** (`src/core/organs.ts`, `src/engine/organGeometry.ts`): 4 hệ — Hô hấp (phổi trái/phải, khí quản–phế quản), Tuần hoàn (tim, động mạch chủ, tĩnh mạch chủ), Tiêu hóa (gan, túi mật, dạ dày, lách, tụy, đại tràng, ruột non), Tiết niệu (thận trái/phải, tuyến thượng thận, bàng quang) — bật/tắt theo hệ, gắn vào khung thân (chest) hoặc khung chậu (pelvis), ẩn cùng khung chân khi cần. Có **bảng xuất xứ** rõ ràng: *Reference anatomy — not patient-specific · procedural reference model · no patient scan · posture tracked only · measurements not measured*; mọi số đo còn để `null`, không bịa số.
- **Nghiên cứu theo từng người (CT/MRI, Level C)** (`src/core/patientStudy.ts`, `src/core/registration.ts`, `src/engine/patientLoader.ts`, `pipeline/`): nạp manifest + GLB của CT/MRI đã phân đoạn (CT demo tổng hợp đi kèm hoặc tệp tự tải lên); chuyển nguồn **Tham chiếu / Ảnh CT/MRI**; mesh bệnh nhân được đặt vào khung thân, nhãn và màu theo hệ cơ quan; hiển thị **thể tích (mL), kích thước bbox (mm) đo từ labelmap**, model/task/version, trạng thái duyệt, **trạng thái đăng ký, TRE trên landmark kiểm tra độc lập, ngưỡng cổng chất lượng**; chỉ hiển thị cơ quan bệnh nhân khi cổng chất lượng đạt (nếu chưa đăng ký hoặc TRE vượt ngưỡng → ẩn lớp phủ và giải thích). Pipeline Python chạy TotalSegmentator CT (`total`) / MR (`total_mr`), kiểm tra affine/spacing NIfTI, đổi voxel→DICOM LPS mm, xuất GLB + manifest, tính đăng ký bằng Kabsch/SVD và TRE.
- **Chế độ hiển thị**: X-quang (cộng sáng theo góc nhìn) và Đặc (có chiếu sáng + chiều sâu); độ sáng điều chỉnh mượt.
- **Thực tế hỗn hợp**: độ trong suốt ảnh thật, làm mềm viền, cắt theo nửa trái/phải/trên/dưới hoặc **thấu kính X-quang** bám theo đầu ngón tay / con trỏ / khuôn mặt.
- **Khớp với đầu**: tự động bám theo khuôn mặt trên màn hình, cộng chỉnh tay tổng thể, rộng/cao/sâu và dịch chuyển 3 trục.
- **Dữ liệu theo dõi**: điểm mốc, khoảng cách ước tính, góc quay/nghiêng, độ mở hàm, bàn tay, FPS.
- **Tập bản đồ giải phẫu**: 62 cấu trúc (đầu, bàn tay, xương toàn thân và 17 cơ quan tham chiếu) kèm mô tả ngắn song ngữ.
- **Trợ lý AI suy luận + thị giác**: gửi khung hình JPEG hiện tại kèm dữ liệu theo dõi (góc đầu, khoảng cách, độ mở hàm, bàn tay, thân/tư thế, FIT màn hình, FPS) và cài đặt hiển thị tới mô hình `dnc-llm` (DeepSeek-V4.1-Flash, OpenAI-compatible) để đánh giá độ khớp giải phẫu với thực trạng cơ thể, nêu vấn đề và đề xuất tinh chỉnh (lớp, hệ nội tạng, style, độ sáng, độ trong suốt, feather, reveal, fit). Prompt nêu rõ nội tạng là **tham chiếu**, cấm AI bịa kích thước/vị trí bệnh nhân; điểm khớp ghi là *AI estimate*. Có thể **áp dụng gợi ý** một chạm; khung hình được gửi qua proxy cùng origin, API key không lộ ra trình duyệt.
- **Chụp ảnh**: xuất PNG đã ghép ảnh camera + mô hình 3D + nhãn (đã xử lý mask thấu kính), tên tệp theo thời gian.
- **Toàn màn hình** sân khấu; bố cục responsive cho desktop và di động.
- **Chế độ Demo** không cần camera (`#demo`): người đứng toàn thân cách ~2 m, vẫy tay, xoay người, hiện bộ xương + nội tạng tham chiếu; có thể chuyển sang **CT demo tổng hợp** (`public/patient-studies/demo`) để thử toàn bộ luồng Level C; `?still` xuất một khung cố định, `?far` giả lập mất khuôn mặt để thử đầu dự phòng từ pose.
- **Mẹo toàn thân**: đặt camera ngang ngực, lùi xa ~2–2,5 m để thấy cả hông và bàn chân; trạng thái và mục "cơ thể" trong Dữ liệu theo dõi cho biết đang thấy thân trên / thân + hông / toàn thân.
- **Song ngữ Việt/Anh**, tự nhận theo trình duyệt, chuyển nhanh trên giao diện.
- **Lưu cài đặt** vào `localStorage` có kiểm tra/chuẩn hoá dữ liệu (schema, clamp, fallback).
- **Quyền riêng tư**: camera được xử lý ngay trên thiết bị, không upload liên tục; chỉ khi người dùng bấm **Phân tích với AI**, một ảnh JPEG của khung hình hiện tại + dữ liệu theo dõi mới được gửi tới dịch vụ AI đã cấu hình.

## Công nghệ

| Thành phần | Lựa chọn |
| --- | --- |
| Ngôn ngữ | TypeScript (strict) |
| Build | Vite 6 |
| 3D | Three.js 0.160 (ShaderMaterial tuỳ biến) |
| Theo dõi | `@mediapipe/tasks-vision` 0.10.14 (Face, Hand & Pose Landmarker, WASM + model đi kèm) |
| AI | Mô hình `dnc-llm` (DeepSeek-V4.1-Flash, 400K ctx, thị giác) qua proxy OpenAI-compatible `/v1/chat/completions`; middleware Vite giữ API key phía server |
| Pipeline CT/MRI | Python 3 (`numpy`, `nibabel`, khuyến nghị `scikit-image`; `TotalSegmentator` cho CT `total` / MR `total_mr`), GLB + manifest JSON |
| Kiểm thử | Vitest 3 (TS) + `pipeline/tests` (Python) |

Tài nguyên tĩnh đều nằm trong `public/`, không gọi CDN khi chạy:

- `public/assets/anatomy/meta.json`, `meshes.bin` — mô hình 3D BodyParts3D đã giản lược (uint16 lượng tử hoá).
- `public/models/face_landmarker.task`, `hand_landmarker.task`, `pose_landmarker_full.task` (Google MediaPipe, Apache-2.0).
- `public/mediapipe/wasm/*` — WASM của MediaPipe.
- `public/patient-studies/demo/` — manifest + GLB của **CT demo tổng hợp** (đánh dấu `synthetic: true`, không phải bệnh nhân thật) để thử luồng Level C.

## Chạy dự án

Yêu cầu Node.js ≥ 20.19 (đã kiểm tra với Node 22.22).

```bash
cd /home/lvthuan/Workspace/xray-mirror
npm install
npm run dev          # mở http://localhost:5173 (có proxy AI)
# hoặc chạy bản build production
npm run build
npm run preview
```

Camera cần ngữ cảnh bảo mật (`http://localhost` hoặc HTTPS). Trình duyệt khuyến nghị: Chrome / Edge / Cốc Cốc bản mới có WebGL 2. Firefox/Safari chạy được nhưng có thể chậm hơn ở bước tải WASM.

### Cấu hình AI

Proxy `/api/ai/analyze` được gắn vào cả `vite dev` và `vite preview` (plugin `xray-ai-proxy` trong `vite.config.ts`), đọc biến môi trường phía server từ `.env.local` (đã có sẵn cấu hình cá nhân, nằm trong `.gitignore` qua `*.local`; xem `.env.example`):

```dotenv
TTPM_LLM_API_KEY=sk-...
TTPM_LLM_BASE_URL=https://llm.ttpmsandbox.us.kg/v1
TTPM_LLM_MODEL=dnc-llm
TTPM_MEMBER=Lưu Vĩ Thuận
```

- API key **chỉ** nằm ở tiến trình Node của Vite/proxy, không bundle vào client. Không commit `.env.local`.
- Trên Vercel, `api/ai/analyze.ts` là serverless function cùng logic proxy; khi chỉ host `dist/` tĩnh ở nơi khác cần tự dựng reverse proxy tương đương cho `POST /api/ai/analyze`.
- Trợ lý AI chỉ dùng cho giáo dục, không chẩn đoán; ảnh khung hình (tối đa ~1024px JPEG) và dữ liệu theo dõi được gửi tới dịch vụ LLM đã cấu hình khi người dùng bấm **Phân tích với AI**.
- Gợi ý cài đặt của AI được kiểm tra biên (clamp đúng khoảng slider, enum hợp lệ, chỉ các trường cho phép) trước khi hiển thị diff và áp dụng.

### Deploy lên Vercel

Dự án đã liên kết với Vercel project `xray-mirror` (team `tomlvts-projects`, cấu hình trong `vercel.json`):

- **Production:** <https://xray-mirror-dnc.vercel.app> (alias cũ `xray-mirror-ashen.vercel.app` vẫn trỏ cùng production)
- **Build:** Vercel chạy `npm run build` (`tsc --noEmit && vite build`), xuất `dist/`; function `api/ai/analyze.ts` có `maxDuration: 60` giây (gọi AI thực tế ~9–25 giây).
- **Biến môi trường trên Vercel (Production):** `TTPM_LLM_API_KEY` (secret), `TTPM_LLM_BASE_URL`, `TTPM_LLM_MODEL`, `TTPM_MEMBER`.
- `.env.local`, `docs/`, `tests/` được loại khỏi upload qua `.vercelignore`; key không nằm trong bundle client.
- Redeploy sau khi sửa code:
  ```bash
  cd /home/lvthuan/Workspace/xray-mirror
  npx vercel deploy --prod --yes
  ```
- Khi máy chưa đăng nhập: `npx vercel login` (xác nhận thiết bị qua link OAuth) hoặc dùng `--token`.

### Script

| Lệnh | Tác dụng |
| --- | --- |
| `npm run dev` | Máy chủ phát triển (có HMR) |
| `npm run build` | Typecheck (`tsc --noEmit`) rồi build production vào `dist/` |
| `npm run preview` | Xem thử bản build |
| `npm run typecheck` | Chỉ kiểm tra kiểu |
| `npm test` | Chạy toàn bộ kiểm thử Vitest |

## Cấu trúc

```text
xray-mirror/
├─ index.html                  # Khung giao diện (stage + bảng điều khiển)
├─ public/
│  ├─ assets/anatomy/          # meta.json + meshes.bin (BodyParts3D)
│  ├─ mediapipe/wasm/          # WASM MediaPipe Tasks Vision
│  ├─ models/                  # face_landmarker.task, hand_landmarker.task
│  └─ favicon.svg
├─ src/
│  ├─ main.ts                  # Bộ điều khiển ứng dụng, vòng lặp camera/demo, i18n, ảnh chụp, AI
│  ├─ styles.css               # Giao diện (bảng màu tối, cyan)
│  ├─ core/
│  │  ├── types.ts              # Kiểu dữ liệu dùng chung
│  │  ├── settings.ts          # Mặc định, chuẩn hoá, lưu trữ, preset
│  │  ├── anatomy.ts           # Danh mục giải phẫu song ngữ + nhóm atlas
│  │  ├── organs.ts            # Registry 17 cơ quan: hệ, khung, mốc nhãn, song ngữ, xuất xứ
│  │  ├── patientStudy.ts      # Kiểu + kiểm tra manifest CT/MRI, trạng thái/đo lường/TRE
│  │  ├── registration.ts      # Kabsch/Horn rigid, TRE, landmark kiểm tra độc lập, cổng chất lượng
│  │  └── ai.ts                # Kiểu & kiểm tra kết quả AI, patch cài đặt, gọi /api/ai/analyze
│  ├─ engine/
│  │  ├─ MirrorEngine.ts       # Dựng cảnh Three.js, đầu/tay, nhãn, HUD, chụp ảnh, nạp nghiên cứu
│  │  ├─ anatomyLoader.ts      # Tải & giải mã meshes.bin
│  │  ├─ patientLoader.ts      # Đọc manifest, GLB → toạ độ thân (cm), kiểm tra cổng đăng ký
│  │  ├─ shaders.ts            # GLSL X-quang/Đặc, xương bàn tay
│  │  ├─ organGeometry.ts      # Hình học thủ tục 17 cơ quan nội tạng (cm, khung ngực/chậu)
│  │  └─ fit.ts                # Toán khớp màn hình thuần (dễ kiểm thử)
│  └─ i18n/index.ts            # Từ điển tiếng Anh / tiếng Việt
├─ server/
│  └─ ai.ts                    # Logic proxy /api/ai/analyze + prompt suy luận thị giác (dùng chung Vite & Vercel)
├─ api/
│  └─ ai/analyze.ts            # Vercel serverless function POST /api/ai/analyze
├─ docs/                       # Ảnh minh hoạ + blueprint X-MIRRO nội tạng/patient-specific
├─ pipeline/                   # Python: NIfTI CT/MRI → TotalSegmentator → GLB/manifest + landmark/TRE
│  ├─ run_patient_pipeline.py  # CLI pipeline từng người
│  ├─ make_synthetic_demo.py   # Tạo CT demo tổng hợp trong public/patient-studies/demo
│  ├─ requirements.txt
│  └─ xmirro_patient/          # geometry, segmentation, meshes, glb, registration, manifest
├─ public/patient-studies/demo/ # CT demo tổng hợp (manifest.json + meshes/*.glb)
├─ tests/                      # Vitest: settings, fit, anatomy, body, organs, patientStudy, AI
├─ vercel.json                 # Cấu hình build + maxDuration của function
├─ .vercelignore               # File không upload lên Vercel (.env.local, docs, tests, pipeline)
├─ vite.config.ts              # Vite + plugin proxy AI
└─ .env.example                # Mẫu biến môi trường cho proxy AI (.env.local không commit)
```

## Kiểm thử

```bash
npm test
```

- `tests/settings.test.ts` — chuẩn hoá cài đặt, lưu trữ hỏng, preset, reset khớp.
- `tests/fit.test.ts` — phát hiện ma trận bị chuyển vị, thuật toán ước lượng tỉ lệ/dịch chuyển màn hình, kẹp tỉ lệ.
- `tests/anatomy.test.ts` — giải mã nhị phân lượng tử hoá, toàn bộ 22 mesh trong asset, mọi nhãn có mô tả song ngữ và có mặt trong atlas.
- `tests/body.test.ts` — lọc One-Euro, hysteresis, sửa độ sâu theo chiều dài xương, khớp Horn (đúng tỉ lệ/xoay, không phản chiếu), điểm mặt pose khớp bảng `meta.fit`, hình học bộ xương (hữu hạn, đối xứng, đúng chiều dài), BodyRig đặt xương đùi đúng hông→gối, chỉ vẽ thân trên khi thiếu hông/chân, ẩn bàn tay thô khi đã có Hand Landmarker.
- `tests/organs.test.ts` — registry cơ quan (id/nhãn duy nhất, hệ hợp lệ, song ngữ, atlas, xuất xứ), hình học hữu hạn/đúng phía giải phẫu và nằm trong khung thân, BodyRig gắn cơ quan theo khung ngực/chậu (bàng quang ẩn khi mất hông), `bodyRigWanted` khi chỉ bật hệ cơ quan.
- `tests/patientStudy.test.ts` — khôi phục rigid transform từ landmark (không phản chiếu), TRE trên landmark kiểm tra độc lập, cổng chất lượng (chưa đăng ký / thiếu kiểm tra / TRE vượt ngưỡng / đạt), kiểm tra manifest độc hại, `organSource`, và ngữ cảnh `patient_study` gửi tới AI.
- `tests/ai.test.ts` — parse kết quả JSON của mô hình, clamp/validate patch cài đặt của AI (gồm 4 hệ cơ quan), bóc JSON khỏi code fence, dựng prompt có ngôn ngữ + danh sách cấu trúc (có cơ quan) + ghi rõ reference anatomy + ảnh.

## Giải phẫu tham chiếu vs theo từng người (blueprint X-MIRRO)

Tài liệu nghiên cứu đầy đủ: [`docs/X-MIRRO_FULL_BODY_ORGAN_AI_BLUEPRINT.md`](docs/X-MIRRO_FULL_BODY_ORGAN_AI_BLUEPRINT.md).

| Mức | Hiện tại trong app | Ý nghĩa |
| --- | --- | --- |
| **Reference anatomy** (đã có) | Xương sọ BodyParts3D, xương thân + 17 nội tạng thủ tục theo tỷ lệ chuẩn | Minh họa vị trí cơ quan thường nằm ở đâu; camera chỉ dựng tư thế, không nhìn xuyên cơ thể, không phải kích thước/hình dạng thật của người dùng |
| **Anthropometric estimate** (lộ trình) | Chưa làm | Scale mô hình theo chiều cao/vóc dáng/bề mặt cơ thể; vẫn phải ghi “estimated anatomy” |
| **Patient-specific** (đã có pipeline + demo) | Nạp CT/MRI bằng pipeline Python → phân đoạn (TotalSegmentator CT/MR hoặc mask có sẵn) → mesh GLB giữ toạ độ bệnh nhân LPS → manifest có thể tích/bbox/provenance → đăng ký landmark cứng → TRE trên landmark kiểm tra độc lập → quality gate; trong app chọn nguồn **Ảnh CT/MRI**, nạp demo tổng hợp hoặc tải manifest + GLB lên | Hiển thị giải phẫu đã phân đoạn của chính người đó **khi cổng đăng ký đạt**; số đo truy nguyên từ labelmap, không bịa số; đây vẫn là pipeline nghiên cứu/giáo dục, chưa phải thiết bị y tế và chưa làm registration bề mặt phi cứng (deformable) hay đo trực tiếp bằng depth camera |

Nguyên tắc đang áp dụng theo blueprint:

- **Tách trạng thái**: segmentation/measurement/registration/review không gộp thành một “confidence”. Ở chế độ tham chiếu, UI ghi rõ `Procedural reference model · no patient scan · posture tracked only · measurements not measured · educational only`.
- **Không bịa số đo**: cơ quan tham chiếu để `null`; nghiên cứu theo từng người lấy `volume_ml`/`bbox_size_mm` trực tiếp từ labelmap (mesh decimation chỉ để hiển thị, không dùng để đo). AI chỉ được dùng số có trong `patient_study`, không suy đoán.
- **Phân biệt rõ reference vs patient-specific** trong panel nội tạng, panel nghiên cứu, About và prompt AI; “Độ khớp” là **Độ khớp (AI ước lượng)**, tách hẳn với TRE đăng ký.
- **Cổng chất lượng**: cơ quan bệnh nhân chỉ hiển thị khi `registration.status = registered`, có landmark kiểm tra độc lập (tên/tọa độ không trùng landmark fit), TRE ≤ `threshold_mm` (mặc định 15 mm). Thiếu kiểm tra độc lập hoặc TRE vượt ngưỡng → ẩn lớp phủ và ghi rõ lý do; manifest cũng lưu `display.overlay_allowed`.
- **Việc còn lại của nghiên cứu Level C**: registration bề mặt/ICP hoặc depth-camera trực tiếp trong trình duyệt, đánh giá TRE đa dataset (AMOS / AbdomenCT-1K / MSD / BTCV / KiTS), xem xét biến dạng mô mềm/hô hấp và duyệt lâm sàng độc lập.

## Pipeline CT/MRI theo từng người (Level C)

![Nghiên cứu CT demo tổng hợp với TRE và cổng chất lượng](docs/patient-study.png)

Mã nguồn Python nằm ở `pipeline/`; hướng dẫn chi tiết và định dạng landmark ở [`pipeline/README.md`](pipeline/README.md).

```bash
cd /home/lvthuan/Workspace/xray-mirror/pipeline
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# CT/MRI thật cần thêm TotalSegmentator (+ PyTorch theo hướng dẫn chính thức của dự án đó)
pip install TotalSegmentator
```

Luồng cơ bản:

```bash
# CT/MRI thật: NIfTI → TotalSegmentator → GLB (DICOM LPS mm) + manifest + đăng ký/TRE
python run_patient_pipeline.py \
  --input /path/to/scan.nii.gz \
  --out ../public/patient-studies/<study-id> \
  --modality CT --task total \
  --landmarks landmarks.json
```

- `landmarks.json`: các cặp landmark `scan_mm` (DICOM LPS mm) ↔ `body_mm` (khung thân X-Ray Mirror mm: gốc giữa hai vai, +x trái người bệnh, +y lên, +z trước) cho `fit` (≥ 3 điểm, không thẳng hàng) và `check` (≥ 1 điểm, **tên độc lập không dùng để fit**). Pipeline tự fit rigid (rotation + translation, không phản chiếu), tính TRE = RMS trên check, ghi `threshold_mm` (mặc định 15) và quyết định `quality_gate.passed` / `display.overlay_allowed`.
- Có thể truyền `--masks-dir` (mask NIfTI theo từng cơ quan hoặc label map + `--label-map`) để dùng segmentation đã có thay vì chạy lại TotalSegmentator; xem `pipeline/README.md`.
- Trong app: mở Demo hoặc Camera → panel **Nghiên cứu theo từng người (CT/MRI)**:
  - **Nạp CT demo**: dùng `public/patient-studies/demo/manifest.json` (tổng hợp, đánh dấu `synthetic: true`).
  - **Tải nghiên cứu lên…**: chọn `manifest.json` cùng tất cả `meshes/*.glb` được tham chiếu.
  - Chuyển nguồn **Tham chiếu / Ảnh CT/MRI**. Panel hiển thị model/task/version, trạng thái duyệt, số cơ quan, kích thước/bbox từng cơ quan, trạng thái đăng ký, TRE, ngưỡng và lý do cổng chất lượng.
- Tạo lại CT demo tổng hợp (không cần TotalSegmentator hay bệnh nhân thật):

```bash
python make_synthetic_demo.py
```

- Kiểm thử Python: `python pipeline/tests/test_pipeline.py`

## Ghi công & giấy phép dữ liệu

- Mô hình giải phẫu: **BodyParts3D**, © The Database Center for Life Science, giấy phép **CC Attribution-Share Alike 2.1 Japan**. Mô hình đã được giản lược và căn chỉnh lại (như trong bản gốc).
- Ý tưởng & thuật toán shader/dựng cảnh tham chiếu từ mẫu `X-Ray Mirror.html` người dùng cung cấp.

## Giới hạn y khoa

Đây là **công cụ giáo dục / minh hoạ**, không phải thiết bị y tế và không dùng để chẩn đoán. Giải phẫu đầu là bộ dữ liệu 3D của một người trưởng thành; bộ xương thân và **17 nội tạng tham chiếu** là mô hình theo tỉ lệ chuẩn (không phải CT/MRI của người dùng). Khi nạp nghiên cứu CT/MRI, cơ quan là mesh phân đoạn từ chính scan đó, nhưng vẫn phụ thuộc chất lượng ảnh, phiên bản model, landmark đăng ký và tư thế/hô hấp (một CT tĩnh khi nằm không tự động khớp hoàn hảo với người đứng trước camera); số đo thể tích/bbox chỉ là số đo hình học từ labelmap, không phải chẩn đoán bệnh lý. Cả hai mức được co giãn và đặt theo điểm mốc khuôn mặt, bàn tay và 33 điểm cơ thể của camera. Camera RGB không nhìn được vào bên trong cơ thể. `tests/` và pipeline chỉ là nghiên cứu/giáo dục; muốn dùng lâm sàng cần kiểm định pháp lý, luật dữ liệu và đánh giá độc lập. Không dùng cho khám bệnh, phẫu thuật hay điều trị.
