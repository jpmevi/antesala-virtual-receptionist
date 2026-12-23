# Antesala, a virtual receptionist

A customer writes or speaks. The receptionist answers with the business's own information, finds a free time and books it. The owner watches the calendar fill up on the other half of the screen, and can step in at any moment.

**[Try it live](https://antesala-desk.vercel.app/en)** · [Versión en español](README.es.md)

![The conversation on the left, the calendar with the new booking on the right](docs/home.webp)

> Demonstration project. The clinic, the salon, the workshop, their people and their prices are invented.

## What it does

- **Books from a conversation**, in English or Spanish, by text or by voice. Times on offer appear as outlines on the calendar and can be clicked.
- **Never books twice.** PostgreSQL refuses two appointments for the same person at the same time, even when they arrive together. The home page lets you try it.
- **Answers with your information.** Edit an answer, a price or the opening hours and the next reply uses it.
- **Calls a person** when someone asks for one, when it does not know the answer, or when a clinic patient describes an emergency. It stays quiet until the conversation is given back.
- **A calendar for the owner.** Drag to move, with a form that does the same from the keyboard or a phone.
- **Reminders** from an AWS Lambda, through your own SMS or chat provider.
- **A report** that separates the conversations that arrived outside opening hours.
- **A private copy per visitor**, deleted after 24 hours.

![The owner's side: conversations, chat and calendar](docs/desk.webp)

![Report of the last seven days](docs/report.webp)

## Stack

Next.js 16, React 19, NestJS 12, TypeScript, PostgreSQL with Drizzle, AWS Lambda, Vitest and Playwright. The answers come from a language model or from built-in rules.

## Run it

You need Node.js 22 and Docker (or your own PostgreSQL).

```bash
docker compose up -d
npm install
cp .env.example .env
# Set SESSION_SECRET with the output of: openssl rand -hex 32
npm run db:migrate
npm run dev            # http://localhost:3000
```

It works at once with the built-in rules, at no cost. To use a language model, set `MODEL_BASE_URL`, `MODEL_API_KEY` and `MODEL_NAME` for any chat-completions endpoint with function calling. If the model fails in the middle of a conversation, the rules answer.

## How it is built

```
packages/contracts   Types and input schemas shared by both sides.
apps/api
  src/scheduling     Free times. Pure functions, no database.
  src/brain          Understanding, replies, the rules and the language model.
  src/desk           Businesses, calendar, conversations and reports.
  src/http           Controllers, sessions, limits and errors.
  src/lambda.ts      Reminders for AWS.
apps/web             Next.js: the home page and the owner's desk.
infra/template.yaml  The Lambda, its schedule and its alarm (AWS SAM).
```

**The database has the last word on clashes.** An exclusion rule on the person and the time range lets one booking through and refuses the rest. The code turns that refusal into "someone has just taken that time" and offers others. A test sends 20 requests at once and expects one to win.

**The model cannot invent a time.** It searches the calendar, gets a numbered list and books by number. The list lives on the server, so a date that was never offered cannot be booked.

**Live without extra services.** Each change sends a PostgreSQL notification inside its own transaction. Screens hear about it over server-sent events only if the change was saved, whichever instance saved it.

**Reminders are sent once.** The Lambda takes due rows with `SKIP LOCKED`, sends an idempotency key with each one, and retries up to three times.

### Security

- Every visitor has a signed, HTTP-only session tied to one business, and every query is limited to it.
- Input is validated with strict schemas, with size limits and an origin check on every write.
- To cancel, a customer needs both the code and the phone number.
- Request limits live in PostgreSQL and store a keyed hash, never the address.
- The microphone is asked for only when the voice button is pressed. Speech is turned into text by the browser's own service, and this project stores only the text.

### Accessibility

The calendar, the chat and the forms work with the keyboard. Appointments on offer are buttons with full labels, dialogs are native, the chart has a table, and motion is reduced when the system asks for it.

## Tests

```bash
npm test                               # 62 tests, against PostgreSQL
npm run build && npm run test:e2e      # whole flows in the browser
```

The API tests use the database in `TEST_DATABASE_URL`, or `antesala_test` on the local server.

## Deploy

It needs a server and a database, so static hosting such as GitHub Pages is not enough.

**Vercel and Neon.** The API runs inside the web app, so there is one project and one address.

1. Create a PostgreSQL database in Neon.
2. Import this repository in Vercel and choose `apps/web` as the root directory.
3. Connect both with Neon's Vercel integration, which sets `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct, for live updates and migrations). Sessions are signed with a key derived from the database password unless you set `SESSION_SECRET`. With a custom domain, add `WEB_ORIGIN` too.

Migrations run on each deploy.

**Your own server.** Run `npm run build && npm start` with the variables from `.env.example`. The API and the web app are separate processes, and `API_URL` tells one where to find the other.

**The reminders Lambda.**

```bash
npm run build -w @antesala/api
sam deploy --guided --template infra/template.yaml
```

`npm run reminders` runs the same function once from the terminal.

## License

[MIT](LICENSE), by Juan Pablo Meza. The typeface, Instrument Sans, uses the SIL Open Font License.
