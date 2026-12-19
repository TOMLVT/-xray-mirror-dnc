# X-Ray Mirror

**Gương giải phẫu thực tế hỗn hợp chạy ngay trên trình duyệt.** Camera theo dõi khuôn mặt, bàn tay và **toàn thân** theo thời gian thực; mô hình 3D giải phẫu (xương sọ, não, cơ, mắt, xương bàn tay) và **bộ xương toàn thân** (cột sống cổ–ngực–thắt lưng, lồng ngực, xương ức, đòn, bả vai, chậu, cùng, xương tay, chân, bàn chân) được ghim và khớp lên cơ thể người dùng.

Dự án được xây dựng lại chuyên nghiệp từ mẫu một file `X-Ray Mirror.html`: cùng bộ mô hình BodyParts3D, cùng shader X-quang/Đặc, cùng bố cục điều khiển, nhưng tách thành kiến trúc TypeScript module hoá, có kiểm thử, song ngữ Việt/Anh, tài nguyên chạy offline và **trợ lý AI suy luận + thị giác** giúp căn chỉnh lớp X-quang đúng với thực trạng cơ thể hơn.

![X-Ray Mirror với trợ lý AI](docs/screenshot-ai.png)

**Bản đang chạy (Vercel):** <https://xray-mirror-dnc.vercel.app>

## Tính năng

- **Theo dõi trực tiếp**: MediaPipe Face Landmarker (478 điểm, ma trận biến đổi khuôn mặt, độ mở hàm) + Hand Landmarker (21 điểm/bàn tay, tối đa 2 tay) + **Pose Landmarker full** (33 điểm toàn thân + mặt nạ phân đoạn cơ thể), chạy hoàn toàn trong trình duyệt.
- **Xương toàn thân** (`src/engine/BodyRig.ts`, `bodyGeometry.ts`): bộ xương dựng theo tỉ lệ nhân trắc người trưởng thành (cm), từng xương đặt theo khung toạ độ riêng — khung ngực từ hai vai, khung chậu từ hai hông, xương dài nối hai khớp (lồi cầu xương cánh tay theo trục gập khuỷu, xương quay phía ngón cái, xương mác phía ngoài, xương bánh chè phía trước), đốt sống cổ/thắt lưng dọc đường cong sinh lý, bàn chân từ gót–mắt cá–mũi chân; bàn tay thô từ pose khi Hand Landmarker không bắt được tay. Chỉ vẽ phần cơ thể thật sự nằm trong khung hình (chỉ thân trên khi ngồi trước webcam).
- **Nhìn nhận chính xác hơn** (`src/engine/bodyMath.ts`): lọc **One-Euro** theo kích thước cơ thể (khử rung khi đứng yên, ít trễ khi chuyển động nhanh); ngưỡng hiển thị có **trễ (hysteresis)** chống nhấp nháy; **sửa độ sâu theo chiều dài xương** (z = ±√(L² − d²), L học dần và kẹp trong biên nhân trắc); **đơn vị cơ thể** bền khi xoay nghiêng/cúi; **đầu dự phòng từ pose** (khớp tương tự Horn 9 điểm mặt) khi đứng xa và Face Landmarker mất mặt; lớp phủ tối theo **mặt nạ phân đoạn** cơ thể.
- **Lớp giải phẫu**: Xương sọ, Não, Cơ, Mắt, Viền đầu, Xương bàn tay; preset một chạm (Xương sọ / Não / Cơ / Tất cả); nhãn chú thích theo giải phẫu (bật/tắt).
- **Chế độ hiển thị**: X-quang (cộng sáng theo góc nhìn) và Đặc (có chiếu sáng + chiều sâu); độ sáng điều chỉnh mượt.
- **Thực tế hỗn hợp**: độ trong suốt ảnh thật, làm mềm viền, cắt theo nửa trái/phải/trên/dưới hoặc **thấu kính X-quang** bám theo đầu ngón tay / con trỏ / khuôn mặt.
- **Khớp với đầu**: tự động bám theo khuôn mặt trên màn hình, cộng chỉnh tay tổng thể, rộng/cao/sâu và dịch chuyển 3 trục.
- **Dữ liệu theo dõi**: điểm mốc, khoảng cách ước tính, góc quay/nghiêng, độ mở hàm, bàn tay, FPS.
- **Tập bản đồ giải phẫu**: 26 cấu trúc kèm mô tả ngắn song ngữ.
- **Trợ lý AI suy luận + thị giác**: gửi khung hình JPEG hiện tại kèm dữ liệu theo dõi (góc đầu, khoảng cách, độ mở hàm, bàn tay, FIT màn hình, FPS) và cài đặt hiển thị tới mô hình `dnc-llm` (DeepSeek-V4.1-Flash, OpenAI-compatible) để đánh giá độ khớp giải phẫu với thực trạng cơ thể, nêu vấn đề và đề xuất tinh chỉnh (lớp, style, độ sáng, độ trong suốt, feather, reveal, fit). Có thể **áp dụng gợi ý** một chạm; khung hình được gửi qua proxy cùng origin, API key không lộ ra trình duyệt.
- **Chụp ảnh**: xuất PNG đã ghép ảnh camera + mô hình 3D + nhãn (đã xử lý mask thấu kính), tên tệp theo thời gian.
- **Toàn màn hình** sân khấu; bố cục responsive cho desktop và di động.
- **Chế độ Demo** không cần camera (`#demo`): người đứng toàn thân cách ~2 m, vẫy tay, xoay người; `?still` xuất một khung cố định, `?far` giả lập mất khuôn mặt để thử đầu dự phòng từ pose.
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
| Kiểm thử | Vitest 3 |

Tài nguyên tĩnh đều nằm trong `public/`, không gọi CDN khi chạy:

- `public/assets/anatomy/meta.json`, `meshes.bin` — mô hình 3D BodyParts3D đã giản lược (uint16 lượng tử hoá).
- `public/models/face_landmarker.task`, `hand_landmarker.task`, `pose_landmarker_full.task` (Google MediaPipe, Apache-2.0).
- `public/mediapipe/wasm/*` — WASM của MediaPipe.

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
│  │  └── ai.ts                # Kiểu & kiểm tra kết quả AI, patch cài đặt, gọi /api/ai/analyze
│  ├─ engine/
│  │  ├─ MirrorEngine.ts       # Dựng cảnh Three.js, đầu/tay, nhãn, HUD, chụp ảnh
│  │  ├─ anatomyLoader.ts      # Tải & giải mã meshes.bin
│  │  ├─ shaders.ts            # GLSL X-quang/Đặc, xương bàn tay
│  │  └─ fit.ts                # Toán khớp màn hình thuần (dễ kiểm thử)
│  └─ i18n/index.ts            # Từ điển tiếng Anh / tiếng Việt
├─ server/
│  └─ ai.ts                    # Logic proxy /api/ai/analyze + prompt suy luận thị giác (dùng chung Vite & Vercel)
├─ api/
│  └─ ai/analyze.ts            # Vercel serverless function POST /api/ai/analyze
├─ tests/                      # Vitest: settings, fit, anatomy, AI
├─ vercel.json                 # Cấu hình build + maxDuration của function
├─ .vercelignore               # File không upload lên Vercel (.env.local, docs, tests)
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
- `tests/ai.test.ts` — parse kết quả JSON của mô hình, clamp/validate patch cài đặt của AI, bóc JSON khỏi code fence, dựng prompt có ngôn ngữ + danh sách cấu trúc + ảnh.

## Ghi công & giấy phép dữ liệu

- Mô hình giải phẫu: **BodyParts3D**, © The Database Center for Life Science, giấy phép **CC Attribution-Share Alike 2.1 Japan**. Mô hình đã được giản lược và căn chỉnh lại (như trong bản gốc).
- Ý tưởng & thuật toán shader/dựng cảnh tham chiếu từ mẫu `X-Ray Mirror.html` người dùng cung cấp.

## Giới hạn y khoa

Đây là **công cụ giáo dục / minh hoạ**, không phải thiết bị y tế và không dùng để chẩn đoán. Giải phẫu đầu là bộ dữ liệu 3D của một người trưởng thành, bộ xương thân mình được dựng theo tỉ lệ chuẩn; cả hai được co giãn và đặt theo điểm mốc của camera. Camera RGB không nhìn được vào bên trong cơ thể; vị trí hiển thị chỉ mang tính đại diện, không phải ảnh chụp của người dùng. Không dùng cho khám bệnh, phẫu thuật hay điều trị.
