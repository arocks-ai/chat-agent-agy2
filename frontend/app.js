// State variables
let chatHistory = [];
let currentAnswers = {
    platform: null,
    needs_managed_db: null,
    db_type: null,
    needs_kubernetes: null,
    k8s_setup: null,
    migration_timeline: null
};

// DOM Elements
const chatMessages = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const resetBtn = document.getElementById('resetBtn');
const suggestionContainer = document.getElementById('suggestionContainer');
const savedList = document.getElementById('savedList');

const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const jsonCode = document.getElementById('jsonCode');
const copyJsonBtn = document.getElementById('copyJsonBtn');
const saveBtn = document.getElementById('saveBtn');
const previewBtn = document.getElementById('previewBtn');

// Initialize the app
window.addEventListener('DOMContentLoaded', () => {
    // Render Lucide icons
    lucide.createIcons();
    
    // Set up event listeners
    chatForm.addEventListener('submit', handleFormSubmit);
    resetBtn.addEventListener('click', resetConversation);
    saveBtn.addEventListener('click', () => saveConfiguration(currentAnswers));
    previewBtn.addEventListener('click', triggerPreviewRequest);
    copyJsonBtn.addEventListener('click', copyJsonToClipboard);

    // Initial greeting
    startQuestionnaire();
    loadSavedBlueprints();
});

// Start / Reset Questionnaire
async function startQuestionnaire() {
    chatMessages.innerHTML = '';
    chatHistory = [];
    resetAnswersState();
    updateDashboardUI();
    
    // Add initial thinking indicator
    showThinking(true);
    
    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ history: [] })
        });
        
        if (!response.ok) throw new Error("Failed to initialize conversation");
        
        const data = await response.json();
        showThinking(false);
        
        // Add greeting message
        addMessage('agent', data.next_message);
        
        // Save to history
        chatHistory.push({ role: 'model', content: data.next_message });
        
        // Update answers
        updateAnswers(data.extracted_answers);
    } catch (err) {
        showThinking(false);
        addMessage('agent', "Hello! I am your Cloud Migration Agent. I'm ready to help you build your migration blueprint. Which cloud platform are you planning to migrate to: **AZure** or **GCP**?");
        showToast("Vertex AI initialization failed. Operating in fallback mode.", "error");
    }
}

// Reset Local State
function resetAnswersState() {
    currentAnswers = {
        platform: null,
        needs_managed_db: null,
        db_type: null,
        needs_kubernetes: null,
        k8s_setup: null,
        migration_timeline: null
    };
}

function resetConversation() {
    if (confirm("Are you sure you want to restart the questionnaire? All current progress will be lost.")) {
        startQuestionnaire();
        showToast("Conversation restarted.", "success");
    }
}

// Handle message sending
async function handleFormSubmit(e) {
    e.preventDefault();
    const text = userInput.value.trim();
    if (!text) return;
    
    await sendMessage(text);
}

async function sendMessage(text) {
    // Add user message to UI
    addMessage('user', text);
    userInput.value = '';
    
    // Add to history
    chatHistory.push({ role: 'user', content: text });
    
    // Show thinking indicator
    showThinking(true);
    
    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ history: chatHistory })
        });
        
        showThinking(false);
        if (!response.ok) throw new Error("Server error");
        
        const data = await response.json();
        
        // Add agent response to UI
        addMessage('agent', data.next_message);
        chatHistory.push({ role: 'model', content: data.next_message });
        
        // Update answers and UI
        updateAnswers(data.extracted_answers);
        
        // Check if backend saved it
        if (data.should_save_json && data.saved_file) {
            showToast(`Configuration saved automatically as ${data.saved_file}!`, "success");
            loadSavedBlueprints();
        }
        
    } catch (err) {
        showThinking(false);
        addMessage('agent', "Sorry, I encountered an issue connecting to the model backend. Let's try again.");
        showToast("Failed to fetch response.", "error");
    }
}

// Update answers dictionary
function updateAnswers(newAnswers) {
    if (!newAnswers) return;
    
    // Merge updates
    Object.keys(currentAnswers).forEach(key => {
        if (newAnswers[key] !== undefined && newAnswers[key] !== null) {
            currentAnswers[key] = newAnswers[key];
        }
    });
    
    updateDashboardUI();
}

// Update Dashboard visualization and JSON viewer
function updateDashboardUI() {
    let answeredCount = 0;
    let totalQuestions = 4; // Always base: Platform, DB Option, K8s Option, Timeline
    
    // Check Platform
    const platformVal = currentAnswers.platform;
    updateCard('platform', platformVal);
    if (platformVal) answeredCount++;
    
    // Check Managed DB Option
    const dbOptVal = currentAnswers.needs_managed_db;
    updateCard('needs_managed_db', dbOptVal);
    if (dbOptVal) answeredCount++;
    
    // Check DB Service type (conditional)
    const dbCard = document.getElementById('card-db_type');
    if (dbOptVal === 'Yes') {
        totalQuestions++;
        dbCard.style.display = 'flex';
        const dbTypeVal = currentAnswers.db_type;
        updateCard('db_type', dbTypeVal);
        if (dbTypeVal) answeredCount++;
    } else {
        dbCard.style.display = 'none';
        currentAnswers.db_type = null; // reset if user changed mind
    }
    
    // Check Kubernetes Compute Option
    const k8sOptVal = currentAnswers.needs_kubernetes;
    updateCard('needs_kubernetes', k8sOptVal);
    if (k8sOptVal) answeredCount++;
    
    // Check Kubernetes Setup (conditional)
    const k8sCard = document.getElementById('card-k8s_setup');
    if (k8sOptVal === 'Yes') {
        totalQuestions++;
        k8sCard.style.display = 'flex';
        const k8sSetupVal = currentAnswers.k8s_setup;
        updateCard('k8s_setup', k8sSetupVal);
        if (k8sSetupVal) answeredCount++;
    } else {
        k8sCard.style.display = 'none';
        currentAnswers.k8s_setup = null; // reset if user changed mind
    }
    
    // Check Migration Timeline
    const timelineVal = currentAnswers.migration_timeline;
    updateCard('migration_timeline', timelineVal);
    if (timelineVal) answeredCount++;
    
    // Compute & update progress
    const percent = Math.round((answeredCount / totalQuestions) * 100);
    progressFill.style.width = `${percent}%`;
    progressText.innerText = `${percent}% Complete`;
    
    // Update raw JSON preview
    jsonCode.innerText = JSON.stringify(currentAnswers, null, 4);
    
    // Update Dynamic Suggestion Chips
    renderSuggestionChips();
}

function updateCard(key, value) {
    const card = document.getElementById(`card-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    if (value) {
        card.classList.add('active');
        valEl.innerText = value;
    } else {
        card.classList.remove('active');
        valEl.innerText = "Pending...";
    }
}

// Render dynamic chips for the next logical questions
function renderSuggestionChips() {
    suggestionContainer.innerHTML = '';
    let chips = [];
    
    if (!currentAnswers.platform) {
        chips = ["AZure", "GCP"];
    } else if (currentAnswers.needs_managed_db === null) {
        chips = ["Yes", "No"];
    } else if (currentAnswers.needs_managed_db === 'Yes' && !currentAnswers.db_type) {
        if (currentAnswers.platform === 'AZure') {
            chips = ["Azure SQL Database", "Cosmos DB", "Azure Database for PostgreSQL"];
        } else {
            chips = ["Cloud SQL", "Cloud Spanner", "Cloud Bigtable"];
        }
    } else if (currentAnswers.needs_kubernetes === null) {
        chips = ["Yes", "No"];
    } else if (currentAnswers.needs_kubernetes === 'Yes' && !currentAnswers.k8s_setup) {
        if (currentAnswers.platform === 'AZure') {
            chips = ["Single Cluster AKS", "Multi-Cluster AKS"];
        } else {
            chips = ["GKE Autopilot", "GKE Standard"];
        }
    } else if (!currentAnswers.migration_timeline) {
        chips = ["Immediately", "3-6 months", "6+ months"];
    } else {
        // Complete state
        chips = ["Save Configuration", "Restart Questionnaire"];
    }
    
    chips.forEach(chipText => {
        const chip = document.createElement('button');
        chip.className = 'chip';
        chip.innerText = chipText;
        chip.addEventListener('click', () => handleChipClick(chipText));
        suggestionContainer.appendChild(chip);
    });
}

function handleChipClick(text) {
    if (text === "Save Configuration") {
        saveConfiguration(currentAnswers);
    } else if (text === "Restart Questionnaire") {
        resetConversation();
    } else {
        sendMessage(text);
    }
}

// Append Chat Messages
function addMessage(role, text) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;
    
    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    
    // Parse basic markdown-style formatting if present
    bubble.innerHTML = formatMarkdown(text);
    
    const time = document.createElement('span');
    time.className = 'message-time';
    const now = new Date();
    time.innerText = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    messageDiv.appendChild(bubble);
    messageDiv.appendChild(time);
    chatMessages.appendChild(messageDiv);
    
    // Scroll to bottom
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Toggle thinking state
function showThinking(show) {
    const existing = document.getElementById('thinkingIndicator');
    if (show && !existing) {
        const thinkingDiv = document.createElement('div');
        thinkingDiv.className = 'message agent';
        thinkingDiv.id = 'thinkingIndicator';
        thinkingDiv.innerHTML = `
            <div class="thinking-bubble">
                <span class="dot"></span>
                <span class="dot"></span>
                <span class="dot"></span>
            </div>
        `;
        chatMessages.appendChild(thinkingDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    } else if (!show && existing) {
        existing.remove();
    }
}

// Helper to format basic bold and lists
function formatMarkdown(text) {
    // Bold: **text**
    let formatted = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    // Bullets: - item or * item
    formatted = formatted.replace(/^\s*[-*]\s+(.*?)$/gm, '<li>$1</li>');
    // Wrap lists
    if (formatted.includes('<li>')) {
        // Simple trick to wrap consecutive li elements
        formatted = formatted.replace(/(<li>.*?<\/li>)/gs, '<ul>$1</ul>');
        formatted = formatted.replace(/<\/ul>\s*<ul>/g, '');
    }
    // Newlines
    formatted = formatted.replace(/\n/g, '<br>');
    return formatted;
}

// Force Preview Summary request
function triggerPreviewRequest() {
    sendMessage("Show preview");
}

// Copy JSON state to clipboard
function copyJsonToClipboard() {
    const code = jsonCode.innerText;
    navigator.clipboard.writeText(code).then(() => {
        showToast("JSON configuration copied to clipboard!", "success");
    }).catch(err => {
        showToast("Failed to copy JSON.", "error");
    });
}

// Save Configuration via REST API
async function saveConfiguration(answers) {
    try {
        const response = await fetch('/api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(answers)
        });
        
        if (!response.ok) throw new Error("Save request failed");
        const data = await response.json();
        
        showToast(`Configuration successfully saved as ${data.file}!`, "success");
        loadSavedBlueprints();
    } catch (err) {
        showToast("Failed to save configuration.", "error");
    }
}

// Load previously saved blueprints
async function loadSavedBlueprints() {
    try {
        const response = await fetch('/api/saved');
        if (!response.ok) throw new Error("Failed to fetch saved list");
        
        const files = await response.json();
        savedList.innerHTML = '';
        
        if (files.length === 0) {
            savedList.innerHTML = '<div class="no-saved">No configurations saved yet.</div>';
            return;
        }
        
        files.forEach(file => {
            const item = document.createElement('div');
            item.className = 'saved-item';
            
            const platformBadge = file.content.platform ? 
                `<span class="saved-badge">${file.content.platform}</span>` : '';
            const dbBadge = file.content.db_type ? 
                `<span class="saved-badge">${file.content.db_type}</span>` : '';
            const k8sBadge = file.content.k8s_setup ? 
                `<span class="saved-badge">${file.content.k8s_setup}</span>` : '';
            
            item.innerHTML = `
                <div class="saved-item-header">
                    <span class="saved-item-title">${file.filename}</span>
                    <span class="saved-item-time">${file.timestamp}</span>
                </div>
                <div class="saved-item-details">
                    ${platformBadge}
                    ${dbBadge}
                    ${k8sBadge}
                </div>
            `;
            
            item.addEventListener('click', () => loadHistoricalBlueprint(file.content, file.filename));
            savedList.appendChild(item);
        });
    } catch (err) {
        console.error(err);
    }
}

// Load a historical blueprint into the preview panel
function loadHistoricalBlueprint(answers, filename) {
    updateAnswers(answers);
    showToast(`Loaded ${filename} into preview dashboard.`, "success");
}

// Toast Notifications helper
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const iconName = type === 'success' ? 'check-circle' : 'alert-triangle';
    
    toast.innerHTML = `
        <i data-lucide="${iconName}"></i>
        <div class="toast-content">${message}</div>
    `;
    
    container.appendChild(toast);
    lucide.createIcons(); // Render toast icon
    
    // Animate out and remove
    setTimeout(() => {
        toast.style.animation = 'slideIn 0.3s ease reverse forwards';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}
