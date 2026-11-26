# AI Health Care System (MERN)

React (Vite) frontend + Express/MongoDB backend with login, role-based access and a Gemini-powered health assistant.

## Setup

1. Install MongoDB locally and make sure it is running (or use a free MongoDB Atlas URI).
2. Get a free Gemini key: https://aistudio.google.com/apikey
3. Backend:
   ```
   cd server
   npm install
   copy .env.example .env     (Mac/Linux: cp .env.example .env)
   ```
   Edit `server/.env`: set `JWT_SECRET`, `GEMINI_API_KEY`, and `ADMIN_EMAIL`.
   ```
   npm start
   ```
4. Frontend (new terminal, project root):
   ```
   npm install
   npm run dev
   ```
5. Open the Vite URL (usually http://localhost:5173) and register.
   Registering with the email in `ADMIN_EMAIL` creates the admin account.

## Roles
- **Patient**: full CRUD on their own appointments, records and prescriptions only.
- **Admin**: can view and manage everyone's appointments, records and prescriptions. Chat history stays private to each user.
