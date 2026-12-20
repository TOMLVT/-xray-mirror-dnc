from pathlib import Path

import pypandoc



content = r"""# X-MIRRO — Full Human Anatomy AI \& Patient-Specific Organ Visualization

\*\*Tài liệu:\*\* Research Blueprint bổ sung cho X-Mirro  

\*\*Phạm vi:\*\* Toàn thân — nội tạng, hệ xương, mạch máu, đường thở và mô mềm  

\*\*Mục tiêu:\*\* Từ skeleton-only visualization tiến tới mô hình giải phẫu 3D nhiều hệ cơ quan, có thể hiển thị trong AR và căn chỉnh theo từng người khi có dữ liệu hình ảnh y khoa phù hợp.  

\*\*Loại tài liệu:\*\* Hướng dẫn nghiên cứu/thực nghiệm, không phải hướng dẫn chẩn đoán hoặc điều trị.



\---



\## 0. Mục tiêu và giới hạn quan trọng



X-Mirro hiện hiển thị khung xương. Giai đoạn tiếp theo cần bổ sung các cấu trúc giải phẫu bên trong:



\- Tim và các buồng tim/cấu trúc mạch lớn khi có phương thức ảnh phù hợp.

\- Hai phổi, thùy phổi, khí quản và phế quản.

\- Gan, túi mật, lách, tụy.

\- Hai thận, tuyến thượng thận.

\- Dạ dày, ruột non, đại tràng.

\- Bàng quang và cơ quan vùng chậu.

\- Động mạch chủ, tĩnh mạch chủ, mạch máu được hỗ trợ bởi dataset/model.

\- Cơ, mô mềm, mỡ dưới da và các cấu trúc khác nếu có dữ liệu/nhãn phù hợp.



\*\*Có hai mức sản phẩm khác nhau:\*\*



1\. \*\*Anatomy educational mode:\*\* mô hình cơ thể tham chiếu, tỷ lệ giải phẫu tiêu chuẩn, có thể xoay và ẩn/hiện từng hệ cơ quan. Đây là mô hình minh họa, không đại diện chính xác giải phẫu của một người cụ thể.

2\. \*\*Patient-specific mode:\*\* dựng cơ quan từ CT/MRI của chính người đó, giữ geometry và tọa độ bệnh nhân, sau đó đăng ký với bề mặt cơ thể/camera. Đây mới là hướng có thể nghiên cứu việc “khớp với người”.



Không có CT/MRI của người đang được quét thì camera RGB thông thường \*\*không nhìn xuyên cơ thể để xác định vị trí, kích thước, hình dạng thật của tim, gan, phổi hay khối u\*\*. Mô hình ước lượng theo chiều cao, cân nặng, dáng người hoặc skeleton chỉ là prior/ước lượng, không phải phép đo nội tạng.



Không được trình bày mô hình generic như thể đó là giải phẫu cá nhân đã được xác minh.



\---



\## 1. Kiến trúc tổng thể đề xuất



```text

&#x20;                   X-MIRRO INPUT

&#x20;       ┌────────────────────────────────────┐

&#x20;       │ RGB Camera / Depth / Body Tracking │

&#x20;       │ Patient CT / MRI / DICOM / NIfTI   │

&#x20;       │ Height / Posture / Clinical Data  │

&#x20;       └────────────────────────────────────┘

&#x20;                        │

&#x20;         ┌──────────────┴──────────────┐

&#x20;         │                             │

&#x20; BODY \& POSE TRACKING           MEDICAL IMAGE PIPELINE

&#x20; - body landmarks               - DICOM/NIfTI validation

&#x20; - surface/depth                - orientation/spacing

&#x20; - skeleton pose                - organ segmentation

&#x20; - body surface                 - measurements/3D masks

&#x20;         │                             │

&#x20;         │                    ┌────────┴──────────┐

&#x20;         │                    │                   │

&#x20;         │              CT segmentation     MRI segmentation

&#x20;         │              TotalSegmentator    TotalSegmentator MR

&#x20;         │              MONAI / nnU-Net     task-specific models

&#x20;         │                    │                   │

&#x20;         │                    └────────┬──────────┘

&#x20;         │                             │

&#x20;         │                    PATIENT 3D ANATOMY

&#x20;         │                    - organ labelmaps

&#x20;         │                    - surfaces/meshes

&#x20;         │                    - physical coordinates

&#x20;         │                    - measurements

&#x20;         │                             │

&#x20;         └──────────────┬──────────────┘

&#x20;                        │

&#x20;               SPATIAL REGISTRATION

&#x20;               - patient coordinate

&#x20;               - body surface alignment

&#x20;               - camera/world transform

&#x20;               - uncertainty \& tracking quality

&#x20;                        │

&#x20;               MULTI-ORGAN SCENE GRAPH

&#x20;               - organ hierarchy

&#x20;               - visibility/materials

&#x20;               - parent/child relations

&#x20;               - metadata and provenance

&#x20;                        │

&#x20;                X-MIRRO AR / MR UI

&#x20;               - skeleton + organs

&#x20;               - layer toggles

&#x20;               - labels and measurements

&#x20;               - confidence/limitations

&#x20;               - physician/research review

```



\### Nguyên tắc kiến trúc



\- Medical image model tạo segmentation từ CT/MRI.

\- Geometry pipeline chuyển segmentation thành bề mặt 3D, không làm mất tọa độ bệnh nhân.

\- Camera tracking chỉ cung cấp pose/bề mặt nhìn thấy.

\- Registration nối hệ tọa độ của dữ liệu y khoa với hệ tọa độ AR.

\- Scene renderer hiển thị đúng transform, scale, orientation và trạng thái chất lượng tracking.

\- Không để LLM tự bịa vị trí hoặc kích thước cơ quan. Mọi số đo phải truy nguyên về voxel geometry và mask.



\---



\## 2. Dataset và nguồn dữ liệu chính thức



\### 2.1 Nguồn ưu tiên: TotalSegmentator



\*\*Repository:\*\* https://github.com/wasserth/TotalSegmentator



TotalSegmentator là lựa chọn thực tế nhất để bắt đầu. Repository công bố mô hình phân đoạn nhiều cấu trúc giải phẫu trên CT và MR. Bản CT có task chính với hơn 100 cấu trúc; README hiện mô tả 117 lớp chính cho task `total`. Bản MR `total\_mr` có các lớp riêng. Danh sách task và class có thể thay đổi theo version, vì vậy phải khóa version và đọc class details trước khi dùng.



Nguồn dữ liệu công bố kèm project:



\- CT dataset: https://doi.org/10.5281/zenodo.6802613

\- MR dataset: https://zenodo.org/doi/10.5281/zenodo.11367004

\- 3D Slicer extension: https://github.com/lassoan/SlicerTotalSegmentator

\- Bài báo: https://doi.org/10.1148/ryai.230024

\- Preprint: https://arxiv.org/abs/2208.05868



Các cấu trúc được hỗ trợ phụ thuộc task/model và modality. Đừng mặc định mọi cơ quan có cùng chất lượng trên mọi CT/MRI protocol. Đọc class list, model weights, license, citation và intended use của phiên bản cụ thể.



\### 2.2 AMOS — đa cơ quan bụng CT và MRI



\- Project: https://amos22.grand-challenge.org/

\- Paper: https://arxiv.org/abs/2206.08023

\- Dataset: https://doi.org/10.5281/zenodo.7262581



AMOS cung cấp 500 CT và 100 MRI, với annotation voxel-level cho 15 cơ quan bụng. Phù hợp nghiên cứu gan, thận, lách, tụy và các cơ quan bụng theo nhãn của dataset. Đây không phải dataset toàn bộ nội tạng cơ thể và không thay thế dataset tim/phổi.



\### 2.3 AbdomenCT-1K



\- Benchmark: https://abdomenct-1k-semi-supervised-learning.grand-challenge.org/Home/

\- Zenodo Part 1: https://zenodo.org/records/5903099

\- Zenodo Part 2: https://zenodo.org/records/5903846

\- Paper DOI: https://doi.org/10.1109/TPAMI.2021.3100536



Dùng để nghiên cứu segmentation cơ quan bụng và semi-supervised learning. Kiểm tra thành phần, nhãn, split và điều khoản từng phần trước khi ghép dữ liệu.



\### 2.4 Medical Segmentation Decathlon (MSD)



\- Data portal: https://medicaldecathlon.com/dataaws/

\- Paper: https://arxiv.org/abs/1902.09063



Các task có liên quan:

\- Task02 Heart — cấu trúc tim theo định nghĩa task.

\- Task03 Liver — gan.

\- Task06 Lung — phổi/tổn thương theo nhãn task.

\- Task07 Pancreas — tụy.

\- Task08 HepaticVessel — mạch máu gan.

\- Task09 Spleen — lách.



MSD là các task riêng, không phải một bộ whole-body scan có tất cả cơ quan cùng lúc. Cần kiểm tra label definition của từng task.



\### 2.5 BTCV / Synapse Multi-organ Abdomen



\- Synapse challenge/data: https://www.synapse.org/#!Synapse:syn3193805

\- Paper tham khảo: https://doi.org/10.1109/TMI.2018.2806309



Dùng cho segmentation đa cơ quan bụng, theo điều kiện đăng ký/truy cập của nguồn. Nhãn thường bao gồm các cấu trúc như gan, lách, thận, túi mật, thực quản, dạ dày, động mạch chủ, tĩnh mạch chủ, tụy và một số cấu trúc khác; xác minh chính xác theo phiên bản dataset.



\### 2.6 KiTS — thận, u thận và cấu trúc liên quan



\- Project: https://kits-challenge.org/

\- Dataset/paper: https://github.com/neheller/kits19



Dùng cho nghiên cứu thận và tổn thương thận theo nhãn challenge. Không coi đây là dataset segmentation toàn bộ cơ thể.



\### 2.7 TCIA — kho ảnh y khoa



\- Portal: https://www.cancerimagingarchive.net/

\- API/documentation: https://www.cancerimagingarchive.net/access-data/



TCIA có nhiều collection CT/MRI theo bệnh và cơ quan. Mỗi collection có điều kiện truy cập, license, de-identification, metadata và nhãn riêng. Chọn collection theo câu hỏi nghiên cứu, không tải tràn lan hoặc giả định tất cả đều có mask.



\### 2.8 Nguồn bổ sung cho giải phẫu tham chiếu



\- BodyParts3D / Anatomography: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/

\- Z-Anatomy: https://www.z-anatomy.com/

\- 3D Slicer Sample Data: https://slicer.readthedocs.io/

\- NIH 3D: https://3d.nih.gov/



Các nguồn này hữu ích cho mô hình giáo dục, ontology hoặc tham chiếu hình học. Kiểm tra license, attribution và tính phù hợp trước khi đưa vào sản phẩm. Mô hình giải phẫu chuẩn không thể thay thế ảnh bệnh nhân cụ thể.



\---



\## 3. Chọn model nào để chạy trước?



\### 3.1 Khuyến nghị: TotalSegmentator làm baseline toàn thân



Lý do:



\- Có pretrained model, không cần huấn luyện từ đầu để có demo đầu tiên.

\- Hỗ trợ nhiều cấu trúc trên CT.

\- Có task MR riêng.

\- Có tích hợp 3D Slicer.

\- Có thể xuất labelmap để dựng mesh và đo thể tích.



Đây là công cụ nghiên cứu segmentation, không phải thiết bị chẩn đoán được xác nhận cho mọi use case. README của dự án nêu rõ không dành cho clinical use như một medical device độc lập.



\### 3.2 Mô hình chuyên biệt để nghiên cứu tiếp



| Nhóm | Baseline/công cụ | Nguồn |

|---|---|---|

| Nhiều cơ quan CT | TotalSegmentator | https://github.com/wasserth/TotalSegmentator |

| Nhiều cơ quan MRI | TotalSegmentator `total\_mr`, AMOS MRI | Các nguồn ở mục 2 |

| Tim | MSD Task02 Heart; model chuyên biệt theo cấu trúc | https://medicaldecathlon.com/dataaws/ |

| Gan | MSD Task03 Liver; AMOS; AbdomenCT-1K | Các nguồn ở mục 2 |

| Phổi | MSD Task06 Lung; TotalSegmentator lung classes | Các nguồn ở mục 2 |

| Tụy | MSD Task07 Pancreas; AMOS | Các nguồn ở mục 2 |

| Mạch máu gan | MSD Task08 HepaticVessel | https://medicaldecathlon.com/dataaws/ |

| Thận | AMOS, BTCV, KiTS | Các nguồn ở mục 2 |

| Pipeline custom | nnU-Net v2 / MONAI | https://github.com/MIC-DKFZ/nnUNet ; https://monai.io/ |



\*\*Đừng train một mô hình mới cho từng cơ quan ngay lập tức.\*\* Trước tiên chạy TotalSegmentator trên CT nghiên cứu phù hợp, xem organ coverage, đo lỗi, rồi xác định cơ quan nào cần model chuyên biệt.



\---



\## 4. Cài đặt và chạy inference nhanh



Các lệnh dưới đây là ví dụ cho Linux/Kubuntu. Cài PyTorch theo đúng GPU/driver/CUDA từ https://pytorch.org/get-started/locally/ trước khi cài package. Kiểm tra README TotalSegmentator vì requirements và CLI có thể thay đổi theo release.



\### 4.1 Tạo môi trường



```bash

mkdir -p \~/Workspace/x-mirro-organs

cd \~/Workspace/x-mirro-organs



python3 -m venv .venv

source .venv/bin/activate

python -m pip install --upgrade pip setuptools wheel

```



Cài PyTorch theo trang chính thức, sau đó:



```bash

pip install TotalSegmentator nibabel SimpleITK pydicom

pip install numpy scipy scikit-image pandas matplotlib

```



Kiểm tra:



```bash

python - <<'PY'

import torch

print("torch:", torch.\_\_version\_\_)

print("cuda:", torch.cuda.is\_available())

if torch.cuda.is\_available():

&#x20;   print(torch.cuda.get\_device\_name(0))

PY



TotalSegmentator --help

```



\### 4.2 Chạy CT



```bash

TotalSegmentator \\

&#x20; -i /path/to/patient\_ct.nii.gz \\

&#x20; -o ./outputs/ct\_organs

```



Kết quả là các segmentation mask theo cấu trúc/task mà model hỗ trợ. Dùng file CT của cùng bệnh nhân, không dùng một CT mẫu để tuyên bố nội tạng khớp với người đang đứng trước camera.



\### 4.3 Chạy task MR



```bash

TotalSegmentator \\

&#x20; -i /path/to/patient\_mri.nii.gz \\

&#x20; -o ./outputs/mr\_organs \\

&#x20; --task total\_mr

```



Không mặc định CT model và MR model có cùng lớp hoặc cùng độ chính xác. Kiểm tra danh sách class của task đang chạy.



\### 4.4 Kiểm tra đầu ra



\- Mở ảnh gốc và segmentation trong 3D Slicer.

\- Bật/tắt từng label.

\- Kiểm tra axial, coronal, sagittal.

\- Xác nhận mask nằm đúng trên ảnh.

\- Kiểm tra left/right, spacing, orientation, affine.

\- Kiểm tra các cơ quan bị thiếu, mask rò rỉ hoặc nhầm cấu trúc.

\- Ghi lại model version, task, command, input hash và thời gian inference.



\---



\## 5. Xây dựng organ registry cho X-Mirro



Không hardcode màu, tên, transform hoặc kích thước ở nhiều nơi trong frontend. Tạo một registry thống nhất.



Ví dụ schema minh họa:



```json

{

&#x20; "organ\_id": "liver",

&#x20; "display\_name": "Gan",

&#x20; "system": "digestive",

&#x20; "laterality": "midline\_right\_dominant",

&#x20; "source\_modality": "CT",

&#x20; "segmentation\_label": "liver",

&#x20; "mesh\_uri": "patient-study/meshes/liver.glb",

&#x20; "mask\_uri": "patient-study/masks/liver.nii.gz",

&#x20; "coordinate\_system": "DICOM\_LPS",

&#x20; "transform\_id": "patient\_to\_ar",

&#x20; "measurements": {

&#x20;   "volume\_ml": null,

&#x20;   "bbox\_mm": null

&#x20; },

&#x20; "provenance": {

&#x20;   "model": "TotalSegmentator",

&#x20;   "model\_version": "PIN\_VERSION",

&#x20;   "review\_status": "unreviewed"

&#x20; },

&#x20; "display": {

&#x20;   "visible": true,

&#x20;   "opacity": 0.65

&#x20; }

}

```



Đây là schema ví dụ. Không được điền số đo, confidence hoặc transform giả. `mesh\_uri` và `mask\_uri` phải trỏ tới artifact thực đã tạo.



\### Nhóm hệ cơ quan gợi ý



| Hệ | Cấu trúc ưu tiên |

|---|---|

| Hô hấp | Phổi phải/trái, thùy phổi nếu model hỗ trợ, khí quản, phế quản |

| Tuần hoàn | Tim, động mạch chủ, tĩnh mạch chủ và mạch lớn có mask |

| Tiêu hóa | Gan, túi mật, dạ dày, tụy, lách, ruột |

| Tiết niệu | Thận phải/trái, tuyến thượng thận, niệu quản/bàng quang nếu có |

| Cơ xương | Xương, cột sống, cơ và mô mềm theo nhãn model |

| Thần kinh | Não và cấu trúc thần kinh theo modality/model phù hợp |



Không phải tất cả cấu trúc đều được hỗ trợ bởi cùng một task hoặc có thể nhìn rõ trên cùng một CT protocol.



\---



\## 6. Từ segmentation mask sang mô hình 3D



\### Pipeline



```text

CT/MRI volume

&#x20;   ↓

Segmentation labelmap (NIfTI)

&#x20;   ↓

Geometry validation (affine, spacing, orientation)

&#x20;   ↓

Per-organ binary mask

&#x20;   ↓

Surface extraction (marching cubes / Slicer)

&#x20;   ↓

Mesh cleanup for rendering

&#x20;   ↓

Export GLB/GLTF

&#x20;   ↓

Organ registry + patient transform

&#x20;   ↓

AR renderer

```



\### Quy tắc bắt buộc



1\. Giữ NIfTI labelmap là nguồn dữ liệu gốc để đo lường.

2\. Tách mask theo label ID/name đã xác minh.

3\. Dùng affine/spacing để đưa mesh sang đơn vị mm và đúng patient coordinate.

4\. Chuyển hệ tọa độ LPS/RAS/Unity/AR một cách tường minh.

5\. Mesh smoothing/decimation chỉ phục vụ hiển thị; không ghi đè mask gốc.

6\. Ghi transform và nguồn dữ liệu cạnh từng mesh.

7\. Kiểm tra mesh overlay lại trên ảnh CT/MRI gốc.

8\. Không dùng mesh đã đổi scale/đặt lại origin mà không cập nhật metadata transform.



\### Công cụ gợi ý



\- 3D Slicer: https://www.slicer.org/

\- VTK: https://vtk.org/

\- SimpleITK: https://simpleitk.org/

\- NiBabel: https://nipy.org/nibabel/

\- MONAI: https://monai.io/

\- glTF: https://www.khronos.org/gltf/



3D Slicer nên là công cụ QA đầu tiên trước khi tự viết toàn bộ mesh pipeline.



\---



\## 7. Làm sao để nội tạng khớp đúng với người?



Đây là phần quan trọng nhất của yêu cầu X-Mirro.



\### 7.1 Ba mức độ khớp



\*\*Level A — Generic educational anatomy\*\*



\- Dùng một mô hình người tham chiếu.

\- Hiển thị cơ quan theo tỷ lệ giải phẫu chuẩn.

\- Skeleton/pose tracking chỉ điều chỉnh tư thế tổng thể.

\- Không tuyên bố là hình dạng, kích thước hoặc vị trí nội tạng thật của người đang quét.



Phù hợp demo giáo dục và prototype UI.



\*\*Level B — Anthropometric estimate\*\*



\- Dùng chiều cao, vóc dáng, bề mặt cơ thể và các phép đo ngoài da để chọn/scale mô hình tham chiếu.

\- Có thể cải thiện tỷ lệ hiển thị.

\- Không đủ để xác định chính xác vị trí, kích thước hoặc bệnh lý của nội tạng.

\- Phải ghi nhãn “estimated anatomy”.



Phù hợp mô phỏng, không phù hợp tuyên bố định vị lâm sàng.



\*\*Level C — Patient-specific anatomy\*\*



\- Dùng CT/MRI của chính bệnh nhân.

\- Segment cơ quan từ volume đó.

\- Giữ patient coordinate system.

\- Có surface scan/depth hoặc landmark phù hợp.

\- Registration image-to-surface và surface-to-camera.

\- Đánh giá sai số độc lập.

\- Chỉ hiển thị patient-specific overlay khi registration đạt tiêu chí đã xác định.



Đây là hướng cần chọn nếu X-Mirro muốn hiển thị nội tạng khớp theo từng người.



\### 7.2 Registration pipeline



```text

Patient CT/MRI

&#x20;   ↓

DICOM patient coordinates (LPS)

&#x20;   ↓

Segmented organs + body surface

&#x20;   ↓

Patient-specific 3D anatomy

&#x20;   ↓

External body surface/depth scan

&#x20;   ↓

Landmark correspondence / surface registration

&#x20;   ↓

Rigid transform (initial alignment)

&#x20;   ↓

Optional validated deformable registration

&#x20;   ↓

Camera tracking transform

&#x20;   ↓

AR world coordinates

&#x20;   ↓

TRE / alignment quality check

&#x20;   ↓

Render only if quality gate passes

```



\### 7.3 Những điểm cần kiểm tra



\- Patient identity: ảnh phải thuộc đúng người.

\- Study identity: đúng lần chụp, đúng thời điểm.

\- Position: nằm/ngồi/đứng; tư thế lúc chụp có khác tư thế camera không?

\- Respiratory phase: phổi, cơ hoành và gan thay đổi theo hô hấp.

\- Cardiac phase: tim chuyển động theo chu kỳ tim.

\- Soft tissue deformation: mô mềm biến dạng, không thể luôn căn chỉnh bằng một rigid transform.

\- Camera calibration: intrinsics/extrinsics và distortion.

\- Depth quality: sai số cảm biến, vùng bị che khuất.

\- Landmark quality: độ ổn định và độ lặp lại.

\- Registration error: TRE trên landmark kiểm tra độc lập.

\- Tracking loss: ẩn overlay khi camera mất tracking hoặc người di chuyển ngoài phạm vi.



\*\*Không nên dùng một transform cố định cho mọi người hoặc mọi tư thế.\*\* Một scan CT khi bệnh nhân nằm ngửa không thể tự động được coi là đã khớp chính xác với cơ thể khi đứng thẳng.



\### 7.4 Tim và phổi có chuyển động



\- Phổi và cơ hoành thay đổi hình dạng theo nhịp thở.

\- Tim chuyển động theo chu kỳ tim và hô hấp.

\- CT tĩnh thông thường chỉ ghi nhận một trạng thái tại thời điểm chụp.

\- Muốn mô phỏng chuyển động thật cần dữ liệu 4D phù hợp hoặc mô hình động đã được xác thực; không suy ra chuyển động thật chỉ từ một CT tĩnh.



\---



\## 8. Hiển thị AR: UI và tương tác



\### 8.1 Các lớp hiển thị



\- Skeleton

\- Respiratory system

\- Cardiovascular system

\- Digestive system

\- Urinary system

\- Muscular system

\- Nervous system

\- All organs

\- Patient scan / reference anatomy



\### 8.2 Thông tin khi chọn một cơ quan



Ví dụ khi chọn “Gan”:



\- Tên cơ quan.

\- Hệ cơ quan.

\- Bên/vị trí giải phẫu.

\- Nguồn dữ liệu: CT/MRI/reference model.

\- Model và version đã phân đoạn.

\- Thể tích nếu geometry hợp lệ.

\- Kích thước bounding box nếu có.

\- Trạng thái registration.

\- Sai số registration nếu đo được.

\- Trạng thái review.

\- Cảnh báo giới hạn.



Không hiển thị “gan bình thường”, “gan bệnh” hoặc kết luận bệnh lý chỉ vì model đã tạo được mask gan. Segmentation là nhận diện cấu trúc, không đồng nghĩa phát hiện bệnh.



\### 8.3 Scene graph



Đề xuất hierarchy:



```text

XMirroScene

├── PatientCoordinateRoot

│   ├── Skeleton

│   ├── RespiratorySystem

│   │   ├── LungLeft

│   │   ├── LungRight

│   │   └── Trachea

│   ├── CardiovascularSystem

│   │   ├── Heart

│   │   ├── Aorta

│   │   └── VenaCava

│   ├── DigestiveSystem

│   │   ├── Liver

│   │   ├── Gallbladder

│   │   ├── Stomach

│   │   ├── Pancreas

│   │   ├── Spleen

│   │   └── Intestines

│   └── UrinarySystem

│       ├── KidneyLeft

│       ├── KidneyRight

│       └── Bladder

└── CameraTrackingRoot

```



Lưu ý hierarchy là cách tổ chức scene, không phải quan hệ giải phẫu parent-child theo nghĩa sinh học. Transform của các cơ quan phải xuất phát từ cùng patient coordinate root, không đặt vị trí tương đối bằng mắt trong Unity.



\---



\## 9. Đo lường và đánh giá



\### 9.1 Segmentation quality



| Metric | Dùng để |

|---|---|

| Dice | Mức trùng mask |

| IoU | Giao trên hợp |

| HD95 | Sai số bề mặt |

| Surface Dice | Độ gần bề mặt trong tolerance |

| Sensitivity | Đánh giá bỏ sót |

| Precision | Đánh giá false positive |

| Volume error | Sai số thể tích so với reference |



Báo cáo riêng từng cơ quan, từng modality, từng nhóm dữ liệu. Một Dice tổng thể cao không đảm bảo mọi cơ quan đều tốt.



\### 9.2 Registration quality



\- TRE (Target Registration Error), đơn vị mm.

\- Fiducial Registration Error nếu dùng fiducial.

\- Surface distance / Hausdorff distance.

\- Sai số theo vùng cơ thể.

\- Tracking jitter.

\- Tracking latency.

\- Tỷ lệ thời gian overlay được xem là hợp lệ.

\- Tỷ lệ mất tracking và recovery.



Dùng landmark kiểm tra độc lập, không dùng cùng landmark để fit và báo cáo sai số.



\### 9.3 Human review



\- Chuyên gia xem mask trên ảnh gốc.

\- Chọn mẫu ca bình thường và bệnh lý.

\- Đánh giá organ boundary, missing organ, leakage.

\- Ghi nhận sửa nhãn và lý do.

\- Tách lỗi segmentation khỏi lỗi registration và lỗi rendering.



\---



\## 10. API output đề xuất



Ví dụ cấu trúc dữ liệu cho một cơ quan. Các giá trị số là `null` vì chưa có dữ liệu bệnh nhân thật:



```json

{

&#x20; "study\_id": "XMIRRO\_RESEARCH\_0001",

&#x20; "anatomy\_mode": "patient\_specific",

&#x20; "source": {

&#x20;   "modality": "CT",

&#x20;   "study\_uid\_hash": "REDACTED\_HASH",

&#x20;   "geometry\_validated": true

&#x20; },

&#x20; "organ": {

&#x20;   "id": "lung\_right",

&#x20;   "display\_name": "Right Lung",

&#x20;   "system": "respiratory",

&#x20;   "mask\_uri": "study/masks/lung\_right.nii.gz",

&#x20;   "mesh\_uri": "study/meshes/lung\_right.glb",

&#x20;   "volume\_ml": null,

&#x20;   "coordinate\_system": "DICOM\_LPS",

&#x20;   "transform\_id": "patient\_to\_ar"

&#x20; },

&#x20; "segmentation": {

&#x20;   "model": "TotalSegmentator",

&#x20;   "task": "total",

&#x20;   "version": "PINNED\_VERSION",

&#x20;   "review\_status": "unreviewed"

&#x20; },

&#x20; "registration": {

&#x20;   "status": "not\_registered",

&#x20;   "tre\_mm": null,

&#x20;   "quality\_gate\_passed": false

&#x20; },

&#x20; "display": {

&#x20;   "overlay\_allowed": false,

&#x20;   "reason": "Registration has not been validated"

&#x20; }

}

```



API nên tách rõ:



\- `segmentation\_status`

\- `measurement\_status`

\- `registration\_status`

\- `tracking\_status`

\- `clinical\_review\_status`



Không gộp chúng thành một `confidence` duy nhất.



\---



\## 11. Cấu trúc source code mở rộng



```text

x-mirro/

├── apps/

│   ├── api/

│   └── viewer/

├── data/

│   ├── raw/                 # không commit

│   ├── manifests/

│   └── processed/

├── models/

│   └── model\_registry.yaml

├── src/

│   ├── ingestion/

│   │   ├── dicom\_loader.py

│   │   └── nifti\_loader.py

│   ├── segmentation/

│   │   ├── totalsegmentator\_runner.py

│   │   └── model\_adapter.py

│   ├── anatomy/

│   │   ├── organ\_registry.py

│   │   ├── label\_mapping.py

│   │   └── mesh\_export.py

│   ├── geometry/

│   │   ├── image\_geometry.py

│   │   ├── coordinate\_transforms.py

│   │   └── measurements.py

│   ├── registration/

│   │   ├── surface\_registration.py

│   │   ├── landmark\_registration.py

│   │   └── quality\_gate.py

│   ├── evaluation/

│   │   ├── segmentation\_metrics.py

│   │   └── registration\_metrics.py

│   └── api/

├── tests/

├── configs/

├── reports/

└── README.md

```



\---



\## 12. Lộ trình triển khai



\### Phase 1 — Anatomy demo (không cần dữ liệu bệnh nhân)



\- Dùng mô hình tham chiếu có license phù hợp.

\- Hiển thị skeleton + tim + phổi + gan + thận + dạ dày.

\- Tạo organ registry.

\- Toggle từng hệ cơ quan.

\- Gắn nhãn rõ “reference anatomy — not patient-specific”.

\- Kiểm tra tỷ lệ và hierarchy trong viewer.



\*\*Kết quả:\*\* demo nội tạng hiển thị trong cơ thể tham chiếu, chưa khớp cá nhân.



\### Phase 2 — Patient-specific segmentation



\- Chọn một CT volume có quyền sử dụng.

\- Chạy TotalSegmentator.

\- Mở mask trên 3D Slicer.

\- QA từng cơ quan.

\- Xuất mesh và đo thể tích.

\- Lưu affine, spacing, transform và provenance.



\*\*Kết quả:\*\* nội tạng tái tạo từ scan của một bệnh nhân cụ thể.



\### Phase 3 — Multi-dataset validation



\- Dùng AMOS, AbdomenCT-1K, MSD và dataset theo cơ quan.

\- So sánh chất lượng theo từng organ.

\- Đánh giá scanner/protocol/domain shift.

\- Fine-tune model chuyên biệt nếu có đủ nhãn và lý do.



\*\*Kết quả:\*\* báo cáo hiệu năng theo cơ quan và modality.



\### Phase 4 — Patient-to-camera registration



\- Thu bề mặt cơ thể bằng depth/RGB-D hoặc phương pháp phù hợp.

\- Đăng ký surface/landmarks với dữ liệu scan.

\- Đo TRE trên landmark độc lập.

\- Xử lý khác biệt tư thế và chuyển động.

\- Tắt overlay khi registration/tracking không đạt quality gate.



\*\*Kết quả:\*\* prototype AR có đo sai số, không chỉ căn chỉnh bằng mắt.



\### Phase 5 — Clinical research validation



\- Xác định intended use.

\- Có chuyên gia và protocol nghiên cứu.

\- Phê duyệt đạo đức/quyền dữ liệu.

\- External validation.

\- Human factors/usability.

\- Risk management, privacy và security.

\- Chưa dùng để hướng dẫn chẩn đoán/điều trị khi chưa đáp ứng yêu cầu pháp lý và kiểm định tương ứng.



\---



\## 13. Checklist trước khi tuyên bố “nội tạng khớp với người”



\- \[ ] Scan thuộc đúng bệnh nhân.

\- \[ ] Scan có chất lượng và coverage phù hợp.

\- \[ ] DICOM/NIfTI geometry hợp lệ.

\- \[ ] Organ mask đã được kiểm tra.

\- \[ ] Mesh vẫn giữ patient coordinate.

\- \[ ] LPS/RAS/engine coordinate conversion đã test.

\- \[ ] Surface scan đúng thời điểm/tư thế cần căn chỉnh.

\- \[ ] Registration được tính toán, không đặt bằng mắt.

\- \[ ] TRE được đo trên landmark độc lập.

\- \[ ] Hô hấp/tim và biến dạng mô mềm được xem xét.

\- \[ ] Overlay có quality gate.

\- \[ ] Khi tracking fail, overlay bị ẩn hoặc chuyển sang trạng thái invalid.

\- \[ ] UI phân biệt reference anatomy và patient-specific anatomy.

\- \[ ] Không đưa ra chẩn đoán từ segmentation đơn thuần.



\---



\## 14. Nguồn tài liệu chính



1\. \*\*TotalSegmentator repository, tasks, class list, installation, pretrained weights\*\*  

&#x20;  https://github.com/wasserth/TotalSegmentator



2\. \*\*TotalSegmentator paper — 104 anatomical structures in CT\*\*  

&#x20;  https://doi.org/10.1148/ryai.230024  

&#x20;  https://arxiv.org/abs/2208.05868



3\. \*\*AMOS project\*\*  

&#x20;  https://amos22.grand-challenge.org/  

&#x20;  https://arxiv.org/abs/2206.08023  

&#x20;  https://doi.org/10.5281/zenodo.7262581



4\. \*\*AbdomenCT-1K\*\*  

&#x20;  https://abdomenct-1k-semi-supervised-learning.grand-challenge.org/Home/  

&#x20;  https://doi.org/10.1109/TPAMI.2021.3100536  

&#x20;  https://zenodo.org/records/5903099  

&#x20;  https://zenodo.org/records/5903846



5\. \*\*Medical Segmentation Decathlon\*\*  

&#x20;  https://medicaldecathlon.com/dataaws/  

&#x20;  https://arxiv.org/abs/1902.09063



6\. \*\*BTCV / Synapse\*\*  

&#x20;  https://www.synapse.org/#!Synapse:syn3193805  

&#x20;  https://doi.org/10.1109/TMI.2018.2806309



7\. \*\*KiTS kidney tumor segmentation\*\*  

&#x20;  https://kits-challenge.org/  

&#x20;  https://github.com/neheller/kits19



8\. \*\*The Cancer Imaging Archive (TCIA)\*\*  

&#x20;  https://www.cancerimagingarchive.net/  

&#x20;  https://www.cancerimagingarchive.net/access-data/



9\. \*\*3D Slicer\*\*  

&#x20;  https://www.slicer.org/  

&#x20;  https://slicer.readthedocs.io/



10\. \*\*MONAI\*\*  

&#x20;   https://monai.io/  

&#x20;   https://github.com/Project-MONAI/MONAI



11\. \*\*nnU-Net\*\*  

&#x20;   https://github.com/MIC-DKFZ/nnUNet



12\. \*\*DICOM Standard — Image Plane Module\*\*  

&#x20;   https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect\_c.7.6.2.html



13\. \*\*SimpleITK\*\*  

&#x20;   https://simpleitk.org/



14\. \*\*NiBabel\*\*  

&#x20;   https://nipy.org/nibabel/



15\. \*\*glTF specification\*\*  

&#x20;   https://www.khronos.org/gltf/



16\. \*\*WHO — Ethics and governance of AI for health\*\*  

&#x20;   https://www.who.int/publications/i/item/9789240029200



\### Dataset citation, licensing and access rules



\- Đọc license/terms của từng dataset và từng challenge trước khi tải, huấn luyện, chia sẻ hoặc thương mại hóa.

\- Dataset có thể yêu cầu đăng ký, ký điều khoản, phê duyệt hoặc chỉ cho phép nghiên cứu phi thương mại.

\- Trích dẫn đúng paper/dataset version.

\- Không chia sẻ dữ liệu DICOM có metadata nhận dạng.

\- Kiểm tra license của model weights, code, mesh và atlas riêng biệt; license của code không tự động bao phủ dữ liệu/model weights.



\---



\## 15. Kết luận và lựa chọn kỹ thuật



Đường đi khuyến nghị:



1\. \*\*Demo ngay:\*\* dùng mô hình anatomy tham chiếu để bổ sung nội tạng vào skeleton hiện tại.

2\. \*\*AI segmentation:\*\* chạy TotalSegmentator trên một CT volume hợp lệ để lấy mask cơ quan và mesh 3D theo bệnh nhân.

3\. \*\*Mở rộng dữ liệu:\*\* dùng AMOS, AbdomenCT-1K, MSD, BTCV và KiTS cho các cơ quan/task tương ứng.

4\. \*\*Căn chỉnh cá nhân:\*\* giữ patient coordinate và xây surface-to-image/camera registration có đánh giá TRE.

5\. \*\*Hiển thị an toàn:\*\* ghi rõ reference hay patient-specific; ẩn overlay khi registration không đạt.



\*\*Ưu tiên kỹ thuật số 1:\*\* không tự huấn luyện mô hình từ đầu ngay. Dùng TotalSegmentator làm baseline để chứng minh pipeline từ CT → organ masks → 3D mesh → viewer. Sau khi biết rõ cơ quan nào còn thiếu hoặc sai, mới chọn dataset và fine-tune model tương ứng.



\*\*Thông điệp cốt lõi:\*\* X-Mirro không chỉ cần “vẽ nội tạng vào trong bộ xương”. Nó cần một pipeline dữ liệu y khoa giữ đúng hình học, một mô hình segmentation có thể kiểm định, và một hệ registration có thể đo sai số. Chỉ khi cả ba phần hoạt động, mới có cơ sở gọi đó là hiển thị giải phẫu theo từng người.

"""



out = Path("/mnt/data/X-MIRRO\_FULL\_BODY\_ORGAN\_AI\_BLUEPRINT.md")

pypandoc.convert\_text(content, "md", format="md", outputfile=str(out), extra\_args=\["--standalone"])

print(f"Created: {out}")

print(f"Size: {out.stat().st\_size:,} bytes")



