# 🚀 Deployment Checklist - FinanceOS Assistant

## Pre-Deployment (Before running locally)

### 1. Security & Keys
- [ ] **CRITICAL**: Generate NEW Google API key (old one is exposed)
  - Go to [aistudio.google.com](https://aistudio.google.com)
  - Create new API key
  - Copy to `FE/.env.local` as `GOOGLE_GENERATIVE_AI_API_KEY`
- [ ] Add key restrictions in Google Cloud Console
  - Restrict to **API**: Generative Language API only
  - Restrict to **IP range**: Your VPN/office IPs
- [ ] Verify no secrets in git: `git log --all --source -S "AQQQ"` (returns 0 results)
- [ ] `.env` files added to `.gitignore` (both FE and BE)

### 2. Environment Configuration
- [ ] `BE/.env` created from `.env.example`
  ```
  DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/finance_os
  BACKEND_URL=http://localhost:8000
  FRONTEND_URL=http://localhost:3000
  ENVIRONMENT=development
  ```
- [ ] `FE/.env.local` configured
  ```
  NEXT_PUBLIC_API_URL=http://localhost:8000
  EXTERNAL_API_BASE_URL=http://localhost:8000
  GOOGLE_GENERATIVE_AI_API_KEY=<new-key>
  ```

### 3. Database Setup
- [ ] PostgreSQL installed and running
  ```bash
  # macOS
  brew install postgresql@15
  brew services start postgresql@15
  
  # Linux
  sudo systemctl start postgresql
  
  # Verify
  psql --version  # Should show 15+
  ```
- [ ] Database created
  ```bash
  psql -U postgres -c "CREATE DATABASE finance_os;"
  ```
- [ ] Alembic migrations run (if needed)
  ```bash
  cd BE && alembic upgrade head
  ```

### 4. Dependencies Installed
- [ ] Backend dependencies
  ```bash
  cd BE
  python -m venv venv
  source venv/bin/activate  # or `venv\Scripts\activate` on Windows
  pip install -r requirements.txt
  ```
- [ ] Frontend dependencies
  ```bash
  cd FE
  npm install
  # Verify: npm list ai @ai-sdk/google
  ```

---

## Local Development (Starting the stack)

### 5. Start Backend
```bash
cd BE
source venv/bin/activate  # or Windows equivalent
python -m fastapi run main.py --reload
# Expected output:
# ✓ Uvicorn running on http://127.0.0.1:8000
# ✓ Reload enabled
```
- [ ] Backend responding: `curl http://localhost:8000/health`
- [ ] Database connected: `curl http://localhost:8000/api/health`
- [ ] No errors in console

### 6. Start Frontend
```bash
cd FE
npm run dev
# Expected output:
# ▲ Next.js 16.x.x
# ▲ Local: http://localhost:3000
```
- [ ] Frontend loads: Navigate to http://localhost:3000
- [ ] No build errors
- [ ] Can log in

### 7. Basic Flow Test
- [ ] Login succeeds
- [ ] Navigate to `/assistant` page loads
- [ ] Chat input box appears
- [ ] Message history empty (new session)

---

## Functional Testing (Core features)

### 8. Streaming Chat
- [ ] Type "Hello" in chat box
- [ ] Message appears in "user" style
- [ ] AI responds with streaming (watch text appear letter-by-letter)
- [ ] Response appears in "assistant" style
- [ ] No errors in browser console
- [ ] No 5xx errors in Network tab

**Expected**: "Hello! I'm your AI financial assistant..." message

### 9. Message Persistence
- [ ] Send 2-3 messages
- [ ] Refresh page (F5)
- [ ] Messages still visible
- [ ] Session ID same as before
- [ ] Order preserved

**Expected**: All messages returned from database

### 10. File Upload
- [ ] Create test file: `test.csv` with sample data
  ```csv
  Date,Amount,Category
  2025-01-15,1500.00,Salary
  2025-01-16,45.50,Coffee
  ```
- [ ] Drag file into chat box
- [ ] File name appears in preview
- [ ] Click send
- [ ] File uploaded successfully
- [ ] No "File too large" error

**Expected**: "File uploaded: test.csv" confirmation

### 11. Citations
- [ ] Ask AI: "What are my recent transactions?"
- [ ] AI response includes transaction data with [ID: XX] format
- [ ] No errors parsing citations
- [ ] Citations visible in response

**Expected**: References like "You spent $45.50 [ID: 123] at Coffee Shop"

### 12. Clear History & Retry
- [ ] Send message
- [ ] Click "Clear History" button
- [ ] Chat clears (empty state visible)
- [ ] Click "New Chat" or send new message
- [ ] New session created
- [ ] New message persists

**Expected**: History cleared, new session on page reload

---

## Error Scenarios (Negative testing)

### 13. No Backend
- [ ] Stop backend server
- [ ] Try to send message
- [ ] Error message displays
- [ ] Frontend doesn't crash
- [ ] Restart backend works

**Expected**: "Failed to connect to server" error

### 14. Large File Upload
- [ ] Create file >10 MB (e.g., `dd if=/dev/zero of=large.csv bs=1M count=11`)
- [ ] Try to upload
- [ ] Error appears before upload

**Expected**: "File too large" error on frontend

### 15. Wrong File Type
- [ ] Create `test.exe` or `test.zip` (fake binary)
- [ ] Try to upload
- [ ] Error appears

**Expected**: "Invalid file type" error

### 16. Network Error
- [ ] Open DevTools > Network
- [ ] Right-click > Throttle > Offline
- [ ] Try to send message
- [ ] Proper error handling shown
- [ ] Re-enable network, retry works

**Expected**: Network error caught, user can retry

---

## Performance Baseline (For comparison)

### 17. Measure Response Times
- [ ] Send "Hello"
  - First token appears within: **< 1 second**
  - Full response completes within: **< 10 seconds**
- [ ] Load session history
  - Page shows 10 messages within: **< 500ms**
- [ ] Upload small file
  - Completes within: **< 2 seconds**

**Record these for optimization later**

---

## Pre-Production Hardening

### 18. Rate Limiting
- [ ] Rapid message spam (10 messages in 5 seconds)
- [ ] Check if rate limited (expected: 429 after limit)
- [ ] Can use API normally after cooldown

**Expected**: 429 Too Many Requests error after 60 requests/min

### 19. SQL Injection Prevention
- [ ] Send message with SQL: `; DROP TABLE sessions;`
- [ ] Message stored safely (no execution)
- [ ] Database intact after restart

**Expected**: Treated as normal text, not executed

### 20. XSS Prevention
- [ ] Send message: `<img src=x onerror="alert('XSS')">`
- [ ] No alert box appears
- [ ] Message displayed as text

**Expected**: HTML tags visible/escaped, not executed

### 21. CORS Headers
- [ ] Backend sends `Access-Control-Allow-Origin`
- [ ] DevTools Network tab shows proper headers
- [ ] Cross-origin requests work

**Expected**: No CORS errors in console

---

## Documentation Verification

### 22. README Review
- [ ] [QUICKSTART.md](./QUICKSTART.md) follows steps successfully
- [ ] All paths correct
- [ ] Commands work as written
- [ ] No typos

### 23. API Docs
- [ ] Endpoint descriptions match implementation
- [ ] Request/response examples work
- [ ] Auth headers documented

---

## Production Deployment Preparation

### 24. Environment Setup
- [ ] Different keys for dev/staging/prod
- [ ] API key never in git
- [ ] Database backup strategy in place
- [ ] Monitoring alerts configured

### 25. Database Backup
- [ ] Backup script created: `BE/backup.sh`
- [ ] Daily backups scheduled (cron job)
- [ ] Test restore procedure

### 26. Logging & Monitoring
- [ ] Backend logs to file: `BE/logs/`
- [ ] Frontend error tracking enabled
- [ ] Database slow query logging enabled

### 27. Deployment Script
- [ ] Created: `deploy.sh`
  ```bash
  #!/bin/bash
  git pull origin main
  cd BE && pip install -r requirements.txt
  cd ../FE && npm install && npm run build
  ```
- [ ] Tested locally
- [ ] Includes health checks

---

## Final Sign-Off

### 28. Go/No-Go Decision
- [ ] All tests passing ✅
- [ ] No critical errors
- [ ] Performance acceptable
- [ ] Security reviewed
- [ ] Documentation complete

**Ready for production?** 
- [ ] YES - Proceed to deployment
- [ ] NO - Address blockers and retry from step that failed

---

## Rollback Plan (If issues arise)

### Emergency Rollback
```bash
# Stop services
pkill -f "fastapi run"
pkill -f "npm run dev"

# Restore previous database backup
psql finance_os < backup.2025-01-15.sql

# Revert code
git revert HEAD~1
git push origin main

# Restart
# (manual steps to restart services)
```

**Estimated rollback time**: 5-10 minutes

---

## Post-Deployment Monitoring (First 24 hours)

- [ ] Check error logs every hour
- [ ] Monitor API response times
- [ ] Verify database growth is normal
- [ ] Check user feedback/support tickets
- [ ] Review Google API usage in console

---

## Success Metrics

✅ **You're successful when:**
- Chat responds in <1s (first token)
- 100% uptime in first 24 hours
- Zero database errors
- Zero CORS errors
- Users can complete full workflow
- File uploads work
- Citations display correctly
- History persists

**🎉 Congratulations!** Your AI Assistant is live!

---

**Last updated**: 2025-01-15  
**Status**: Ready for deployment  
**Contact**: For issues, check logs or review TECHNICAL_DEEP_DIVE.md
