# Heat Index by Q

This is a Node/Express store with shared product listings, optional size and color choices, Stripe Checkout, and an order email sent after Stripe confirms payment.

## What the store does

- Customers choose a size and/or color only when that listing has choices configured.
- The server looks up the real product and price before creating Stripe Checkout.
- After Stripe confirms a paid checkout, the server emails the store with the product, size, color, quantity, and total.
- The Manage page is password protected. Product changes are stored in PostgreSQL, so shoppers all see the same listings.

## Set it up on Render

1. In Render, create a **PostgreSQL** database and a **Web Service** connected to this repository. Set the service's build command to `npm install` and start command to `npm start`.
2. Add the database's **internal** connection URL to the Web Service as `DATABASE_URL`.
3. Add the environment variables below to the Web Service. Keep secret values in Render's environment settings; do not put them in `index.html` or commit them to GitHub.
4. Use Stripe test keys first. In Stripe, add a webhook endpoint at `https://YOUR-SITE.onrender.com/api/stripe-webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Set up a Resend account and verify a sending domain/address. Put its API key in `RESEND_API_KEY`, the verified sender in `RESEND_FROM_EMAIL`, and the inbox for order notices in `STORE_EMAIL`.
6. Set `ADMIN_PASSWORD` to a unique password and `ADMIN_SESSION_SECRET` to a long random value. Set `DOMAIN` to the full public Render site URL, without a trailing slash.
7. Deploy. Open the site, select **Manage**, sign in, and add/edit listings. Leave the colors field blank on products without color choices.

### Required environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Render PostgreSQL connection URL |
| `STRIPE_SECRET_KEY` | Server-only Stripe secret key (`sk_test_…` while testing) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (`whsec_…`) |
| `DOMAIN` | Public site URL used for Stripe return links |
| `STORE_EMAIL` | Inbox where paid-order notices should arrive |
| `RESEND_API_KEY` | Server-only Resend API key |
| `RESEND_FROM_EMAIL` | Sender address verified in Resend |
| `ADMIN_PASSWORD` | Password for the Manage page |
| `ADMIN_SESSION_SECRET` | Long random secret used to sign the login cookie |

The first server start copies the included `products.json` catalog into an empty database. Later deploys keep the catalog already in PostgreSQL.

## Local run

Use Node.js 18 or newer, create a local PostgreSQL database, copy `.env.example` to `.env`, fill in test credentials, then run:

```sh
npm install
npm start
```

Never commit `.env` or share secret keys in chat.
