import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

test("accounts keep their data private across sessions", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "taskflow-test-"));
  const portServer = net.createServer();
  portServer.listen(0, "127.0.0.1");
  await once(portServer, "listening");
  const { port } = portServer.address();
  await new Promise((resolve, reject) => portServer.close((error) => error ? reject(error) : resolve()));

  const server = spawn(process.execPath, ["server.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), DATA_DIR: directory, SESSION_SECRET: "integration-test-secret" },
    stdio: ["ignore", "ignore", "inherit"]
  });
  t.after(async () => {
    server.kill("SIGTERM");
    await Promise.race([once(server, "exit"), delay(3000)]);
    await fs.rm(directory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  let bootstrap;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      bootstrap = await fetch(`${baseUrl}/api/session`);
      break;
    } catch {
      await delay(100);
    }
  }
  assert.ok(bootstrap, "server should start");

  function client(cookie, csrfToken) {
    return {
      cookie,
      csrfToken,
      async call(route, { method = "GET", body } = {}) {
        const headers = {};
        if (this.cookie) headers.Cookie = this.cookie;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (method !== "GET") headers["X-CSRF-Token"] = this.csrfToken;
        const response = await fetch(`${baseUrl}${route}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body)
        });
        const setCookie = response.headers.getSetCookie?.()[0];
        if (setCookie) this.cookie = setCookie.split(";")[0];
        const payload = response.status === 204 ? null : await response.json();
        if (payload?.csrfToken) this.csrfToken = payload.csrfToken;
        return { response, payload };
      }
    };
  }

  const firstUser = client(bootstrap.headers.getSetCookie()[0].split(";")[0], (await bootstrap.json()).csrfToken);
  const signup = await firstUser.call("/api/signup", {
    method: "POST",
    body: { email: "one@example.com", password: "correct-horse-battery" }
  });
  assert.equal(signup.response.status, 201);
  const createdList = await firstUser.call("/api/lists", {
    method: "POST",
    body: { name: "Weekend plans" }
  });
  assert.equal(createdList.response.status, 201);
  const listId = createdList.payload.id;
  const createdItem = await firstUser.call(`/api/lists/${listId}/items`, {
    method: "POST",
    body: { text: "Take a walk" }
  });
  assert.equal(createdItem.response.status, 201);
  const itemId = createdItem.payload.id;

  const duplicate = await firstUser.call("/api/signup", {
    method: "POST",
    body: { email: "ONE@example.com", password: "correct-horse-battery" }
  });
  assert.equal(duplicate.response.status, 409);

  const secondBootstrap = await fetch(`${baseUrl}/api/session`);
  const secondUser = client(secondBootstrap.headers.getSetCookie()[0].split(";")[0], (await secondBootstrap.json()).csrfToken);
  const secondSignup = await secondUser.call("/api/signup", {
    method: "POST",
    body: { email: "two@example.com", password: "correct-horse-battery" }
  });
  assert.equal(secondSignup.response.status, 201);
  assert.equal((await secondUser.call("/api/lists")).payload.length, 0);
  assert.equal((await secondUser.call(`/api/lists/${listId}/items`)).response.status, 404);
  assert.equal((await secondUser.call(`/api/items/${itemId}`, {
    method: "PATCH",
    body: { text: "Tampered" }
  })).response.status, 404);

  const update = await firstUser.call(`/api/items/${itemId}`, {
    method: "PATCH",
    body: { done: true, text: "Walk outside" }
  });
  assert.equal(update.payload.done, 1);
  assert.equal(update.payload.text, "Walk outside");
  assert.equal((await firstUser.call("/api/lists")).payload[0].openCount, 0);

  await firstUser.call("/api/logout", { method: "POST", body: {} });
  assert.equal((await firstUser.call("/api/lists")).response.status, 401);
  const loginBootstrap = await firstUser.call("/api/session");
  firstUser.csrfToken = loginBootstrap.payload.csrfToken;
  const login = await firstUser.call("/api/login", {
    method: "POST",
    body: { email: "one@example.com", password: "correct-horse-battery" }
  });
  assert.equal(login.response.status, 200);
  const listsAfterLogin = await firstUser.call("/api/lists");
  assert.equal(listsAfterLogin.payload[0].name, "Weekend plans");
  assert.equal((await firstUser.call(`/api/lists/${listId}/items`)).payload[0].text, "Walk outside");
});
