# GĐ1 — MVP desktop (UX A): Implementation Plan

> **Cho agent thực thi:** làm tuần tự từng Task, đánh dấu checkbox (`- [ ]` → `- [ ]`) khi xong. Mỗi Task theo TDD khi có logic: viết test → chạy thấy fail → code → chạy thấy pass → commit. Commit message kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Goal:** Người dùng không biết code cài app (`.dmg` macOS arm64 / NSIS Windows x64), lần đầu mở app tải runtime + model, rồi kéo-thả một video, khoanh bbox subtitle/logo tĩnh, chọn chế độ chất lượng, bấm Xử lý, xem tiến độ, Huỷ được, xong thì mở thư mục kết quả.

**Architecture:** `app/` là Electron (electron-vite) + React/TS. Main process quản lý vòng đời sidecar Python (`python -m vsr_engine serve`), runtime pack + model (downloader có resume/SHA256/mirror), settings, IPC, log phiên. Renderer là shell có sidebar công cụ (registry tĩnh `tools.ts`), công cụ Remover + Settings, gọi thẳng engine qua HTTP/WebSocket `127.0.0.1:<port>` với token lấy từ main qua IPC. Spec: `docs/superpowers/specs/2026-10-07-subtitle-remover-design.md` (mục 2, 4, 5, 6, 8).

**Tech Stack:** Node 22, pnpm 9, Electron 44, electron-vite 5 (Vite 7), React 19, TypeScript 5.9, zustand, i18next/react-i18next, node-tar, Vitest 4 (+ jsdom, Testing Library), ESLint 9 + typescript-eslint, electron-builder 26. Engine: thêm CORS, encoder theo job, watchdog tiến trình cha, script build runtime pack (python-build-standalone qua `uv python install`).

**Ngoài phạm vi GĐ1:** hàng đợi batch, preview Trước/Sau, proxy, OCR, tinh chỉnh logo, auto-update, báo cáo lỗi (GĐ2); timeline, watermark động, brush, ProPainter (GĐ3); ký/notarize thật (không có cert — cấu hình sẵn nhưng tắt); Playwright-Electron e2e (để sau, chỉ Vitest).

---

## Quyết định kỹ thuật (lệch/diễn giải spec)

1. **Runtime thay cho PyInstaller.** Spec mục 2 ghi sidecar PyInstaller; spec mục 6 lại tách "runtime torch tải riêng, version độc lập". Chọn: **runtime pack** = python-build-standalone (lấy qua `uv python install`) + toàn bộ dependency (torch theo accelerator), nén `.tar.gz` theo `mac-arm64-mps`, `win-x64-cuda`, `win-x64-directml`, `win-x64-cpu`, mô tả bằng `runtime-manifest.json` (url + mirror, sha256, size, version). **Mã nguồn `vsr_engine` đi kèm bộ cài** (`extraResources/engine/vsr_engine`, chạy bằng `PYTHONPATH`) chứ không nằm trong pack → đúng ý "bộ cài = Electron + engine core + ffmpeg", sửa engine không phải tải lại pack.
2. **Manifest:** app tải manifest từ URL cấu hình (`SR_RUNTIME_MANIFEST` hoặc hằng `DEFAULT_MANIFEST_URL` trỏ GitHub Releases — repo chưa có remote nên là placeholder), lỗi thì dùng bản đóng gói sẵn `app/resources/runtime-manifest.json`. Model STTN/LAMA trong manifest trỏ thẳng file của VSR upstream (pin commit, LAMA chia phần → trường `parts`), có sha256 thật.
3. **Dev mode:** nếu có `engine/.venv` thì dùng luôn, bỏ qua tải runtime; models mặc định `~/.subtitle-remover/models` (giống engine). Bản đóng gói dùng `userData/runtime`, `userData/models`.
4. **Renderer gọi engine trực tiếp** (fetch/WebSocket) → engine bật CORS (mọi origin, vẫn bắt buộc token; preflight không cần token). Ảnh frame lấy bằng fetch có header rồi `URL.createObjectURL`.
5. **"3 chế độ chất lượng":** UI có đủ Nhanh/Cân bằng/Chất lượng cao; "Chất lượng cao" (ProPainter) hiển thị nhưng disabled với chú thích "có ở bản sau" cho tới GĐ3, vì engine GĐ0 chưa có ProPainter.
6. **ffmpeg:** `app/scripts/fetch-ffmpeg.mjs` tải bản static vào `app/resources/bin/<platform>-<arch>/` (CI); local nếu chưa có thì main tìm ffmpeg hệ thống (PATH + `/opt/homebrew/bin`, `/usr/local/bin`).
7. **Code signing:** `mac.identity: null`, `notarize: false`, Windows không ký; để sẵn chỗ cấu hình qua env (CSC_LINK, APPLE_ID…) trong ghi chú.

## Cấu trúc file

```
.github/workflows/app.yml                  # typecheck/lint/test/build/package trên macos-14 + windows-latest
.github/workflows/runtime.yml              # build runtime pack theo ma trận accelerator (thủ công)
engine/
  vsr_engine/api/app.py                    # + CORS, /system/info thêm hardware
  vsr_engine/project.py                    # + RemoveSpec.encoder
  vsr_engine/pipeline.py                   # dùng encoder theo job
  vsr_engine/watchdog.py                   # thoát khi tiến trình cha chết (VSR_PARENT_PID)
  vsr_engine/system.py                     # thông tin phần cứng (RAM, OS, CPU)
  scripts/build_runtime_pack.py            # build pack + entry manifest
  tests/test_api.py, test_watchdog.py, test_system.py, test_runtime_pack.py
app/
  package.json  pnpm-lock.yaml  electron.vite.config.ts  electron-builder.yml
  tsconfig.json tsconfig.node.json tsconfig.web.json  eslint.config.mjs  vitest.config.ts
  resources/runtime-manifest.json  resources/icon.png  build/entitlements.mac.plist
  scripts/fetch-ffmpeg.mjs  scripts/smoke-launch.mjs  scripts/make-local-manifest.mjs
  src/shared/                              # dùng chung main + renderer (thuần TS)
    types.ts  outputName.ts  settings.ts
  src/main/
    index.ts  ipc.ts  log.ts  paths.ts  config.ts
    settingsStore.ts  downloader.ts  manifest.ts  runtime.ts  hardware.ts  sidecar.ts  ffmpeg.ts
  src/preload/index.ts  index.d.ts
  src/renderer/index.html
  src/renderer/src/
    main.tsx  App.tsx  styles.css  i18n/{index.ts,vi.json,en.json,zh.json}
    shell/{Shell.tsx,Sidebar.tsx}
    setup/SetupScreen.tsx
    tools/tools.ts
    tools/remover/{RemoverTool.tsx,store.ts,RegionsPanel.tsx,JobPanel.tsx}
    tools/settings/SettingsTool.tsx
    shared/{apiClient.ts,MediaDropzone.tsx,Viewer.tsx,geometry.ts,useEngine.ts}
  tests/ (vitest, *.test.ts[x]) + tests/fixtures/fake-engine.mjs
```

---

### Task 1: Engine — CORS, encoder theo job, thông tin phần cứng, watchdog

**Files:** Modify `engine/vsr_engine/api/app.py`, `project.py`, `pipeline.py`, `__main__.py`, `pyproject.toml` (thêm `psutil`); Create `engine/vsr_engine/system.py`, `engine/vsr_engine/watchdog.py`, `engine/tests/test_system.py`, `engine/tests/test_watchdog.py`; Modify `engine/tests/test_api.py`.

- [x] **Step 1: Test**
  - `test_api.py`: preflight `OPTIONS /system/health` với `Origin: http://localhost:5173` trả 200 + `access-control-allow-origin`, không cần token; `/system/info` có `hardware.total_ram`, `hardware.platform`; spec có `"encoder": "libx264"` được chấp nhận, giá trị lạ → 422.
  - `test_system.py`: `hardware_info()` trả `platform`, `machine`, `total_ram > 0`, `cpu_count >= 1`.
  - `test_watchdog.py`: `parent_alive(pid)` đúng cho pid hiện tại, sai cho pid không tồn tại; `start_watchdog(pid, on_dead, interval)` gọi `on_dead` khi tiến trình con (spawn `sleep`) bị kill.
- [x] **Step 2: Code**
  - `RemoveSpec.encoder: Literal["auto","libx264","h264_videotoolbox","h264_nvenc"] = "auto"`; `run_removal` dùng `dataclasses.replace(settings, encoder=spec.encoder)` khi khác `auto`.
  - `CORSMiddleware(allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])`.
  - `system.hardware_info()` (psutil); `watchdog.py` (psutil.pid_exists, thread daemon); `serve` đọc `VSR_PARENT_PID` → `os._exit(0)` khi cha chết.
- [x] **Step 3:** `uv run pytest -q -m "not models"` pass → commit `feat(engine): CORS, per-job encoder, hardware info, parent watchdog`.

### Task 2: Engine — script build runtime pack

**Files:** Create `engine/scripts/build_runtime_pack.py`, `engine/tests/test_runtime_pack.py`.

Pack layout: `<packId>/python/...` (python-build-standalone đã cài deps vào site-packages). Không kèm `vsr_engine` (đi theo app).

- [x] **Step 1: Test** (hàm thuần, không tải mạng): `pack_ids()` = 4 id; `torch_spec("win-x64-cuda")` trả index `cu126`; `torch_spec("win-x64-directml")` trả `torch==2.4.1`, `torchvision==0.19.1`, `torch-directml`; `python_exe(root, "win-...")` = `python/python.exe`, mac = `python/bin/python3`; `manifest_entry(path, id, version, url)` có `size`, `sha256` đúng (file tạm); `requirements_from_lock()` loại torch/torchvision khỏi danh sách export khi được yêu cầu.
- [x] **Step 2: Code** — CLI: `uv run python scripts/build_runtime_pack.py --pack mac-arm64-mps --out dist/runtime [--base-url URL]`:
  1. `uv python install 3.12 --install-dir <tmp>` → copy thư mục python vào `<stage>/python`.
  2. `uv export --no-dev --no-hashes --no-emit-project --frozen` → requirements; torch/torchvision cài riêng theo `torch_spec`.
  3. `uv pip install --python <stage python> --break-system-packages -r req`; xoá `__pycache__`, `tests` lớn không cần.
  4. Nén `tar.gz` → `<out>/<packId>-<version>.tar.gz`; ghi `<out>/<packId>.json` (entry manifest).
- [x] **Step 3:** test pass → commit `feat(engine): runtime pack build script`. Chạy nền build `mac-arm64-mps` (kiểm tra ở Task 14).

### Task 3: Scaffold app

**Files:** `app/package.json` (`packageManager: pnpm@9.15.9`), `electron.vite.config.ts`, 3 tsconfig, `eslint.config.mjs`, `vitest.config.ts`, `src/main/index.ts` (cửa sổ tối thiểu), `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/src/main.tsx`, `App.tsx`, `tests/smoke.test.ts`; `.gitignore` thêm `app/out/`, `app/dist/`, `app/resources/bin/`.

Scripts: `dev`, `build` (`electron-vite build`), `typecheck` (`tsc --noEmit -p tsconfig.node.json && tsc --noEmit -p tsconfig.web.json`), `lint`, `test` (`vitest run`), `dist:mac`, `dist:mac:dir`, `dist:win`.

- [x] **Step 1:** `pnpm install`; `pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass.
- [x] **Step 2:** commit `chore(app): scaffold electron-vite + react + ts`.

### Task 4: Settings dùng chung + mẫu tên file output

**Files:** Create `src/shared/types.ts`, `src/shared/settings.ts`, `src/shared/outputName.ts`, `src/main/settingsStore.ts`, `tests/outputName.test.ts`, `tests/settingsStore.test.ts`.

- `AppSettings = { outputDir: string | null; nameTemplate: string; encoder: Encoder; device: "auto"|"gpu"|"cpu"; language: "vi"|"en"|"zh"; runtimePack: PackId | null }`, `DEFAULT_SETTINGS` (`nameTemplate: "{name}_clean.{ext}"`).
- `outputPath(source, settings, sep)` → thay `{name}`, `{ext}`; outputDir null → cùng thư mục nguồn; nếu trùng source → thêm `_1`.
- `SettingsStore(file)`: `load()` merge default + bỏ field lạ, file hỏng → default; `update(patch)` ghi atomically (tmp + rename).
- [x] Test → code → pass → commit `feat(app): settings store and output name template`.

### Task 5: Downloader (resume, SHA256, mirror, parts)

**Files:** Create `src/main/downloader.ts`, `tests/downloader.test.ts`.

- `downloadFile(entry: FileEntry, dest, { onProgress, signal })`: với mỗi url (mirror) theo thứ tự: GET với `Range: bytes=<size .part>-` nếu `.part` tồn tại; server trả 200 → ghi lại từ đầu; 206 → append. Xong thì kiểm SHA256 (nếu sai → xoá `.part`, thử url kế tiếp). `entry.parts` → tải từng phần vào `<dest>.partN` rồi ghép, kiểm SHA256 tổng. Hỗ trợ `file://` (copy). Trả lỗi `DownloadError` gộp lỗi mọi mirror.
- Test với `http.createServer` local: tải đủ + sha đúng; resume (server cắt kết nối giữa chừng lần 1, lần 2 nhận Range → 206); mirror 1 trả 404 → dùng mirror 2; sha sai → lỗi và không để lại file đích; parts ghép đúng; abort qua `AbortController`.
- [x] Test → code → pass → commit `feat(app): resumable downloader with sha256 and mirrors`.

### Task 6: Manifest, chọn pack theo phần cứng, runtime manager

**Files:** Create `src/main/manifest.ts`, `src/main/hardware.ts`, `src/main/runtime.ts`, `src/main/config.ts`, `resources/runtime-manifest.json`, `tests/manifest.test.ts`, `tests/runtime.test.ts`.

- `manifest.ts`: type `RuntimeManifest { schema: 1; runtimeVersion; packs: Record<PackId, FileEntry & {version}>; models: Record<ModelId, { required: boolean; license?: string; files: (FileEntry & {path})[] }> }`; `parseManifest(json)` validate tối thiểu; `loadManifest(url, fallbackFile)`.
- `hardware.ts`: `choosePack(platform, arch, gpus)` → `mac-arm64-mps` | `win-x64-cuda` (có NVIDIA) | `win-x64-directml` | `win-x64-cpu`; `detectGpus()` (Windows: `nvidia-smi -L`, fallback `wmic path win32_VideoController get name`).
- `runtime.ts`: `RuntimeManager({ runtimeDir, modelsDir, manifest, devPython })`: `status()` → `{ runtime: "dev"|"installed"|"missing", pack, models: Record<id, boolean> }` (đọc `runtimeDir/<pack>/installed.json` có version); `install(pack, models, onProgress, signal)` → tải pack vào `runtimeDir/downloads`, giải nén vào thư mục tạm rồi rename, ghi `installed.json`; tải model vào `modelsDir/<path>`; `pythonPath()`.
- Test: chọn pack đúng cho từng tổ hợp; parse manifest lỗi → throw; status missing/installed/dev; install với manifest `file://` trỏ tar.gz tạo trong test → giải nén đúng, status installed, model có mặt; progress tổng tăng dần.
- [x] Test → code → pass → commit `feat(app): runtime manifest, pack selection and installer`.

### Task 7: Sidecar manager

**Files:** Create `src/main/sidecar.ts`, `src/main/ffmpeg.ts`, `tests/sidecar.test.ts`, `tests/fixtures/fake-engine.mjs`.

- `Sidecar({ command, args, env, readyTimeoutMs, healthIntervalMs, maxRestarts })` (EventEmitter): `start()` sinh token ngẫu nhiên (`crypto.randomBytes`), spawn với `VSR_TOKEN`, `VSR_PARENT_PID`; đọc stdout từng dòng, dòng JSON `{"event":"ready","port"}` → health `GET /system/health` (Bearer) → trạng thái `ready`, emit `status`. Tiến trình thoát bất thường → `crashed` → restart với backoff (500ms·2^n, tối đa `maxRestarts` liên tiếp trong 60s) → hết lượt thì `failed`. Health check định kỳ fail 3 lần → kill + restart. `stop()` → SIGTERM, sau 3s SIGKILL; không restart. Ghi stderr vào logger.
- `ffmpeg.ts`: `findFfmpeg(resourcesBin)` → bundled hoặc PATH + `/opt/homebrew/bin`, `/usr/local/bin`.
- `fake-engine.mjs`: HTTP server Node in dòng ready, kiểm token; biến môi trường `FAKE_CRASH_AFTER_MS` để tự thoát.
- Test: ready + health; token sai → health 401 (fake kiểm token); crash → tự restart (port mới, emit `restarted`); vượt maxRestarts → `failed`; stop không restart; ready timeout → lỗi.
- [x] Test → code → pass → commit `feat(app): sidecar lifecycle manager`.

### Task 8: Main wiring — log, paths, IPC, preload

**Files:** Create `src/main/log.ts`, `src/main/paths.ts`, `src/main/ipc.ts`; Modify `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/shared/types.ts` (kiểu `Api`, `EngineState`, `SetupProgress`); Create `tests/log.test.ts`.

- `log.ts`: logger ghi `userData/logs/session-<ts>.log` (giữ 10 file gần nhất), có `rotateLogs(dir, keep)` (test).
- `paths.ts`: dev vs packaged (`app.isPackaged`): enginePath, resourcesBin, runtimeDir, modelsDir, devPython (`../engine/.venv/bin/python` hoặc `Scripts/python.exe`).
- IPC (`ipcMain.handle`): `settings:get|update`, `runtime:status`, `runtime:install` (progress qua `webContents.send('runtime:progress')`), `runtime:cancel`, `engine:get` (`{status, port, token, error}`), `engine:restart`, `dialog:openVideos`, `dialog:chooseDir`, `shell:showItem`, `shell:openPath`, `app:info` (platform, version, gpus). Event `engine:status`.
- `index.ts`: một instance (`requestSingleInstanceLock`), BrowserWindow (`contextIsolation`, `sandbox`, không nodeIntegration), CSP trong index.html cho phép `connect-src http://127.0.0.1:* ws://127.0.0.1:*`, `img-src blob: data:`; khi runtime sẵn sàng thì start sidecar với env `VSR_MODELS_DIR`, `VSR_FFMPEG/FFPROBE`, `PYTHONPATH`, `--device`; `before-quit` → `sidecar.stop()`.
- Preload: `contextBridge.exposeInMainWorld('api', …)` + `getPathForFile` (webUtils).
- [ ] typecheck/lint/test pass → commit `feat(app): main process wiring, IPC and preload API`.

### Task 9: i18n + shell + sidebar + registry công cụ

**Files:** Create `src/renderer/src/i18n/*`, `shell/Shell.tsx`, `shell/Sidebar.tsx`, `tools/tools.ts`, `styles.css`; Modify `App.tsx`; Create `tests/i18n.test.ts`, `tests/tools.test.ts`.

- `tools.ts`: `ToolDef { id; icon; labelKey; component; position: "top"|"bottom" }`; v1: `remover` (🧹, top), `settings` (⚙️, bottom).
- i18n: vi mặc định, en, zh; ngôn ngữ theo settings.
- Test: ba file ngôn ngữ cùng tập key (đệ quy); registry id duy nhất, mọi `labelKey` có trong vi.json.
- [ ] → commit `feat(app): shell with tool sidebar and i18n (vi/en/zh)`.

### Task 10: apiClient + useEngine

**Files:** Create `shared/apiClient.ts`, `shared/useEngine.ts`, `tests/apiClient.test.ts`.

- `createApiClient({port, token}, fetchImpl?, WebSocketImpl?)`: `health()`, `info()`, `probe(path)`, `frameUrl(path, t)` (fetch blob → objectURL), `submitRemove(spec)`, `listJobs()`, `cancelJob(id)`, `subscribeJobs(cb)` (WebSocket `/jobs/events?token=`, tự nối lại sau 1s khi đứt); lỗi HTTP → `ApiError(status, detail)` (đọc `detail` của FastAPI, kể cả mảng lỗi 422).
- Test: header Bearer; parse lỗi 400/422; subscribe nhận event và reconnect (WebSocket giả).
- [ ] → commit `feat(app): engine api client`.

### Task 11: Màn setup lần đầu

**Files:** Create `setup/SetupScreen.tsx`, `setup/format.ts`, `tests/format.test.ts`; Modify `App.tsx` (runtime chưa sẵn → SetupScreen; engine `starting` → màn chờ; `failed` → lỗi + nút Thử lại).

- Hiển thị phần cứng (GPU, pack đề xuất; Windows cho chọn CUDA/DirectML/CPU), dung lượng tải, nút Tải xuống, tiến độ (bytes, tốc độ, % theo file), Huỷ, Thử lại (resume).
- `format.ts`: `formatBytes`, `formatDuration`, `formatSpeed` (test).
- [ ] → commit `feat(app): first-run setup screen`.

### Task 12: Công cụ Remover (UX A)

**Files:** Create `shared/geometry.ts`, `shared/MediaDropzone.tsx`, `shared/Viewer.tsx`, `tools/remover/store.ts`, `RemoverTool.tsx`, `RegionsPanel.tsx`, `JobPanel.tsx`; tests `tests/geometry.test.ts`, `tests/removerStore.test.ts`.

- `geometry.ts`: `toVideoCoords(rect, viewSize, videoSize)` / `toViewCoords`, `normalizeRect` (kéo ngược chiều), `clampRect` vào khung, `suggestSubtitleBox(w,h)` (1/4 dưới, lề 5%), `hitTest(handle)` cho 8 tay nắm resize, `moveRect/resizeRect`.
- `store.ts` (zustand): `video` (path + VideoInfo), `regions`, `selectedId`, `quality`, `currentTime`, `job`; actions `setVideo`, `addRegion(kind)` (subtitle → gợi ý 1/4 dưới; logo → hộp giữa), `updateRegion`, `removeRegion`, `buildSpec(settings)` → `RemoveSpec` (output theo `outputPath`, encoder theo settings), `applyJobEvent`.
- Viewer: ảnh frame (thanh trượt thời gian, debounce 150ms), lớp overlay vẽ/kéo/resize bbox, chọn region.
- Dropzone: kéo-thả hoặc nút "Chọn video" (dialog); chỉ nhận đuôi video phổ biến; probe lỗi → thông báo.
- JobPanel: chọn chất lượng (High disabled), Xử lý → submit; tiến độ %, fps, ETA; Huỷ; xong → "Mở thư mục" (`shell:showItem`); lỗi → thông điệp + "Thử lại".
- Test geometry + store (buildSpec scale/đặt tên đúng, applyJobEvent cập nhật đúng job).
- [ ] → commit `feat(app): remover tool (drop, viewer, bbox, quality, progress)`.

### Task 13: Công cụ Settings

**Files:** Create `tools/settings/SettingsTool.tsx`.

- Thư mục output (chọn/đặt lại "cùng thư mục video"), mẫu tên file, encoder (auto/libx264/h264_videotoolbox/h264_nvenc), thiết bị (Auto/GPU/CPU → restart sidecar), ngôn ngữ, thông tin engine (version, device, ffmpeg).
- [ ] → commit `feat(app): settings tool`.

### Task 14: Đóng gói

**Files:** Create `app/electron-builder.yml`, `app/build/entitlements.mac.plist`, `app/resources/icon.png`, `app/scripts/fetch-ffmpeg.mjs`, `app/scripts/smoke-launch.mjs`, `app/scripts/make-local-manifest.mjs`; Modify `app/package.json`.

- electron-builder: `appId: io.github.subtitleremover.app`, `productName: SubtitleRemover`, `files: out/**`, `extraResources`: `../engine/vsr_engine` → `engine/vsr_engine` (lọc `__pycache__`), `resources/runtime-manifest.json`, `resources/bin/${os}-${arch}` → `bin`; mac `target: [{target: dmg, arch: arm64}, {target: dir, arch: arm64}]`, `identity: null`, `notarize: false`, `hardenedRuntime: true`; win `nsis` x64 (`oneClick: false`, `allowToChangeInstallationDirectory: true`); `publish: github` (placeholder owner).
- `smoke-launch.mjs`: chạy binary đóng gói với `SR_SMOKE=1` (main tự thoát mã 0 sau khi cửa sổ `did-finish-load`, mã 1 nếu renderer crash / lỗi) — timeout 30s.
- `make-local-manifest.mjs`: sinh manifest `file://` từ `engine/dist/runtime/*.json` để user test màn setup với pack build local.
- [ ] `pnpm build && pnpm dist:mac:dir` → `node scripts/smoke-launch.mjs` pass → commit `build(app): electron-builder config, ffmpeg fetch, smoke launch`.

### Task 15: CI

**Files:** Create `.github/workflows/app.yml`, `.github/workflows/runtime.yml`.

- `app.yml`: ma trận `macos-14`, `windows-latest`: setup pnpm/node 22 → `pnpm install --frozen-lockfile` → typecheck, lint, test, build → `node scripts/fetch-ffmpeg.mjs` → `electron-builder --mac dmg` / `--win nsis` (không ký) → upload artifact.
- `runtime.yml` (`workflow_dispatch` + tag `runtime-v*`): ma trận pack (`mac-arm64-mps` trên macos-14; 3 pack Windows trên windows-latest) → `build_runtime_pack.py` → upload artifact; job cuối gộp các entry thành `runtime-manifest.json` và đính kèm release.
- [ ] commit `ci: app build and runtime pack workflows`.

### Task 16: Ghi chú build GĐ1

**Files:** Create `docs/superpowers/notes/2026-10-gd1-build.md` (lệnh đã chạy + kết quả, checklist test tay, lệch spec).
- [ ] commit `docs: GD1 build notes`.
