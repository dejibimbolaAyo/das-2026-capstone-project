# Security checklist

What we protect, and how. Each row names the file or test to look at.

## Secrets

| What | How it is protected |
|---|---|
| `AUTH_SECRET` (signs login tokens) and `TICKET_SECRET` (signs QR tickets) | Read from the environment only. Never in Git: `.env` is in `.gitignore`, and `.env.example` lists the names with no values. |
| `TICKET_SECRET` is different from `AUTH_SECRET` | A login token can never be used as a ticket, and a ticket can never be used to log in. `startServer` refuses to start if they are the same, or if `TICKET_SECRET` is missing or shorter than 16 characters. |
| Passwords | Stored only as a salted scrypt hash (`src/lib/password.js`). Wrong password and unknown email give the same error. |

## Tickets and check-in

| Threat | Defence | Test |
|---|---|---|
| Someone makes up or edits a QR code | The token is `v1.<reference>.<time>.<signature>`, with an HMAC-SHA256 signature compared in constant time (`src/lib/ticketToken.js`). Anything that does not verify is `INVALID_TICKET`. | `test/ticketToken.test.js`, `test/checkin.test.js` |
| A photo of a QR code leaks personal data | The token holds only the booking reference and the time it was paid. No name, no email. | `test/ticketToken.test.js` |
| Using one ticket twice | Checking in is one atomic `UPDATE ... WHERE status = 'paid'`. A second scan is `ALREADY_CHECKED_IN` and shows when the first one happened. | `test/checkin.test.js` |
| Two staff scan the same code at the same moment | The same atomic update: exactly one changes the row and is admitted. | `test/checkin.test.js` (20 scans at once) |
| A refunded or cancelled booking is still scanned | Rejected as `TICKET_CANCELLED`. A checked-in booking cannot be cancelled and refunded afterwards. | `test/checkin.test.js` |
| A ticket for one event used at another | The scan names the event; a code for any other event is `WRONG_EVENT`. | `test/checkin.test.js` |
| Anyone checking people in | Only a logged-in `staff` account **assigned to that event by its organizer**. The assignment is checked before the code is read, so unassigned staff learn nothing. Only an event's own organizer can assign staff, and only to real staff accounts. | `test/checkin.test.js`, `test/staff.test.js`, `test/checkinApi.test.js` |

## The web server

| Threat | Defence | Test |
|---|---|---|
| Guessing passwords or ticket codes by trying many times | Rate limits per client address: login 10 per 15 minutes, check-in 60 per minute (`src/lib/rateLimit.js`, numbers in `src/config.js`). Over the limit is `429 RATE_LIMITED` with a `Retry-After` header. | `test/rateLimit.test.js`, `test/checkinApi.test.js` |
| Injected scripts and content sniffing | Every response has a `Content-Security-Policy` with no inline scripts, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` (`src/http/securityHeaders.js`). | `test/checkinApi.test.js` |
| Using someone else's data | Roles and ownership are checked on the server for every route (`src/http/guards.js`), never only by hiding a button. | `test/auth.test.js` |
| Reading files outside `public/` | Static paths are resolved and checked against the real path of `public/`. | `test/httpApp.test.js` |
| Breaking the database with input | Every query uses `?` placeholders; constraints in `src/db/schema.sql` are the last line of defence. | `test/sqliteRepository.test.js` |

## Known limits

- **The docs page is looser.** `/docs` (Scalar) needs an inline script and code from `cdn.jsdelivr.net`, so it has its own, more permissive policy. Every other page uses the strict one.
- **Rate-limit counts are in memory.** They are per server process and reset on a restart. Several server processes would each count separately.
- **The client address is the connection's own address.** `X-Forwarded-For` is ignored on purpose because a client can fake it. Behind a proxy, every user would look like the proxy's address; a real deployment would need to trust the proxy's header.
- **Signed, not encrypted.** Anyone can read what is in a ticket token. It is safe because it holds nothing private and cannot be changed.
- **A ticket does not expire.** A paid booking's code stays valid until it is used, cancelled or the event is over (a cancelled or refunded booking is always rejected).
- **Anyone can sign up as `staff`.** That is harmless on its own: a staff account can check in nobody until an organizer assigns it to an event.
- **Payments are a mock.** No real card data is ever handled.
