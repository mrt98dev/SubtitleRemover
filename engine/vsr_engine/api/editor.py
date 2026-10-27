from fastapi import APIRouter, HTTPException, BackgroundTasks
from vsr_engine.editor.models import ProjectJSON
from vsr_engine.editor.renderer import render_project
import os
import uuid
import asyncio

editor_router = APIRouter()

@editor_router.post("/render")
async def render_editor_project(project: ProjectJSON):
    # Tạo đường dẫn file xuất ngẫu nhiên trong temp cho MVP
    output_path = os.path.join(os.path.expanduser("~"), "Downloads", f"export_{uuid.uuid4().hex[:8]}.mp4")
    
    # Render (Để đơn giản chạy trong threadpool)
    loop = asyncio.get_event_loop()
    try:
        await loop.run_in_executor(None, render_project, project, output_path)
        return {"status": "success", "output": output_path}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
