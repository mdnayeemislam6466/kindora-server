# Kindora API

Express + TypeScript + MongoDB API for Kindora.

## Setup
```bash
cp .env.example .env
npm install
npm run dev
```

## Authentication
Protected endpoints expect a Bearer JWT issued by the BetterAuth JWT plugin. The API verifies tokens against `${BETTER_AUTH_BASE_URL}/api/auth/jwks`. Confirm that the deployed BetterAuth plugin exposes this JWKS route and that the token includes a stable `sub` claim. If your installed BetterAuth version uses a different JWKS route or claim mapping, adjust `src/auth.ts` to the official version's documented contract.

## Routes
- `GET /api/events`, `GET /api/events/recent`, `GET /api/events/:id`
- `POST /api/events`, `PATCH /api/events/:id`, `DELETE /api/events/:id`
- `GET /api/events/mine`
- `POST /api/events/:id/join`, `GET /api/joined-events`, `DELETE /api/events/:id/leave`
- `GET /api/users/me`, `GET /api/stats`

## Production
Set `MONGODB_URI`, `MONGODB_DB`, `CLIENT_ORIGIN`, `BETTER_AUTH_BASE_URL`, and `PORT` in Render.
