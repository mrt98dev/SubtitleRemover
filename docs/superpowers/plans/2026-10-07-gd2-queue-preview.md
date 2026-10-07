# GĐ2 — Hàng đợi & preview (UX B): Implementation Plan

> **Cho agent thực thi:** làm tuần tự từng Task, đánh dấu checkbox (`- [ ]` → `- [x]`) khi xong. TDD khi có logic: test → fail → code → pass → commit. Commit message kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Goal:** Xử lý được nhiều video với cùng cấu hình, có preview trước khi chạy: hàng đợi batch + "Áp dụng cho cả hàng đợi", proxy preview để tua mượt, Preview 5s Trước/Sau, dò subtitle tự động bằng OCR, "Tinh chỉnh" mask logo, auto-update, xuất báo cáo lỗi.

**Architecture:** Engine: `JobManager` tổng quát hoá (mỗi job có `kind` + runner riêng + `result`), thêm job `proxy`, `preview`, `detect`; thư mục cache (`VSR_CACHE_DIR`) chứa proxy/preview, phục vụ qua `/media/file` (Range, token qua query cho `<video>`, chỉ đọc file trong cache). OCR: `vsr_engine/detect/` (PP-OCRv5 mobile det ONNX qua onnxruntime + hậu xử lý DB tự viết). Region thêm `detect` (subtitle `auto|fixed`) và `mask` (PNG base64 cỡ bbox, từ "Tinh chỉnh"). App: store Remover thành hàng đợi nhiều item; Viewer phát proxy bằng `<video>`; electron-updater; báo cáo lỗi zip (fflate). Spec mục 3, 4, 5, 8.

**Tech Stack:** thêm engine `onnxruntime`; app `electron-updater`. Còn lại như GĐ1.

**Ngoài phạm vi GĐ2:** timeline thumbnail, `timeRange` kéo trên timeline, watermark động, brush, ProPainter (GĐ3).

---

## Quyết định kỹ thuật

1. **OCR = ONNX, không dùng PaddlePaddle/PaddleOCR.** `paddlepaddle` nặng (~500MB+), xung đột numpy/opencv và wheel macOS arm64/py3.12 không ổn định; spec chỉ cần *detection*. Dùng `PP-OCRv5_mobile_det` đã convert ONNX (HF `ilaylow/PP_OCRv5_mobile_onnx`@`f97b337`, Apache-2.0, 4.8MB, sha256 `1eb7b4f7…a039`) qua `onnxruntime` (CPU — đủ nhanh vì chỉ lấy mẫu mỗi N frame), hậu xử lý DB (threshold → contour → box mở rộng) tự viết ~60 dòng, không cần `pyclipper`/`shapely`.
2. **Subtitle `detect: "auto"`** (mặc định khi tạo vùng Phụ đề): pipeline lấy mẫu mỗi `ocr_step` frame (mặc định ≈ 0.2s) trong `bbox`, frame không có chữ → không inpaint (copy nguyên, nhanh hơn); mask frame = hộp chữ của mẫu gần trước ∪ mẫu gần sau (giữ an toàn khi chữ đổi giữa hai mẫu), dilate. Chunk STTN dùng hợp mask các frame trong chunk. `fixed` = mask cả bbox như GĐ1.
3. **"Tinh chỉnh" logo:** lấy mẫu ~40 frame trong bbox (ffmpeg `fps` + `crop`, nhẹ), pixel logo = độ lệch chuẩn theo thời gian thấp **và** khác biệt so với nền xung quanh/biên cạnh ổn định; làm sạch hình thái học; kết quả rỗng hoặc phủ >95% → giữ bbox. Trả PNG base64 cỡ bbox; engine resize mask theo bbox khi bbox bị scale.
4. **Preview 5s:** cắt đoạn `[t-2.5, t+2.5]` ra file tạm (x264 CRF 16, giữ audio) rồi chạy pipeline thường với `time_range` dịch tương ứng → "Trước" = đoạn cắt, "Sau" = kết quả; cả hai trong cache, xem bằng `<video>` lặp.
5. **Proxy:** H.264 cao tối đa 540px, CRF 28, `-g` = fps (seek mượt), không audio; cache theo `sha1(path, size, mtime)`; tạo tự động khi thêm video (job `proxy`, chạy cùng hàng đợi GPU vì đơn giản — ffmpeg nhanh). Viewer dùng frame JPEG cho tới khi proxy xong. Toạ độ bbox vẫn theo độ phân giải gốc.
6. **Auto-update:** `electron-updater` (GitHub provider như `publish`), chỉ chạy bản đóng gói, tải ngầm, banner "Khởi động lại để cập nhật"; tắt được trong Cài đặt. Bản macOS chưa ký thì Squirrel.Mac không cài được cập nhật → ghi chú (cần ký ở bản phát hành thật).
7. **Báo cáo lỗi:** zip gồm 5 log phiên gần nhất, `system.json` (app/OS/GPU, `/system/info` của engine nếu chạy, settings, trạng thái runtime) — không kèm video/đường dẫn file người dùng ngoài log.
8. **OOM / dung lượng đĩa (spec mục 5):** pipeline bắt lỗi out-of-memory của torch → `EngineError` gợi ý chuyển "Nhanh"/video nhỏ hơn; trước khi chạy kiểm tra dung lượng trống ≥ ước lượng (bitrate × thời lượng × 1.5 + 200MB).
9. **Version:** engine/app/runtime lên `0.2.0` (runtime pack thêm onnxruntime → manifest mới; `ppocr-det` là model bắt buộc mới, app đã cài sẽ được mời tải thêm 4.8MB).

## Cấu trúc file (mới/sửa)

```
engine/vsr_engine/
  config.py            # + cache_dir, ocr_step
  project.py           # Region.detect, Region.mask; PreviewRequest, DetectRequest, RefineRequest
  jobs.py              # Job.kind, Job.result, submit(spec, kind, runner)
  masks.py             # mask PNG (decode/resize), mask theo frame cho subtitle auto
  pipeline.py          # OCR pass, mask theo frame, OOM, kiểm tra đĩa
  cache.py             # đường dẫn cache, khoá proxy
  media/proxy.py       # make_proxy(), cut_clip()
  media/sampler.py     # sample_frames(path, times|fps, crop)
  detect/__init__.py
  detect/ocr.py        # TextDetector (onnxruntime) + db_postprocess
  detect/subtitles.py  # detect_text_boxes(), suggest_subtitle_bbox(), SubtitleTrack (mẫu → mask frame)
  detect/logo.py       # refine_logo_mask()
  remover_jobs.py      # runner cho preview/detect
  api/app.py           # /media/proxy, /media/file, /remover/preview, /remover/detect-subtitles, /remover/refine-logo
  inpaint/registry.py  # MODEL_FILES thêm ppocr-det
engine/tests/ test_jobs.py test_masks.py test_ocr.py test_subtitles.py test_logo.py test_proxy.py test_pipeline.py test_api.py
app/src/main/ updater.ts report.ts ipc.ts controller.ts
app/src/shared/ types.ts api.ts settings.ts
app/src/renderer/src/
  tools/remover/{store.ts,model.ts,QueuePanel.tsx,RegionsPanel.tsx,JobPanel.tsx,PreviewBar.tsx,RemoverTool.tsx}
  shared/{Viewer.tsx,apiClient.ts}
  shell/UpdateBanner.tsx
  tools/settings/SettingsTool.tsx
app/resources/runtime-manifest.json   # + ppocr-det
```

---

### Task 1: JobManager tổng quát (kind, runner theo job, result)

**Files:** `engine/vsr_engine/jobs.py`, `engine/tests/test_jobs.py`, `engine/vsr_engine/api/app.py`.
- `submit(spec, kind="remove", runner=None)`; runner mặc định là runner của manager; runner trả về giá trị → `job.result`; `to_dict` có `kind`, `result`.
- Test: job kind `x` với runner riêng trả `{"a":1}` → `result` đúng; runner mặc định vẫn chạy; thứ tự FIFO giữ nguyên.
- [x] → commit `feat(engine): job kinds with per-job runner and result`.

### Task 2: Cache + proxy + cắt clip + `/media/file`

**Files:** `config.py` (`cache_dir`), `cache.py`, `media/proxy.py`, `api/app.py`, `tests/test_proxy.py`, `tests/test_api.py`.
- `proxy_key(path)`; `make_proxy(info, settings, on_progress, cancel)` → `cache/proxy/<key>.mp4` (đã có thì trả ngay); `cut_clip(src, start, dur, out, settings)`.
- API: `POST /media/proxy {path}` → job `proxy` (result `{path, width, height}`) hoặc trả ngay nếu có cache (`{"job": null, "result": …}`); `GET /media/file?path=&token=` → FileResponse (Range), 403 nếu ngoài cache_dir, 401 nếu token sai.
- Test: proxy cao ≤ 540, số frame ≈ gốc, gọi lại dùng cache; cut_clip đúng thời lượng; `/media/file` 206 với Range, 403 ngoài cache, 401 token sai.
- [x] → commit `feat(engine): proxy preview, clip cutting and cached file serving`.

### Task 3: OCR detection (ONNX)

**Files:** `pyproject.toml` (+onnxruntime), `detect/__init__.py`, `detect/ocr.py`, `inpaint/registry.py` (`MODEL_FILES["ppocr-det"]`), `tests/test_ocr.py`, `scripts/fetch_models.py` (+ppocr-det).
- `db_postprocess(prob, thresh=0.3, box_thresh=0.5, unclip=1.6, min_size=3) -> list[(x,y,w,h)]` (toạ độ map xác suất); `TextDetector(model_path)`: resize cạnh dài ≤ 960 (bội 32), chuẩn hoá ImageNet, chạy ONNX, map box về ảnh gốc; `detect(img_bgr) -> list[bbox]`.
- Test (không cần model): prob map nhân tạo có 2 khối → 2 box đúng vị trí (sai số ≤ vài px, đã unclip); khối nhỏ hơn min_size bị bỏ. Test `models`: ảnh nền đen có chữ `cv2.putText` → ≥1 box chồng lên vùng chữ.
- [x] → commit `feat(engine): onnx text detector (PP-OCRv5 mobile det)`.

### Task 4: Mask theo frame cho subtitle auto + Region.detect/mask

**Files:** `project.py`, `masks.py`, `detect/subtitles.py`, `tests/test_masks.py`, `tests/test_subtitles.py`.
- `Region.detect: Literal["auto","fixed"] = "fixed"` (chỉ có nghĩa với subtitle), `Region.mask: str | None` (PNG base64, cỡ tuỳ ý → resize về bbox).
- `decode_mask(b64, w, h)`; `build_mask` dùng `mask` nếu có.
- `SubtitleTrack(samples: dict[frame_idx, list[bbox]], step)`: `boxes_at(i)` = hộp mẫu trước ∪ mẫu sau (mẫu cách > 2·step thì chỉ lấy mẫu gần); `has_text(i)`.
- `detect_text_boxes(frames_iter, detector, bbox, step)` → samples (chỉ box giao bbox, cắt theo bbox); `suggest_subtitle_bbox(samples, W, H)` → hợp các box xuất hiện ở ≥ 20% mẫu có chữ, ưu tiên nửa dưới.
- Test: decode/resize mask; boxes_at nội suy; has_text False giữa hai mẫu rỗng; suggest bỏ box hiếm.
- [x] → commit `feat(engine): per-frame subtitle masks from OCR samples, region masks`.

### Task 5: Pipeline dùng OCR, OOM, kiểm tra đĩa

**Files:** `pipeline.py`, `config.py` (`ocr_step_seconds=0.2`), `errors.py` (`OutOfMemory`, `DiskFull`), `tests/test_pipeline.py`.
- Có region subtitle `auto` → pass 1 đọc video lấy mẫu (tiến độ 0–20%), pass 2 inpaint (20–100%). Key segment = tập region đang active **và** (fixed hoặc frame có chữ). Mask chunk = hợp mask frame.
- Detector được inject (`run_removal(..., detector=None)`) để test bằng detector giả.
- `_check_disk(spec, info)`; bắt `torch.OutOfMemoryError` / RuntimeError chứa "out of memory" → `OutOfMemory` với gợi ý.
- Test: detector giả báo chữ chỉ ở nửa sau video → nửa đầu output giống hệt input (copy), nửa sau khác trong vùng; region có `mask` chỉ thay đổi pixel trong mask; DiskFull khi `disk_usage` giả trả ít.
- [ ] → commit `feat(engine): OCR-driven subtitle masks in pipeline, OOM and disk checks`.

### Task 6: Tinh chỉnh logo

**Files:** `media/sampler.py`, `detect/logo.py`, `tests/test_logo.py`.
- `sample_crops(path, bbox, n, settings, time_range)` (ffmpeg `-vf fps,crop` rawvideo); `refine_logo_mask(crops) -> np.ndarray (h,w) 0/255 | None`.
- Test: clip tổng hợp nền `testsrc2` chuyển động + logo hình tròn trắng cố định trong bbox lớn hơn → mask phủ hình tròn (IoU ≥ 0.6) và không phủ phần lớn nền; nền tĩnh hoàn toàn → None (không phân biệt được).
- [ ] → commit `feat(engine): temporal-variance logo mask refinement`.

### Task 7: API remover — preview, detect-subtitles, refine-logo

**Files:** `project.py` (`PreviewRequest{spec, t, duration=5}`, `DetectRequest{path, bbox?, time_range?}`, `RefineRequest{path, bbox, time_range?}`), `remover_jobs.py`, `api/app.py`, `tests/test_api.py`.
- `POST /remover/preview` → job `preview`, result `{before, after, start, end}` (đường dẫn trong cache).
- `POST /remover/detect-subtitles` → job `detect`, result `{samples: [{t, boxes}], suggested: bbox|null}`.
- `POST /remover/refine-logo` → đồng bộ `{mask: b64|null, coverage}`.
- `RemoveSpec` vẫn từ chối `moving_watermark` và `high` (GĐ3).
- Test: preview job done, hai file tồn tại, thời lượng ≈ 5s (clip ở đầu video bị cắt về 0); detect với detector giả; refine trả mask cho clip mẫu; 422 khi thiếu field.
- [ ] → commit `feat(engine): preview, subtitle detection and logo refine endpoints`.

### Task 8: App — kiểu, apiClient, manifest, version

**Files:** `app/src/shared/types.ts` (Region.detect/mask, Job.kind/result, PreviewResult, DetectResult), `shared/apiClient.ts` (`proxy`, `fileUrl`, `preview`, `detectSubtitles`, `refineLogo`), `resources/runtime-manifest.json` (+`ppocr-det`), `config.ts` (`RUNTIME_VERSION 0.2.0`), version 0.2.0 ở `package.json` + `engine/pyproject.toml` + `vsr_engine/__init__.py`; tests apiClient.
- [ ] → commit `feat(app): api client for proxy, preview, OCR and logo refine`.

### Task 9: Hàng đợi batch + áp dụng Region cho cả hàng đợi

**Files:** `tools/remover/store.ts`, `model.ts`, `QueuePanel.tsx`, `RemoverTool.tsx`, `JobPanel.tsx`, `RegionsPanel.tsx`, i18n, tests `removerStore.test.ts`.
- Item `{id, path, info|null, error, regions, quality, job, proxy}`; `addFiles(paths)` (bỏ trùng), `removeItem`, `selectItem`, `applyRegionsToAll()` (scale bbox theo độ phân giải; mask giữ nguyên vì engine resize theo bbox), `processAll()` (submit mọi item có region và chưa chạy/đã lỗi), item hiển thị trạng thái/tiến độ.
- Test: addFiles bỏ trùng; applyRegionsToAll scale đúng và id region giữ; buildSpecs bỏ item không có region; job event cập nhật đúng item.
- [ ] → commit `feat(app): batch queue with apply-regions-to-all`.

### Task 10: Proxy playback trong Viewer + Preview 5s Trước/Sau

**Files:** `shared/Viewer.tsx`, `tools/remover/PreviewBar.tsx`, `RemoverTool.tsx`, i18n.
- Khi thêm item: gọi `proxy` → lưu path; Viewer có prop `videoUrl` → `<video>` (muted, seek theo time, Play/Pause), fallback ảnh frame.
- Nút "Preview 5s" (ở vị trí đang xem) → job preview → hai nút "Trước"/"Sau" phát lặp clip tương ứng (ẩn khung region khi xem "Sau"); "Đóng preview".
- [ ] → commit `feat(app): proxy playback and 5s before/after preview`.

### Task 11: UI OCR subtitle + Tinh chỉnh logo

**Files:** `RegionsPanel.tsx`, `Viewer.tsx` (hiển thị mask tinh chỉnh), `model.ts`, i18n.
- Vùng Phụ đề: checkbox "Tự dò chữ (OCR) trong vùng" (`detect: auto`, mặc định bật); nút "Tự tìm vùng phụ đề" → job detect toàn khung → đặt bbox = `suggested`.
- Vùng Logo: nút "Tinh chỉnh" → `refine-logo` → `mask`; hiển thị mask (ảnh PNG phủ màu) trong box; "Bỏ tinh chỉnh". Đổi bbox → xoá mask.
- [ ] → commit `feat(app): OCR subtitle options and logo mask refine UI`.

### Task 12: Auto-update

**Files:** `app/src/main/updater.ts`, `ipc.ts`, `shared/settings.ts` (`autoUpdate: true`), `shell/UpdateBanner.tsx`, `SettingsTool.tsx`, `package.json` (+electron-updater), `tests/updater.test.ts`.
- `shouldCheckForUpdates({packaged, smoke, enabled, env})` (test); `initUpdater(...)`: `autoDownload`, sự kiện `update-available|downloaded|error` → IPC `update:status`; `update:install` → `quitAndInstall`; `update:check`.
- [ ] → commit `feat(app): auto-update via electron-updater`.

### Task 13: Xuất báo cáo lỗi

**Files:** `app/src/main/report.ts`, `ipc.ts`, `preload`, `SettingsTool.tsx`, `EngineGate.tsx` (nút trong màn lỗi), `JobPanel.tsx` (khi job lỗi), `tests/report.test.ts`.
- `buildReport({logsDir, system, maxLogs}) -> Uint8Array` (zip fflate: `system.json`, `logs/*.log` 5 file mới nhất); IPC `report:export` → hộp thoại lưu `SubtitleRemover-report-<ts>.zip`.
- Test: zip giải nén ra đúng file, chỉ 5 log mới nhất, system.json parse được.
- [ ] → commit `feat(app): export error report`.

### Task 14: Cổng chất lượng + runtime pack 0.2.0 + ghi chú

- engine pytest, app typecheck/lint/test/build, `dist:mac:dir` + smoke, build lại pack `mac-arm64-mps` 0.2.0 (onnxruntime) và kiểm tra nhanh bản đóng gói qua manifest local.
- Ghi `docs/superpowers/notes/2026-10-gd2-build.md`.
- [ ] → commit `docs: GD2 build notes`.
