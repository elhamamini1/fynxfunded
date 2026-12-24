# Owner login (fynxteam5@gmail.com and ha6876122@gmail.com)

Signing in works for everyone. The dashboard and the FYNX Trade terminal then ask the server function
`fundedPrivateAccess` whether this account is an owner. If it says no, the site shows
"Purchases and trading are paused" at `/account`.

An owner account gets in when all of these are true:

1. it signs in with **email and password** (Google and Apple sign-in are refused for private access on purpose);
2. its email is verified;
3. it has the owner flag (`fundedOwner` claim) and its ID is on the private access list in Firestore;
4. the deployed server functions know both emails (`functions/src/privateFundedPolicy.ts`).

Points 3 and 4 need the Firebase project's owner. On a computer, or in Google Cloud Shell:

```sh
git clone https://github.com/elhamamini1/fynxfunded && cd fynxfunded
npm ci --prefix functions
npm install -g firebase-tools && firebase login --no-localhost
node scripts/grant-funded-owner.cjs --check     # says what is missing, changes nothing
node scripts/grant-funded-owner.cjs --run       # turns access on for both owner accounts
firebase deploy --only functions:fundedPrivateAccess,functions:fundedTradeAccess
```

Then sign out on the website and sign in again with email and password.

`fundedPrivateAccess` was running on Firebase without its source being in this repository. The version here is
written to match what the website expects and the rules above; compare it with the deployed one in the Google
Cloud console before the first deploy, because the deploy replaces it.
