# Preview: Conversational UI Workflows Migration Plan

This document details how to transition our static cloud migration questionnaire into a dynamic, node-based **Conversational UI Workflow Designer**. 

Instead of showing flat cards on the dashboard, the interface will render a visual flowchart showing the active conversation path, completed steps, and alternative branches in real time.

---

## Visual Mockup of the Flow Workspace

Below is a UI concept showing how the workflow diagram integrates with the active migration assistant chat:

![Conversational Workflow UI Mockup](/home/ashok/.gemini/antigravity-cli/brain/3611b9bd-8288-4f97-88e7-bcc7a4c7ffbb/conversational_workflow_ui_mockup_1781638794858.jpg)

---

## 1. Backend Changes (FastAPI & GenAI)

To enable dynamically branched workflows, we need to move away from a hardcoded decision list to a graph-based state machine.

### A. Workflow Schema Node Definition
We will introduce a `workflow.json` configuration file that models the questions as graph nodes:
```json
{
  "start_node": "cloud_platform",
  "nodes": {
    "cloud_platform": {
      "question": "Which cloud platform are you migrating to?",
      "options": ["AZure", "GCP"],
      "next": {
        "AZure": "db_required_azure",
        "GCP": "db_required_gcp"
      }
    },
    "db_required_gcp": {
      "question": "Do you need a managed database on GCP?",
      "options": ["Yes", "No"],
      "next": {
        "Yes": "db_type_gcp",
        "No": "k8s_required_gcp"
      }
    }
  }
}
```

### B. Code Adjustments Preview in [backend/main.py](file:///home/ashok/Ashok/work/bq-release-notes/backend/main.py)
We would replace the static instruction flow with a router function that queries this graph structure. Below is a preview of the structural backend adjustments:

```diff
# Code preview for backend/main.py (not yet written to file)

+ class WorkflowState(BaseModel):
+     current_node: str = Field(description="The ID of the active workflow node (e.g. 'cloud_platform', 'db_type_gcp')")
+     history: List[str] = Field(description="List of node IDs visited so far in order")
+     node_values: Dict[str, str] = Field(description="Key-value pairs of collected answers mapped by node ID")

class AgentResponse(BaseModel):
     next_message: str
     extracted_answers: Dict[str, Optional[str]]
+    workflow_state: WorkflowState  # Track visual nodes
     should_show_preview: bool
     should_save_json: bool
```

---

## 2. Frontend Changes (HTML, CSS & JS)

### A. UI Element Replacements in [frontend/index.html](file:///home/ashok/Ashok/work/bq-release-notes/frontend/index.html)
We would replace the static `.dashboard-grid` card elements with a flexible SVG canvas (`.workflow-canvas`) that renders flowchart boxes and connections dynamically:

```diff
# Code preview for frontend/index.html (not yet written to file)

-  <div class="dashboard-grid">
-      <div class="blueprint-card" id="card-platform" data-key="platform">...</div>
-      ...
-  </div>
+  <div class="workflow-designer-container">
+      <div class="flowchart-controls">
+          <button class="btn btn-secondary btn-sm" id="zoomInBtn"><i data-lucide="zoom-in"></i></button>
+          <button class="btn btn-secondary btn-sm" id="zoomOutBtn"><i data-lucide="zoom-out"></i></button>
+      </div>
+      <div class="workflow-canvas-wrapper">
+          <svg class="workflow-svg-connections" id="connectionsSvg"></svg>
+          <div class="workflow-nodes-layer" id="nodesContainer"></div>
+      </div>
+  </div>
```

### B. Interactive Nodes & Connections in [frontend/app.js](file:///home/ashok/Ashok/work/bq-release-notes/frontend/app.js)
The script will now pull the full workflow topology from the backend and draw the nodes:
1. Completed nodes will be highlighted in green/blue.
2. The active question node will glow in neon cyan.
3. Untargeted nodes (on other branches) will be shown in a faded state.
4. Clicking any node on the graph will scroll the chat or pop up descriptions of the parameters.

---

## 3. New API Endpoint

We need to add a workflow metadata retrieval endpoint to the backend:
```python
@app.get("/api/workflow")
async def get_workflow():
    # Returns the full layout positions, connections, and nodes of the question tree
    return load_workflow_graph_json()
```
