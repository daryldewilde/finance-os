# FinanceOS Assistant – Streaming AI Chat with File Upload, Citations & Structured Data

A complete AI-powered financial assistant for FinanceOS with real-time streaming responses, file upload capability, conversation persistence, and structured data visualization using Vercel AI SDK + Google Gemini.

## ✨ Features Implemented

### 1. **Streaming Chat UI**
- Real-time message streaming using Vercel AI SDK (`streamText`)
- Smooth message rendering with auto-scroll-to-bottom
- Loading state with spinner during AI processing
- User & assistant message differentiation with themed cards

### 2. **Cancel & Retry**
- Clear chat history button with confirmation
- Restart button to begin new conversations
- Input disabled state during AI processing to prevent race conditions

### 3. **Conversation History**
- Persistent chat sessions stored in PostgreSQL
- Session creation on page load
- Message history retrieval from backend
- Auto-title generation from first user message

### 4. **File Upload**
- Drag-and-drop ready file input (CSV, PDF, TXT)
- File size validation (max 10 MB)
- Upload preview with file name & size
- Backend endpoint for file storage/processing

### 5. **Citations** 
- Transaction references in AI responses using `[ID: transaction_id]` format
- Transaction data injected into AI system prompt for context
- Automatic citation extraction from AI responses

### 6. **Structured Data Rendering**
- JSON-formatted data blocks in AI responses
- Support for tables, charts data structure marked with \`\`\`json
- Financial data visualization ready (integrate with Recharts/Chart.js)

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Next.js Frontend (FE)                     │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ Assistant Page (app/(app)/assistant/page.tsx)        │   │
│  │ - Streaming chat UI with Material-UI                │   │
│  │ - File upload with validation                        │   │
│  │ - Message history + session mgmt                     │   │
│  └──────────────────────────────────────────────────────┘   │
│                            ↓ (HTTPS)                          │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ API Routes (app/api/)                                │   │
│  │ - /chat/route.ts (Vercel AI SDK + Gemini streaming) │   │
│  │ - /sessions/route.ts (session CRUD)                 │   │
│  │ - /upload/route.ts (file upload proxy)              │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                            ↓ (HTTP/HTTPS)
┌─────────────────────────────────────────────────────────────┐
│               FastAPI Backend (BE) - Python                  │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ /assistant/sessions (CRUD + message persistence)    │   │
│  │ /assistant/upload (file handling)                    │   │
│  │ /assistant/transactions/context (AI context data)    │   │
│  └──────────────────────────────────────────────────────┘   │
│                            ↓ (SQL)                            │
│  ┌──────────────────────────────────────────────────────┐   │
│  │   PostgreSQL Database                                │   │
│  │   - chat_sessions                                    │   │
│  │   - chat_messages                                    │   │
│  │   - transactions (for AI context)                    │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                            ↓ (REST)
                     Google Gemini API
                    (gemini-3.8-flash by default)
```

## 🚀 Setup & Installation

### Prerequisites
- Node.js 18+ (frontend)
- Python 3.12+ (backend)
- PostgreSQL 12+ (database)
- Google Generative AI API key

### Environment Variables

**Frontend (.env.local or .env)**
```bash
EXTERNAL_API_BASE_URL=http://localhost:8000  # Backend API URL
NODE_ENV=development
```

**Backend (.env)**
```bash
DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/finance_os
ENVIRONMENT=development
JWT_SECRET_KEY=your-secret-key-here  # Change in production
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30
```

**Frontend (`FE/.env.local`)**
```bash
GOOGLE_GENERATIVE_AI_API_KEY=your-api-key-here  # Server-side Next.js chat route
```
Restart the frontend after changing this value. Never expose it with a `NEXT_PUBLIC_` prefix.

### Installation Steps

```bash
# Frontend
cd FE
npm install
npm run build  # or npm run dev for development

# Backend
cd BE
pip install -r pyproject.toml  # or use: uv pip install -r pyproject.toml
python -m fastapi run main.py  # or: uvicorn main:app --reload
```

## 📝 API Endpoints

### Chat Sessions
- **POST /assistant/sessions** – Create a new chat session
- **GET /assistant/sessions** – List user's chat sessions (paginated)
- **GET /assistant/sessions/{session_id}** – Get session with messages

### Chat Messages
- **POST /assistant/sessions/{session_id}/messages** – Save message (user or assistant)
- **GET /assistant/sessions/{session_id}/messages** – Get all messages in session

### File Upload
- **POST /assistant/upload** – Upload CSV/PDF/TXT statement (max 10 MB)
- **Query params**: `account_id` (optional)

### Transaction Context
- **GET /assistant/sessions/transactions/context** – Get recent transactions for AI context
- **Query params**: `limit` (default: 5, max: 100)

### Streaming Chat (Next.js Only)
- **POST /api/chat** – Stream AI response from Gemini
- **Body**: `{ messages: Message[], sessionId?: number }`

## 🔐 Security

- JWT authentication on all backend endpoints
- Authenticated session ownership verification
- File type & size validation
- API key stored server-side only (not exposed to frontend)
- HTTPS recommended for production

## 📱 UI Components

### Assistant Page (`app/(app)/assistant/page.tsx`)
- **Header**: Title + description
- **Messages Area**: Scrollable message list with auto-scroll
- **File Upload Section**: Preview + upload button (conditional)
- **Input Area**: Textarea + file attach + send/clear buttons
- **Styling**: Material-UI + custom color scheme (dark mode)

### Message Rendering
- **User messages**: Gold/tan background, right-aligned
- **Assistant messages**: Lighter background, left-aligned
- **Loading state**: Spinner + "AI is thinking..." text
- **Markdown support**: Text with newlines preserved

## 🔄 Streaming Implementation

The `/api/chat` endpoint uses Vercel AI SDK's `streamText()`:
1. Accepts array of messages + optional sessionId
2. Fetches user's recent transactions for context injection
3. Calls `google("gemini-3.8-flash")` with streaming (or `GOOGLE_GENERATIVE_AI_MODEL` when configured)
4. Returns `toTextStreamResponse()` for real-time frontend updates
5. Persists user message to backend after streaming completes

**Frontend Streaming Parser**:
- Reads `text/event-stream` response
- Parses `data:` lines containing JSON with `type` and `delta` fields
- Accumulates text and updates message in real-time
- Handles errors gracefully with fallback message

## 📊 Data Models

### ChatSession
```python
id: int
user_id: int
title: str | None
created_at: datetime
updated_at: datetime
messages: list[ChatMessage]
```

### ChatMessage
```python
id: int
session_id: int
sender: Literal["user", "assistant"]
content: str
created_at: datetime
cited_transaction_ids: str | None  # JSON string of IDs
```

### Transaction (for AI context)
```python
id: int
merchant: str
amount: float
category_id: int | None
transaction_date: datetime
```

## 🎯 Example Usage

1. **User navigates to `/assistant`**
   - A new chat session is created automatically
   - Empty state with welcome message shown

2. **User types a question**
   - "What did I spend most on last month?"
   - Hits send or Ctrl+Enter

3. **Backend processes request**
   - Fetches last 5 transactions for context
   - Injects into system prompt
   - Streams response from Gemini

4. **User sees real-time response**
   - Message appears character-by-character
   - Auto-scrolls to bottom
   - Can read citations like [ID: 42]

5. **User uploads a CSV statement**
   - Selects file, previews, clicks Upload
   - System message confirms receipt
   - Can ask AI to "analyze this statement"

6. **User clears chat**
   - Clicks restart button
   - Confirms dialog
   - Messages cleared, session remains for future use

## 🛠️ Development

### Building for Production
```bash
cd FE && npm run build
cd BE && pip install -r pyproject.toml && python -m gunicorn main:app
```

### Hot Reload
```bash
# Frontend
npm run dev

# Backend
python -m fastapi run main.py --reload
```

### Testing
- Frontend: `npm run lint`
- Backend: Manual integration tests via `/assistant` UI

## 🚨 Known Limitations & Future Enhancements

1. **File parsing**: Uploaded CSVs/PDFs not yet parsed into transactions
   - **TODO**: Implement CSV reader + transaction import logic
   
2. **Structured data rendering**: JSON blocks recognized but not rendered as charts
   - **TODO**: Add Recharts/Chart.js integration for data visualization

3. **Rate limiting**: Basic per-IP rate limit (60 req/min)
   - **TODO**: Add per-user rate limiting + quota system

4. **Conversation export**: No PDF/JSON export of chat history
   - **TODO**: Add download chat as PDF feature

5. **Streaming error handling**: Parser may miss some edge cases
   - **TODO**: Add retry mechanism + partial message recovery

## 📦 Dependencies

**Frontend**
- Next.js 16.3.1
- React 19.2.8
- Material-UI 9.3.1
- Vercel AI SDK 7.0.137
- @ai-sdk/google 4.0.93
- Axios 1.20.0

**Backend**
- FastAPI 0.141.1
- SQLAlchemy 2.0.52
- asyncpg 0.31.0
- google-genai 2.25.0 (for non-streaming use)
- Vercel AI SDK uses `@ai-sdk/google` on frontend for streaming

## 📝 License

Part of FinanceOS project.

---

**Questions?** See `BE/main.py` for backend API details and `FE/app/(app)/assistant/page.tsx` for UI implementation.
