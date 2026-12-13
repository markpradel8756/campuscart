# CampusCart

A campus marketplace frontend built with Vue 3, Vue Router, TypeScript, Vite, and Tailwind CSS v4.

## API configuration

The project's `.env` defines the public `VITE_API_URL` pointing to the CampusCart API on Render. To use a different server, override it in `.env.local` for development or set it in your hosting environment before running `npm run build`.

| Method and path | Frontend use |
| --- | --- |
| `GET /products` | Marketplace and product details from the catalog |
| `POST /auth/login` | Email and password sign-in |
| `POST /auth/register` | Account creation using first name, last name, Student ID, email, and password |
| `GET /auth/profile` | Bearer-token verification and account details |
| `POST /api/auth/send-reset-code` | Sends a 6-digit password reset verification code via Gmail SMTP |
| `POST /api/auth/verify-reset-code` | Verifies the 6-digit reset code on the server |

## Password reset email setup (Vercel / local)

Set these server-side environment variables in Vercel (or `.env.local` for local development):

```env
SMTP_USER=your.gmail@gmail.com
SMTP_PASS=your-16-char-gmail-app-password
SMTP_FROM_NAME=CampusCart
RESET_SECRET=replace-with-a-random-long-secret
```

## Run locally

```bash
npm install
npm run dev
```

Then open:

- http://localhost:5173

Production build:

```bash
npm run build
npm run preview
```

Requirements:

- Node.js 18+ (20 or 22 recommended)
