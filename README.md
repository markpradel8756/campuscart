# CampusCart

A campus marketplace frontend built with Vue 3, Vue Router, TypeScript, Vite, and Tailwind CSS v4.

The default configuration uses the CampusCart API on Render. Product browsing, sign-in, account creation, and read-only profiles use the API. Demo mode provides the simulated shopping, seller, and admin flows.

## API configuration

The project's `.env` defines the public `VITE_API_URL`. To use a different server, override it in `.env.local` for development or set it in the hosting environment before running `npm run build`. Use the server base URL without an `/api` suffix. Restart Vite after changing the setting. Set `VITE_API_URL=` in `.env.local` to run demo mode.

| Method and path | Frontend use |
| --- | --- |
| `GET /products` | Marketplace and product details from the catalog |
| `POST /auth/login` | Email and password sign-in |
| `POST /auth/register` | Account creation using first name, last name, student number, email, and password |
| `GET /auth/profile` | Bearer-token verification and read-only account details |

The API client is in `src/services/api.ts`. The app keeps the Bearer token in browser session storage and restores the session by calling the profile endpoint after a reload. Sign-out clears the local token. The browser sends API requests without cookies. The current wildcard CORS origin permits these requests, including the verified JSON and Authorization preflights. Cross-origin cookie authentication would require an explicit allowed origin.

The [Swagger docs](https://campuscart-api-0b9d.onrender.com/api/docs) specify the auth request fields, with no schemas for successful auth responses. The adapter recognizes common token and profile field names. The live catalog returned an empty list during integration, so populated product responses and successful account responses still need validation against backend data.

## Demo mode features

- Public marketplace browsing with search and filtering
- Product detail pages
- Buyer cart and checkout flow
- Seller application and approval workflow
- Seller dashboard and product management
- Admin review for users, reports, products, and orders
- Local persistence using browser storage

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

- Node.js 18+
- 20 or 22 recommended

## Demo accounts

These accounts are available with `VITE_API_URL` set to an empty value.

| User type               | How to access                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Guest                   | Open the app and browse without signing in.                                                                                          |
| Buyer + approved seller | `jamie.delacruz@university.edu.ph` / `campus123`                                                                                     |
| Other seeded buyers     | `miguel.santos@university.edu.ph`, `andrea.reyes@university.edu.ph` / `campus123`                                                    |
| New buyer               | Create a new account from the sign-up screen. School or personal email works.                                                        |
| Demo admin              | Use the "Demo admin" option in the header, mobile menu, or go to `/admin/login`. Credentials: `admin@campuscart.demo` / `admin-demo` |

Notes:

- The sign-in dialog includes a "Use it" shortcut for the sample buyer account.
- Admin is never offered in sign-up.
- Public sign-in rejects the admin email.

## How the demo works

- Guests can browse products, search, filter, and view details.
- Buyers can add items to cart, place orders, message sellers, and manage their profile.
- A buyer can apply to become a seller under "Become a seller".
- The demo admin can approve or reject seller applications.
- Approved sellers unlock a seller workspace with product, order, payout, and review management.
- Reports, product moderation, and user management are handled in the admin area.

## Demo mode pages

| URL                   | Page                |
| --------------------- | ------------------- |
| `/`                   | Marketplace         |
| `/product/:id`        | Product details     |
| `/login`              | Sign in             |
| `/register`           | Create account      |
| `/admin/login`        | Demo admin access   |
| `/cart`               | Buyer cart          |
| `/checkout`           | Checkout            |
| `/orders`             | Order history       |
| `/messages`           | Messages            |
| `/notifications`      | Notifications       |
| `/profile`            | User profile        |
| `/sell`               | Seller application  |
| `/seller`             | Seller workspace    |
| `/seller/products`    | Seller products     |
| `/seller/orders`      | Store orders        |
| `/seller/store`       | Store settings      |
| `/seller/payouts`     | Payouts             |
| `/seller/reviews`     | Reviews             |
| `/seller/messages`    | Seller messages     |
| `/seller/settings`    | Seller settings     |
| `/admin`              | Admin dashboard     |
| `/admin/users`        | Admin users         |
| `/admin/applications` | Seller applications |
| `/admin/reports`      | Product reports     |
| `/admin/products`     | Product management  |
| `/admin/orders`       | All orders          |

## Browser behavior

- Every page has its own URL.
- Back/forward navigation works normally.
- Protected pages redirect signed-out users to the login page.
- Search and filters are preserved across navigation.
- The app uses HTML5 history mode.

## Saved data

Demo data is stored in the browser `localStorage` under `campuscart-demo`.

This includes:

- accounts
- cart contents
- orders
- listings
- applications
- reports
- messages
- notifications
- current session

If stored data is unreadable or outdated, the app resets to the seeded demo data. The footer includes a reset option to restore the starting state.

## Project structure

```text
src/
  main.ts, App.vue                  entry + global app layout
  router/index.ts                   routes and guards
  router/paths.ts                   route mapping and safe redirects
  styles/index.css                  Tailwind and custom styling
  types/index.ts                    TypeScript models
  data/demoData.ts                  seed data and demo helpers
  data/navigation.ts                navigation items
  composables/useMarketplace.ts     shared marketplace store
  composables/persistence.ts        localStorage load/save logic
  components/                       reusable UI components and modals
  views/                            page components
```

## Demo mode notes

- Demo mode handles actions in the browser and makes no marketplace API requests.
- Passwords are mock values stored in the browser for demo purposes only.

## License

This project is for educational/demo purposes.
