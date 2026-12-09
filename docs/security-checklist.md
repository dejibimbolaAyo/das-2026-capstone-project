# Security checklist

What we protect, and how. Each line names the file that does it and the test that proves it.

| What we protect | How | Where | Proof |
|---|---|---|---|
| Passwords | Stored only as a salted scrypt hash, compared in constant time. Never logged or returned. | `src/lib/password.js` | `test/auth.test.js` |
| Who you are | Signed HS256 login tokens that expire. `alg: none` and edited payloads are refused. | `src/lib/token.js`, `src/http/guards.js` | `test/auth.test.js` |
| What you may do | Roles and ownership are checked on the server, never only in the page. | `src/http/guards.js`, services | `test/auth.test.js`, `test/api.test.js` |
| Fake tickets | The QR holds a booking reference signed with HMAC-SHA256. An edited or made-up code is `INVALID_TICKET`. | `src/lib/ticketToken.js` | `test/checkin.test.js` |
| Privacy in the QR | The code holds only the reference and the time it was made: no name, no email. | `src/lib/ticketToken.js` | `test/checkin.test.js` |
| Entering twice | Check-in is one atomic `UPDATE ... WHERE status = 'paid'`. Of two simultaneous scans, exactly one is admitted. | `src/repositories/sqlite.js` | `test/checkin.test.js` (fails if the guard is removed) |
| Refunded tickets | A cancelled or refunded booking's code is `TICKET_VOID`. | `src/services/checkinService.js` | `test/checkin.test.js` |
| Scanning the wrong door | A code for another event is `WRONG_EVENT`. Staff can only scan events an organizer assigned them to. | `src/services/checkinService.js` | `test/checkin.test.js` |
| Guessing at machine speed | Login, signup and check-in are limited per IP address (429). | `src/lib/rateLimit.js` | `test/checkin.test.js` |
| Scripts injected into a page | `Content-Security-Policy` allows scripts only from this server (no inline). `nosniff` and `Referrer-Policy` too. | `src/http/securityHeaders.js` | `test/checkin.test.js` |
| SQL injection | Every query uses `?` placeholders. | `src/repositories/sqlite.js` | `test/sqliteRepository.test.js` |
| Money | Whole cents, enforced by `CHECK` constraints. | `src/db/schema.sql` | `test/sqliteRepository.test.js` |
| Secrets | In environment variables only. `.env` is ignored by Git; `.env.example` has no real values. The ticket secret must differ from the login secret. | `src/config.js`, `.gitignore` | `test/checkin.test.js` |
| Breakage | `npm test` runs on every push and pull request. | `.github/workflows/ci.yml` | the check on the PR |

## Known limits (said plainly)

- Rate-limit counters live in one process and reset on restart. The server does not read `X-Forwarded-For`, so behind a proxy all callers share the proxy's address.
- Without `AUTH_SECRET` or `TICKET_SECRET` the server makes a random one per start. Logins and QR codes then stop working after a restart. Set both in production.
- Passwords have a minimum length only. There is no lockout per account and no email check.
- The API docs page (`/docs`) loads the Scalar viewer from `cdn.jsdelivr.net`, so it has a looser policy than the other pages. Only that page.
- Payments are simulated. Nothing here is PCI-relevant.
- The tokens go in the `Authorization` header from JavaScript, so a script injection on the React site would expose them. That is why the CSP matters, and why the React site keeps no inline scripts.
