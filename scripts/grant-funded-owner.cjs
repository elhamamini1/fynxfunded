#!/usr/bin/env node
// Gives the two FYNX owner accounts (functions/src/privateFundedPolicy.ts FUNDED_OWNER_EMAILS) private Funded access.
//   node scripts/grant-funded-owner.cjs           print the plan, change nothing
//   node scripts/grant-funded-owner.cjs --check   read both accounts and say what is missing, change nothing
//   node scripts/grant-funded-owner.cjs --run     for each account that is ready:
//     1. set the fundedOwner custom claim (other claims are kept);
//     2. add its UID to ownerUIDs in funded_private_access/current (ownerUID is kept).
// Needs `firebase login` for project fynx-c7a28 and `npm ci --prefix functions`. See docs/OWNER-LOGIN.md.
const crypto = require('node:crypto');
const path = require('node:path');
const project = 'fynx-c7a28';
const emails = ['fynxteam5@gmail.com', 'ha6876122@gmail.com'];
const args = process.argv.slice(2);

async function main() {
  if (args.length > 1 || args.some(arg => !['--run', '--check'].includes(arg))) throw Error('Use no arguments for the plan, --check to look, or --run to make the changes.');
  if (!args.length) {
    console.log(JSON.stringify({ mode: 'dry-run', project, emails, changesMade: false, steps: ['set fundedOwner claim', 'add UID to funded_private_access/current.ownerUIDs'] }));
    return;
  }
  const run = args[0] === '--run';
  const admin = require(path.resolve(__dirname, '../functions/node_modules/firebase-admin'));
  const oauth = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/firebase-tools/lib/auth');
  const account = oauth.getGlobalDefaultAccount();
  if (!account) throw Error('Sign in with `firebase login` first.');
  const access = await oauth.getAccessToken(account.tokens.refresh_token, ['https://www.googleapis.com/auth/cloud-platform']);
  const app = admin.initializeApp({ projectId: project, credential: { getAccessToken: async () => ({ access_token: access.access_token, expires_in: 3600 }) } }, 'grant-owner-' + crypto.randomBytes(4).toString('hex'));
  const ref = app.firestore().doc('funded_private_access/current');
  const pinned = config => [config.ownerUID, ...(Array.isArray(config.ownerUIDs) ? config.ownerUIDs : [])];
  let failed = false;
  for (const email of emails) {
    const report = { email, ready: false, missing: [] };
    try {
      const user = await app.auth().getUserByEmail(email);
      if (user.disabled) report.missing.push('The account is disabled.');
      if (!user.emailVerified) report.missing.push('The email is not verified: sign in once and open the verification email.');
      if (!user.providerData.some(p => p.providerId === 'password')) report.missing.push('No password yet: use "Forgot password" on the login page to set one (private access only accepts email + password).');
      const blocked = report.missing.length > 0;
      if (run && !blocked) {
        await app.auth().setCustomUserClaims(user.uid, { ...(user.customClaims || {}), fundedOwner: true });
        await app.firestore().runTransaction(async tx => {
          const current = (await tx.get(ref)).data() || {};
          if (current.enabled !== true || !current.ownerUID) throw Error('funded_private_access/current is not set up; leaving it unchanged.');
          if (pinned(current).includes(user.uid)) return;
          const ownerUIDs = [...new Set([...pinned(current).slice(1), user.uid])];
          if (ownerUIDs.length > 5) throw Error('Too many private owners.');
          tx.update(ref, { ownerUIDs });
        });
      }
      const [fresh, config] = await Promise.all([app.auth().getUser(user.uid), ref.get()]);
      if (!fresh.customClaims || fresh.customClaims.fundedOwner !== true) report.missing.push('Owner flag is not set.');
      if (!config.exists || config.data().enabled !== true) report.missing.push('Private access is switched off in funded_private_access/current.');
      else if (!pinned(config.data()).includes(user.uid)) report.missing.push('Account ID is not on the private access list.');
    } catch (error) { report.missing.push(error.code === 'auth/user-not-found' ? 'No FYNX account with this email yet: sign up first.' : error.message || String(error)); }
    report.ready = report.missing.length === 0; failed = failed || !report.ready;
    console.log(JSON.stringify(report));
  }
  console.log(run ? 'Done. On the website: sign out, then sign in again with email and password.' : 'Nothing was changed.');
  await app.delete();
  if (failed) process.exitCode = 2;
}

main().catch(error => { console.error(error.message || String(error)); process.exit(1); });
