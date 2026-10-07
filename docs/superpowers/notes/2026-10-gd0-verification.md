# GĐ0 — Kết quả kiểm chứng thủ công

## macOS Apple Silicon (2026-10-07)

Máy: Apple Silicon, 16GB RAM. Python 3.12 (uv), torch từ PyPI (MPS), ffmpeg Homebrew.

- `uv run pytest -q` → **49 passed** (gồm 2 test `models`: STTN và LAMA chạy trên MPS). Không cần `PYTORCH_ENABLE_MPS_FALLBACK`.
- `serve` → `/system/info` báo `device.kind == "mps"`, đủ cả hai model `sttn`, `lama`.
- Video thử: clip tổng hợp 1080p30, dài 10s (`testsrc2` + 3 dòng hardsub `drawtext` + một khối "logo" ở góc trên phải + audio AAC). Chưa thử trên video thật quay từ máy quay.

| Lệnh | Inpainter | Thời gian | fps xử lý |
|---|---|---|---|
| `--kind subtitle --quality balanced --bbox 300,900,1320,110` | STTN (MPS) | 214s | ~1.4 |
| `--kind subtitle --quality fast` (cùng bbox) | STTN (MPS) | 211s | ~1.4 |
| `--kind static_logo --quality balanced --bbox 1700,40,180,80` | LAMA (MPS) | 488s | ~0.6 |

- Kết quả: subtitle biến mất (vùng được lấp hơi mờ, đúng kiểu STTN), logo được LAMA xoá sạch. Output có 300 frame, audio AAC giữ nguyên và khớp thời lượng. Encoder auto chọn `h264_videotoolbox`.
- Ở chế độ `subtitle`, `fast` và `balanced` cho ra **output giống hệt nhau** (cả hai đều dùng STTN theo bảng chất lượng của spec). Hai chế độ chỉ khác nhau với `static_logo`.
- Benchmark riêng phần inpaint (chunk 60 frame 1080p): STTN chạy MPS 1.64 fps, CPU 0.35 fps (MPS nhanh hơn ~4.7×); LAMA chạy MPS 0.74 fps.
- Lúc đo, máy đang thiếu RAM: swap đã dùng ~5GB/6GB vì còn chạy các app khác. Lần chạy LAMA có những đoạn CPU thấp và RSS dao động, nghi là do swap, nên các con số trên có thể thấp hơn tốc độ thực của máy khi rảnh.
- Chỗ nên tối ưu (để sau, ngoài phạm vi GĐ0): LAMA đang inpaint cả **dải ngang full-width cao W·3/16** (1920×360) dù logo chỉ 180×80, theo cách làm của upstream. Nếu crop theo bbox, lượng tính toán sẽ giảm khoảng 40 lần.

## Windows

Chưa kiểm chứng: NVIDIA/CUDA, DirectML, CPU. Xem Task 15 trong plan.
