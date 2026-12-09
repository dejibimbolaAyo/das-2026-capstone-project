# Security checklist

- [ ] Login and ticket secrets are separate, at least 16 characters, and stored only in environment variables.
- [ ] Ticket QR payloads contain only the booking reference and issued-at time.
- [ ] Ticket signatures use HMAC-SHA256 and verification uses constant-time comparison.
- [ ] Forged, cancelled, refunded, wrong-event and already-used tickets are rejected.
- [ ] Check-in uses an atomic booking status update so concurrent staff scans admit exactly one person.
- [ ] Login and check-in endpoints are rate limited per IP.
- [ ] Responses include CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Frame-Options`.
- [ ] Secrets and `.env` files are never committed.
- [ ] CI runs `npm test` for every push and pull request.
