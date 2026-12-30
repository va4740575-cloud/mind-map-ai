# MindMap AI — Visual Mind Map & Short Notes Generator

A full-stack web application that converts any **topic**, **bullet outline**, or **pasted textbook paragraph** into both an **interactive visual mind map** and a **printable Short Notes Cheat Sheet**.

Built as a college project with a clean **Frontend + Backend + Database + AI** architecture.

---

## Key Features

- **Topic & Paragraph → Short Notes:** Paste a lecture paragraph or textbook excerpt and automatically extract **Key Definitions**, **Core Points**, **Uses & Steps**, **Examples**, and **Keywords to Recall**.
- **Dual View Mode:** Switch instantly between:
  - **Mind Map View** — balanced radial or left-to-right canvas with curved Bezier SVG connectors, pan, zoom, fit-to-screen, and collapse/expand branches.
  - **Short Notes Cheat Sheet View** — color-coded study cards with inline `+ Add Point`, one-click **Copy Notes**, **Download `.md`**, and **Print / Save PDF**.
- **AI Integration with Fallback:** Uses **OpenAI API** (`gpt-4o-mini`) when `OPENAI_API_KEY` is provided, and automatically falls back to a built-in smart extractive generator when no key is set (so the demo always works!).
- **AI Node Expansion:** Select any node and click **AI Expand** to grow fresh sub-branches.
- **Persistent Storage (SQLite):** Save, search, load, edit, and delete mind maps in `backend/mindmaps.db`.
- **Interactive Editing:** Double-click to rename, node inspector for notes and branch colors, keyboard shortcuts (`Tab`, `Enter`, `Delete`, `Ctrl+S`), and Light/Dark theme.
- **Export Options:** Download as **SVG**, **Markdown (`.md`)**, or **JSON**.

---

## Architecture

```mermaid
flowchart LR
    UI["Frontend (HTML / CSS / JS)"] -- "REST API (JSON)" --> API["Backend (Python FastAPI)"]
    API --> GEN["AI Generator (OpenAI / Smart Fallback)"]
    API --> DB[("SQLite Database (mindmaps.db)")]
```

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, Vanilla JavaScript, SVG |
| Backend | Python, FastAPI, Uvicorn, Pydantic |
| Database | SQLite (`sqlite3`) |
| AI Engine | OpenAI API (`gpt-4o-mini`) + Built-in Smart Fallback |

---

## Project Structure

```text
mind-map-ai/
├── backend/
│   ├── __init__.py
│   ├── main.py          # FastAPI app, REST API routes & static frontend serving
│   ├── database.py      # SQLite CRUD operations
│   ├── generator.py     # OpenAI API + smart short-note / outline extractor
│   └── models.py        # Pydantic request/response schemas
├── frontend/
│   ├── index.html       # Studio UI layout (Mind Map + Short Notes views)
│   ├── style.css        # Light/Dark themes, responsive layout & print CSS
│   └── app.js           # Layout engine, SVG connectors, pan/zoom & API client
├── .env.example         # Sample environment config
├── .gitignore
├── requirements.txt
└── README.md
```

---

## How to Run Locally

1. **Clone the repository**
   ```bash
   git clone https://github.com/YOUR_USERNAME/mind-map-ai.git
   cd mind-map-ai
   ```

2. **Install Python dependencies**
   ```bash
   python -m pip install -r requirements.txt
   ```

3. **(Optional) Configure OpenAI API key**
   Copy `.env.example` to `.env` and add your key:
   ```env
   OPENAI_API_KEY=sk-your-key-here
   OPENAI_MODEL=gpt-4o-mini
   ```
   *(If skipped, the app runs seamlessly in Smart Fallback Mode.)*

4. **Start the server**
   ```bash
   python -m uvicorn backend.main:app --reload --port 8000
   ```

5. **Open in browser**
   - **Web App:** `http://127.0.0.1:8000`
   - **Swagger API Docs:** `http://127.0.0.1:8000/docs`

---

## REST API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Check server status, OpenAI config, and saved map count |
| `POST` | `/api/generate` | Generate a mind map / short notes (auto-saves to SQLite) |
| `POST` | `/api/expand` | Generate 3–4 new child nodes for any existing node |
| `GET` | `/api/maps` | List or search saved mind maps (`?q=`) |
| `GET` | `/api/maps/{id}` | Retrieve a single saved mind map |
| `POST` | `/api/maps` | Create a new custom or blank mind map |
| `PUT` | `/api/maps/{id}` | Update title or tree data in SQLite |
| `DELETE` | `/api/maps/{id}` | Delete a saved mind map |

---

## Author
- **Vishnu A**
