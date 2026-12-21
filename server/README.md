# PennyWise MySQL Backend API

Lightweight Node.js + Express + MySQL 8+ API providing:
- Email + Password authentication (`POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/change-password`)
- Atomic cross-device sync (`POST /api/sync`) with last-write-wins merge and offline soft-delete tombstones
- Health check (`GET /api/health`)

## Local Setup (XAMPP / MySQL Workbench)

1. Create a MySQL database:
   ```sql
   CREATE DATABASE pennywise CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
   *(Tables are created automatically when the server starts—or you can run `schema.sql` manually.)*

2. Install dependencies:
   ```powershell
   cd server
   npm install
   ```

3. Copy `.env.example` to `.env` and fill in your MySQL credentials + a random `JWT_SECRET`:
   ```powershell
   Copy-Item .env.example .env
   ```

4. Start the server:
   ```powershell
   npm start
   ```
   Verify at `http://localhost:4000/api/health`.

5. In **PennyWise → Settings → Account & MySQL Sync → MySQL API Server Connection**, enter:
   `http://localhost:4000`
   Click **Save & Connect**, then **Sign In / Sign Up** with your email!

## Free Cloud Hosting (for Phone ↔ Laptop Sync Anywhere)

1. Create a free MySQL-compatible cloud database (e.g., **TiDB Cloud Serverless** or **Aiven MySQL** free tier). Set `DB_SSL=true`.
2. Deploy this `server/` folder to a free Node host (e.g., **Render** or **Railway**) with the environment variables from `.env.example` (`CORS_ORIGIN=https://dodlayeshwanth-max.github.io`).
3. Paste your deployed API URL (e.g. `https://your-pennywise-api.onrender.com`) into **Settings → Account & MySQL Sync** on both your laptop and phone (or set it in `js/config.js`).
