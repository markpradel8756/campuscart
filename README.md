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
| `GET /users` | Registered accounts for the admin dashboard |
| `GET /users/:id` | Checks whether the signed-in account still exists |
| `DELETE /users/:id` | Deletes the account if the API authorizes the request |
| `POST /api/auth/send-reset-code` | Emails a 6-digit code for signup or a browser password reset |
| `POST /api/auth/verify-reset-code` | Verifies the code for the requested email and purpose |

## Account deletion and recovery

When deletion succeeds, CampusCart signs out matching tabs in the same browser. Other devices check the account during session restoration and live sync. The API must reject deleted users' tokens on protected endpoints, including when user directory access is restricted. If the server rejects deletion, the admin sees an error and CampusCart keeps the account and listings intact.

**Forgot password?** restores access to the cart and saved finds on a browser where you previously signed in. Verify the emailed code, choose a browser password, then sign in with **Use my browser password** selected. The browser saves a salted password hash and remembers access for the current tab. Clearing site data removes this local access.

The external account password stays unchanged. Uncheck **Use my browser password** and enter your account password for checkout, messages, profile settings, and seller or admin tools. The API integration has no password reset endpoint. A local password cannot start a server session.

Run `npm test` to check the recovery, session and deletion flows with simulated API responses.

## Email setup (Vercel / local)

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
