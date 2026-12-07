# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Payments (Stripe)

Real payments are built in but hidden behind one switch: Supabase → Table Editor → `app_config` → `payments_enabled` (`false` = hidden, `true` = on, no new build needed). Database: `supabase/023_payments.sql`. Edge Functions: `pay-project`, `release-payment`, `release-due`, `dispute-payment`, `connect-onboard`, `connect-return`, `connect-status`, `buy-plan`, `billing-portal`, `stripe-webhook` (deploy with `deploy-functions.command`).

- Creator pays the project price + a 5% Duoreels service fee (Stripe Checkout: card, Apple Pay, Google Pay). Duoreels holds it; the editor gets the full price when the final is approved, or automatically 7 days after the last version if the creator doesn't reply. Dispute = full refund.
- Editors get paid through Stripe Connect (Express): Me → Get paid.
- Test mode first (`sk_test_…`); going live = swapping the Stripe secrets.

### App Store

If we ever ship to the App Store, VIP/SVIP and AI credits must move to Apple In-App Purchase (e.g. RevenueCat), because Apple requires IAP for digital goods. The same goes for Editor VIP/SVIP and "Top for 7 days". Paying an editor for their editing work (a real-world service) can stay on Stripe.

## Privacy Policy and Terms of Service

One source: `legal/privacy.md` and `legal/terms.md`. After changing either, run `npm run build:legal`. It writes `src/legal/content.ts` (the in-app pages `/legal/privacy` and `/legal/terms`) and the website pages `../privacy/index.html` and `../terms/index.html` (https://duoreels-team.github.io/duoreels-prototype/privacy/ and …/terms/). Commit all of them.

Sign-up needs the "I agree" tick. Who agreed to which version is saved on `profiles.agreed_terms_version` / `agreed_at` (`supabase/024_terms_agreement.sql`). When the texts change materially: set the new date in `CURRENT_TERMS_VERSION` (`src/lib/terms.ts`) and in Supabase → Table Editor → `app_config` → `current_terms_version` (a JSON string, e.g. `"2027-03-01"`). Everyone signed in then sees "We updated our terms" once.
