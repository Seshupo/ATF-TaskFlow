const authView = document.querySelector("#auth-view");
const workspaceView = document.querySelector("#workspace-view");
const authForm = document.querySelector("#auth-form");
const authError = document.querySelector("#auth-error");
const switchModeButton = document.querySelector("#switch-mode");
const passwordInput = document.querySelector("#password");
const listNav = document.querySelector("#list-nav");
const listContent = document.querySelector("#list-content");
const listDialog = document.querySelector("#list-dialog");
const listForm = document.querySelector("#list-form");
const listNameInput = document.querySelector("#list-name");
const listError = document.querySelector("#list-error");

let csrfToken = "";
let user = null;
let lists = [];
let selectedListId = null;
let authMode = "login";
let editingListId = null;

async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.method && options.method !== "GET") headers["X-CSRF-Token"] = csrfToken;
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && user) {
      user = null;
      showAuth();
    }
    throw new Error(payload.error || "Something went wrong. Please try again.");
  }
  if (payload.csrfToken) csrfToken = payload.csrfToken;
  return payload;
}

function showAuth() {
  workspaceView.hidden = true;
  authView.hidden = false;
  document.querySelector("#email").focus({ preventScroll: true });
}

function showWorkspace() {
  authView.hidden = true;
  workspaceView.hidden = false;
  document.querySelector("#profile-email").textContent = user.email;
  document.querySelector(".profile-avatar").textContent = user.email[0].toUpperCase();
  document.querySelector("#today-label").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long", month: "long", day: "numeric"
  }).format(new Date());
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  document.querySelector("#auth-eyebrow").textContent = signup ? "YOUR OWN LITTLE SPACE" : "WELCOME BACK";
  document.querySelector("#auth-title").textContent = signup ? "Create your account" : "Sign in to your space";
  document.querySelector("#auth-subtitle").textContent = signup
    ? "A few details and you're ready to get going."
    : "Pick up right where you left off.";
  document.querySelector("#auth-submit").innerHTML = signup ? 'Create account <span aria-hidden="true">→</span>' : 'Sign in <span aria-hidden="true">→</span>';
  document.querySelector("#switch-copy").textContent = signup ? "Already have an account?" : "New to Taskflow?";
  switchModeButton.textContent = signup ? "Sign in" : "Create an account";
  document.querySelector("#password-hint").hidden = !signup;
  passwordInput.autocomplete = signup ? "new-password" : "current-password";
  passwordInput.minLength = signup ? 8 : 1;
  authError.hidden = true;
}

async function loadLists(preferredId = selectedListId) {
  lists = await request("/api/lists");
  if (!lists.some((list) => list.id === preferredId)) preferredId = lists[0]?.id ?? null;
  selectedListId = preferredId;
  renderLists();
  if (selectedListId) await loadItems();
  else renderEmptyLists();
}

function renderLists() {
  listNav.replaceChildren();
  for (const list of lists) {
    const button = document.createElement("button");
    button.className = `nav-list${list.id === selectedListId ? " active" : ""}`;
    button.type = "button";
    button.setAttribute("aria-current", list.id === selectedListId ? "page" : "false");
    const icon = document.createElement("span");
    icon.className = "nav-list-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "▤";
    const name = document.createElement("span");
    name.className = "nav-list-name";
    name.textContent = list.name;
    const count = document.createElement("span");
    count.className = "nav-count";
    count.textContent = list.openCount;
    button.append(icon, name, count);
    button.addEventListener("click", async () => {
      selectedListId = list.id;
      renderLists();
      await loadItems();
    });
    listNav.append(button);
  }
}

function renderEmptyLists() {
  listContent.innerHTML = `
    <div class="empty-state">
      <span class="empty-state-icon" aria-hidden="true">✳</span>
      <h2>A fresh start.</h2>
      <p>Create your first list and give your ideas a place to land.</p>
      <button class="button button-primary" type="button" data-action="create-list">Create your first list <span aria-hidden="true">→</span></button>
    </div>`;
  listContent.querySelector('[data-action="create-list"]').addEventListener("click", () => openListDialog());
}

async function loadItems() {
  const list = lists.find((entry) => entry.id === selectedListId);
  if (!list) return renderEmptyLists();
  const items = await request(`/api/lists/${list.id}/items`);
  renderList(list, items);
}

function renderList(list, items) {
  listContent.replaceChildren();
  const header = document.createElement("div");
  header.className = "list-header";
  const titleWrap = document.createElement("div");
  titleWrap.innerHTML = '<span class="eyebrow">YOUR LIST</span>';
  const title = document.createElement("h1");
  title.className = "list-title";
  title.textContent = list.name;
  const subtitle = document.createElement("p");
  subtitle.className = "list-subtitle";
  const openCount = items.filter((item) => !item.done).length;
  subtitle.textContent = `${openCount} ${openCount === 1 ? "thing" : "things"} left to do`;
  titleWrap.append(title, subtitle);
  const actions = document.createElement("div");
  actions.className = "list-actions";
  actions.innerHTML = '<button type="button" data-action="rename">Rename</button><button type="button" data-action="delete">Delete</button>';
  actions.querySelector('[data-action="rename"]').addEventListener("click", () => openListDialog(list));
  actions.querySelector('[data-action="delete"]').addEventListener("click", () => deleteList(list));
  header.append(titleWrap, actions);

  const form = document.createElement("form");
  form.className = "items-form";
  form.innerHTML = '<input name="text" aria-label="New item" maxlength="240" placeholder="Add something to this list…" required><button class="button button-primary" type="submit">Add <span aria-hidden="true">+</span></button>';
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = new FormData(form).get("text");
    if (!String(text).trim()) return;
    try {
      await request(`/api/lists/${list.id}/items`, { method: "POST", body: JSON.stringify({ text }) });
      await loadLists(list.id);
    } catch (error) {
      showWorkspaceError(error.message);
    }
  });

  const itemContainer = document.createElement("div");
  itemContainer.className = "items-list";
  itemContainer.setAttribute("aria-label", "List items");
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty-items";
    empty.innerHTML = '<span class="empty-icon" aria-hidden="true">⌁</span>Your list is ready when you are.';
    itemContainer.append(empty);
  }
  const sortedItems = [...items].sort((a, b) => Number(a.done) - Number(b.done) || a.id - b.id);
  for (const item of sortedItems) itemContainer.append(createItemElement(item));

  listContent.append(header, form, itemContainer);
  form.elements.text.focus({ preventScroll: true });
}

function createItemElement(item) {
  const row = document.createElement("div");
  row.className = `todo-item${item.done ? " is-done" : ""}`;
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "todo-toggle";
  checkbox.checked = Boolean(item.done);
  checkbox.setAttribute("aria-label", `${item.done ? "Mark as not done" : "Mark as done"}: ${item.text}`);
  checkbox.addEventListener("change", async () => {
    try {
      await request(`/api/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ done: checkbox.checked }) });
      await loadLists(selectedListId);
    } catch (error) {
      showWorkspaceError(error.message);
    }
  });
  const text = document.createElement("span");
  text.className = "todo-text";
  text.textContent = item.text;
  const actions = document.createElement("div");
  actions.className = "todo-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "Edit";
  edit.setAttribute("aria-label", `Edit ${item.text}`);
  edit.addEventListener("click", () => editItem(item));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Delete";
  remove.setAttribute("aria-label", `Delete ${item.text}`);
  remove.addEventListener("click", () => deleteItem(item));
  actions.append(edit, remove);
  row.append(checkbox, text, actions);
  return row;
}

function showWorkspaceError(message) {
  let alert = document.querySelector("#workspace-error");
  if (!alert) {
    alert = document.createElement("p");
    alert.id = "workspace-error";
    alert.className = "error-message";
    alert.setAttribute("role", "alert");
    document.querySelector(".topbar").append(alert);
  }
  alert.textContent = message;
  window.setTimeout(() => alert.remove(), 5000);
}

function openListDialog(list = null) {
  editingListId = list?.id ?? null;
  document.querySelector("#dialog-title").textContent = list ? "Rename this list" : "Create a list";
  document.querySelector("#save-list").textContent = list ? "Save changes" : "Create list";
  listNameInput.value = list?.name ?? "";
  listError.hidden = true;
  listDialog.showModal();
  listNameInput.focus();
}

async function deleteList(list) {
  if (!window.confirm(`Delete "${list.name}" and all its items? This can't be undone.`)) return;
  try {
    await request(`/api/lists/${list.id}`, { method: "DELETE" });
    await loadLists(null);
  } catch (error) {
    showWorkspaceError(error.message);
  }
}

async function editItem(item) {
  const text = window.prompt("Edit this item:", item.text);
  if (text === null || !text.trim()) return;
  try {
    await request(`/api/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ text }) });
    await loadLists(selectedListId);
  } catch (error) {
    showWorkspaceError(error.message);
  }
}

async function deleteItem(item) {
  try {
    await request(`/api/items/${item.id}`, { method: "DELETE" });
    await loadLists(selectedListId);
  } catch (error) {
    showWorkspaceError(error.message);
  }
}

switchModeButton.addEventListener("click", () => setAuthMode(authMode === "login" ? "signup" : "login"));
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authError.hidden = true;
  const form = new FormData(authForm);
  const payload = { email: form.get("email"), password: form.get("password") };
  try {
    const response = await request(`/api/${authMode}`, { method: "POST", body: JSON.stringify(payload) });
    user = response.user;
    showWorkspace();
    await loadLists(null);
  } catch (error) {
    authError.textContent = error.message;
    authError.hidden = false;
  }
});

listForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  listError.hidden = true;
  const name = listNameInput.value.trim();
  try {
    if (editingListId) {
      await request(`/api/lists/${editingListId}`, { method: "PATCH", body: JSON.stringify({ name }) });
      await loadLists(editingListId);
    } else {
      const list = await request("/api/lists", { method: "POST", body: JSON.stringify({ name }) });
      await loadLists(list.id);
    }
    listDialog.close();
  } catch (error) {
    listError.textContent = error.message;
    listError.hidden = false;
  }
});

document.querySelector("#add-list-open").addEventListener("click", () => openListDialog());
document.querySelector("#cancel-dialog").addEventListener("click", () => listDialog.close());
document.querySelector("#close-dialog").addEventListener("click", () => listDialog.close());
listDialog.addEventListener("click", (event) => {
  if (event.target === listDialog) listDialog.close();
});
async function logout() {
  try {
    await request("/api/logout", { method: "POST", body: "{}" });
    user = null;
    lists = [];
    selectedListId = null;
    setAuthMode("login");
    authForm.reset();
    showAuth();
  } catch (error) {
    showWorkspaceError(error.message);
  }
}
document.querySelector("#logout").addEventListener("click", logout);
document.querySelector("#mobile-logout").addEventListener("click", logout);

async function initialize() {
  try {
    const session = await request("/api/session");
    csrfToken = session.csrfToken;
    user = session.user;
    if (!user) return showAuth();
    showWorkspace();
    await loadLists(null);
  } catch (error) {
    authError.textContent = error.message;
    authError.hidden = false;
    showAuth();
  }
}

initialize();
