# Usability Features Design

## Overview
Implement five priority usability features: JWT auth with open registration, SSE sentence-level streaming, Neo4j chat persistence, message-level feedback UI, and webhook alerting.

## 1. JWT Authentication + Open Registration

### Backend
- **`src/api/auth.py`**: JWT creation/verification, bcrypt password hashing (via `passlib`)
- **Schemas**: `UserCreate`, `UserLogin`, `Token`, `UserResponse`
- **Routes**:
  - `POST /auth/register` — open registration
  - `POST /auth/login` — returns JWT access token (24h expiry)
  - `GET /auth/me` — current user info (requires auth)
- **Middleware**: `require_auth` FastAPI dependency applied to protected routes (`/query`, `/ingest`, `/feedback`, etc.)
- **Config**: Add `JWT_SECRET`, `JWT_EXPIRY_HOURS` to settings
- **Neo4j**: `User` node with `username`, `password_hash`, `created_at`

### Frontend
- **`src/lib/auth.ts`**: Auth context, login/register/logout, token in localStorage
- **`src/components/LoginView.tsx`**: Login + register form
- **`src/App.tsx`**: Route guard, redirect to login if no token
- **`src/lib/api.ts`**: Attach `Authorization: Bearer <token>` header

## 2. SSE Sentence-Level Streaming

### Backend
- **Route**: `POST /query/stream` — returns `StreamingResponse` with SSE format
- **Implementation**: Wrap workflow call, split answer on `。！？；` boundaries, yield each sentence as SSE event
- **Format**: `data: {"type": "sentence", "content": "..."}\n\n` then `data: {"type": "done", "metadata": {...}}\n\n`
- **Fallback**: If LLM doesn't support streaming, buffer full answer then split into sentences

### Frontend
- **`src/lib/api.ts`**: Add `queryStream()` using `fetch` + `ReadableStream` reader
- **`src/components/ChatView.tsx`**: Progressive rendering, append sentences as they arrive

## 3. Neo4j Chat Persistence

### Backend
- **`src/core/chat_store.py`**: CRUD operations
  - `create_conversation(user_id, title)` → conversation_id
  - `add_message(conversation_id, role, content, metadata)`
  - `get_conversations(user_id)` → list
  - `get_messages(conversation_id)` → list
  - `delete_conversation(conversation_id)`
- **Routes**:
  - `GET /conversations` — list user's conversations
  - `POST /conversations` — create new
  - `GET /conversations/{id}/messages` — get messages
  - `POST /conversations/{id}/messages` — add message
  - `DELETE /conversations/{id}` — delete
- **Neo4j Schema**: `(:User)-[:HAS_CONVERSATION]->(:Conversation)-[:HAS_MESSAGE]->(:Message)`

### Frontend
- **`src/lib/useChatHistory.ts`**: Sync with backend API, fallback to localStorage
- **`src/components/Sidebar.tsx`**: Load conversations from API on mount

## 4. Message-Level Feedback UI

### Frontend
- **`src/components/ChatView.tsx`**: Add 👍/👎 buttons below bot messages
- **`src/components/ui/FeedbackModal.tsx`**: Comment input modal on click
- **`src/lib/api.ts`**: Add `submitFeedback()` method
- **Wire to**: Existing `POST /feedback` endpoint

## 5. Webhook Alerting

### Backend
- **`src/core/alerting.py`**: Webhook sender
  - `send_alert(severity, title, message, context)` — POST to configured webhook URL
  - Dedup: Skip if same alert sent within 5 minutes
- **Config**: `ALERT_WEBHOOK_URL` env var (optional, disabled if empty)
- **Integration**:
  - Hook into `ErrorCollector` for critical errors
  - Health check failure → warning alert
  - Rate limit exceeded → info alert (sampled)
- **Format**: JSON payload compatible with Slack/DingTalk/Feishu webhooks

## Testing
- Auth: Test register/login/token validation
- Streaming: Test SSE endpoint returns sentences
- Chat: Test conversation CRUD via API
- Feedback: Test frontend submission
- Alerting: Test webhook fires on error (mock server)

## Dependencies
- Backend: `passlib[bcrypt]`, `python-jose[cryptography]`
- Frontend: None new (uses existing fetch)
