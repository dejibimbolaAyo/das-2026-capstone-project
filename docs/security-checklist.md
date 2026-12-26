# Security checklist

- [ ] Keep `JWT_SECRET` and `TICKET_SECRET` out of source control; configure them in the runtime environment. Ticket signing fails if its secret is missing or matches the login-token secret.
- [ ] Ticket codes are HMAC-SHA256 signed and contain only a booking reference and issued-at timestamp. Check-in verifies the signature before looking up the booking.
- [ ] Only staff accounts can check tickets in. The selected event must match the booking's event.
- [ ] Public signup cannot grant staff access; staff accounts must be provisioned through a trusted process.
- [ ] Check-in accepts only paid bookings and uses one conditional database update so a ticket can be admitted only once. Repeated scans report the first check-in time.
- [ ] Login and check-in requests are rate-limited per client IP.
- [ ] Responses include a restrictive Content-Security-Policy, `X-Content-Type-Options: nosniff`, and a `Referrer-Policy`.
- [ ] Do not commit `.env` files or real secret values; `.env.example` contains variable names with empty values only.
