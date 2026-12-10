# RSS Foods mobile

The Expo customer app supports guest shopping, email and phone sign-in, Google OAuth, GPS-based delivery addresses, retail and wholesale browsing, a cart, hosted Monnify checkout, order history, and delivery codes.

## Run locally

Copy .env.example to .env.local and set the Supabase URL and public client key for a test project with the RSS Foods storefront migrations and payment functions. Use a Monnify sandbox configuration and a seeded customer account.

```sh
npm ci
npm start
npm run lint
npm run typecheck
```

Use an Android or iOS device to test address permissions and the browser checkout handoff. After payment, return to the app to check the order status. The app reads payment confirmation from the order record and refreshes when it comes back to the foreground.

## Google sign-in

Use an Android or iOS development build for the native OAuth callback. In the Supabase project's Authentication URL Configuration, add the exact redirect URL rssfoods://login, keeping the storefront URLs in place. Google uses the existing Supabase provider and the app exchanges the returned authorization code via PKCE.

Android development build: npx expo run:android --device

## Staging acceptance

Place an order through mobile and complete it through the existing merchant and rider dashboards. Repeat after closing the app during payment, then verify the order, stock, and ledger. Include a declined or delayed payment, a duplicate provider confirmation, and a delivery issue resolved by staff.
