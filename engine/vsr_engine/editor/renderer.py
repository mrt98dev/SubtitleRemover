import subprocess
import os
from .models import ProjectJSON

def render_project(project: ProjectJSON, output_path: str):
    """
    Advanced Renderer:
    - Tạo một canvas đen làm nền với độ dài tổng.
    - Overlay các clip video lên canvas theo start/end.
    - Mix các luồng audio với volume tương ứng.
    - Render Text bằng drawtext.
    """
    duration = project.duration
    if duration <= 0:
        duration = 5.0 # fallback

    inputs = []
    filters = []
    
    # 1. Base canvas
    filters.append(f"color=c=black:s=1920x1080:d={duration}[base];")
    
    video_labels = []
    audio_labels = []
    
    input_index = 0
    
    # Duyệt qua các track
    last_v_out = "[base]"
    
    for track in project.tracks:
        if track.type in ['video', 'audio']:
            for clip in track.clips:
                asset = next((a for a in project.assets if a.id == clip.assetId), None)
                if not asset:
                    continue
                    
                file_path = asset.url.replace('file://', '')
                inputs.extend(['-i', file_path])
                
                # Trim
                d = clip.end - clip.start
                
                if track.type == 'video' and asset.type == 'video':
                    v_filter = f"[{input_index}:v]trim=start={clip.sourceStart}:end={clip.sourceStart + d},setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:-1:-1:color=black[v{input_index}];"
                    filters.append(v_filter)
                    
                    next_out = f"[ov{input_index}]"
                    overlay = f"{last_v_out}[v{input_index}]overlay=enable='between(t,{clip.start},{clip.end})'{next_out};"
                    filters.append(overlay)
                    last_v_out = next_out
                    
                    # Nếu video có audio thì trích xuất audio ra
                    a_filter = f"[{input_index}:a]atrim=start={clip.sourceStart}:end={clip.sourceStart + d},asetpts=PTS-STARTPTS,volume={clip.volume},adelay={int(clip.start*1000)}|{int(clip.start*1000)}[a{input_index}];"
                    filters.append(a_filter)
                    audio_labels.append(f"[a{input_index}]")
                    
                elif track.type == 'audio' or asset.type == 'audio':
                    a_filter = f"[{input_index}:a]atrim=start={clip.sourceStart}:end={clip.sourceStart + d},asetpts=PTS-STARTPTS,volume={clip.volume},adelay={int(clip.start*1000)}|{int(clip.start*1000)}[a{input_index}];"
                    filters.append(a_filter)
                    audio_labels.append(f"[a{input_index}]")
                
                input_index += 1
                
        elif track.type == 'text':
            for clip in track.clips:
                if not clip.text:
                    continue
                # Escape text for FFmpeg
                safe_text = clip.text.replace("'", "").replace(":", "\\:")
                next_out = f"[txt{clip.id[:4]}]"
                drawtext = f"{last_v_out}drawtext=text='{safe_text}':fontcolor=white:fontsize=48:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,{clip.start},{clip.end})'{next_out};"
                filters.append(drawtext)
                last_v_out = next_out

    # Audio mixing
    if len(audio_labels) > 0:
        amix = "".join(audio_labels) + f"amix=inputs={len(audio_labels)}:duration=longest[outa]"
        filters.append(amix)
    
    # Final video stream is last_v_out
    final_v = f"{last_v_out}copy[outv]"
    # However we can just map last_v_out directly
    
    filter_complex = "".join(filters).strip(";")
    
    cmd = [
        'ffmpeg', '-y',
        *inputs,
        '-filter_complex', filter_complex,
        '-map', last_v_out,
    ]
    
    if len(audio_labels) > 0:
        cmd.extend(['-map', '[outa]'])
        
    cmd.extend([
        '-c:v', 'libx264', '-preset', 'fast',
        output_path
    ])
    
    print("Running FFmpeg:", " ".join(cmd))
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg failed: {result.stderr}")
        
    return output_path
