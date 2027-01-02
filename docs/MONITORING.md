# Monitoring

Three parts. The first two work as soon as the app is deployed. The third sends nothing until someone adds a Sentry address.

| Part | What it does | State |
|---|---|---|
| `/api/health` | Says whether people can work, for an uptime monitor | On |
| Server log | One line of JSON for every failure on the server | On |
| Sentry | Collects errors from the server and from browsers, and sends an email | Off. Can only run on a Vercel preview, and only when `NEXT_PUBLIC_SENTRY_DSN` is set |

## Health address

`GET /api/health` needs no sign-in, reads no records and changes nothing.

| Answer | `status` | Meaning |
|---|---|---|
| 200 | `ok` | Everything works |
| 200 | `degraded` | People can work, but user management has no service-role key |
| 503 | `down` | The database or sign-in did not answer within 3 seconds |

Repeated calls within 15 seconds share one answer. When visitors may not read `profiles`, every fresh check leaves one "permission denied" line in the Supabase database log. That is expected: the refusal comes from the database itself, so it proves the database works without a new database function.

Previews sit behind Vercel's sign-in, so an outside monitor can only watch Production.

## Server log

```json
{"message":"canceling statement due to statement timeout","code":"57014","method":"GET","time":"…","level":"error","event":"analytics.jordan","requestId":"…","environment":"production","release":"…"}
```

In Vercel, open the project's Logs and search for the `event`. On the Hobby plan Vercel keeps logs for one hour only, so the log alone cannot explain yesterday's problem.

In a route handler, use `reportServerError(event, error, request)`. Never write `console.error` there; `npm run security:code` refuses it.

## What is removed

- **From every message:** IMEI, SIM, phone, ticket and vehicle numbers (any number of four digits or more), email addresses, record ids, tokens, keys, passwords, the search part of addresses, and stored values that PostgreSQL repeats in an error. It removes too much on purpose: the end of such a message goes too.
- **From Sentry reports:** each report is rebuilt from a short list of fields: error type, cleaned message, file names and line numbers, version, environment, and five labels. User, IP address, cookies, headers, page address, clicks, request contents, variables and console output are never on that list. There is no session recording and no performance tracking.

- **From errors that Next.js or a library prints itself:** the same cleaning happens on their way to the log (`clean-console.ts`), because Next.js has no setting for it. The stack stays. It covers texts, lists and objects given to `console.error` and `console.warn`. `console.log` is not covered, so don't print records with it.

Vercel's own request list is outside the app's control. It records the address of every request, and the Issues page keeps its filters in the address, so a search for an IMEI appears there. Only people with access to the Vercel project can see it, and the Hobby plan keeps it for one hour.

A name inside a sentence cannot be recognised by a pattern. That is why only error messages are sent, never form contents. `src/lib/monitoring/sentry.test.ts` checks the actual bytes.

## Switching Sentry on, for Preview only

These steps need the owner's approval, because they open an account with another company. The code ignores the address everywhere except on a Vercel preview, so Production stays silent even if the variable is set there by mistake.

1. Create an account at https://sentry.io/signup/. No card is needed. If it starts with a trial of a paid plan, let the trial end and stay on the free **Developer** plan.
2. When it asks for the organization, set "Data Storage Location" to **European Union**. It cannot be changed later.
3. Create one project of type "Browser JavaScript" and copy its DSN. It is not a secret: it can only send reports, and every browser sees it. Skip the setup guide and Sentry's Vercel integration. The code is here already, and the integration asks for access to the Vercel project.
4. In the project's settings, open Security & Privacy. Turn on the option that prevents storing IP addresses, and leave data scrubbing on. The app asks Sentry for the same in every report, so this is a second lock.
5. In Vercel, add `NEXT_PUBLIC_SENTRY_DSN` with only Preview ticked, and redeploy a preview.
6. Cause an error with an invented IMEI and email, on the server and in the browser. Check in Sentry that both reports arrived without them and without an IP address.

Production is a separate decision. It needs an approval of its own, a change to `SENTRY_DSN` in `src/lib/monitoring/sentry-options.ts`, the variable for Production, and a deployment. The uptime monitor for `https://<production address>/api/health` can be added once the health address is deployed there.

To switch it off, delete the variable and redeploy. No other change is needed.

## Limits to know

- The free plan has one user, 5,000 errors a month, one uptime monitor and 30 days of history. Each browser page and each server instance sends at most 20 reports an hour.
- With the EU location, reports stay in the EU. The account, project settings and access tokens are still stored in the USA, and uptime checks run from several countries.
- Browser code is minified, so reports name the file and position but not the original line. Uploading source maps fixes that and needs a Sentry access token in Vercel. Decide that after the first real reports.
