# FinanceOS Assistant – Quick Start Guide

## 🎯 What You Get

✅ **Streaming Chat UI** – Real-time AI responses with smooth typing effect  
✅ **File Upload** – Upload CSV/PDF/TXT financial statements  
✅ **Conversation History** – Persistent chat sessions in database  
✅ **Citations** – AI mentions specific transactions [ID: 42]  
✅ **Cancel/Retry** – Clear history, restart conversations  
✅ **Structured Data** – JSON blocks for charts/tables  
✅ **Context-Aware** – AI knows your recent transactions  

---

## 📋 Setup (5 min)

### 1️⃣ Get Google API Key
1. Visit [Google AI Studio](https://aistudio.google.com/apikey)
2. Create a new API key (free tier)
3. Copy the key

### 2️⃣ Configure Frontend AI

Create `FE/.env.local` so the server-side Next.js chat route can load the Gemini key:
```bash
GOOGLE_GENERATIVE_AI_API_KEY=<paste-your-key-here>
```
Restart the frontend after changing this file. Do not prefix the key with `NEXT_PUBLIC_`.

### 3️⃣ Configure Backend

Create `BE/.env`:
```bash
DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/finance_os
ENVIRONMENT=development
JWT_SECRET_KEY=change-me-in-production
```

### 4️⃣ Start Backend
```bash
cd BE
python -m fastapi run main.py --reload
# Runs on http://localhost:8000
```

### 5️⃣ Start Frontend
```bash
cd FE
npm run dev
# Runs on http://localhost:3000
```

### 6️⃣ Login & Navigate
- Sign up or login at `http://localhost:3000`
- Click **Assistant** in the sidebar
- Start chatting! 💬

---

## 🎬 Try These

**Chat Examples:**
- "What's my biggest expense category?"
- "Summarize my spending last month"
- "Which transactions are over $100?"

**Upload a Statement:**
1. Click 📎 paperclip icon in input area
2. Select CSV/PDF/TXT file (< 10 MB)
3. Click **Upload**
4. Ask: "Analyze this statement for me"

**Clear Chat:**
- Click 🔄 restart icon
- Confirm dialog

---

## 🔑 API Key Warning ⚠️

**The API key from your message should be rotated immediately:**
- This key was exposed in plain text
- Never commit secrets to git
- Use environment variables only
- Regenerate the key in Google AI Studio

**Production Checklist:**
- [ ] Move key to secure secret manager (AWS Secrets Manager, etc.)
- [ ] Rotate the key
- [ ] Enable key restrictions (API, IP range)
- [ ] Monitor usage in Google Cloud Console

---

## 🐛 Troubleshooting

**"Unauthorized" error**
- ✅ Ensure you're logged in (check cookies)
- ✅ JWT token hasn't expired (auto-refresh on login)

**"Failed to create session"**
- ✅ Backend running on `http://localhost:8000`?
- ✅ Database connected?
- ✅ `EXTERNAL_API_BASE_URL` in `FE/.env` is correct?

**"No AI response"**
- ✅ Google API key set in `BE/.env`?
- ✅ Key has API quota available (check Google Cloud Console)
- ✅ Network connection stable?

**File upload fails**
- ✅ File < 10 MB?
- ✅ Only CSV, PDF, or TXT?
- ✅ `/assistant/upload` endpoint reachable?

---

## 📚 Next Steps

1. **Enable CSV Parsing** – Parse uploaded statements into transactions
2. **Add Charts** – Visualize spending with Recharts
3. **Export Chat** – Download conversation as PDF
4. **Rate Limiting** – Add per-user quotas
5. **Memory** – Add longer-term conversation memory (vector DB)

---

## 🏗️ Architecture at a Glance

```
Frontend (Next.js) 
  ↓ /api/chat (streaming)
Vercel AI SDK + Google Gemini
  ↓ (inject transaction context)
Backend (FastAPI) 
  ↓ PostgreSQL
Store messages + retrieve transaction history
```

**Flow:**
1. User sends message → Frontend captures it
2. Frontend calls `/api/chat` with message history
3. Backend fetches user's recent transactions
4. AI system prompt includes transaction context + instructions
5. Gemini streams response back (real-time typing effect)
6. Frontend displays streamed text
7. Both messages saved to database

---

## 📞 Support

- **Frontend Issues**: Check `FE/app/(app)/assistant/page.tsx`
- **Backend Issues**: Check `BE/main.py` + `BE/assistant.py`
- **Database Issues**: Verify PostgreSQL connection string
- **AI Issues**: Check Google API key + quota in Cloud Console

---

**You're all set!** 🚀 Open http://localhost:3000/assistant and start chatting with your AI financial assistant.
