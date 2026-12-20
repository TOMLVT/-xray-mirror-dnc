# Lộ trình Cải tiến Mô hình AI & Dữ liệu cho Dự án X-ray Cam

## 1. Phân tích hiện trạng & Bản chất bài toán
Quan sát từ ảnh demo hiện tại, hệ thống của bạn đã làm rất tốt việc phát hiện các vùng chính (đầu, bàn tay, thân trên) và phủ (overlay) các lớp xương, não, tim, phổi kèm nhãn tiếng Việt. Tuy nhiên, để tiến tới một hệ thống **chuẩn xác theo mô hình học máy (ML-driven)** và có **Detection Score đáng tin cậy**, cần giải quyết 3 vấn đề cốt lõi:

1. **Bản chất vật lý của Camera RGB:** Camera thường không thể nhìn xuyên qua cơ thể để "detect" trực tiếp nội tạng. Do đó, độ chính xác không đến từ việc train YOLO/Object Detection tìm quả tim trên ảnh RGB, mà đến từ **Ước lượng hình thể 3D (3D Human Mesh Recovery)** kết hợp **Ánh xạ giải phẫu học (Anatomical Registration)**.
2. **Tỷ lệ và chiều sâu 3D (Depth & Body Shape):** Hiện tại các lớp phủ dễ bị lệch khi người dùng xoay nghiêng, cúi người hoặc có vóc dáng khác nhau (gầy/mập, vai rộng/hẹp).
3. **Che khuất (Occlusion) & Chồng chéo nhãn:** Khi giơ tay lên gần mặt/vai (như trong ảnh), mô hình cần hiểu thứ tự chiều sâu ($Z$-order) để bàn tay đè lên đúng lớp, đồng thời cần thuật toán tránh chồng chéo nhãn hiển thị ở cạnh phải.

---

## 2. Mô hình cần học những gì? (Kiến trúc Pipeline đề xuất)

Thay vì chỉ dùng 2D Keypoints để dán ảnh (2D Sprite Overlay), bạn nên nâng cấp pipeline học máy theo 4 trụ cột sau:

### A. Học ước lượng Bề mặt & Hình thể 3D (3D Body Shape & Pose Estimation)
Mô hình cần dự đoán không chỉ tọa độ khớp $(x, y, z)$ mà cả **tham số hình dáng cơ thể** ($\beta$ - shape parameters) và **tư thế** ($\theta$ - pose parameters).
* **Mục tiêu học:** Từ 1 khung hình RGB webcam $\rightarrow$ Tái tạo lưới 3D bề mặt cơ thể (ví dụ chuẩn **SMPL-X** gồm thân, mặt và bàn tay).
* **Lợi ích:** Biết chính xác thể tích lồng ngực, độ dày thân người, góc xoay của đầu và xương chậu.

### B. Học ánh xạ từ Bề mặt da sang Cấu trúc bên trong (Surface-to-Organ Mapping)
Đây là bước quan trọng nhất để hệ thống mang tính "học máy giải phẫu" thay vì đặt vị trí cứng (hard-code):
* **Mục tiêu học:** Huấn luyện một mạng hồi quy (Regressor) nhận đầu vào là lưới 3D bề mặt da bên ngoài để dự đoán vị trí, kích thước và độ xoay của khung xương và nội tạng bên trong (dựa trên dữ liệu cặp Da - Xương/Nội tạng từ ảnh chụp cắt lớp CT/DXA).
* **Ví dụ điển hình:** Kiến trúc **OSSO** và **SKEL** (của viện Max Planck) đã chứng minh có thể dự đoán chính xác khung xương 3D bên trong chỉ từ dáng người bên ngoài.

### C. Học phân vùng chi tiết & Xử lý che khuất (DensePose & Occlusion)
* **Mục tiêu học:** Ánh xạ từng pixel trên ảnh RGB vào tọa độ UV của bề mặt cơ thể 3D (DensePose).
* **Lợi ích:** Khi tay che trước ngực hoặc người dùng mặc áo rộng, mô hình biết vùng nào đang bị che khuất để giảm trọng số tin cậy ở vùng đó thay vì vẽ nội tạng bị méo.

### D. Công thức tính Detection Score chính xác hơn
Để hiển thị một **Detection Score** (độ tin cậy) có ý nghĩa thực tế cho từng cơ quan (Tim, Phổi, Não, Xương bàn tay), bạn nên tính điểm tổng hợp theo công thức:

$$S_{organ} = w_1 \cdot S_{vis} + w_2 \cdot S_{reproj} + w_3 \cdot S_{anat}$$

Trong đó:
* $S_{vis} \in [0, 1]$: Độ tin cậy (visibility/confidence) của các điểm mốc (landmarks) neo giữ cơ quan đó (ví dụ: Tim và Phổi phụ thuộc vào 4 điểm vai và hông).
* $S_{reproj} \in [0, 1]$: Độ chính xác chiếu ngược (Reprojection consistency) — đo sai số giữa mô hình 3D chiếu xuống 2D và đường viền cơ thể (silhouette/segmentation mask) thực tế trên camera.
* $S_{anat} \in [0, 1]$: Hệ số hợp lệ giải phẫu (ví dụ: nếu góc xoay người quá lớn hoặc bị che khuất $>50\%$, điểm này sẽ giảm tương ứng).
* $w_1, w_2, w_3$: Các trọng số tùy chỉnh (với $w_1 + w_2 + w_3 = 1$).

---

## 3. Kho Tài liệu, Mã nguồn mở & Bộ Dữ liệu (Datasets)

Dưới đây là các nguồn dữ liệu và mô hình chuẩn khoa học để bạn nghiên cứu và tích hợp vào dự án:

### Nhóm 1: Suy luận Xương & Giải phẫu từ bề mặt cơ thể (Cốt lõi cho X-ray Cam)
1. **OSSO (Obtaining Skeletal Shape from Outside - CVPR 2022)**
   * **Mô tả:** Mô hình học máy suy luận trực tiếp bộ xương 3D chuẩn giải phẫu nằm bên trong từ hình dáng cơ thể 3D bên ngoài (SMPL/STAR), được huấn luyện trên hàng nghìn ảnh chụp DXA.
   * **GitHub:** [https://github.com/MarilynKeller/OSSO](https://github.com/MarilynKeller/OSSO)
   * **Paper (PDF):** [https://openaccess.thecvf.com/content/CVPR2022/papers/Keller_OSSO_Obtaining_Skeletal_Shape_From_Outside_CVPR_2022_paper.pdf](https://openaccess.thecvf.com/content/CVPR2022/papers/Keller_OSSO_Obtaining_Skeletal_Shape_From_Outside_CVPR_2022_paper.pdf)
2. **SKEL (SIGGRAPH Asia 2023)**
   * **Mô tả:** Phiên bản nâng cấp của OSSO, cho phép gắn khớp (rigging) và chuyển động bộ xương đồng bộ theo da theo thời gian thực.

### Nhóm 2: Dữ liệu 3D Nội tạng & Giải phẫu học (Ground Truth Assets)
1. **TotalSegmentator (Dataset & Tool)**
   * **Mô tả:** Bộ dữ liệu phân đoạn 3D y khoa mở lớn nhất hiện nay với hơn 1.200 ảnh chụp CT toàn thân, phân nhãn chi tiết **104+ cấu trúc giải phẫu** (27 cơ quan nội tạng, 59 xương, 10 nhóm cơ, 8 mạch máu). Bạn có thể trích xuất tỷ lệ vị trí tương đối giữa các cơ quan từ đây để làm dữ liệu huấn luyện (Anatomical Prior).
   * **GitHub:** [https://github.com/wasserth/totalsegmentator](https://github.com/wasserth/totalsegmentator)
2. **BodyParts3D / Anatomography**
   * **Mô tả:** Kho mô hình 3D Mesh (.obj) chuẩn giải phẫu y khoa của toàn bộ cơ thể người (từng thùy não, buồng tim, phổi, xương sườn, đốt ngón tay...), có sẵn cấu trúc cây phân cấp giải phẫu. Rất phù hợp để thay thế các ảnh 2D và gắn vào bộ xương 3D.
   * **Trang chủ:** [https://lifesciencedb.jp/bp3d/?lng=en](https://lifesciencedb.jp/bp3d/?lng=en)
   * **Tải dữ liệu Mesh:** [https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)
   * **Bản tổng hợp sạch trên Zenodo:** [https://zenodo.org/records/22727173](https://zenodo.org/records/22727173)

### Nhóm 3: Mô hình Ước lượng 3D Toàn thân, Mặt & Tay (Real-time & Tracking)
1. **SMPL-X (Expressive Body Model)**
   * **Mô tả:** Mô hình 3D thống nhất cho cả Thân (Body), Khuôn mặt (FLAME) và Bàn tay (MANO) với 10.475 đỉnh và 54 khớp. Là tiêu chuẩn vàng để gắn nội tạng 3D vào bên trong.
   * **GitHub:** [https://github.com/vchoutas/smplx](https://github.com/vchoutas/smplx)
   * **Code ước lượng từ 1 ảnh (SMPLify-X):** [https://github.com/vchoutas/smplify-x](https://github.com/vchoutas/smplify-x)
2. **MediaPipe Holistic / Pose Landmarker (Google)**
   * **Mô tả:** Nếu bạn cần chạy mượt 30-60 FPS trên webcam/web (Three.js / WebGL) không cần GPU mạnh, hãy dùng MediaPipe World Landmarks (tọa độ 3D tính bằng mét) làm bộ khung dẫn động cho các mô hình 3D lấy từ BodyParts3D.

---

## 4. Lộ trình thực hiện khuyến nghị (Action Plan)

1. **Giai đoạn 1 (Cải thiện ngay độ chính xác hiển thị & UI):**
   * Chuyển từ overlay 2D sang **3D Mesh** (tải từ *BodyParts3D*) render qua Three.js / Unity / OpenGL, đồng bộ góc xoay (Quaternion) từ 3D Pose Landmarks.
   * Thêm bộ lọc làm mượt chuyển động (**One Euro Filter** hoặc **Kalman Filter**) để các cơ quan không bị rung giật (jitter) và giữ ổn định Detection Score.
   * Áp dụng thuật toán **Label Collision Avoidance** (đẩy nhãn ra xa nhau theo trục Y) để xử lý tình trạng chữ đè lên nhau ở khu vực bàn tay và đầu.
2. **Giai đoạn 2 (Tích hợp Học máy nâng cao):**
   * Dùng dữ liệu từ *TotalSegmentator* tính toán ma trận tỷ lệ vị trí nội tạng theo giới tính và tỷ lệ khung xương (chiều rộng vai / chiều dài thân).
   * Tích hợp mô hình ước lượng 3D Mesh nhẹ (hoặc fine-tune một mạng MLP nhỏ ánh xạ từ 33 điểm MediaPipe 3D sang tham số hình thể SMPL) để tự động co giãn lồng ngực, tim, phổi khớp với từng người dùng.
3. **Giai đoạn 3 (Đánh giá mô hình):**
   * Đo lường độ chính xác bằng chỉ số **MPJPE** (Mean Per Joint Position Error) cho khung xương 3D và **IoU** (Intersection over Union) khi chiếu mô hình lên ảnh ground-truth.