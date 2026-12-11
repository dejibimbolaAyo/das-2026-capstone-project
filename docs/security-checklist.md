# Security checklist

- [ ] Keep `AUTH_SECRET` and `TICKET_SECRET` separate, random, stable across restarts, and out of Git. The server refuses to start without `TICKET_SECRET`.
- [ ] Keep personal data out of ticket QR codes. Signed QR payloads contain only the booking reference and issue time.
- [ ] Check staff role on the server for every check-in. Never treat a hidden UI link as authorization.
- [ ] Verify the ticket signature and event before check-in. Accept only paid bookings; record check-in with one conditional database update so repeats and races cannot admit twice.
- [ ] Apply a restrictive Content Security Policy, `X-Content-Type-Options`, and `Referrer-Policy` on server responses.
- [ ] Rate-limit login and ticket check-in attempts by the connecting IP address. Do not trust caller-supplied forwarding headers.
- [ ] Store passwords as scrypt hashes and keep SQL parameterized.
- [ ] Run `npm test` and the frontend production build before shipping.
