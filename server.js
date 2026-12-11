import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import express from "express";
import session from "express-session";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = process.env.DATA_DIR || path.join(root, "data");
fs.mkdirSync(dataDirectory, { recursive: true });

const db = new DatabaseSync(path.join(dataDirectory, "taskflow.sqlite"));
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS lists (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS lists_user_id_idx ON lists(user_id);
  CREATE INDEX IF NOT EXISTS items_list_id_idx ON items(list_id);
  CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires);
`);

const demoEmail = process.env.DEMO_EMAIL?.trim().toLowerCase();
const demoPassword = process.env.DEMO_PASSWORD;
if (demoEmail && demoPassword) {
  let demoUser = db.prepare("SELECT id FROM users WHERE email = ?").get(demoEmail);
  if (!demoUser) {
    const result = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)")
      .run(demoEmail, bcrypt.hashSync(demoPassword, 12));
    demoUser = { id: Number(result.lastInsertRowid) };
  }
  const list = db.prepare("SELECT id FROM lists WHERE user_id = ? AND name = ?")
    .get(demoUser.id, "Getting started");
  let listId = list?.id;
  if (!listId) {
    listId = Number(db.prepare("INSERT INTO lists (user_id, name) VALUES (?, ?)")
      .run(demoUser.id, "Getting started").lastInsertRowid);
  }
  const itemCount = db.prepare("SELECT COUNT(*) AS count FROM items WHERE list_id = ?").get(listId).count;
  if (itemCount === 0) {
    db.prepare("INSERT INTO items (list_id, text, done) VALUES (?, ?, ?)").run(listId, "Complete the quick start", 1);
    db.prepare("INSERT INTO items (list_id, text, done) VALUES (?, ?, ?)").run(listId, "Add a task for today", 0);
  }
}

class SQLiteSessionStore extends session.Store {
  get(sid, callback) {
    try {
      const row = db.prepare("SELECT sess, expires FROM sessions WHERE sid = ?").get(sid);
      if (!row) return callback(null, null);
      if (row.expires <= Date.now()) {
        db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
        return callback(null, null);
      }
      callback(null, JSON.parse(row.sess));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sess, callback = () => {}) {
    try {
      const expires = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
      db.prepare(`
        INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires
      `).run(sid, JSON.stringify(sess), expires);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, sess, callback = () => {}) {
    this.set(sid, sess, callback);
  }
}

if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production");
}

const app = express();
const port = Number(process.env.PORT || 3000);
const sessionSecret = process.env.SESSION_SECRET || "local-development-secret-change-me";

app.disable("x-powered-by");
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
app.use(express.json({ limit: "10kb" }));
app.use(session({
  name: "taskflow.sid",
  secret: sessionSecret,
  store: new SQLiteSessionStore(),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

function csrfGuard(req, res, next) {
  if (!req.session.csrfToken || req.get("x-csrf-token") !== req.session.csrfToken) {
    return res.status(403).json({ error: "Your session has expired. Refresh and try again." });
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Please sign in to continue." });
  next();
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

function rotateSession(req, userId, callback) {
  req.session.regenerate((error) => {
    if (error) return callback(error);
    req.session.userId = userId;
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    callback(null);
  });
}

app.get("/api/session", (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  if (!req.session.userId) return res.json({ user: null, csrfToken: req.session.csrfToken });
  const user = db.prepare("SELECT id, email FROM users WHERE id = ?").get(req.session.userId);
  if (!user) {
    return req.session.destroy((error) => error
      ? res.status(500).json({ error: "Could not load your session." })
      : res.json({ user: null, csrfToken: crypto.randomBytes(32).toString("hex") }));
  }
  res.json({ user, csrfToken: req.session.csrfToken });
});

app.post("/api/signup", csrfGuard, async (req, res, next) => {
  const email = cleanText(req.body?.email, 254)?.toLowerCase();
  const password = req.body?.password;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Enter a valid email and a password of at least 8 characters." });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    let result;
    try {
      result = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run(email, hash);
    } catch (error) {
      if (error.errcode === 2067) {
        return res.status(409).json({ error: "An account with that email already exists." });
      }
      throw error;
    }
    rotateSession(req, Number(result.lastInsertRowid), (error) => {
      if (error) return next(error);
      res.status(201).json({ user: { id: Number(result.lastInsertRowid), email }, csrfToken: req.session.csrfToken });
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/login", csrfGuard, async (req, res, next) => {
  const email = cleanText(req.body?.email, 254)?.toLowerCase();
  const password = req.body?.password;
  if (!email || typeof password !== "string" || !password) {
    return res.status(400).json({ error: "Enter your email and password." });
  }
  try {
    const user = db.prepare("SELECT id, email, password_hash FROM users WHERE email = ?").get(email);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    rotateSession(req, user.id, (error) => {
      if (error) return next(error);
      res.json({ user: { id: user.id, email: user.email }, csrfToken: req.session.csrfToken });
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/logout", csrfGuard, requireUser, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("taskflow.sid", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production"
    });
    res.status(204).end();
  });
});

app.get("/healthz", (_req, res) => res.status(200).send("ok"));

app.get("/api/lists", requireUser, (req, res) => {
  const lists = db.prepare(`
    SELECT l.id, l.name, l.created_at AS createdAt,
      SUM(CASE WHEN i.done = 0 THEN 1 ELSE 0 END) AS openCount
    FROM lists l LEFT JOIN items i ON i.list_id = l.id
    WHERE l.user_id = ? GROUP BY l.id ORDER BY l.id DESC
  `).all(req.session.userId);
  res.json(lists);
});

app.post("/api/lists", csrfGuard, requireUser, (req, res) => {
  const name = cleanText(req.body?.name, 80);
  if (!name) return res.status(400).json({ error: "List name must be between 1 and 80 characters." });
  const result = db.prepare("INSERT INTO lists (user_id, name) VALUES (?, ?)").run(req.session.userId, name);
  res.status(201).json({ id: Number(result.lastInsertRowid), name, openCount: 0 });
});

app.patch("/api/lists/:id", csrfGuard, requireUser, (req, res) => {
  const name = cleanText(req.body?.name, 80);
  if (!name) return res.status(400).json({ error: "List name must be between 1 and 80 characters." });
  const result = db.prepare("UPDATE lists SET name = ? WHERE id = ? AND user_id = ?")
    .run(name, req.params.id, req.session.userId);
  if (!result.changes) return res.status(404).json({ error: "List not found." });
  res.json({ id: Number(req.params.id), name });
});

app.delete("/api/lists/:id", csrfGuard, requireUser, (req, res) => {
  const result = db.prepare("DELETE FROM lists WHERE id = ? AND user_id = ?")
    .run(req.params.id, req.session.userId);
  if (!result.changes) return res.status(404).json({ error: "List not found." });
  res.status(204).end();
});

function ownedListItems(listId, userId) {
  return db.prepare(`
    SELECT i.id, i.list_id AS listId, i.text, i.done, i.created_at AS createdAt
    FROM items i JOIN lists l ON l.id = i.list_id
    WHERE i.list_id = ? AND l.user_id = ?
  `).all(listId, userId);
}

app.get("/api/lists/:id/items", requireUser, (req, res) => {
  const items = ownedListItems(req.params.id, req.session.userId);
  const exists = db.prepare("SELECT 1 FROM lists WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.session.userId);
  if (!exists) return res.status(404).json({ error: "List not found." });
  res.json(items);
});

app.post("/api/lists/:id/items", csrfGuard, requireUser, (req, res) => {
  const text = cleanText(req.body?.text, 240);
  if (!text) return res.status(400).json({ error: "Item text must be between 1 and 240 characters." });
  const list = db.prepare("SELECT id FROM lists WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.session.userId);
  if (!list) return res.status(404).json({ error: "List not found." });
  const result = db.prepare("INSERT INTO items (list_id, text) VALUES (?, ?)").run(list.id, text);
  res.status(201).json({ id: Number(result.lastInsertRowid), listId: list.id, text, done: 0 });
});

app.patch("/api/items/:id", csrfGuard, requireUser, (req, res) => {
  const item = db.prepare(`
    SELECT i.id FROM items i JOIN lists l ON l.id = i.list_id
    WHERE i.id = ? AND l.user_id = ?
  `).get(req.params.id, req.session.userId);
  if (!item) return res.status(404).json({ error: "Item not found." });
  const updates = [];
  const values = [];
  if (Object.hasOwn(req.body || {}, "text")) {
    const text = cleanText(req.body.text, 240);
    if (!text) return res.status(400).json({ error: "Item text must be between 1 and 240 characters." });
    updates.push("text = ?");
    values.push(text);
  }
  if (Object.hasOwn(req.body || {}, "done")) {
    if (typeof req.body.done !== "boolean") return res.status(400).json({ error: "Done must be true or false." });
    updates.push("done = ?");
    values.push(Number(req.body.done));
  }
  if (!updates.length) return res.status(400).json({ error: "Provide text or done to update." });
  values.push(req.params.id, req.session.userId);
  db.prepare(`
    UPDATE items SET ${updates.join(", ")} WHERE id = ?
      AND list_id IN (SELECT id FROM lists WHERE user_id = ?)
  `).run(...values);
  const updated = db.prepare(`
    SELECT i.id, i.list_id AS listId, i.text, i.done, i.created_at AS createdAt
    FROM items i WHERE i.id = ?
  `).get(req.params.id);
  res.json(updated);
});

app.delete("/api/items/:id", csrfGuard, requireUser, (req, res) => {
  const result = db.prepare(`
    DELETE FROM items WHERE id = ?
      AND list_id IN (SELECT id FROM lists WHERE user_id = ?)
  `).run(req.params.id, req.session.userId);
  if (!result.changes) return res.status(404).json({ error: "Item not found." });
  res.status(204).end();
});

app.use(express.static(path.join(root, "public"), { index: "index.html" }));
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

const cleanup = setInterval(() => {
  db.prepare("DELETE FROM sessions WHERE expires <= ?").run(Date.now());
}, 60 * 60 * 1000);
cleanup.unref();

app.listen(port, "0.0.0.0", () => {
  console.log(`TaskFlow listening on port ${port}`);
});
