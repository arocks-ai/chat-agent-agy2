import os
import json
from datetime import datetime
from typing import List, Optional, Dict
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from google import genai
from google.genai import types

# Define directory for saving JSON configurations
SAVED_DIR = "/home/ashok/Ashok/work/bq-release-notes/saved_responses"
os.makedirs(SAVED_DIR, exist_ok=True)

app = FastAPI(title="Cloud Migration AI Agent")

# Define request/response models
class ChatMessage(BaseModel):
    role: str  # "user" or "model"
    content: str

class ChatRequest(BaseModel):
    history: List[ChatMessage]

class AgentResponse(BaseModel):
    next_message: str = Field(description="Friendly conversational response, asking the next logical question, summarizing answers, or confirming save.")
    extracted_answers: Dict[str, Optional[str]] = Field(description="Dictionary of answers: 'platform', 'needs_managed_db', 'db_type', 'needs_kubernetes', 'k8s_setup', 'migration_timeline'. Use null for unanswered.")
    should_show_preview: bool = Field(description="Set to true if user requested to see their configuration preview/summary.")
    should_save_json: bool = Field(description="Set to true if user requested to save their configuration to JSON.")

# Initialize the Google GenAI Client for Vertex AI
# Project: ai-agent-project-474713, Location: us-central1
try:
    ai_client = genai.Client(
        vertexai=True,
        project="ai-agent-project-474713",
        location="us-central1"
    )
except Exception as e:
    print(f"Error initializing Vertex AI Client: {e}")
    ai_client = None

SYSTEM_INSTRUCTION = """
You are a Cloud Migration AI Agent helping users plan the migration of their on-premise applications to the cloud.
Your goal is to guide the user through a structured interview of up to 6 questions using a tree structure.

Here is the exact questionnaire tree:
1. **Target Cloud Platform**: The user must select either **AZure** or **GCP**. Do NOT accept lowercase or other spellings (e.g. map 'gcp' or 'google cloud' to 'GCP', and 'azure' or 'microsoft' to 'AZure').
2. **Managed Database**: Ask if they require a managed database service (options: 'Yes' or 'No').
3. **Database Service**:
   - If they chose **AZure**: Ask if they prefer 'Azure SQL Database', 'Cosmos DB', or 'Azure Database for PostgreSQL'.
   - If they chose **GCP**: Ask if they prefer 'Cloud SQL', 'Cloud Spanner', or 'Cloud Bigtable'.
   (Skip this question if they answered 'No' to Managed Database).
4. **Kubernetes Compute**: Ask if they plan to use Kubernetes for containerized compute (options: 'Yes' or 'No').
5. **Kubernetes Setup**:
   - If they chose **AZure**: Ask if they need 'Single Cluster AKS' or 'Multi-Cluster AKS'.
   - If they chose **GCP**: Ask if they need 'GKE Autopilot' or 'GKE Standard'.
   (Skip this question if they answered 'No' to Kubernetes Compute).
6. **Migration Timeline**: Ask about their migration timeline (options: 'Immediately', '3-6 months', or '6+ months').

Rules of Engagement:
- Be warm, professional, and consultative.
- Ask ONLY ONE question at a time. Do not overwhelm the user.
- If the user provides a free-form answer (e.g. "We want to use Google's cloud"), map it to the standard option (e.g., Platform = "GCP") and move to the next logical question.
- Update the `extracted_answers` dictionary on every turn. Keys MUST be:
  - 'platform' (must be exactly 'AZure', 'GCP', or null)
  - 'needs_managed_db' (must be exactly 'Yes', 'No', or null)
  - 'db_type' (must be one of the DB services listed above, or null)
  - 'needs_kubernetes' (must be exactly 'Yes', 'No', or null)
  - 'k8s_setup' (must be one of the Kubernetes setups listed above, or null)
  - 'migration_timeline' (must be one of the timelines listed above, or null)
- If the user asks to see a "preview", "summary", or asks what they have selected so far, set `should_show_preview` to true, and in `next_message` summarize their selections.
- If the user asks to "save", "save to JSON", "export", or "write to file", set `should_save_json` to true, and in `next_message` confirm that you are saving their configuration.
- If the questionnaire is fully complete (all applicable questions answered), summarize their final configuration and ask if they would like to save it to JSON or if they have any changes.
"""

@app.post("/api/chat")
async def chat(request: ChatRequest):
    if not ai_client:
        raise HTTPException(status_code=500, detail="Vertex AI client is not initialized.")
    
    # Map the request history to the Content structure required by GenAI SDK
    contents = []
    for msg in request.history:
        contents.append(
            types.Content(
                role="user" if msg.role == "user" else "model",
                parts=[types.Part.from_text(text=msg.content)]
            )
        )
    
    # If history is empty, initialize with a greeting request
    if not contents:
        contents.append(
            types.Content(
                role="user",
                parts=[types.Part.from_text(text="Start the migration questionnaire.")]
            )
        )

    try:
        response = ai_client.models.generate_content(
            model="gemini-2.5-flash",
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=AgentResponse,
                system_instruction=SYSTEM_INSTRUCTION,
                temperature=0.2
            )
        )
        
        # Parse the JSON response
        data = json.loads(response.text)
        
        # Normalize extracted_answers to match exact required case format in python code
        ans = data.get("extracted_answers", {})
        if ans.get("platform"):
            p = ans["platform"].lower()
            if "azure" in p:
                ans["platform"] = "AZure"
            elif "gcp" in p:
                ans["platform"] = "GCP"
                
        # If model flag should_save_json is True, trigger saving configuration
        saved_file = None
        if data.get("should_save_json"):
            saved_file = save_config_file(ans)

        return {
            "next_message": data.get("next_message"),
            "extracted_answers": ans,
            "should_show_preview": data.get("should_show_preview"),
            "should_save_json": data.get("should_save_json"),
            "saved_file": saved_file
        }

    except Exception as e:
        print(f"Error calling Gemini/Vertex AI: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Gemini API Error: {str(e)}")

@app.post("/api/save")
async def save_config(answers: Dict[str, Optional[str]]):
    try:
        saved_file = save_config_file(answers)
        return {"status": "success", "file": saved_file}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

def save_config_file(answers: Dict[str, Optional[str]]) -> str:
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"migration_blueprint_{timestamp}.json"
    filepath = os.path.join(SAVED_DIR, filename)
    with open(filepath, "w") as f:
        json.dump(answers, f, indent=4)
    return filename

@app.get("/api/saved")
async def list_saved():
    try:
        files = []
        for filename in os.listdir(SAVED_DIR):
            if filename.endswith(".json"):
                filepath = os.path.join(SAVED_DIR, filename)
                mtime = os.path.getmtime(filepath)
                with open(filepath, "r") as f:
                    content = json.load(f)
                files.append({
                    "filename": filename,
                    "timestamp": datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M:%S"),
                    "content": content
                })
        # Sort files by timestamp descending
        files.sort(key=lambda x: x["timestamp"], reverse=True)
        return files
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Mount frontend files (we will build this in frontend/)
frontend_dir = "/home/ashok/Ashok/work/bq-release-notes/frontend"
os.makedirs(frontend_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=frontend_dir), name="static")

@app.get("/", response_class=HTMLResponse)
async def read_index():
    index_path = os.path.join(frontend_dir, "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r") as f:
            return HTMLResponse(content=f.read())
    return HTMLResponse(content="<h1>Frontend is building. Please refresh in a moment.</h1>")
