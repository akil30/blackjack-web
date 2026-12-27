# Blackjack profiles on Render

## Deploy to the existing web service

The eight tables are already installed in the production branch of my-neon-project, database neondb. The 001_accounts.sql file records that change for a new, empty database. Don't rerun it on this project.

1. Finish live games first. A server restart ends rooms in memory. Completed matches saved in Neon survive restarts.
2. Open https://console.neon.tech/app/projects/dry-poetry-76759721/branches/br-empty-dust-bjld9mnj and click Connect. Select production, neondb, a role with read/write access to the bj_ tables, and connection pooling. Copy the entire PostgreSQL connection string with its TLS options.
3. At https://dashboard.render.com open your existing Blackjack web service. Under Environment add these private variables. Use Save only before updating the code.
   - DATABASE_URL holds the pooled connection string.
   - APP_SECRET holds a random, private value of 32 characters or more. Generate and back it up securely. Changing or losing it invalidates sessions and prevents verification of existing PINs.
   - OWNER_KEY holds a different, independently generated random value of 32 characters or more. Store it in your password manager. This key alone can reset the owner PIN, so treat it as an administrator password.
4. Copy the update into the same folder as the existing server.py, preserving static/. Keep secrets out of the repository and chat. Commit the update to the branch Render deploys, then deploy the latest commit. Keep the existing single-worker start command and install from requirements.txt.
5. Open the site over HTTPS and refresh. If you see Profiles offline, verify all three variables and check deployment logs. If the database is unavailable while credentials are configured, the game refuses new room joins to protect registered names.
6. Select Sign in, then Owner setup. Enter Eman’s new six-digit PIN twice and paste OWNER_KEY into the private owner key box. Leave the recovery checkbox clear. After activation, use Sign in with Eman, the PIN and OWNER_KEY. Only the owner sees Admin.
7. Test a second account in a private browser. Finish a match, then open My profile and check the win and replay. Check again after refreshing.

## Day-to-day use

- Anyone can register while registration is open. Guest names have a dot prefix. Only registered players still seated at match completion receive permanent results. Guest and bot names can appear in match history alongside registered players. Pure guest matches are not stored.
- Remember me lasts 30 days. A normal sign-out keeps the browser trusted for up to 90 days. On shared devices choose Forget all devices, which revokes every session and device and requires recovery if no access remains.
- To add a phone, use My profile → Link device on an existing signed-in browser. Enter the code on the new phone after entering the username and PIN. The code works once within 10 minutes.
- Forgotten PIN or no trusted device left? Use Forgot PIN? → Request reset. Contact Eman privately. After independently confirming identity, Eman opens Admin and approves. Send the one-use six-digit code privately. The player enters the code and a new PIN within 10 minutes. Existing sessions are revoked. Approval alone leaves the old PIN valid.
- For Eman recovery, use Owner setup with OWNER_KEY and select Recover existing owner. Never send this key to a player.
- Reset stats starts a new reporting period. Historical rows remain stored. The profile shows lifetime totals since the last reset and the 20 latest matches in that period. Completed records include public moves, team and seat information, timing and winning cards. Opponent hands and undealt cards are excluded.
- Room hosting and account ownership are separate. The owner dashboard is accessible from the home screen. Avoid renaming or banning a player mid-game unless you intend to remove them from a room.
- Development branch blackjack-accounts-dev contains the same empty schema. Use its own connection and separate secrets if testing. Production should use br-empty-dust-bjld9mnj.

## Checks

Run python -m unittest discover in the project folder. Account tests use temporary in-memory data. They never connect to your live database.

