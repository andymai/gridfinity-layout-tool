# Connect

The consent page at `/connect`. An assistant that asks for account access sends the maker to `/api/oauth/authorize`, and that endpoint sends the maker here.

- `components/ConnectPage` reads `request` or `error` from the query. It shows the client's name and host, the scopes and the redirect target. It sends the answer to `/api/oauth/consent`, then leaves for the address in the answer. A scope in `optional` is a checkbox that starts off. The server grants it only when the answer names it in `optIn`.
- `utils/consentApi.ts` holds the two calls. A 401 becomes a sign-in prompt and a 404 becomes "no longer open".
- `components/ConnectedAssistants` lists the account's grants in the account settings, each with an End access button, through `utils/grantsApi.ts`. It shows nothing for an account with no grant.
- `components/AssistantProposals` lists the pending proposals, each with Decline, through `utils/proposalsApi.ts`.
- `components/AssistantChanges` lists the copies from before an assistant's writes, each with Restore, through `utils/versionsApi.ts`. A restore sends the device's waiting changes first, then pulls.
- The sign-in round trip returns here through `saveAuthReturnPath`, which accepts only `/connect?request=<id>`.

The server makes every decision. See `api/README.md` for the endpoints.
