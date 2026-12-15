# Event Ticketing and Booking: Course Capstone

**Organizers publish events. Attendees buy tickets. Staff check people in with QR codes.**

You will build a full-stack ticketing platform over nine weekly Build sessions, using an AI coding tool as your partner. The app looks simple on the surface. It hides three hard problems, and solving them well is what this project is about.

## The three hard problems

1. **Overselling.** One ticket is left and fifty people press Buy at the same moment. Exactly one of them must get it.
2. **Refunds.** When someone cancels, how much money goes back depends on how close the event is, and the seats must be released exactly once.
3. **Waitlists.** When an event is sold out and a seat frees up, the person who has waited longest is offered it, for a limited time, and then it passes to the next person.

## What you will build

| Role | What they can do |
|---|---|
| **Organizer** | Create, edit and publish events and ticket tiers. See bookings for their own events only. |
| **Attendee** | Browse and search events, book tickets, pay (mock payment), cancel and get a refund, join waitlists, see their own tickets. |
| **Staff** | Scan tickets at the door for events they are assigned to. Nothing else. |

The finished project has a website (HTML, CSS, JavaScript), a JavaScript API, and a database. Payments are simulated: no real money moves.

## How the course works

Every Build session has four steps:

1. **Gap lesson.** Your instructor teaches the things you have not been taught yet but need for this build.
2. **Prompt and build.** You give your AI tool a clear description of the milestone and the rules, and let it write a first draft.
3. **Review.** You read the code, run it, and decide what is wrong. You fix it, and you tell the AI why it was wrong.
4. **Ship.** You commit on a branch named `build-N`, open a pull request into `main`, and merge it.

**The AI writing the code is not the skill being graded.** The skill is knowing what to ask for, and knowing whether what came back is correct.

### The AI log

Keep a file called `docs/ai-log.md`. For every important prompt, write:

- what you asked,
- what came back,
- what was wrong with it (or "nothing"), and what you changed.

You will add at least one entry in every build. It counts toward your grade.

## The nine Build classes

The capstone is built in nine Build classes, one milestone each. Every class follows the same four steps: a short gap lesson, prompt and build, review, ship. The full list of what each class delivers and when it is done is in [docs/milestones.md](docs/milestones.md).

| Build | Class | You deliver | New ideas taught first |
| --- | --- | --- | --- |
| 1 | Domain core in the terminal | Events, ticket tiers, bookings with a capacity rule, a first-in-first-out waitlist, fast lookup by reference | Running Node, modules, `Map`, classes, errors, money as whole cents, Big O |
| 2 | Search, sorting and the first tests | Search, filter and sort events with your own merge sort, the backlog as user stories, the first automated tests | `node:test`, pure functions, comparators, stability, user stories and acceptance criteria |
| 3 | Architecture, state machine and server skeleton | A layered design, the booking life cycle as a state machine, a web server with `/health` and static files | HTTP requests and responses, status codes, routers, state machines, diagrams |
| 4 | A working REST API (in memory) | Create, publish, search, book, pay (mock) and cancel through an API | `async`/`await`, dependency injection, repositories, REST design |
| 5 | SQLite and the overselling fix | Data in SQLite, and the last-ticket problem reproduced and then fixed | SQL, atomic updates, constraints, parameterised queries, concurrency |
| 6 | Frontend on mock data | Browse, filter, view an event, choose tickets, check out with a countdown, mock card payment | The DOM, forms, ES modules in the browser, accessibility basics |
| 7 | Login, roles and a connected app | Signup and login, three roles, private data, the website talking to the real API | `fetch`, password hashing, tokens, authentication versus authorization |
| 8 | Refunds, waitlist, expiry and a real test suite | A refund policy, cancelling, waitlist offers with a time limit, unpaid bookings that expire, a debugging exercise | A controllable clock in tests, boundary cases, testing concurrency, debugging method, scheduled jobs |
| 9 | QR check-in, CI and security | Signed QR tickets, staff check-in, forged and repeated scans rejected, security headers, rate limiting, tests on every push, a demo-ready project | Signing versus encrypting, GitHub Actions, security headers, secrets |

The three hard problems arrive where you would expect: overselling in Build 5, and refunds and waitlists in Build 8.

For every Build class, work on a branch named `build-N` (for example `build-2`), open a pull request into `main`, and merge it.


## Stack

- **Frontend:** HTML, CSS and JavaScript (no framework).
- **Backend:** Node.js 22.13 or newer, JavaScript API.
- **Database:** SQLite.
- **Tests:** Node.js built-in test runner.
- **Dependencies:** `qrcode` for QR-code generation and `esbuild` for bundling the browser-side QR encoder.

## Prerequisites

- Node.js 22.13 or newer.
- npm (included with Node.js).
- Git.

Check your installed versions:

```bash
node --version
npm --version
git --version
```

## Install dependencies

After cloning the project and opening its folder, install the dependencies:

```bash
npm ci
```

The project uses the `package-lock.json` file to install the recorded dependency versions.

## Environment configuration (Windows PowerShell)

The application reads configuration from environment variables. It does not automatically load `.env` files.

Before starting the server, configure two separate secrets:

- `AUTH_SECRET`: at least 16 characters.
- `TICKET_SECRET`: at least 32 characters.

Generate and save unique secrets for your Windows user:

```powershell
$authSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
$ticketSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"

[Environment]::SetEnvironmentVariable("AUTH_SECRET", $authSecret, "User")
[Environment]::SetEnvironmentVariable("TICKET_SECRET", $ticketSecret, "User")

Remove-Variable authSecret, ticketSecret
```

Open a new PowerShell terminal after setting these variables.

Never share or commit actual secret values. Keep both secrets different. Changing a secret invalidates tokens signed with its previous value.

## Run the application

Open a new PowerShell terminal in the project folder and start the server:

```powershell
npm start
```

The application runs at `http://localhost:3000` by default.

### Application pages

| Page | URL |
|---|---|
| Event browsing | http://localhost:3000/ |
| Event details | http://localhost:3000/event |
| Login | http://localhost:3000/login |
| Organizer dashboard | http://localhost:3000/organizer |
| My tickets | http://localhost:3000/tickets |
| Staff check-in | http://localhost:3000/checkin |
| API documentation | http://localhost:3000/docs |
| Health check | http://localhost:3000/health |

### Run the automated tests

Open a second PowerShell terminal in the project folder and run:

```powershell
npm test
```

The project currently has 274 passing tests across 56 suites.

To stop the server, return to the terminal running `npm start` and press `Ctrl + C`.


## Build 9: QR ticket and staff check-in demonstration

Use the following steps to demonstrate the complete ticketing journey.

1. **Organizer:** Log in with an organizer account, create an event, add a ticket tier and publish the event.
2. **Attendee:** Register or log in with an attendee account, find the published event and book a ticket.
3. **Payment:** Complete the mock payment using the successful test payment option.
4. **QR ticket:** Open My Tickets (`/tickets`) and show the QR code generated for the paid booking.
5. **Staff:** Log in with a staff account and open the check-in page (`/checkin`).
6. **First scan:** Scan or enter the ticket code. The application should accept the valid ticket and record its check-in time.
7. **Duplicate scan:** Submit the same ticket again. The application should reject it and show when it was first checked in.
8. **Invalid ticket:** Demonstrate that an edited or forged ticket code is rejected.

### Important demonstration notes

- Payments are simulated. No real money is charged.
- Only staff accounts can perform ticket check-in.
- Refunded and cancelled bookings cannot be checked in.
- A ticket can only be admitted once.
- The mock payment gateway stores new charges and refunds in SQLite so they survive server restarts.
- Existing payments whose gateway records were lost before persistent storage was introduced may not be refundable.

### Security and deployment

Before deploying the application:

- Configure strong, unique `AUTH_SECRET` and `TICKET_SECRET` values.
- Use HTTPS.
- Protect and back up the SQLite database.
- Review application logs for sensitive information.

**Privileged account provisioning**

Public signup only creates attendee accounts. Use the dedicated scripts below to create organizer and staff accounts.

**Create an organizer account (PowerShell):**

```powershell
$env:ORGANIZER_NAME = "Organizer Name"
$env:ORGANIZER_EMAIL = "organizer@example.com"
$securePassword = Read-Host "Enter organizer password" -AsSecureString
$env:ORGANIZER_PASSWORD = [System.Net.NetworkCredential]::new("", $securePassword).Password
npm run create:organizer
Remove-Item Env:ORGANIZER_NAME, Env:ORGANIZER_EMAIL, Env:ORGANIZER_PASSWORD
Remove-Variable securePassword
```

**Create a staff account (PowerShell):**

```powershell
$env:STAFF_NAME = "Staff Name"
$env:STAFF_EMAIL = "staff@example.com"
$securePassword = Read-Host "Enter staff password" -AsSecureString
$env:STAFF_PASSWORD = [System.Net.NetworkCredential]::new("", $securePassword).Password
npm run create:staff
Remove-Item Env:STAFF_NAME, Env:STAFF_EMAIL, Env:STAFF_PASSWORD
Remove-Variable securePassword
```

Both scripts require passwords of at least 12 characters, hash passwords before storing them, and reject duplicate email addresses. Enter passwords only at the hidden prompt. Clear the temporary environment variables after running each script.

- Login and check-in rate limits use separate counters stored in SQLite.
- Multiple server instances sharing the same SQLite database file share the same counters.
- For deployments across multiple machines, use a dedicated shared rate-limit store rather than relying on separate SQLite database files.

See `docs/security-checklist.md` for the full security and deployment checklist.


Open a second PowerShell terminal in the project folder and run:

```powershell
npm test
```

The test suite uses Node.js's built-in test runner. The project currently has 274 passing tests across 56 suites.

To stop the server, return to the terminal running `npm start` and press `Ctrl + C`.


The application reads configuration from environment variables. It does not automatically load `.env` files.


The server uses the following runtime environment variables:

| Variable | Purpose | Default or requirement |
|---|---|---|
| `PORT` | HTTP server port | `3000` if not supplied |
| `DATABASE_PATH` | SQLite database location | `./data/ticketing.db` |
| `AUTH_SECRET` | Signs authentication tokens | Required; at least 16 characters |
| `TICKET_SECRET` | Signs QR ticket tokens | Required; at least 32 characters and different from `AUTH_SECRET` |
| `BOOKING_HOLD_MINUTES` | Unpaid booking hold duration | `15` minutes |
| `WAITLIST_OFFER_MINUTES` | Waitlist offer duration | `10` minutes |

For production deployment, configure these variables in the hosting provider's environment-variable or secrets settings. Do not rely on uploading a `.env` file: the application does not load one automatically. The hosting platform must make the variables available to the Node.js process when it runs `npm start`.

Use securely generated, separate secret values for `AUTH_SECRET` and `TICKET_SECRET`. Configure `DATABASE_PATH` to point to persistent storage; the database must survive application restarts and redeployments. Back it up regularly.


Before starting the server, configure two separate secrets:

- `AUTH_SECRET`: at least 16 characters.
- `TICKET_SECRET`: at least 32 characters.

Generate and save unique secrets for your Windows user:

```powershell
$authSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
$ticketSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"

[Environment]::SetEnvironmentVariable("AUTH_SECRET", $authSecret, "User")
[Environment]::SetEnvironmentVariable("TICKET_SECRET", $ticketSecret, "User")

Remove-Variable authSecret, ticketSecret
```

Open a new PowerShell terminal after setting these variables. They will then be available when you start the application.

Never share or commit the actual secret values. Keep `AUTH_SECRET` and `TICKET_SECRET` different. Changing either secret invalidates tokens signed with its previous value.

- **Frontend:** HTML, CSS, JavaScript (no framework)
- **Backend:** Node.js 22.13 or newer, JavaScript API
- **Database:** SQLite
- **Tests:** Node's built-in test runner
- **Dependencies:** `qrcode` for QR-code generation and `esbuild` for bundling the browser-side QR encoder. Install all project dependencies using `npm ci`.

## Build 1: run it

Build 1 is the domain core: the rules of booking, running in the terminal. There is no website, API or database yet. Those arrive in later builds.

### 1. Check Node

```bash
node --version      # must print v22.13.0 or higher
```

If it is lower, install the current LTS from https://nodejs.org and open a new terminal.

### 2. Get the code

```bash
git clone https://github.com/dejibimbolaAyo/das-2026-capstone-project.git
cd das-2026-capstone-project
```

Install the project dependencies from the lockfile:

```bash
npm ci

```

### 3. Run the demo

```bash
npm run demo
```

You should see Ada book 2 of 3 seats, Bayo refused for asking for 2 when only 1 is left (`SOLD_OUT`), the event sell out, two people join the waitlist, a booking found by its reference, and Ada's cancellation freeing seats so the waitlist shows who is next. The reference code and ids change on every run. That is expected.

### 4. Run the benchmark

```bash
npm run benchmark
```

It looks up 500 bookings among 100,000, once with `Array.find` and once with `Map.get`. The exact times depend on your computer, but the Map should be hundreds of times faster. Open `scripts/benchmark-lookup.js`, double `BOOKINGS`, and run it again. Which number grows, and which stays flat?

### 5. Read the code

Read in this order:

1. `src/domain/errors.js`: one error type with a code, such as `SOLD_OUT`.
2. `src/domain/ids.js`: ids and booking references.
3. `src/domain/inventory.js`: tiers, seats left, and the booking rules.
4. `src/domain/waitlistQueue.js`: a first-in-first-out queue built from a linked list.
5. `scripts/demo.js`: how the pieces are used together.

### If something goes wrong

| You see | Do this |
|---|---|
| `command not found: node` | Install Node (step 1). |
| `SyntaxError: Cannot use import statement` or an unknown-option error | Your Node is too old. Upgrade to 22.13 or higher. |
| `Cannot find module` | You are in the wrong folder. Run `pwd` and `cd` into the project root, where `package.json` is. |

### Your Build 1 task

Follow the "Done when" list in [docs/build-1.md](docs/build-1.md). Work on a branch called `build-1`, add your first entry to `docs/ai-log.md`, and open a pull request into `main`.

## Documents

- [docs/milestones.md](docs/milestones.md): the nine Builds at a glance, with a glossary.
- [docs/build-1.md](docs/build-1.md) to [docs/build-9.md](docs/build-9.md): one file per Build, with its deliverables and its user stories with acceptance criteria.
- [docs/user-stories.md](docs/user-stories.md): the product backlog and the definition of done.

## Rules of the road

- Work on a branch called `build-N`, open a pull request, merge to `main`. Do not push straight to `main`.
- Never commit secrets, passwords or `.env` files.
- Money is stored as whole numbers of the smallest unit (kobo or cents), never as decimals.
- You are responsible for every line of your project, including the lines the AI wrote.

## Project layout

```
src/domain/        plain rules: no I/O, no HTTP
src/services/      business rules for the API, using domain rules and a repository
src/db/           SQLite schema (constraints) and the connection
src/repositories/  data access only: SQLite for the server, in memory for comparison
src/lib/           outside services, such as the mock payment gateway
src/http/          router, routes and the HTTP server: translation only
scripts/           things you run by hand
docs/              milestones, user stories and API examples
```

## Build 4: try the API

```bash
npm start
```

Open http://localhost:3000/docs for the API docs. Every route, its inputs and its errors are listed there, and you can send test requests from the page. The page is built from the OpenAPI document in `src/http/openapi.js`, served at `/openapi.json`, so change that file whenever you change a route.

To use Hoppscotch, import `docs/hoppscotch/build-4.collection.json` (Collections, then Import, then Hoppscotch) and `docs/hoppscotch/local.environment.json` (Environments, then Import), select the environment, and run the folders in order. Each request saves the ids that the next one needs. You can also import `docs/openapi.json` into Hoppscotch, Postman or Insomnia; regenerate it with `npm run export:openapi`.

For a walkthrough in the terminal, follow [docs/api-examples.md](docs/api-examples.md): every call, with `curl`, in the order create, publish, book, pay.

## Build 5: SQLite and the last ticket

```bash
npm run seed       # once: adds a few published events to data/ticketing.db
npm start          # the API now keeps its data after a restart
npm run oversell   # 50 people try to book the last seat at the same moment
```

`npm run oversell` runs the race twice. The Build 4 way (read the tier, check in JavaScript, then save) lets all 50 bookings through. The Build 5 way takes the seats with one atomic statement, `UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`, and only the request that changed a row gets the seat: 1 succeeds, 49 get `SOLD_OUT`. `test/oversell.test.js` proves it, and fails if the fix is removed.

The server's database lives in `data/ticketing.db` (set `DATABASE_PATH` to use another file). Delete the `data/` folder to start again. The schema, with its PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK constraints, is in `src/db/schema.sql`.

**Organizer and staff account management**

Account status is managed locally by a trusted operator with access to the project environment and SQLite database. There is no public account-management API or organizer/staff management page.

List organizer and staff accounts:

```powershell
npm run account:status -- list
```

Deactivate an account:

```powershell
npm run account:status -- organizer@example.com deactivate
```

Reactivate an account:

```powershell
npm run account:status -- organizer@example.com activate
```

Replace the example email with the exact account email. These commands also work for staff accounts. Verify the email and role before changing status.

Inactive accounts cannot log in or access authenticated operations while inactive. Reactivation permits login again. An unexpired token issued before deactivation may become usable again after reactivation. This process does not guarantee permanent revocation of previously issued tokens.

Run account-management commands only as a trusted operator in the server environment. Do not expose the scripts or database access to ordinary users.
