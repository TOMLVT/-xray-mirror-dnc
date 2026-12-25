# X-Ray Mirror

**Gương giải phẫu thực tế hỗn hợp chạy ngay trên trình duyệt.** Camera theo dõi khuôn mặt, bàn tay và **toàn thân** theo thời gian thực; mô hình 3D giải phẫu (xương sọ, não, cơ, mắt, xương bàn tay), **bộ xương toàn thân** (cột sống cổ–ngực–thắt lưng, lồng ngực, xương ức, đòn, bả vai, chậu, cùng, xương tay, chân, bàn chân) và **nội tạng** (tham chiếu theo tỷ lệ chuẩn hoặc **theo từng người từ CT/MRI**) được ghim và khớp lên cơ thể người dùng. Ngoài Level A reference anatomy, dự án đã có **pipeline Level C**: NIfTI CT/MRI → TotalSegmentator → GLB giữ toạ độ bệnh nhân DICOM LPS → đăng ký landmark cứng → TRE trên landmark kiểm tra độc lập → cổng chất lượng trước khi hiển thị.

Dự án được xây dựng lại chuyên nghiệp từ mẫu một file `X-Ray Mirror.html`: cùng bộ mô hình BodyParts3D, cùng shader X-quang/Đặc, cùng bố cục điều khiển, nhưng tách thành kiến trúc TypeScript module hoá, có kiểm thử, song ngữ Việt/Anh, tài nguyên chạy offline và **trợ lý AI suy luận + thị giác** giúp căn chỉnh lớp X-quang đúng với thực trạng cơ thể hơn.

**Bản đang chạy (Vercel):** <https://xray-mirror-dnc.vercel.app>

## Tính năng

- **Anatomy – Atlas giải phẫu người 3D** (`atlas.html`, `src/features/atlas/`): atlas toàn thân tương tác theo mô hình [Open Anatomy Atlas](https://github.com/CognitionLabSNUC/open-anatomy-atlas), tích hợp vào X-Ray Mirror. Xem mục [Atlas giải phẫu 3D](#atlas-giải-phẫu-3d) bên dưới.
- **Bản thực hành** (`src/features/atlas/practice/`, mục *Thực hành* trên thanh bên của Atlas, liên kết `atlas.html#files=recent` và `atlas.html#file=<id>`): mỗi bản là một chỗ thực hành riêng trên mô hình, làm theo cách của Figma. *Tạo bản mới* có hai dạng: **có mô hình** (cơ thể 3D đầy đủ) hoặc **bảng trống**; ngoài ra tạo được từ 9 mẫu (tim, bộ xương, não, …) hoặc từ khung nhìn đang xem (*Lưu thành bản*). Một bản có nhiều **trang**, mỗi trang giữ lớp đang hiện, mặt cắt, kiểu hiển thị, góc nhìn, **ghi chú** (`C`) và **nhãn** (`T`) gắn trên bề mặt mô hình; đổi **cơ thể nam/nữ** ngay trong bảng chi tiết bên phải, mỗi cơ thể giữ khung nhìn, ghi chú, nhãn riêng; tự lưu, hoàn tác/làm lại, trình chiếu, gắn sao, nhân bản, thùng rác, xuất và nhập tệp `.json`. Bản được lưu theo tài khoản trong IndexedDB `xr_atlas_practice` **của trình duyệt đang dùng**, không gửi lên máy chủ: đổi máy hoặc xóa dữ liệu trình duyệt thì cần tệp sao lưu. Ảnh mẫu trong `public/assets/practice/` chụp từ BodyParts3D 4.3.
- **Bảng trống** (`src/features/atlas/board/`): trang thực hành không có cơ thể, để sắp xếp các cơ quan cạnh nhau khi giảng dạy, thao tác như Figma. Mục *Thư viện* trong bản mở dạng gọn (`shelf.ts`): kéo thẻ ra bảng, hoặc bấm để đặt vào giữa; trên trang có mô hình thì thẻ chỉ ra cấu trúc trên cơ thể. Trên bảng: chọn, khoanh vùng, di chuyển có đường gióng, kéo góc để co giãn, xoay trên mặt bảng, xoay 3D (kéo chuột phải), nhân bản (`Alt` + kéo), căn hàng, dàn đều, đưa về **đúng tỉ lệ thật**, tách thành từng phần, đổi độ đậm và màu, viết chữ, gắn nhãn và ghi chú. **Trong cơ thể** (nút trên khung vẽ, phím `B`, hoặc ảnh *Vị trí trong cơ thể* ở cột phải; `inBody.ts`): cơ quan đang chọn, hoặc tất cả cơ quan trên bảng, được tô xanh đúng chỗ trong cơ thể nhìn xuyên. Mọi hình là mô hình 3D thật của atlas, vẽ song song (không phối cảnh) và **không có lệnh lật gương** vì sẽ làm sai trái/phải. `model.ts` và `shape.ts` là phần tính toán thuần, có kiểm thử trong `tests/atlas/board.test.ts`.
- **Thư viện mô hình** (`src/features/atlas/catalog/`, mục *Thư viện mô hình* trong thanh bên của Atlas, liên kết `atlas.html#catalog=4.3:partof:7088`): trang danh mục của [BodyParts3D/Anatomography](https://lifesciencedb.jp/bp3d/) làm lại. 14 phiên bản dữ liệu, cây IS-A và HAS-PART, bảng đoạn cơ thể × thể tích bấm để lọc, lọc theo hệ, TA, độ cao, tìm theo tên hoặc mã; xem dạng lưới hoặc bảng, bộ chọn tải về CSV. Phiên bản 4.3 và 4.3i xem được ngay trên mô hình 3D; các bản khác xem ảnh và ảnh xoay của nguồn (cần mạng). Dữ liệu nằm trong `public/atlas/bp3d-catalog/`, tạo lại bằng `node tools/build-bp3d-catalog.mjs --raw <thư mục đệm>`; công cụ dừng nếu số đếm không khớp bảng của trang gốc.
- **Phim lâm sàng** (`src/features/atlas/film/`, tab *Phim lâm sàng* trong Atlas, liên kết trực tiếp `atlas.html#film=tension-pneumothorax`): tám quy trình đúng, chạy trọn từ đầu đến cuối trên cơ thể 3D. Sáu thủ thuật (`procedures.ts`): đặt ống nội khí quản, kiểm tra độ sâu ống, mở màng nhẫn giáp, ống thông dạ dày, catheter tĩnh mạch cảnh trong, chọc dò tủy sống. Hai ca cấp cứu (`cases.ts`): tràn khí màng phổi áp lực, nhồi máu cơ tim thành dưới. Bảng bên phải liệt kê từng bước kèm **căn cứ** và liên kết nguồn (`sources.ts`); bước đang chạy được tô sáng, bấm vào để tới bước đó. Mọi thứ trên màn hình là hàm thuần của thời gian (`timeline.ts`). Thêm phim mới bằng cách thêm một `FilmCase`: mỗi `Beat` có `step` phải ghi tên bước, căn cứ và nguồn. Diễn biến là mô phỏng; nội dung **chưa được bác sĩ duyệt**.
- **Theo dõi trực tiếp**: MediaPipe Face Landmarker (478 điểm, ma trận biến đổi khuôn mặt, độ mở hàm) + Hand Landmarker (21 điểm/bàn tay, tối đa 2 tay) + **Pose Landmarker full** (33 điểm toàn thân + mặt nạ phân đoạn cơ thể), chạy hoàn toàn trong trình duyệt.
- **Xương toàn thân** (`src/features/mirror/engine/BodyRig.ts`, `bodyGeometry.ts`): bộ xương dựng theo tỉ lệ nhân trắc người trưởng thành (cm), từng xương đặt theo khung toạ độ riêng — khung ngực từ hai vai, khung chậu từ hai hông, xương dài nối hai khớp (lồi cầu xương cánh tay theo trục gập khuỷu, xương quay phía ngón cái, xương mác phía ngoài, xương bánh chè phía trước), đốt sống cổ/thắt lưng dọc đường cong sinh lý, bàn chân từ gót–mắt cá–mũi chân; bàn tay thô từ pose chỉ hiện khi Hand Landmarker không bắt được tay (không vẽ chồng lên xương bàn tay chi tiết) và mang cùng bộ nhãn cổ tay–bàn tay–đốt ngón. Khung xương, viền thân và nhãn **hiện dần theo từng đoạn cơ thể đang theo dõi**: khung hình thân trên có sọ/cột sống/lồng ngực/xương tay, hông vào khung thì thêm khung chậu, thấy mắt cá thì thêm chân; nội tạng tham chiếu hiện khi đã thấy thân và hông.
- **Nhìn nhận chính xác hơn** (`src/features/mirror/engine/bodyMath.ts`): lọc **One-Euro** theo kích thước cơ thể (khử rung khi đứng yên, ít trễ khi chuyển động nhanh); ngưỡng hiển thị có **trễ (hysteresis)** chống nhấp nháy; **sửa độ sâu theo chiều dài xương** (z = ±√(L² − d²), L học dần và kẹp trong biên nhân trắc); **đơn vị cơ thể** bền khi xoay nghiêng/cúi; **đầu dự phòng từ pose** (khớp tương tự Horn 9 điểm mặt) khi đứng xa và Face Landmarker mất mặt; lớp phủ tối theo **mặt nạ phân đoạn** cơ thể.
- **Lớp giải phẫu**: Xương sọ, Não, Cơ, Mắt, Viền cơ thể (đen-xanh đồng nhất cho đầu–thân–tay), Xương bàn tay, Xương toàn thân; preset một chạm (Xương sọ / Não / Cơ / Toàn thân / Nội tạng / Tất cả); nhãn chú thích theo giải phẫu, màu theo hệ cơ quan (bật/tắt). Điểm nhận diện thân theo công thức S_vis/S_reproj/S_anat hiển thị trong Dữ liệu theo dõi.
- **Nội tạng tham chiếu** (`src/constants/organs.ts`, `src/features/mirror/engine/organGeometry.ts`, `src/features/mirror/engine/BodyRig.ts`): 4 hệ — Hô hấp (phổi trái/phải, khí quản–phế quản), Tuần hoàn (tim, động mạch chủ, tĩnh mạch chủ), Tiêu hóa (gan, túi mật, dạ dày, lách, tụy, đại tràng, ruột non), Tiết niệu (thận trái/phải, tuyến thượng thận, bàng quang) — bật/tắt theo hệ, định vị trong **hệ tọa độ thân chuẩn hóa** giữa vai và hông (vùng bụng trộn góc ngực–chậu bằng SLERP), ẩn cùng khung chân khi cần. Có **bảng xuất xứ** rõ ràng: *Reference anatomy — not patient-specific · procedural reference model · no patient scan · posture tracked only · measurements not measured*; mọi số đo còn để `null`, không bịa số.
- **Nghiên cứu theo từng người (CT/MRI, Level C)** (`src/features/mirror/patient/patientStudy.ts`, `src/features/mirror/patient/registration.ts`, `src/features/mirror/patient/patientLoader.ts`, `pipeline/`): nạp manifest + GLB của CT/MRI đã phân đoạn (CT demo tổng hợp đi kèm hoặc tệp tự tải lên); chuyển nguồn **Tham chiếu / Ảnh CT/MRI**; mesh bệnh nhân được đặt vào khung thân, nhãn và màu theo hệ cơ quan; hiển thị **thể tích (mL), kích thước bbox (mm) đo từ labelmap**, model/task/version, trạng thái duyệt, **trạng thái đăng ký, TRE trên landmark kiểm tra độc lập, ngưỡng cổng chất lượng**; chỉ hiển thị cơ quan bệnh nhân khi cổng chất lượng đạt (nếu chưa đăng ký hoặc TRE vượt ngưỡng → ẩn lớp phủ và giải thích). Pipeline Python chạy TotalSegmentator CT (`total`) / MR (`total_mr`), kiểm tra affine/spacing NIfTI, đổi voxel→DICOM LPS mm, xuất GLB + manifest, tính đăng ký bằng Kabsch/SVD và TRE.
- **Chế độ hiển thị**: X-quang (cộng sáng theo góc nhìn) và Đặc (có chiếu sáng + chiều sâu); độ sáng điều chỉnh mượt. Lòng bàn tay X-quang được giảm gain/opacity riêng để các xương cổ tay–bàn tay không bị cộng sáng thành mảng trắng đè lên nhau.
- **Bảng Analytics & độ chính xác** (`analytics.html`, `src/features/analytics/main.ts`, `src/services/telemetry.ts`, `docs/ANALYTICS_DASHBOARD_SPEC.md`): trang `/analytics.html` nhận dữ liệu trực tiếp từ X-Ray Mirror qua `BroadcastChannel` (và lưu bản chụp gần nhất vào `localStorage`): 2 biểu đồ đường (Detection/Containment và Inference/Render latency), bảng confidence/occlusion/in-bounds theo từng cơ quan, ghi **Benchmark 30 s** (10 s đứng yên · 10 s xoay nghiêng · 10 s giơ tay che ngực), so sánh phiên bản qua JSON cũ và xuất **CSV / JSON / Markdown**. Ngưỡng đánh giá đúng bảng tài liệu (Pass/Warn/Fail). Khi chưa có mặt nạ phân đoạn (chế độ demo), các chỉ số phụ thuộc mask hiển thị “—”, không bịa giá trị. Trang cuộn dọc bình thường trên mobile (kể cả khi xoay ngang) và giữ bố cục một cột biểu đồ / bảng cuộn ngang.
- **Thương hiệu & giao diện sáng/tối**: logo DNC **nền trong suốt** (nguồn `logo_truong_mimi.webp`, sinh lại trong `public/assets/logo/` kể cả favicon tab trình duyệt), hiển thị ở màn hình mở đầu, header sidebar và icon tab; nút chuyển **Light/Dark** mặc định sáng, lưu `xr_theme`; trang Analytics dùng cùng hệ thống theme/ngôn ngữ.
- **Thực tế hỗn hợp**: độ trong suốt ảnh thật, làm mềm viền, cắt theo nửa trái/phải/trên/dưới hoặc **thấu kính X-quang** bám theo đầu ngón tay / con trỏ / khuôn mặt.
- **Khớp với đầu**: tự động bám theo khuôn mặt trên màn hình, cộng chỉnh tay tổng thể, rộng/cao/sâu và dịch chuyển 3 trục.
- **Dữ liệu theo dõi**: điểm mốc, khoảng cách ước tính, góc quay/nghiêng, độ mở hàm, bàn tay, FPS; xuất telemetry 300 khung gần nhất cho trang Analytics.
- **Tập bản đồ giải phẫu**: 66 cấu trúc (đầu, bàn tay, xương toàn thân và 17 cơ quan tham chiếu) kèm mô tả ngắn song ngữ.
- **Trợ lý AI suy luận + thị giác**: gửi khung hình JPEG hiện tại kèm dữ liệu theo dõi (góc đầu, khoảng cách, độ mở hàm, bàn tay, thân/tư thế, FIT màn hình, FPS) và cài đặt hiển thị tới mô hình `dnc-llm` (DeepSeek-V4.1-Flash, OpenAI-compatible) để đánh giá độ khớp giải phẫu với thực trạng cơ thể, nêu vấn đề và đề xuất tinh chỉnh (lớp, hệ nội tạng, style, độ sáng, độ trong suốt, feather, reveal, fit). Prompt nêu rõ nội tạng là **tham chiếu**, cấm AI bịa kích thước/vị trí bệnh nhân; điểm khớp ghi là *AI estimate*. Có thể **áp dụng gợi ý** một chạm; khung hình được gửi qua proxy cùng origin, API key không lộ ra trình duyệt.
- **Chụp ảnh**: xuất PNG đã ghép ảnh camera + mô hình 3D + nhãn (đã xử lý mask thấu kính), tên tệp theo thời gian.
- **Giao diện di động (dọc & ngang)**: trên màn hình ≤ 980px, sân khấu camera chiếm toàn bộ viewport thực (`100dvh` / `--app-h` theo `visualViewport`, hỗ trợ tai thỏ bằng `viewport-fit=cover` + `env(safe-area-inset-*)`), không cuộn trang; mọi bảng thông số nằm trong **sidebar trượt từ bên phải**, mở bằng icon điều khiển ở góc trên bên phải (cả ở màn hình bắt đầu), đóng bằng nút X / bấm nền / phím Esc; có bẫy focus, nền tối và khóa cuộn. Luồng camera tự map landmark và mask cơ thể theo vùng crop `object-fit: cover` nên mô hình 3D vẫn khớp ảnh camera ở cả chiều dọc lẫn chiều ngang.
- **Toàn màn hình** sân khấu (nút toàn màn hình vẫn khả dụng trên desktop/Android).
- **Chế độ Demo** không cần camera (`#demo`): người đứng toàn thân cách ~2 m, vẫy tay, xoay người, hiện bộ xương + nội tạng tham chiếu; có thể chuyển sang **CT demo tổng hợp** (`public/patient-studies/demo`) để thử toàn bộ luồng Level C; `?still` xuất một khung cố định, `?far` giả lập mất khuôn mặt để thử đầu dự phòng từ pose.
- **Mẹo toàn thân**: đặt camera ngang ngực, lùi xa ~2–2,5 m để thấy cả hông và bàn chân; trạng thái và mục "cơ thể" trong Dữ liệu theo dõi cho biết đang thấy thân trên / thân + hông / toàn thân. Chỉ cần thấy vai là đã có cột sống, lồng ngực và xương tay; hông và chân tự bổ sung khi vào khung.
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
| Giao diện | CSS thuần responsive; `src/features/mirror/tracking/cover.ts` cho cover-crop camera; sidebar di động + focus trap trong `src/features/mirror/ui/sidebar.ts` |

Tài nguyên tĩnh đều nằm trong `public/`, không gọi CDN khi chạy:

- `public/assets/anatomy/meta.json`, `meshes.bin` — mô hình 3D BodyParts3D đã giản lược (uint16 lượng tử hoá).
- `public/models/face_landmarker.task`, `hand_landmarker.task`, `pose_landmarker_full.task`, `selfie_segmenter.tflite` (Google MediaPipe, Apache-2.0).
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

### Đăng nhập (bắt buộc)

Mọi trang ứng dụng (`index.html`, `atlas.html`, `analytics.html`) đều yêu cầu đăng nhập; chưa có phiên sẽ tự chuyển tới `/login.html?callback=<trang-đang-mở>` và sau khi xác thực quay lại đúng trang đó. Luồng giống **my-dnc-v2**:

- **Google SSO** qua `sso.nctu.edu.vn`: `POST /api/browser-auth/google/start` (lấy URL Google + cookie giao dịch) → Google → `/callback` → `POST /api/browser-auth/exchange` (đổi `code`, token chỉ nằm trong cookie HttpOnly) → hồ sơ đã lọc trả về cho header.
- **Khách**: đăng nhập / đăng ký / quên mật khẩu đi qua proxy nội bộ tới my-dnc-v2 API (`/auth/login`, `/auth/register`, `/auth/forgot-password`) kèm Cloudflare Turnstile.
- **Phiên**: `GET /api/browser-auth/session` kiểm tra cookie đã ký (AES-256-GCM), tự làm mới access token bằng refresh token khi cần; `POST /api/browser-auth/logout` xoá toàn bộ cookie.
- **Header**: sau khi đăng nhập, tên + email + avatar (hoặc chữ cái đầu) + nút đăng xuất hiện ở header của cả ba trang (sidebar X-Ray Mirror, thanh trên của Atlas và Analytics).
- API này chạy cùng một mã nguồn ở hai nơi: middleware của `vite dev` / `vite preview` (`server/auth.ts`) và các Vercel functions trong `api/browser-auth/**`. Không cần cấu hình gì để chạy local vì mã dùng client SSO công khai của my-dnc-v2 và API `https://api.nctu.edu.vn/mydnc`; khi lên domain riêng, đặt `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`, `BROWSER_AUTH_COOKIE_KEY` (và `MYDNC_API_URL` nếu khác) trong `.env.local` / biến môi trường Vercel, đồng thời đăng ký `https://<domain>/callback` với SSO nếu client yêu cầu. Xem đầy đủ trong `.env.example`.
- Trang `/callback` và `/login` được rewrite trong `vercel.json` (và middleware Vite khi chạy local). Mã nguồn giao diện: `login.html`, `callback.html`, `src/features/auth/{loginPage,callbackPage,client,ui,labels,turnstile}.ts`.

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
- **Biến môi trường trên Vercel (Production):** `TTPM_LLM_API_KEY` (secret), `TTPM_LLM_BASE_URL`, `TTPM_LLM_MODEL`, `TTPM_MEMBER`; cho đăng nhập: `SSO_ENDPOINT`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` (secret), `BROWSER_AUTH_COOKIE_KEY` (secret), `MYDNC_API_URL`, `VITE_TURNSTILE_SITE_KEY`.
- **Serverless functions đăng nhập:** `api/browser-auth/**` (`maxDuration: 30`); `/callback` và `/login` rewrite về trang HTML tương ứng.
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
| `npm run build:atlas -- --in … --out …` | Tạo lại atlas gọn cho trang Atlas 3D (xem mục Atlas giải phẫu 3D) |

## Cấu trúc

```text
xray-mirror/
├─ index.html                  # Khung giao diện (stage + bảng điều khiển)
├─ atlas.html                  # Atlas giải phẫu 3D (src/features/atlas/*, public/atlas/*)
├─ tools/build-atlas.mjs       # Tạo atlas gọn (meshoptimizer) từ bản build Open Anatomy Atlas
├─ tools/build-hra-female.mjs  # Chuyển GLB Human Reference Atlas (Visible Human Female) sang định dạng atlas
├─ tools/lib/vhf-lower-limb.mjs # Đọc STL chi dưới VHF (Đại học Denver), đăng ký ICP từng đoạn vào HRA
├─ public/
│  ├─ assets/anatomy/          # meta.json + meshes.bin (BodyParts3D)
│  ├─ mediapipe/wasm/          # WASM MediaPipe Tasks Vision
│  ├─ models/                  # face_landmarker.task, hand_landmarker.task
│  └─ favicon.svg
├─ src/                        # Import chéo giữa các thư mục dùng alias "@/" → src/
│  ├─ features/                # Mỗi trang là một feature, có main.ts, i18n.ts và locales/{vi,en}.ts riêng
│  │  ├─ mirror/               # index.html: gương X-quang
│  │  │  ├─ main.ts            # Điểm vào: chỉ khởi động
│  │  │  ├─ app/               # state.ts (trạng thái chung), dom.ts, bindings.ts (nối nút bấm)
│  │  │  ├─ session/           # Camera, demo, nạp engine và tracker, gửi telemetry
│  │  │  ├─ ui/                # Từng panel: cài đặt, AI, ca chụp, readout, sidebar, zoom, chụp ảnh…
│  │  │  ├─ engine/            # Three.js: MirrorEngine, BodyRig, hình học, shader, khớp màn hình
│  │  │  ├─ tracking/          # Cover-crop, Detection Score, silhouette, chỉ tay vào cơ quan
│  │  │  ├─ patient/           # CT/MRI: manifest, đăng ký landmark/TRE, nạp GLB
│  │  │  └─ api/ai.ts          # Kiểu & kiểm tra kết quả AI, gọi /api/ai/analyze
│  │  ├─ atlas/                # atlas.html: atlas giải phẫu 3D
│  │  │  ├─ main.ts            # Điểm vào: tạo renderer, tách lớp, phim, thư viện
│  │  │  ├─ app/               # state, lưu trữ, nạp atlas, địa chỉ #…, phiên, chế độ, phím tắt
│  │  │  ├─ ui/                # Cây cấu trúc, lớp, inspector, tìm kiếm, quiz, cài đặt, sidebar…
│  │  │  ├─ viewer/            # Renderer, chọn/cô lập/tách lớp, mặt cắt, chuột & cảm ứng, lưu ảnh
│  │  │  ├─ data/              # Mô hình dữ liệu, nguồn atlas, tên tiếng Việt, mô tả tham khảo
│  │  │  └─ catalog/ film/ split/ imageViewer/
│  │  └─ analytics/            # analytics.html: state, bridge (nhận telemetry), ui/ (bảng, biểu đồ, benchmark)
│  ├─ constants/               # anatomy.ts, organs.ts: danh mục dùng chung (cả server/)
│  ├─ services/                # settings.ts, telemetry.ts
│  ├─ utils/mirrorLink.ts      # Liên kết giữa gương và atlas
│  ├─ types/common.types.ts    # Kiểu dữ liệu dùng chung
│  └─ styles/global.css        # Giao diện chung của gương và analytics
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
├─ tests/                      # Vitest, chia theo feature: mirror/, atlas/, services/
├─ vercel.json                 # Cấu hình build + maxDuration của function
├─ .vercelignore               # File không upload lên Vercel (.env.local, docs, tests, pipeline)
├─ vite.config.ts              # Vite + plugin proxy AI
└─ .env.example                # Mẫu biến môi trường cho proxy AI (.env.local không commit)
```

## Kiểm thử

```bash
npm test
```

- `tests/atlas/split.test.ts` — tách lớp: mỗi lưới nằm đúng một lớp, thứ tự lớp, bố cục không chồng nhau, tên trái/phải, ghi nguồn.
- `tests/atlas/catalog.test.ts` — thư viện mô hình (BodyParts3D): số đếm khớp bảng của trang gốc ở mọi phiên bản, lọc, sắp xếp, CSV, mã lưới có trong atlas 4.3.
- `tests/atlas/practice.test.ts` — bản thực hành: tên, nhân bản, trang, tìm kiếm, hoàn tác, xuất/nhập tệp (từ chối tệp hỏng), điểm bấm trên bề mặt mô hình.
- `tests/atlas/film.test.ts` — phim lâm sàng: cấu trúc có trong atlas, dòng thời gian, hai nhánh sai/đúng, câu hỏi, xếp nhãn.
- `tests/services/settings.test.ts` — chuẩn hoá cài đặt, lưu trữ hỏng, preset, reset khớp.
- `tests/mirror/fit.test.ts` — phát hiện ma trận bị chuyển vị, thuật toán ước lượng tỉ lệ/dịch chuyển màn hình, kẹp tỉ lệ.
- `tests/mirror/anatomy.test.ts` — giải mã nhị phân lượng tử hoá, toàn bộ 22 mesh trong asset, mọi nhãn có mô tả song ngữ và có mặt trong atlas.
- `tests/mirror/body.test.ts` — lọc One-Euro, hysteresis, sửa độ sâu theo chiều dài xương, khớp Horn (đúng tỉ lệ/xoay, không phản chiếu), điểm mặt pose khớp bảng `meta.fit`, hình học bộ xương (hữu hạn, đối xứng, đúng chiều dài), BodyRig đặt xương đùi đúng hông→gối, chỉ vẽ thân trên khi thiếu hông/chân (kèm nhãn tay thô), ẩn bàn tay thô khi đã có Hand Landmarker.
- `tests/mirror/organs.test.ts` — registry cơ quan (id/nhãn duy nhất, hệ hợp lệ, song ngữ, atlas, xuất xứ), hình học hữu hạn/đúng phía giải phẫu và nằm trong khung thân, BodyRig gắn cơ quan theo khung ngực/chậu (bàng quang ẩn khi mất hông), `bodyRigWanted` khi chỉ bật hệ cơ quan.
- `tests/mirror/patientStudy.test.ts` — khôi phục rigid transform từ landmark (không phản chiếu), TRE trên landmark kiểm tra độc lập, cổng chất lượng (chưa đăng ký / thiếu kiểm tra / TRE vượt ngưỡng / đạt), kiểm tra manifest độc hại, `organSource`, và ngữ cảnh `patient_study` gửi tới AI.
- `tests/mirror/ai.test.ts` — parse kết quả JSON của mô hình, clamp/validate patch cài đặt của AI (gồm 4 hệ cơ quan), bóc JSON khỏi code fence, dựng prompt có ngôn ngữ + danh sách cấu trúc (có cơ quan) + ghi rõ reference anatomy + ảnh.
- `tests/mirror/responsive.test.ts` — crop `object-fit: cover` cho camera dọc/ngang (tỉ lệ khớp, crop cạnh, crop trên/dưới), map landmark giữ nguyên trường tracker và scale chiều sâu, lấy mẫu mask cơ thể đúng vùng nhìn thấy.

## Atlas giải phẫu 3D

**Anatomy** là tên hiển thị của trang này. Trang `/atlas.html` (nút **Mở Atlas giải phẫu 3D** trong bảng điều khiển gương, hoặc nút **Gương X-quang** để quay lại) là atlas toàn thân xây dựng theo [Open Anatomy Atlas](https://cognitionlabsnuc.github.io/open-anatomy-atlas/) (Cognition Lab, Shiv Nadar University Chennai, MIT), viết lại bằng TypeScript + WebGL2 và kết hợp với gương X-quang:

| Tính năng | Chi tiết |
| --- | --- |
| Khám phá | Xoay / di chuyển / phóng to; bấm để nhận diện (tên, tên Latin, mã FMA, vị trí trong cơ thể dạng breadcrumb), bấm đúp để tập trung; cấu trúc bị che vẫn hiện mờ xuyên qua |
| Lớp | 10–11 lớp (xương, sụn, dây chằng, cơ, động mạch, tĩnh mạch, thần kinh, tạng, da, mạc, bạch huyết) có số lưới, nút **Chỉ lớp này**, bản sao đối xứng |
| Cấu trúc | Cây phân cấp **theo vùng** (part-of) hoặc **theo loại** (is-a), mỗi dòng có nút hiện/ẩn |
| Tìm kiếm | Phím `/`, gõ tiếng Việt (có dấu hoặc không dấu) hoặc tiếng Anh: `tim`, `xuong dui`, `động mạch đùi`, `femur`. Tên tiếng Việt của ~3.950 cấu trúc được dựng từ từ điển thuật ngữ giải phẫu trong `src/features/atlas/data/vi.ts`, ưu tiên tên viết tay của gương khi có |
| Tách riêng / Ẩn / X-quang | `I` / `H` / `X`; cấu trúc đang chọn được tô xanh, khi **Tách riêng** thì hiện màu thật (chọn một phần của nó thì phần đó lại tô xanh); **Phim** (`R`): kiểu phim X-quang cộng sáng giống shader của gương |
| Mặt cắt | Axial / coronal / sagittal, thanh trượt vị trí (cm), giữ phía bên kia |
| Mô tả | Dữ liệu đã duyệt, đóng gói sẵn trong `public/atlas/reference.json` (dựng bằng `tools/build-reference.mjs`): khớp bài theo mã **FMA / UBERON / TA98** thay vì tìm theo tên; mô tả tiếng Việt tự biên soạn cho các cấu trúc chính, còn lại rút gọn từ Wikipedia; liên kết đối chiếu MeSH và TA98; ảnh Wikimedia Commons theo danh sách duyệt `tools/reference/images.json`. Bấm vào ảnh để xem toàn màn hình (`src/features/atlas/imageViewer/imageViewer.ts`): phóng to, kéo, xoay, lật, tải xuống, sao chép. Cấu trúc chưa có bài riêng được ghi rõ là đang xem mô tả của phần lớn hơn |
| AI giải thích | `POST /api/ai/explain` qua cùng proxy `dnc-llm`: tên tiếng Việt, vị trí, chức năng, liên hệ lâm sàng, cấu trúc liên quan (bấm để chuyển tới) và câu hỏi tự kiểm tra |
| Trắc nghiệm | **Tìm** (bấm đúng cấu trúc) hoặc **Gọi tên** (4 lựa chọn), câu hỏi lấy từ các cấu trúc đang hiện, danh sách cần ôn, điểm cao nhất lưu trong trình duyệt |
| Lưu ảnh | PNG có tên cấu trúc và ghi công dữ liệu |
| Tách lớp | **Tách riêng** một cấu trúc rồi rê chuột vào hình (cảm ứng: chạm; phím `L`): cấu trúc tách thành các lớp đánh số theo thứ tự giải phẫu, ví dụ tim: động mạch vành → tĩnh mạch tim → cơ tim → cơ nhú → van → buồng tâm thất. Các lớp xếp chéo, lùi dần từ trước ra sau, có mũi tên cho biết máu, khí, mật, nước tiểu, tín hiệu… đi từ lớp nào sang lớp nào (`src/features/atlas/split/links.ts`); nút trên thanh công cụ đổi sang kiểu dàn cạnh nhau, màn hình hẹp luôn dùng kiểu này. Kéo một lớp (hoặc tên của nó) để đặt ở bất kỳ đâu, thả lên lớp khác để đổi chỗ, nút mũi tên lùi đưa về vị trí ban đầu; mũi tên giữa các lớp tự uốn theo (`src/features/atlas/split/curves.ts`). Kéo vào nền để di chuyển cả khung, kéo chuột phải hoặc `Shift` + kéo để xoay, lăn chuột để phóng to tại con trỏ, `Shift` + lăn chuột (hoặc vuốt ngang) để cuộn chéo dọc dãy lớp. Bấm một lớp để xem riêng với tên từng phần, `[` `]` đổi lớp, `Esc` hoặc bấm vào khoảng trống lùi một bước (bỏ chọn phần, rồi về tất cả lớp); khi cấu trúc tách riêng đang liền khối, bấm vào khoảng trống để tắt màu xanh đánh dấu, thanh trượt chỉnh độ giãn. Có thứ tự soạn riêng cho tim, phổi, đường thở, gan, thận, não, mắt, ruột, tụy, vú, sọ, cột sống (`src/features/atlas/split/recipes.ts`, dựa trên OpenStax và Wikipedia, chưa được bác sĩ giải phẫu duyệt); vùng cơ thể khác tách theo mô hoặc theo phần. Cơ quan mà dữ liệu chỉ có một khối liền (thận, dạ dày, bàng quang của atlas nam) không tách được, chỉ có danh sách lớp bằng chữ. Liên kết: `#s=FMA7088&layers=all` hoặc `&layers=3` |
| Liên kết | `atlas.html#s=FMA9611` mở đúng cấu trúc, `#q=femur` tìm và mở, `#atlas=zanatomy` chọn bộ dữ liệu; mỗi mục trong *Tập bản đồ giải phẫu* của gương có nút **3D** mở cấu trúc tương ứng |
| Giao diện | Song ngữ Việt/Anh (dùng chung cài đặt ngôn ngữ với gương), sáng/tối, ngăn kéo hai bên trên màn hình ≤ 900px, cử chỉ chạm (một ngón xoay, hai ngón di chuyển/chụm, chạm đúp) |

**Dữ liệu** (mục *Dữ liệu atlas*):

- **BodyParts3D 4.3 bản gọn** (mặc định, đi kèm trong `public/atlas/bp3d43-lite/`, 16 MB, chạy offline và trên Vercel): đủ 3.210 lưới và 3.954 cấu trúc có tên, giản lược còn ~2,0 triệu tam giác (23% bản gốc) bằng meshoptimizer, vị trí lượng tử 16-bit, nén codec meshopt.
- **Atlas nữ — bản gọn** (đi kèm trong `public/atlas/hra-vhf-lite/`, khoảng 20 MB, chạy offline): khoảng 2.440 lưới và 3.000 cấu trúc có tên, giản lược còn khoảng 2,8 triệu tam giác. Khoảng 44% số lưới ghép từ ba nguồn mở dựa trên **cùng một người hiến**, Visible Human Female (NLM), riêng não (Allen) từ một người hiến khác; 56% còn lại (1.374 lưới) phỏng theo atlas nam:
  - **Human Reference Atlas** — [3D Reference Object Library](https://humanatlas.io/3d-reference-library) (HuBMAP, CC BY 4.0): 888 lưới. Tên và mã FMA/UBERON lấy từ bảng crosswalk ASCT+B ↔ 3D, cây phân cấp theo cây nút GLB. Gồm tử cung, cổ tử cung, buồng trứng, vòi tử cung, âm đạo, dây chằng tử cung–buồng trứng, vú (tuyến vú, núm vú, quầng vú, ống và xoang sữa), nội tạng, tim–mạch, mắt, não (Allen), tủy sống, xương chậu, cột sống, khớp gối và da.
  - **Andreassen et al. 2023** — [Đại học Denver](https://digitalcommons.du.edu/visiblehuman/1) (CC BY 4.0, *Scientific Data* 10:34): toàn bộ cơ hông, đùi và cẳng chân (cơ mông, cơ khép, nhóm cơ ụ ngồi, cơ rộng, cơ bụng chân, cơ dép, cơ chày, cơ mác…) và sụn khớp háng–gối–cổ chân. Những xương và dây chằng gối mà HRA đã có thì chỉ lấy bản của HRA, để không vẽ trùng.
  - **BoneHub Visible Human 3D Models** — [Hugging Face](https://huggingface.co/datasets/BoneHub/visible-human-3d-models) (Alavi & Asseln, Đại học Twente, CC BY 4.0, DOI 10.57967/hf/10464): phân đoạn từ CT của chính người hiến này. Lấy sọ, xương hàm dưới, 24 xương sườn, xương ức, xương đòn, xương vai, 16 xương cổ tay, đốt bàn tay, và toàn bộ xương bàn chân (thay cho bản Denver vì BoneHub tách riêng đốt bàn và đốt ngón).
  - **Phỏng theo atlas nam** (`tools/lib/male-template.mjs`, BodyParts3D 4.3, CC BY 4.0): chưa có nguồn mở nào cho cơ đầu–cổ–thân–chi trên, thần kinh ngoại biên và phần lớn mạch máu có tên của nữ. Mỗi xương nam được khớp vào xương nữ tương ứng bằng phép đồng dạng (ICP đối xứng, khoảng 140 xương, RMS trung vị khoảng 2 mm). Mô mềm đi theo xương bằng phép biến dạng trộn (trọng số Gauss theo khoảng cách tới từng xương, σ = 1,5 cm). Thành bụng trước được nới theo da nữ, và mọi thứ được giữ trong lớp da (kiểm tra trong/ngoài bằng số vòng quấn dọc tia, chia nhỏ cạnh dài gần da). Các cấu trúc này có `from: "male"`, mã `…-m`, và có ghi chú trong bảng thông tin. Cơ quan chỉ nam có, hệ thần kinh trung ương, và nội tạng hoặc mạch máu mà atlas nữ đã có thì bỏ qua.
  - **Đăng ký tọa độ**: chân được khớp riêng từng đoạn bằng ICP trên khung chậu, xương đùi, xương chày và xương bánh chè (`tools/lib/vhf-lower-limb.mjs`), với RMS 2,7–5,4 mm. Xương BoneHub được khớp vào cột sống, khung chậu và chân của HRA, với RMS khoảng 1–1,4 mm (`tools/lib/vhf-bonehub.mjs`). Người hiến nằm CT với tay xuôi theo thân, còn da HRA dang tay. Vì vậy mỗi tay được xoay ở vai, khuỷu và cổ tay theo đường giữa cánh tay trong lớp da, rồi tinh chỉnh để xương nằm trong da. Bàn chân và đai vai cũng được xoay và dịch nhẹ cho nằm trong da.
  - Có lớp mới **Cơ quan sinh dục & vú**; nhau thai nằm trong lớp **Thai kỳ** và ẩn mặc định.
- **Quy ước phải, trái** (`src/features/atlas/viewer/orientation.ts`): phải/trái luôn là của người bệnh. Các cạnh hình 3D có chữ R, L, A, P, H, F theo DICOM PS3.3 C.7.6.1.1.1, màu xám mờ, đổi theo góc xoay (nhìn chếch thì chỉ hiện hướng chính) và được in vào ảnh lưu. Nút góc nhìn ghi A/P/L/R thay cho mũi tên. Mặt cắt ngang nhìn từ phía chân lên như CT (phải người bệnh ở bên trái hình, phía trước ở trên), đứng ngang nhìn từ trước, đứng dọc nhìn từ bên trái. Trang *Cài đặt > Quy ước phải, trái* giải thích khác biệt giữa đọc phim (atlas) và soi gương (gương X-quang qua camera, L ở bên trái màn hình); nguồn ghi ở *Giới thiệu*.
- **Bố cục** (kiểu Figma): trái là cột icon (**Thực hành**, **Lớp**, **Cấu trúc**, **Thư viện**, **Mặt cắt**, **Phim**) và trang của mục đang chọn; riêng trang danh sách *Bản thực hành* không có cột icon, vào mô hình bằng mục **Khám phá tự do** (`openSidePage` trong `src/features/atlas/ui/sidebar.ts`), giữa là mô hình, phải là tài khoản, chia sẻ, chế độ và thuộc tính. Nút ở đầu thanh bên thu lại còn cột icon (`setSideMini`, nhớ trong `xr_atlas_side_mini`); `Ctrl` + `\` ẩn hết, chỉ còn mô hình. Tải lại trang vẫn giữ mục đang mở (`xr_atlas_side_page`, theo từng tab trình duyệt). Trên màn hình ≤ 900px, hai bên nằm trong ngăn kéo.
- **Chuột**: kéo trái để xoay, kéo giữa hoặc `Space` + kéo (trong bản thực hành) để di chuyển, lăn để phóng to, bấm phải để mở menu.
- **Chọn giới tính**: hai công tắc **Nam** / **Nữ** (mục **Giới tính**, mặc định Nam) ở đầu mục *Lớp* của sidebar trái; luôn chỉ bật một, tắt Nữ thì về Nam. Nam mở atlas nam đã dùng gần nhất (mặc định BodyParts3D bản gọn), Nữ mở atlas nữ; liên kết `#atlas=hra-vhf-lite` mở thẳng atlas nữ.
- **Giới hạn của atlas nữ**: VHF là một phụ nữ 59 tuổi (giải phẫu sau mãn kinh, của một người). Các cấu trúc phỏng theo nam mang tỷ lệ của nam, chỉ được đặt theo bộ xương nữ, nên không phải giải phẫu thật của người hiến. Bản thân BodyParts3D cũng thiếu cơ thẳng bụng, cơ cắn, cơ thái dương, cơ lưng rộng và phần lớn cơ mặt, nên atlas nữ cũng thiếu các cơ này. Xương ống tay và ngón tay lấy từ mẫu nam, vì CT của BoneHub không đủ vùng khuỷu và các ngón tay đang co. BoneHub không có sụn sườn và xương móng, nên hai phần này cũng lấy từ mẫu nam. Ở chỗ da minh họa của HRA và xương CT không khớp nhau, có thể lộ một chút xương gót, đốt bàn tay ngón cái và một mảng cơ ở nách phải.
- **BodyParts3D 4.3 đầy đủ** (192 MB, 8,6 triệu tam giác) và **Z-Anatomy** (213 MB, thêm dây chằng, bạch huyết, tên Latin) tải trực tuyến từ trang Open Anatomy Atlas khi chọn; cần GPU đời mới.

Tạo lại dữ liệu gọn từ một bản build Open Anatomy Atlas (`index.json` + `meshes*.bin`):

```bash
npm run build:atlas -- --in /đường/dẫn/bp3d43 --out public/atlas/bp3d43-lite --ratio 0.14 --glossary /đường/dẫn/bp3d43/glossary.json
```

Tạo lại atlas nữ từ HRA (`3d-vh-f-united.glb.7z` và `asct-b-3d-models-crosswalk.csv` trong `v2.0/models/` của [hubmapconsortium/ccf-releases](https://github.com/hubmapconsortium/ccf-releases)): mô hình HRA đã cùng hệ trục với atlas (mét, Y lên, mặt trước +Z, trái người bệnh +X) nên chỉ cần tịnh tiến (chân ở y = 0, căn giữa x/z); đỉnh trùng được hàn lại trước khi giản lược.

```bash
7z x 3d-vh-f-united.glb.7z
unzip "Final 3D STL Models-stl.zip"   # tải tay từ https://digitalcommons.du.edu/visiblehuman/1/ (trang có Cloudflare)
git clone https://huggingface.co/datasets/BoneHub/visible-human-3d-models   # cần git-lfs; chỉ dùng CT/Mesh/02_Female
node tools/build-hra-female.mjs --glb 3d-vh-f-united.glb --crosswalk asct-b-3d-models-crosswalk.csv \
  --legs "Final 3D STL Models-stl" \
  --bonehub visible-human-3d-models/CT/Mesh/02_Female \
  --male public/atlas/bp3d43-lite --out /tmp/hra-vhf      # khoảng 5 phút
npm run build:atlas -- --in /tmp/hra-vhf --out public/atlas/hra-vhf-lite --ratio 0.14
```

Bản build gốc có thể lấy bằng `npm run fetch-data:43` trong repo Open Anatomy Atlas, hoặc tải `index.json`, `glossary.json`, `meshes.part0..2.bin` từ `https://cognitionlabsnuc.github.io/open-anatomy-atlas/data/bp3d43/`.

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

## Giao diện di động

- Từ 980px trở xuống: camera/demo lấp đầy chiều cao thực của trình duyệt, xoay dọc ↔ ngang tự cập nhật kích thước canvas 3D.
- Thông số & điều khiển nằm trong sidebar bên phải; mở từ icon thanh trượt ở góc trên, đóng bằng **X**, chạm nền hoặc **Esc**. Desktop giữ bố cục hai cột như cũ.

## Nâng cấp mô hình từ lộ trình huấn luyện X-ray Cam

Đã đối chiếu tài liệu [`docs/XRAY_CAM_TRAINING_ROADMAP.md`](docs/XRAY_CAM_TRAINING_ROADMAP.md) và triển khai các phần phù hợp với web realtime:

- **Giải phẫu liền mạch**: tái cấu trúc `bodyGeometry.ts` (đốt sống + đĩa đệm, sườn/ức/đòn/bả vai/ổ chậu vai, khung chậu, xương dài, khớp gối, bàn chân, bàn tay thô) để cùng độ chi tiết/phong cách mesh BodyParts3D của đầu và tay.
- **Xử lý che khuất & lớp phủ đồng bộ**: vỏ mô mềm 3D cho thân/cổ/chi + viền xanh đồng nhất; bàn tay/đầu dùng cùng màu nền `#04070d`, cùng alpha và viền `#6fb6ff`; mask MediaPipe chỉ tinh chỉnh mép (không còn lớp đen bị chia mảng giữa đầu–tay–thân). Nhãn vẫn dùng hai cột + sắp xếp chống chồng nhãn (label collision avoidance) có sẵn.
- **Xương toàn thân hiện dần theo vùng theo dõi**: bỏ điều kiện chỉ vẽ khi thấy tới bàn chân — ngực/cột sống/cánh tay hiện ngay khi thấy vai–khuỷu–cổ tay, hông kéo theo chậu + cột sống thắt lưng, chân hiện khi thấy gối–mắt cá; vỏ mô mềm và nhãn đi kèm từng phần nên khung hình thân trên (như ảnh chụp webcam thông thường) không còn thiếu bộ xương. Bổ sung nhãn đĩa đệm, xương cụt, tách xương cổ chân–bàn chân–đốt ngón chân và bộ nhãn cổ tay–bàn tay–đốt ngón cho bàn tay thô từ pose.

- **One-Euro filter + sửa độ sâu**: đã có trong `bodyMath.ts`, giữ nguyên và kiểm thử.
- **Bàn tay bám khớp ở mọi FPS**: `updateHand` dùng làm mượt theo thời gian thực (`1 - e^(-63·dt)`, tương đương 0.65/frame ở 60 Hz) thay vì hệ số cố định theo frame; veil bàn tay, điểm landmark và bộ xương tay lấy cùng hệ điểm đã làm mượt, nên khi FPS thấp hoặc vung tay nhanh không còn bàn tay 3D trôi khỏi cổ tay/veil hay bàn tay thô bị vẽ thừa.
- **Detection Score**: thêm `src/features/mirror/tracking/detection.ts` theo công thức trong tài liệu; tích hợp readout, prompt AI và test.
- **Dữ liệu tham chiếu**: tài liệu nguồn lưu tại `docs/XRAY_CAM_TRAINING_ROADMAP.md` (OSSO, SKEL, SMPL-X, TotalSegmentator, BodyParts3D). Các hướng học máy sâu (SMPL-X/OSSO, DensePose, MLP surface→organ, đánh giá MPJPE/IoU trên ground truth) là lộ trình tiếp theo vì cần dataset/weights ngoài phạm vi web hiện tại.

### Kiến trúc nội tạng chuẩn hóa + VLM hai tầng

Đối chiếu [`docs/VLM_ARCHITECTURE_GUIDE.md`](docs/VLM_ARCHITECTURE_GUIDE.md) và đã triển khai:

- **Không gian thân chuẩn hóa (`normalizedAnchor`)**: `OrganDef` dùng `x ∈ [-1, 1]` theo nửa bề rộng thân, `y ∈ [0, 1]` từ vai (0) xuống hông (1), `z ∈ [-1, 1]` theo nửa độ sâu; geometry được đưa về tâm cục bộ rồi scale theo kích thước thân thực đo, không còn neo cm cứng.
- **Vùng bụng + trộn trục cột sống**: thêm `space: "abdomen"` và `spineBlend`; hướng cơ quan được nội suy `Quaternion.slerp(chestQ, pelvisQ, spineBlend)` trong `BodyRig` (ngực bám ngực, bụng uốn theo eo/chậu, bàng quang bám chậu). Thận phải `normalizedAnchor.y = 0.66` thấp hơn thận trái `0.62` (~2 cm theo thân chuẩn).
- **Đo bề rộng thân thật từ silhouette**: thêm MediaPipe **Image Segmenter** (`public/models/selfie_segmenter.tflite`) chạy song song Pose; `src/features/mirror/tracking/silhouette.ts` đo khoảng rộng liên tục tại ngực/eo từ mặt nạ để hiệu chỉnh layout nội tạng (fallback về pose mask / khoảng cách vai). Readout hiển thị `torso width` cm và nguồn đo.
- **VLM hai tầng**: Tầng 1 tracking/hình học 30–60 FPS; Tầng 2 gọi VLM bất đồng bộ (mặc định tự động mỗi 2 giây, tắt/bật trong panel AI) trả JSON đã kiểm tra biên `body_type`, `loose_clothing_detected`, `torsoScaleAdjustment {scaleX, scaleY, scaleZ}`, `overlay_alignment_score`, `correction_hint`, `user_feedback`. Hệ số tay/người từ VLM được áp vào layout nội tạng tham chiếu (`BodyRig.setHabitusScale`), điểm QA hiển thị trong readout/panel AI; không áp scale lên CT/MRI bệnh nhân.
- **Chỉ cơ quan bằng đầu ngón tay**: Layer 1 chọn `OrganDef.id` gần đầu ngón trỏ nhất (`pointerOrganAt`), hiển thị tên cơ quan; khi bật tự động VLM hoặc bấm **Analyze with AI**, VLM nhận `task: "organ"` + `focusOrgan` để thuyết minh cơ quan đó bằng lời (không chẩn đoán). Prompt server có ngữ cảnh `normalized_anchor`/`spine_blend`.

## Pipeline CT/MRI theo từng người (Level C)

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
- Atlas giải phẫu 3D: dữ liệu **BodyParts3D 4.3**, © The Database Center for Life Science, **CC BY 4.0** (bản gọn đã giản lược lưới); định nghĩa/tên Latin từ bảng thuật ngữ **Z-Anatomy** (CC BY-SA 4.0, văn bản từ Wikipedia); giao diện và trình dựng hình dựa trên **Open Anatomy Atlas** (MIT). Chi tiết trong `THIRD-PARTY-NOTICES.md`.
- Ý tưởng & thuật toán shader/dựng cảnh tham chiếu từ mẫu `X-Ray Mirror.html` người dùng cung cấp.

## Giới hạn y khoa

Đây là **công cụ giáo dục / minh hoạ**, không phải thiết bị y tế và không dùng để chẩn đoán. Giải phẫu đầu là bộ dữ liệu 3D của một người trưởng thành; bộ xương thân và **17 nội tạng tham chiếu** là mô hình theo tỉ lệ chuẩn (không phải CT/MRI của người dùng). Khi nạp nghiên cứu CT/MRI, cơ quan là mesh phân đoạn từ chính scan đó, nhưng vẫn phụ thuộc chất lượng ảnh, phiên bản model, landmark đăng ký và tư thế/hô hấp (một CT tĩnh khi nằm không tự động khớp hoàn hảo với người đứng trước camera); số đo thể tích/bbox chỉ là số đo hình học từ labelmap, không phải chẩn đoán bệnh lý. Cả hai mức được co giãn và đặt theo điểm mốc khuôn mặt, bàn tay và 33 điểm cơ thể của camera. Camera RGB không nhìn được vào bên trong cơ thể. `tests/` và pipeline chỉ là nghiên cứu/giáo dục; muốn dùng lâm sàng cần kiểm định pháp lý, luật dữ liệu và đánh giá độc lập. Không dùng cho khám bệnh, phẫu thuật hay điều trị.
