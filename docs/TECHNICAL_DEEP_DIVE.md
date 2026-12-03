# FinanceOS Assistant – Technical Deep Dive

## 🔄 Streaming Data Flow

### Request Phase
```
User Types → Form Submit
    ↓
handleSubmit() in page.tsx
    ├─ Add user message to state
    ├─ Clear input
    ├─ Set isLoading = true
    ↓
POST /api/chat
    Body: {
      messages: [ {role: "user", content: "..."}, ... ],
      sessionId: 123
    }
```

### Backend Processing (`/api/chat`)
```
GET /assistant/sessions/transactions/context
    ↓ (with auth token)
FastAPI Backend
    ├─ Query last 5 transactions from DB
    ├─ Format as JSON: [{id, merchant, amount, category, date}, ...]
    ↓
Inject into System Prompt:
    "You are FinanceOS...
     User's Recent Financial Data:
     [{id: 1, merchant: "Starbucks", amount: -5.50, ...}, ...]"
    ↓
streamText() from Vercel AI SDK
    ├─ Initialize streaming connection to Google Gemini
    ├─ Send: model, system prompt, messages array
    ├─ Gemini starts responding token-by-token
    ↓
Stream chunks come back as SSE (Server-Sent Events):
    data: {"type":"text-delta","delta":"You"}
    data: {"type":"text-delta","delta":" spent"}
    data: {"type":"text-delta","delta":" $5"}
    data: {"type":"text-delta","delta":".50"}
    data: {"type":"finish","finishReason":"stop"}
    ↓
toTextStreamResponse() converts to HTTP Stream
    ↓ (returns 200 OK with Content-Type: text/event-stream)
```

### Frontend Streaming Parser
```
response.body?.getReader()
    ↓
while (!done) {
    const {done, value} = await reader.read()
    const chunk = decoder.decode(value)
    
    Parse SSE lines:
    for (line of chunk.split('\n')) {
        if (line.startsWith('data:')) {
            const json = JSON.parse(line.slice(5))
            if (json.type === 'text-delta') {
                assistantMessage += json.delta
                setMessages(prev => [
                    ...prev,
                    {id: msgId, role: 'assistant', content: assistantMessage}
                ])
            }
        }
    }
}
    ↓
Auto-scroll to bottom (messagesEndRef.current?.scrollIntoView())
    ↓
Persist to backend:
    POST /api/sessions/{sessionId}/messages
    Body: {
        sender: "assistant",
        content: fullMessage,
        cited_transaction_ids: null
    }
    ↓
Done! isLoading = false
```

---

## 📊 Message Persistence Architecture

### Session Creation
```
User navigates to /assistant
    ↓
useEffect on mount
    ↓
POST /api/sessions (frontend proxy)
    ↓ (with auth token)
POST /assistant/sessions (backend)
    ↓
Create ChatSession(user_id=currentUser.id, title="New Chat")
    ↓ db.commit()
    ↓
Return { id: 123, title: "New Chat", created_at, updated_at }
    ↓
setSessionId(123) ✓
```

### Message Storage
```
User sends message → AI responds → response complete

POST /api/sessions/{sessionId}/messages
    ├─ Frontend proxy to backend
    ├─ Body: { sender: "assistant", content: "...", cited_transaction_ids: null }
    ↓
Backend: POST /assistant/sessions/{sessionId}/messages
    ├─ Verify session belongs to user
    ├─ Create ChatMessage(session_id, sender, content, ...)
    ├─ Update ChatSession.updated_at = now()
    ↓ db.commit()
    ↓
Return message with created_at timestamp
```

### Retrieving History
```
User comes back to chat (future load)
    ↓
GET /api/sessions/{sessionId}
    ↓
Backend: GET /assistant/sessions/{sessionId}
    ├─ Query ChatSession where id=X and user_id=currentUser
    ├─ Query all ChatMessages for this session ordered by created_at
    ↓
Return {
    id: 123,
    title: "...",
    messages: [
        { id: 1, sender: "user", content: "...", created_at },
        { id: 2, sender: "assistant", content: "...", created_at },
        { id: 3, sender: "user", content: "...", created_at },
        ...
    ]
}
    ↓
Load messages into state → Display on page
```

---

## 🎯 Citation System

### Extraction
```
AI response text:
    "Based on your data, you spent $5.50 at Starbucks [ID: 42]
     and $20 at Amazon [ID: 51]. These are your top expenses."

Frontend regex: /\[ID:\s*(\d+)\]/g
    ↓
Extract: [42, 51]
    ↓
setCitations([
    {id: 42, merchant: "Starbucks", amount: -5.50, ...},
    {id: 51, merchant: "Amazon", amount: -20.00, ...}
])
```

### Injection into AI Context
```
Before sending to Gemini:
    System prompt includes:
    "When discussing specific transactions, cite them with [ID: transaction_id]."
    
    User's Recent Financial Data:
    [
        {id: 42, merchant: "Starbucks", amount: -5.50, category: "Food", date: "2025-10-05"},
        {id: 51, merchant: "Amazon", amount: -20.00, category: "Shopping", date: "2025-10-04"},
        {id: 99, merchant: "Salary Deposit", amount: 5000.00, category: "Income", date: "2025-10-01"}
    ]
    
    AI knows:
    - These are real transactions from the user's data
    - When mentioning them, cite [ID: XX]
    - Context is injected per request (privacy)
```

---

## 🔐 Authentication & Authorization

### Token Flow
```
1. Login → Backend generates JWT
   POST /auth/login → { access_token: "eyJ...", token_type: "bearer", user_id: 5 }

2. Frontend stores in httpOnly cookie
   cookies.set("auth_token", token, { httpOnly: true, secure: true, sameSite: "lax" })

3. Every API call includes token
   Headers: { Authorization: "Bearer eyJ..." }

4. Backend middleware verifies
   get_current_user(token) → User object or 401 Unauthorized

5. All queries filtered by user_id
   query = select(ChatSession).where(ChatSession.user_id == user.id)
   ← Only returns sessions this user owns
```

### Message Ownership Verification
```
POST /assistant/sessions/{session_id}/messages
    ↓
get_owned_session(session_id, db, user):
    query = select(ChatSession)
            .where(ChatSession.id == session_id AND ChatSession.user_id == user.id)
    if not found:
        raise HTTPException(404, "Not found")
    return session
    ↓
Only proceed if session belongs to authenticated user
```

---

## 📁 File Upload Workflow

### Frontend
```
User selects file → handleFileSelect()
    ├─ Validate size (< 10 MB)
    ├─ Store in uploadedFile state
    ↓
User clicks Upload → handleUpload()
    ├─ Create FormData
    ├─ formData.append("file", file)
    ├─ formData.append("account_id", accountId || null)
    ↓
POST /api/upload (frontend proxy)
    ↓
setUploadedFile(null) ✓
Add assistant message: "File uploaded successfully: name.csv (50 KB)"
```

### Backend
```
POST /assistant/upload
    ├─ Receive: file (binary), account_id (int)
    ├─ Validate:
    │  ├─ filename not empty
    │  ├─ extension in [.csv, .pdf, .txt]
    │  └─ size < 10 MB
    ↓
if invalid:
    return 400 Bad Request
    ↓
Read file contents into memory
Return {
    filename: "statement.csv",
    size_bytes: 51234,
    account_id: 7,
    status: "uploaded",
    message: "File uploaded. Ask AI to analyze..."
}
    ↓
Frontend displays success + file preview
User asks: "Analyze this CSV"
    ↓
(Future: AI parses CSV → creates transactions)
```

---

## 🧠 AI System Prompt

```
You are FinanceOS, a helpful AI financial assistant. 
You analyze user finances, answer questions about transactions, 
budgets, and spending patterns, and provide financial insights.

Always be helpful, accurate, and concise. 
When discussing specific transactions or accounts, 
cite them with [ID: transaction_id].

User's Recent Financial Data:
[
  {
    "id": 42,
    "merchant": "Starbucks",
    "amount": -5.50,
    "category": "Food & Dining",
    "transaction_date": "2025-10-11T08:30:00Z"
  },
  {
    "id": 41,
    "merchant": "Amazon",
    "amount": -45.99,
    "category": "Shopping",
    "transaction_date": "2025-10-10T14:22:00Z"
  },
  ...
]

If the user asks you to:
- Analyze spending: Look at their transaction data and identify patterns
- Create charts or visualizations: Respond with structured data marked with ```json blocks
- Upload statements: Acknowledge and explain how to process them
- Cancel/Retry: Acknowledge and respond to the new request

Keep responses under 500 tokens when possible.
```

### Why This Works
1. **Context**: AI knows real transaction data (injected per-request)
2. **Privacy**: Only current user's data injected (filtered by user_id)
3. **Instructions**: Clear guidance on citing [ID] and format
4. **Scope**: Limits responses to financial domain
5. **Brevity**: Keeps tokens low (cost + speed)

---

## 🚀 Performance Optimizations

### Current
- ✅ Database indexes on `user_id`, `session_id`, `transaction_date`
- ✅ Pagination support (limit/offset) on sessions & transactions
- ✅ Streaming (don't wait for full response)
- ✅ Frontend debouncing on scroll

### Future
- Caching (Redis) for recent transactions
- Vector embeddings for semantic search
- Batch message updates instead of per-character
- Gzip compression on responses
- CDN for static assets (frontend build)

---

## 🔍 Example Conversation Flow

```
Session 123 created for User 5

1. User: "What's my biggest expense?"
   → Message saved to DB
   → AI gets 5 recent transactions
   → AI responds: "Based on your data [ID: 51], Amazon purchase..."
   → Response streamed in real-time
   → Message persisted: {sender: "assistant", content: "...", session_id: 123}

2. User: "Show me details on [ID: 51]"
   → Frontend extracts citation ID: 51
   → AI prompt includes: {id: 51, merchant: "Amazon", amount: -45.99, ...}
   → AI responds: "Transaction 51 was an Amazon order for $45.99 on Oct 10."

3. User uploads statement.csv
   → File stored (current: in-memory, future: S3/disk)
   → Assistant message: "File uploaded: statement.csv (2.3 KB)"

4. User clears chat
   → setMessages([])
   → Session still exists in DB
   → Can reload page, messages stay (TODO)

5. Next day: User logs back in
   → GET /api/sessions → Lists all their sessions including this one
   → GET /api/sessions/123 → Loads conversation history
   → Can continue from where they left off
```

---

## 🎓 Key Technologies

| Layer | Tech | Why |
|-------|------|-----|
| Frontend | Next.js 16 | React with SSR, API routes, streaming support |
| UI | Material-UI 9 | Pre-built components, dark mode support |
| Streaming | Vercel AI SDK | TypeScript-first AI SDK, handles SSE parsing |
| LLM | Google Gemini 2.0 Flash | Fast, free tier, excellent for financial data |
| Backend | FastAPI | Async-first, fast, excellent for Python |
| DB | PostgreSQL + SQLAlchemy | ACID transactions, async support via asyncpg |
| Auth | JWT | Stateless, scalable, standard |

---

**That's the entire architecture!** 🎉 From user click to streaming AI response to database persistence.
