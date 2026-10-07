# Subtitle Remover — Kế hoạch Giai đoạn 3: Timeline & Watermark động (UX C)

## 1. Mục tiêu
Hoàn thiện UX của ứng dụng với tính năng Timeline, cho phép giới hạn thời gian (`timeRange`) cho từng Region, hỗ trợ xử lý watermark động (di chuyển/nhảy góc) và bổ sung các công cụ chỉnh sửa thủ công (brush mask). Tích hợp ProPainter làm tuỳ chọn xử lý chất lượng cao.

## 2. Phạm vi công việc (Tasks)

### Task 15: Mô hình dữ liệu Timeline & Region `timeRange`
- **Backend**: Cập nhật logic xử lý job để chỉ sinh mask/inpaint trong khoảng `timeRange` của từng Region. Nếu frame nằm ngoài tất cả các timeRange, copy thẳng không qua model.
- **Frontend**: Cập nhật store và model để lưu trữ `timeRange: [start, end]` hoặc `null` (toàn video).

### Task 16: UI Timeline cơ bản & Thumbnail Track
- **Backend**: Thêm API `/media/{file_id}/thumbnails` (hoặc tương tự) để sinh sprite/ảnh nhỏ đại diện cho các khoảng thời gian của video.
- **Frontend**: Tạo component `Timeline.tsx` hiển thị video track với các thumbnail.
- **Frontend**: Tích hợp thanh trượt (slider/clip) trên timeline để kéo 2 đầu, gán `timeRange` cho Region đang được chọn.

### Task 17: Thuật toán dò Watermark động (Backend)
- **Backend**: Thêm xử lý `moving_watermark` trong module detect. 
- **Thuật toán**: Kết hợp template matching đa tỉ lệ (cho các trường hợp nhảy góc/cắt cảnh) và CSRT tracker (chuyển động liên tục).
- **API**: `/remover/track_watermark` nhận vào `bbox` mẫu tại một `frame_index`, trả về danh sách `[x,y,w,h]` kèm `confidence` score cho từng frame.

### Task 18: Giao diện dò Watermark & Dải Confidence
- **Frontend**: Thêm loại Region "Watermark động" và nút "Dò".
- **Frontend**: Dựa vào `confidence` score từ backend, hiển thị dải màu (ví dụ: xanh/đỏ) tương ứng trên track của Timeline để báo hiệu các đoạn nhận diện kém.
- **Frontend**: Hỗ trợ nhấp vào vùng đỏ để seek tới frame lỗi.

### Task 19: Sửa BBox thủ công và Dò tiếp (Retrack)
- **Frontend**: Khi user sửa BBox tại một frame cụ thể, coi đó là `template` mới.
- **Frontend/Backend**: Gửi yêu cầu dò lại (re-track) từ frame đó đến cuối (hoặc đến template tiếp theo nếu có). Cập nhật đè kết quả lên track hiện tại.

### Task 20: Công cụ Brush chỉnh sửa Mask thủ công
- **Frontend**: Bổ sung chế độ Brush (Thêm/Xoá) trên `Viewer` bằng Canvas API.
- **Frontend**: Lưu `maskEdits` theo frame (chứa thông tin nét cọ hoặc ảnh mask bitmap base64 nhỏ).
- **Backend**: Khi sinh mask, lấy mask của thuật toán + maskEdit (add) - maskEdit (erase) cho frame tương ứng.

### Task 21: Tích hợp ProPainter (Chất lượng Cao)
- **Backend**: Kích hoạt ProPainter khi `quality="high"`.
- **Backend**: Thêm kiểm tra VRAM lúc bắt đầu job high quality, đưa ra cảnh báo lỗi (hoặc rollback) nếu thiếu RAM.
- **Main/Frontend**: Hỗ trợ tải model ProPainter nếu chưa có trên máy. Bổ sung màn hình/điều khoản "Tải model nâng cao" (phi thương mại).

### Task 22: Kiểm thử (Testing) & Quality Gate
- Cập nhật test engine (bổ sung test cho `moving_watermark`, tracking, và merge maskEdits).
- Cập nhật test frontend cho Timeline và Brush.
- Đảm bảo toàn bộ suite test pass. 
- Đóng gói (Runtime pack) version 0.3.0.

## 3. Thứ tự thực hiện (Khuyến nghị)
1. Task 15 & 16 (Timeline cơ bản, dễ thấy hiệu quả trực quan nhất).
2. Task 17, 18, 19 (Tính năng cốt lõi của GĐ3: Watermark động).
3. Task 20 (Brush mask).
4. Task 21 (ProPainter - xử lý model nặng/tải file).
5. Task 22 (Testing & Wrap up).
