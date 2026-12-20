# Đặc tả Trang Thống kê & Đánh giá Độ chính xác (X-ray Cam Analytics Dashboard)

Tài liệu này thiết kế cấu trúc dữ liệu, công thức tính toán, ngưỡng đánh giá và bố cục giao diện cho **Trang Thống kê Độ chính xác** của dự án X-ray Cam. Trang này phục vụ hai mục đích: theo dõi chất lượng bám (tracking) theo thời gian thực và xuất số liệu chuẩn khoa học cho báo cáo/so sánh phiên bản (benchmark).

---

## 1. Hệ thống 5 Nhóm Chỉ số Đánh giá (Core Metrics)

### Nhóm 1: Độ tin cậy Nhận diện (Detection & Tracking Confidence)
* **Pose Detection Score ($S_{det}$):** Xác suất mô hình phát hiện được cơ thể người trong khung hình, giá trị trong khoảng $[0, 1]$.
* **Landmark Visibility ($S_{vis}$):** Trung bình độ rõ nét của các khớp neo chính (vai trái/phải, hông trái/phải, mũi/tai).
* **Composite Organ Score ($S_{organ}$):** Điểm tin cậy tổng hợp cho từng cơ quan:
  $$S_{organ} = w_1 \cdot S_{vis} + w_2 \cdot S_{reproj} + w_3 \cdot S_{contain}$$
  *(Với $w_1 + w_2 + w_3 = 1$, ví dụ: $w_1 = 0.4, w_2 = 0.3, w_3 = 0.3$)*

### Nhóm 2: Độ chính xác Khung xương (Pose & Skeletal Accuracy)
* **PCK@0.2 (Percentage of Correct Keypoints):** Tỷ lệ khớp dự đoán nằm trong bán kính sai số cho phép ($20\%$ chiều dài thân) so với nhãn chuẩn (ground-truth).
* **MPJPE (Mean Per Joint Position Error):** Sai số vị trí 3D trung bình trên toàn bộ $N$ khớp (đơn vị: $\text{mm}$):
  $$\text{MPJPE} = \frac{1}{N} \sum_{i=1}^{N} \| \hat{P}_i - P_i \|_2$$
* **Reprojection Error ($E_{reproj}$):** Khoảng cách tính bằng $\text{pixel}$ giữa tọa độ khớp 3D chiếu xuống 2D và tọa độ khớp 2D đo trực tiếp trên ảnh.

### Nhóm 3: Độ khớp Giải phẫu & Không gian (Anatomical Alignment)
* **Torso Containment Rate ($R_{contain}$):** Tỷ lệ diện tích nội tạng nằm gọn bên trong mặt nạ cơ thể (Body Segmentation Mask):
  $$R_{contain} = \frac{A_{\text{organ} \cap \text{mask}}}{A_{\text{organ}}} \times 100\%$$
* **Torso / Ribcage IoU (Intersection over Union):** Độ chồng khít giữa vùng chiếu khung xương sườn 3D và vùng lồng ngực thực tế:
  $$\text{IoU} = \frac{A_{\text{pred}} \cap A_{\text{gt}}}{A_{\text{pred}} \cup A_{\text{gt}}}$$
* **VLM Overlay Alignment Score ($S_{vlm}$):** Điểm đánh giá chéo từ mô hình AI đa phương thức (0–100) kiểm tra xem nội tạng có bị lệch khỏi vị trí giải phẫu không.

### Nhóm 4: Độ ổn định Theo thời gian (Temporal Stability)
* **Static Jitter ($J$):** Độ rung lắc trung bình của các khớp neo khi người dùng đứng yên (đơn vị: $\text{px/frame}$):
  $$J = \frac{1}{T - 1} \sum_{t=2}^{T} \| p_t - p_{t-1} \|_2$$
* **Occlusion Recovery Time ($T_{rec}$):** Thời gian (tính bằng $\text{ms}$) để hệ thống ổn định lại vị trí nội tạng sau khi bị tay hoặc vật thể che khuất.

### Nhóm 5: Hiệu năng & Đồng bộ Thời gian thực (Real-time Sync)
* **FPS (Frames Per Second):** Số khung hình xử lý và render mỗi giây.
* **End-to-End Latency ($L_{e2e}$):** Tổng thời gian từ lúc lấy frame camera đến khi vẽ xong lớp X-ray lên canvas (đơn vị: $\text{ms}$):
  $$L_{e2e} = t_{\text{capture}} + t_{\text{inference}} + t_{\text{render}}$$
* **Motion Lag:** Độ trễ bám đuổi (tính bằng $\text{pixel}$) giữa thân người thật và khung xương khi di chuyển ngang nhanh.

---

## 2. Bảng Ngưỡng Đánh giá (Grading & Alert Thresholds)

Dùng bảng này để gắn màu trạng thái trên giao diện thống kê (**Xanh lá**: Tốt, **Vàng**: Cảnh báo, **Đỏ**: Cần tối ưu).

| Chỉ số | Đơn vị | Tốt (Pass) | Trung bình (Warn) | Kém (Fail) |
| :--- | :---: | :---: | :---: | :---: |
| **Detection Score** | $\%$ | $\ge 90\%$ | $75\% - 89\%$ | $< 75\%$ |
| **Torso Containment Rate** | $\%$ | $\ge 98\%$ | $92\% - 97\%$ | $< 92\%$ |
| **Torso IoU** | $0 - 1$ | $\ge 0.85$ | $0.70 - 0.84$ | $< 0.70$ |
| **Reprojection Error** | $\text{px}$ | $\le 8\text{ px}$ | $9 - 18\text{ px}$ | $> 18\text{ px}$ |
| **Static Jitter** | $\text{px/frame}$ | $\le 1.5\text{ px}$ | $1.6 - 3.5\text{ px}$ | $> 3.5\text{ px}$ |
| **End-to-End Latency** | $\text{ms}$ | $\le 33\text{ ms}$ | $34 - 55\text{ ms}$ | $> 55\text{ ms}$ |
| **FPS** | $\text{fps}$ | $\ge 30$ | $20 - 29$ | $< 20$ |

---

## 3. Cấu trúc Dữ liệu TypeScript (Telemetry Schema)

Sử dụng interface này để thu thập dữ liệu từng khung hình (ring buffer 300 frames gần nhất) và tổng hợp thành báo cáo phiên đo (Session Summary).

```ts
export interface FrameMetrics {
  timestamp: number;
  fps: number;
  latencyMs: {
    inference: number;
    render: number;
    total: number;
  };
  pose: {
    detectionScore: number;      // 0..1
    avgVisibility: number;       // 0..1
    reprojectionErrorPx: number; // pixel
    jitterPx: number;            // pixel/frame
  };
  anatomy: {
    torsoContainmentRate: number; // 0..100 (%)
    torsoIoU: number;             // 0..1
    vlmAlignmentScore?: number;   // 0..100 (cập nhật mỗi 2s)
  };
  organScores: Record<string, {
    confidence: number;           // 0..1
    isOccluded: boolean;
    inBounds: boolean;
  }>;
}

export interface BenchmarkSessionSummary {
  sessionId: string;
  modelVersion: string;           // VD: "v2.0-normalized-torso"
  durationSec: number;
  totalFrames: number;
  averages: {
    detectionScore: number;
    containmentRate: number;
    torsoIoU: number;
    jitterPx: number;
    latencyTotalMs: number;
    fps: number;
  };
  p95LatencyMs: number;           // Phân vị thứ 95 độ trễ
  occlusionEventsCount: number;
}
```

---

## 4. Thiết kế Bố cục Trang Thống kê (UI/UX Layout)

Chia trang thống kê (`/analytics` hoặc tab **Metrics Dashboard**) thành 4 khu vực rõ ràng:

1. **Hàng 1 — KPI Summary Cards (4 thẻ lớn trên cùng):**
   * **Overall Accuracy Score:** Điểm tổng hợp hệ thống (0–100%).
   * **Anatomical Containment:** Tỷ lệ nội tạng nằm gọn trong cơ thể (%).
   * **Tracking Stability (Jitter):** Độ rung trung bình ($\text{px}$).
   * **Real-time Latency & FPS:** Độ trễ ($\text{ms}$) và tốc độ khung hình.
2. **Hàng 2 — Biểu đồ Theo thời gian (Real-time Line Charts):**
   * *Biểu đồ trái:* Đường biến thiên của `Detection Score` và `Containment Rate` theo thời gian.
   * *Biểu đồ phải:* Biểu đồ phân tách độ trễ (`Inference Time` vs `Render Time`) để biết nút thắt cổ chai nằm ở AI hay Three.js.
3. **Hàng 3 — Bảng Chi tiết Theo từng Cơ quan (Organ-by-Organ Breakdown):**
   * Liệt kê từng cơ quan (`heart`, `lung_left`, `liver`, `kidney_right`...) kèm các cột: *Hệ cơ quan*, *Confidence Score*, *Trạng thái che khuất (Occluded)*, *Nằm trong mask (In-bounds)* và *Ghi chú hiệu chỉnh*.
4. **Hàng 4 — Thanh Công cụ Benchmark & Xuất Báo cáo (Action Bar):**
   * Nút **Start / Stop Recording Benchmark (30s):** Ghi lại dữ liệu chuẩn hóa trong 30 giây (đứng yên 10s, xoay nghiêng 10s, giơ tay che ngực 10s).
   * Nút **Compare Versions:** Tải lên file JSON của phiên bản cũ (tọa độ `cm` cố định) để vẽ biểu đồ so sánh trực tiếp với phiên bản mới (tọa độ chuẩn hóa).
   * Nút **Export CSV / JSON / Markdown Table:** Xuất thẳng bảng số liệu để dán vào báo cáo hoặc luận văn.