# Taskflow

Taskflow is a responsive to-do list app with private user accounts. Users can sign up and sign in, create and rename lists, add/edit/complete/delete list items, and delete lists with confirmation. Account passwords are hashed with bcrypt; lists and items are stored in SQLite and scoped to their owner.

## Stack and deployment

- Node.js 22.5 or newer (uses the built-in `node:sqlite` module)
- Express, express-session, and bcryptjs
- SQLite for users, lists, items, and persistent server-side sessions
- Static HTML, CSS, and vanilla JavaScript

`render.yaml` defines a Starter web service, a persistent disk at `/var/data`, generated session secret, demo account, and health check. Apply it as a Render Blueprint to create the paid resources. The app can also run on any Node.js host that provides persistent disk storage. Set `DATA_DIR` to a persistent mounted directory on hosts with ephemeral filesystems. Put the app behind an HTTPS reverse proxy or use a platform that provides HTTPS termination.

## Run locally

1. Install Node.js 22.5 or newer.
2. Install dependencies with `npm install`.
3. Start the server with `npm start`.
4. Open [http://localhost:3000](http://localhost:3000), create an account, and add a list.

For development, use `npm run dev`. Set `PORT` to change the listening port, `DATA_DIR` to change where the SQLite database is stored, and `SESSION_SECRET` to a long random value. In production, `SESSION_SECRET` is required and the session cookie is marked secure; terminate HTTPS at the host or reverse proxy.

Run the automated checks with `npm test`.

## Known issues

- Email verification and password reset are not implemented.
- Deployments require persistent disk storage for data to survive restarts; a local SQLite file is not appropriate for ephemeral serverless filesystems or multi-instance hosts sharing no disk.
- The list item editor uses a browser prompt for a compact, dependency-free editing flow.

## Demo account

When deployed with `render.yaml`, use:

- Email: `demo@example.test`
- Password: `taskflow-demo-2026`

The demo account contains a "Getting started" list with one completed item and one open item.
