# Subtitle Remover — Thiết kế (Design Spec)

- Ngày: 2026-10-07
- Trạng thái: Đã duyệt
- Nguồn gốc: dựa trên [YaoFANGUK/video-subtitle-remover](https://github.com/YaoFANGUK/video-subtitle-remover) (VSR, Apache-2.0)

## 1. Mục tiêu & phạm vi

App desktop **miễn phí / mã nguồn mở** cho **macOS và Windows**, xoá khỏi video:

1. Subtitle cứng (hardsub).
2. Logo tĩnh (cố định một vị trí).
3. Watermark động (đổi vị trí / di chuyển theo thời gian).

UX mục tiêu (đạt đầy đủ ở GĐ 3): kéo-thả video, khoanh vùng, hàng đợi batch, preview trước/sau, timeline chọn khoảng thời gian cho từng vùng, chỉnh tay mask ở frame dò sai.

App là **shell có sidebar công cụ**; v1 chỉ có công cụ "Xoá sub/logo" và Settings, nhưng cấu trúc cho phép thêm công cụ khác (vd. "Chỉnh sửa video") sau này.

**Ngoài phạm vi v1:** Linux, Mac Intel, plugin tải động, công cụ chỉnh sửa video, tính năng thương mại (license key, thanh toán).

### Phần cứng hỗ trợ

| Nền tảng | Backend tính toán |
|---|---|
| macOS Apple Silicon (M1+) | PyTorch MPS |
| Windows + NVIDIA | CUDA |
| Windows + AMD/Intel GPU | DirectML |
| Windows bất kỳ | CPU (fallback, chậm) |

### License

- Code app: Apache-2.0, giữ attribution VSR (LICENSE + NOTICE).
- ProPainter weights theo S-Lab License (**phi thương mại**): không đóng gói sẵn, chỉ tải khi người dùng chọn "Tải model nâng cao", kèm hiển thị điều khoản.

## 2. Kiến trúc

```
┌──────────────── Electron app ────────────────┐
│  Main process (Node/TS)                      │
│   • Vòng đời sidecar (spawn, health, restart,│
│     kill khi thoát)                          │
│   • Downloader runtime/model + SHA256        │
│   • File dialog, mở thư mục kết quả          │
│  Renderer (React/TS)                         │
│   • Sidebar công cụ                          │
│   • Remover: Hàng đợi · Viewer · Timeline ·  │
│     Regions · Preview trước/sau              │
│   • Settings                                 │
└──────────────┬───────────────────────────────┘
               │ HTTP + WebSocket (127.0.0.1, port ngẫu nhiên, token)
┌──────────────▼───────────────────────────────┐
│  Python sidecar "vsr-engine" (PyInstaller)   │
│   api/      FastAPI                          │
│   jobs/     Hàng đợi, 1 job GPU/lúc, lưu đĩa │
│   pipeline/ decode → mask → inpaint → encode │
│   detect/   OCR subtitle · logo detect/track │
│   inpaint/  STTN · LAMA · ProPainter · OpenCV│
│   device/   chọn MPS / CUDA / DirectML / CPU │
└──────────────────────────────────────────────┘
        ffmpeg (đóng gói sẵn) · runtime + models (tải lần đầu)
```

### Nguyên tắc

- **Engine độc lập UI:** mọi chức năng UI đều đi qua API; engine test được bằng pytest không cần Electron.
- **Vendor + refactor VSR**, không fork nguyên repo: lấy `backend/inpaint/`, `backend/tools/`, phần OCR; bỏ GUI cũ (`gui.py`, `ui/`).
- **Bảo mật local:** server chỉ bind `127.0.0.1`, port ngẫu nhiên mỗi lần chạy, mọi request phải có token do main process sinh và truyền cho renderer.

### Cấu trúc repo (dự kiến)

```
SubtitleRemover/
  app/                    # Electron + React/TS
    src/main/             # main process: sidecar, downloader, IPC
    src/renderer/
      shell/              # layout + sidebar
      tools/tools.ts      # danh sách tĩnh các công cụ
      tools/remover/      # công cụ Xoá sub/logo
      tools/settings/
      shared/             # Viewer, Timeline, JobQueue, MediaDropzone, apiClient
  engine/                 # Python package vsr_engine
    vsr_engine/api/ jobs/ pipeline/ detect/ inpaint/ device/ media/
    tests/
  docs/
```

### API engine (namespace)

| Namespace | Chức năng | Dùng chung? |
|---|---|---|
| `/media/*` | probe, lấy frame, tạo proxy preview, thumbnail cho timeline | Có |
| `/jobs/*` | tạo/huỷ/liệt kê job; WebSocket `/jobs/events` cho tiến độ | Có |
| `/remover/*` | dò subtitle, tinh chỉnh mask logo, dò/track watermark, preview 5s, chạy xoá | Riêng Remover |
| `/system/*` | health, thông tin phần cứng, trạng thái runtime/model | Có |

Công cụ tương lai thêm namespace mới (vd. `/editor/*`) mà không sửa namespace cũ.

### Mô hình dữ liệu

**Project** (lưu file JSON, mở lại được, dùng chung cho batch):

```jsonc
{
  "tool": "remover",
  "version": 1,
  "source": "/path/video.mp4",
  "output": { "path": "...", "encoder": "auto" },
  "quality": "balanced",            // fast | balanced | high
  "regions": [
    {
      "id": "r1",
      "kind": "subtitle",           // subtitle | static_logo | moving_watermark
      "timeRange": [0.0, 125.4],    // giây; null = toàn video
      "bbox": [x, y, w, h],         // toạ độ theo độ phân giải gốc
      "detect": "auto",             // subtitle: auto (OCR trong bbox) | fixed
      "template": null,             // moving_watermark: frame index + bbox mẫu
      "track": null,                // moving_watermark: bbox + confidence theo frame
      "maskEdits": []               // chỉnh tay theo frame (brush add/erase)
    }
  ]
}
```

## 3. Pipeline xử lý

1. **Probe** (ffprobe): độ phân giải, fps (cả VFR), số frame, codec, track audio/sub mềm.
2. **Sinh mask theo frame:** từng Region tạo mask trong `timeRange`, gộp lại (OR), dilate vài px.
3. **Inpaint theo chunk:** frame không có mask → copy nguyên, không chạy model. Chunk cho STTN/ProPainter có overlap để tránh nhấp nháy ở mối nối.
4. **Encode:** pipe frame vào ffmpeg; mặc định encoder phần cứng (VideoToolbox / NVENC), fallback x264; bitrate xấp xỉ bản gốc; audio và sub mềm copy nguyên.
5. **Dọn file tạm:** kể cả khi job bị huỷ hoặc lỗi.

### Sinh mask theo loại Region

| Loại | Cách sinh mask |
|---|---|
| `subtitle` | PaddleOCR (chỉ detection) trong bbox, hoặc toàn frame nếu chọn tự động; lấy mẫu mỗi N frame rồi nội suy. |
| `static_logo` | Mask = bbox. Nút "Tinh chỉnh": phân tích phương sai theo thời gian trong bbox (pixel logo gần như không đổi) để ra mask sát hình logo. |
| `moving_watermark` | User khoanh mẫu một lần. Engine chạy template matching đa tỉ lệ trên toàn frame (cho watermark nhảy góc) kết hợp tracker CSRT (cho chuyển động liên tục) → bbox + confidence theo frame. Frame confidence thấp được đánh dấu trên timeline để sửa tay; sửa bbox tại một frame sẽ dò lại từ frame đó. |

### Chế độ chất lượng

| Chế độ | Subtitle | Logo / Watermark |
|---|---|---|
| Nhanh | STTN | OpenCV |
| Cân bằng (mặc định) | STTN | LAMA |
| Chất lượng cao | ProPainter | ProPainter |

Chế độ "Chất lượng cao" kiểm tra VRAM/RAM trước khi chạy; thiếu thì cảnh báo và đề xuất giảm độ phân giải xử lý hoặc chuyển "Cân bằng". Nếu chưa tải ProPainter thì nút này dẫn tới màn tải model.

## 4. Giao diện & luồng người dùng

```
┌──┬─────────┬──────────────────────────────┬────────────┐
│🧹│ Hàng đợi│  Viewer (frame hiện tại)     │ Regions    │
│✂️│ ▣ a.mp4 │  • vẽ/kéo bbox, brush mask   │ ▸ Sub 1    │
│  │ ▢ b.mp4 │  • toggle Trước / Sau         │ ▸ Logo TL  │
│  │ + Thêm  ├──────────────────────────────┤ ▸ WM động  │
│⚙️│         │ Timeline: thumbnail + track  │ Thuộc tính │
│  │         │ từng Region, đỏ = tin cậy thấp│            │
└──┴─────────┴──────────────────────────────┴────────────┘
     [Preview 5s]        [Xử lý]   [Áp dụng cho cả hàng đợi]
```

Sidebar v1: 🧹 Xoá sub/logo, ⚙️ Settings. (✂️ Chỉnh sửa là công cụ tương lai, không có trong v1.)

### Luồng chính

1. Kéo-thả một hoặc nhiều video → probe + tạo proxy preview H.264 độ phân giải thấp (tua mượt với mọi codec).
2. Thêm Region: "Phụ đề" (gợi ý sẵn 1/4 dưới khung hình), "Logo" (khoanh), "Watermark động" (khoanh mẫu → "Dò").
3. Timeline: kéo hai đầu thanh để đặt `timeRange`; watermark động hiển thị dải confidence, bấm vùng đỏ để nhảy tới frame.
4. Sửa: kéo lại bbox trên frame lỗi (dò lại từ đó), brush thêm/xoá mask.
5. Preview 5s: xử lý thật một đoạn ngắn quanh vị trí đang xem, xem Trước/Sau.
6. Xử lý: job vào hàng đợi; hiển thị tiến độ, fps, thời gian còn lại; Huỷ; xong thì "Mở thư mục".
7. Batch: "Áp dụng cho cả hàng đợi" copy Region sang video khác (scale toạ độ theo độ phân giải; watermark động tự dò lại).

### Lần mở app đầu tiên

Màn setup: nhận diện phần cứng → tải runtime + model phù hợp (~1–3GB), có tiến độ và resume. Tuỳ chọn "Tải model nâng cao (ProPainter)" kèm ghi chú license phi thương mại.

### Settings

Thư mục output, mẫu tên file (mặc định `{name}_clean.{ext}`), encoder, thiết bị (Auto/GPU/CPU), ngôn ngữ (vi/en/zh).

### Mở rộng công cụ

- Mỗi công cụ là module `tools/<tên>/` (route, icon, màn hình), đăng ký trong danh sách tĩnh `tools.ts`.
- Component dùng chung trong `shared/`: Viewer, Timeline, JobQueue, MediaDropzone, apiClient.
- Không làm plugin tải động / marketplace.

## 5. Xử lý lỗi

| Tình huống | Xử lý |
|---|---|
| Sidecar crash | Main process tự khởi động lại; job đang chạy → trạng thái "Lỗi" + nút "Thử lại". |
| GPU/RAM out-of-memory | Engine bắt lỗi, đề xuất giảm chunk / độ phân giải xử lý / chuyển "Cân bằng". |
| Codec không đọc được | Báo rõ tên codec, gợi ý chuyển đổi. |
| Thiếu dung lượng đĩa | Ước lượng và kiểm tra trước khi chạy job. |
| Tải runtime/model lỗi | Resume, kiểm tra SHA256, mirror dự phòng (GitHub Releases → Hugging Face). |
| Báo lỗi | Log theo phiên ra file; nút "Xuất báo cáo lỗi" gom log + thông tin phần cứng (không kèm video). |

## 6. Đóng gói & phát hành

| Nền tảng | Bộ cài | Runtime |
|---|---|---|
| macOS arm64 | `.dmg`, ký + notarize (Apple Developer) | torch MPS, tải lần đầu |
| Windows x64 | NSIS, một bộ cài duy nhất | Tải gói runtime theo phần cứng: CUDA / DirectML / CPU |

- Bộ cài ~150MB: Electron + engine core + ffmpeg. Runtime torch và model tải riêng, version độc lập với app.
- Cập nhật app: `electron-updater` qua GitHub Releases.
- CI: GitHub Actions trên `macos-14` và `windows-latest`.
- Ký code Windows: SignPath (miễn phí cho OSS); nếu chưa có, chấp nhận cảnh báo SmartScreen.

## 7. Test

- **Engine (pytest):** unit test sinh mask, gộp region, ghép chunk có overlap, scale toạ độ. Golden test trên clip mẫu 3–5s: PSNR trong vùng mask đạt ngưỡng; vùng ngoài mask không đổi.
- **Watermark động:** bộ clip có nhãn bbox; đo IoU trung bình và tỉ lệ frame confidence thấp.
- **UI:** Vitest cho logic; Playwright-Electron cho luồng chính (thêm video → khoanh vùng → preview → xử lý) với engine giả.
- **CI smoke test:** job thật ở chế độ CPU với clip 2s, trên cả hai hệ điều hành.

## 8. Lộ trình

Mỗi giai đoạn có implementation plan riêng và kết thúc bằng bản phát hành được.

| GĐ | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| 0 — Engine headless | Repo, vendor + refactor VSR thành `vsr_engine`; `device/`; pipeline với bbox tĩnh, giữ audio; FastAPI `/media`, `/jobs`, `/remover` tối thiểu, `/system`; CLI mỏng | Một lệnh xoá được subtitle/logo tĩnh trên Mac và Windows, có test |
| 1 — MVP desktop (UX A) | Electron shell + sidebar; quản lý sidecar; màn setup lần đầu; kéo-thả, Viewer, khoanh bbox, 3 chế độ chất lượng, tiến độ, Huỷ, mở kết quả; `.dmg` + bộ cài Windows; CI | Người dùng không biết code cài và xoá được sub/logo tĩnh |
| 2 — Hàng đợi & preview (UX B) | Batch + áp dụng Region cho cả hàng đợi; Preview 5s Trước/Sau; proxy preview; OCR subtitle tự động; "Tinh chỉnh" mask logo; auto-update; báo cáo lỗi | Xử lý được nhiều video với cùng cấu hình, có preview trước khi chạy |
| 3 — Timeline & watermark động (UX C) | Timeline thumbnail, Region theo `timeRange`; dò/track watermark động + dải confidence; sửa bbox và dò lại; brush mask; ProPainter tuỳ chọn | Xoá được watermark nhảy góc kiểu TikTok, sửa tay được frame lỗi |
| Sau v1 | Công cụ "Chỉnh sửa" (cắt, ghép, xuất) trong sidebar, dùng lại Viewer/Timeline/`/media` | — |
