
# Security Checklist

- [x] Passwords are hashed before storage using scrypt.
- [x] Login tokens use HMAC-SHA256.
- [x] Login tokens expire.
- [x] Ticket tokens use a separate HMAC-SHA256 secret.
- [x] Ticket tokens contain only the booking reference and issue time.
- [x] Ticket signatures are compared in constant time.
- [x] Only staff can access the check-in endpoint.
- [x] Only paid bookings can be checked in.
- [x] Tickets for a different event are rejected.
- [x] A ticket cannot be checked in twice.
- [x] Check-in uses a conditional database update.
- [x] Login and check-in requests are rate-limited by IP.
- [x] Security headers include CSP, X-Content-Type-Options and Referrer-Policy.
- [x] Secrets are kept in environment variables and excluded from Git.
- [x] Automated tests run through GitHub Actions.
