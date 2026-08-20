/* =========================================================================
   Lab Equipment Booking System — Flask + MongoDB Atlas
   -------------------------------------------------------------------
   Equipment, bookings, and now accounts all live in MongoDB Atlas.
   This file talks to the Flask server (app.py) using fetch().

   Login/registration are checked server-side now (app.py verifies the
   bcrypt-hashed password). Once logged in, the front-end just remembers
   who you are in localStorage — same lightweight pattern as before —
   so there is still no server session/cookie involved.
   ========================================================================= */

const API_BASE = "/api";

/* ---------- small helpers ------------------------------------------------ */
function pad(n) { return String(n).padStart(2, "0"); }

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addMinutes(timeStr, minutes) {
  const [h, m] = timeStr.split(":").map(Number);
  const total = (h * 60 + m + Number(minutes || 0)) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function timeToMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(mins) {
  return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
}

async function apiGet(path) {
  const res = await fetch(`${API_BASE}${path}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}
async function apiSend(path, method, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

/* =========================================================================
   THEME SWITCHER — Solstice (light) / Nebula (dark) / Blackout (cyberpunk)
   ========================================================================= */
const THEME_KEY = "lab_theme";

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
  document.querySelectorAll(".theme-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.theme === theme);
  });
}
document.querySelectorAll(".theme-btn").forEach((b) => {
  b.addEventListener("click", () => applyTheme(b.dataset.theme));
});
applyTheme(localStorage.getItem(THEME_KEY) || "solstice");

/* =========================================================================
   CURRENT USER (kept client-side after the server verifies credentials)
   ========================================================================= */
function loadCurrentUser() {
  const saved = localStorage.getItem("lab_currentUser");
  return saved ? JSON.parse(saved) : null;
}
function saveCurrentUser(user) {
  if (user) localStorage.setItem("lab_currentUser", JSON.stringify(user));
  else localStorage.removeItem("lab_currentUser");
}
let currentUser = loadCurrentUser();

/* =========================================================================
   AUTH — login / register panel switching
   ========================================================================= */
const authSection = document.getElementById("authSection");
const adminSection = document.getElementById("adminSection");
const studentSection = document.getElementById("studentSection");
const userBar = document.getElementById("userBar");
const welcomeText = document.getElementById("welcomeText");

function switchAuthPanel(which) {
  document.getElementById("showLoginBtn").classList.toggle("active", which === "login");
  document.getElementById("showRegisterBtn").classList.toggle("active", which === "register");
  document.getElementById("loginPanel").classList.toggle("active", which === "login");
  document.getElementById("registerPanel").classList.toggle("active", which === "register");
}
document.getElementById("showLoginBtn").addEventListener("click", () => switchAuthPanel("login"));
document.getElementById("showRegisterBtn").addEventListener("click", () => switchAuthPanel("register"));

/* ----- role toggle (student / admin) on the register form ----- */
document.querySelectorAll(".role-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".role-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("regRole").value = btn.dataset.role;
    document.getElementById("secretKeyGroup").classList.toggle("hidden", btn.dataset.role !== "admin");
  });
});

/* ----- register ----- */
document.getElementById("registerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById("registerError");
  const successEl = document.getElementById("registerSuccess");
  errorEl.classList.add("hidden");
  successEl.classList.add("hidden");

  const payload = {
    username: document.getElementById("regUsername").value.trim(),
    email: document.getElementById("regEmail").value.trim(),
    password: document.getElementById("regPassword").value,
    role: document.getElementById("regRole").value,
    secretKey: document.getElementById("regSecretKey").value,
  };

  try {
    await apiSend("/auth/register", "POST", payload);
    successEl.textContent = "Account created! You can log in now.";
    successEl.classList.remove("hidden");
    document.getElementById("registerForm").reset();
    document.getElementById("secretKeyGroup").classList.add("hidden");
    document.querySelectorAll(".role-btn").forEach((b) => b.classList.remove("active"));
    document.querySelector('.role-btn[data-role="student"]').classList.add("active");
    document.getElementById("regRole").value = "student";
    setTimeout(() => switchAuthPanel("login"), 1000);
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove("hidden");
  }
});

/* ----- login ----- */
document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById("loginError");
  errorEl.classList.add("hidden");

  try {
    const user = await apiSend("/auth/login", "POST", {
      email: document.getElementById("loginEmail").value.trim(),
      password: document.getElementById("loginPassword").value,
    });
    currentUser = user;
    saveCurrentUser(user);
    document.getElementById("loginForm").reset();
    showApp();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove("hidden");
  }
});

/* ----- logout ----- */
document.getElementById("logoutBtn").addEventListener("click", () => {
  currentUser = null;
  saveCurrentUser(null);
  showApp();
});

function showApp() {
  const loggedIn = !!currentUser;
  authSection.classList.toggle("hidden", loggedIn);
  userBar.classList.toggle("hidden", !loggedIn);
  adminSection.classList.toggle("hidden", !(loggedIn && currentUser.role === "admin"));
  studentSection.classList.toggle("hidden", !(loggedIn && currentUser.role === "student"));

  if (loggedIn) {
    welcomeText.textContent = `${currentUser.username} (${currentUser.role})`;
    if (currentUser.role === "admin") renderAdminView();
    else renderStudentView();
  } else {
    switchAuthPanel("login");
  }
}

/* =========================================================================
   TAB SWITCHING
   ========================================================================= */
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tabId = btn.dataset.tab;
    const nav = btn.parentElement;
    nav.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const dashboard = nav.closest(".dashboard");
    dashboard.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === tabId);
    });
  });
});

/* =========================================================================
   ADMIN VIEW — manage equipment (with inline slot editor) + see bookings
   ========================================================================= */
let equipmentCache = [];
let selectedSlots = new Set();

async function renderAdminView() {
  await renderEquipmentTable();
  await renderAllBookingsTable();
  await renderEquipmentRequestsTable();
}

async function renderEquipmentTable() {
  const body = document.getElementById("equipmentTableBody");
  body.innerHTML = `<tr><td colspan="7">Loading...</td></tr>`;

  try {
    equipmentCache = await apiGet("/equipment");
    body.innerHTML = "";
    if (equipmentCache.length === 0) {
      body.innerHTML = `<tr><td colspan="7">No equipment yet — click "+ Add Equipment" to create the first item.</td></tr>`;
      return;
    }
    equipmentCache.forEach((item) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${item.name}</td>
        <td>${item.category}</td>
        <td>${item.quantity}</td>
        <td>${item.duration} min</td>
        <td>${item.slots.length} slot${item.slots.length === 1 ? "" : "s"}</td>
        <td>${item.description}</td>
        <td>
          <button class="btn btn-outline btn-small" data-edit="${item.id}">Edit</button>
          <button class="btn btn-danger btn-small" data-delete="${item.id}">Delete</button>
        </td>`;
      body.appendChild(row);
    });
    body.querySelectorAll("[data-edit]").forEach((b) =>
      b.addEventListener("click", () => editEquipment(b.dataset.edit))
    );
    body.querySelectorAll("[data-delete]").forEach((b) =>
      b.addEventListener("click", () => deleteEquipment(b.dataset.delete))
    );
  } catch (err) {
    body.innerHTML = `<tr><td colspan="7">Could not load equipment. Is the server / Atlas connection working?</td></tr>`;
  }
}

async function renderAllBookingsTable() {
  const body = document.getElementById("allBookingsTableBody");
  body.innerHTML = `<tr><td colspan="5">Loading...</td></tr>`;

  try {
    const bookings = await apiGet("/bookings");
    body.innerHTML = "";
    if (bookings.length === 0) {
      body.innerHTML = `<tr><td colspan="5">No bookings yet.</td></tr>`;
      return;
    }
    bookings.forEach((b) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${b.studentName}</td>
        <td>${b.equipmentName}</td>
        <td>${b.date}</td>
        <td>${b.time} – ${addMinutes(b.time, b.duration)}</td>
        <td><span class="status-pill status-${b.status}">${b.status}</span></td>`;
      body.appendChild(row);
    });
  } catch (err) {
    body.innerHTML = `<tr><td colspan="5">Could not load bookings.</td></tr>`;
  }
}

/* ----- Equipment Requests tab — student suggestions, reviewed here ----- */
let equipmentRequestsCache = [];

async function renderEquipmentRequestsTable() {
  const body = document.getElementById("equipmentRequestsTableBody");
  body.innerHTML = `<tr><td colspan="7">Loading...</td></tr>`;

  try {
    equipmentRequestsCache = await apiGet("/equipment-requests");
    body.innerHTML = "";
    if (equipmentRequestsCache.length === 0) {
      body.innerHTML = `<tr><td colspan="7">No equipment requests yet.</td></tr>`;
      return;
    }
    equipmentRequestsCache.forEach((r) => {
      const row = document.createElement("tr");
      const actions = r.status === "Pending"
        ? `<button class="btn btn-primary btn-small" data-add="${r.id}">+ Add to Inventory</button>
           <button class="btn btn-outline btn-small" data-dismiss="${r.id}">Dismiss</button>`
        : "-";
      row.innerHTML = `
        <td>${r.studentName}</td>
        <td>${r.name}</td>
        <td>${r.category || "-"}</td>
        <td>${r.quantity}</td>
        <td>${r.description}</td>
        <td><span class="status-pill status-${r.status}">${r.status}</span></td>
        <td>${actions}</td>`;
      body.appendChild(row);
    });
    body.querySelectorAll("[data-add]").forEach((b) =>
      b.addEventListener("click", () => useRequestForNewEquipment(b.dataset.add))
    );
    body.querySelectorAll("[data-dismiss]").forEach((b) =>
      b.addEventListener("click", () => setEquipmentRequestStatus(b.dataset.dismiss, "Dismissed"))
    );
  } catch (err) {
    body.innerHTML = `<tr><td colspan="7">Could not load equipment requests.</td></tr>`;
  }
}

async function setEquipmentRequestStatus(id, status) {
  try {
    await apiSend(`/equipment-requests/${id}/status`, "PUT", { status });
    await renderEquipmentRequestsTable();
  } catch (err) {
    alert(err.message);
  }
}

/* Prefills the "Add Equipment" form with a student's request, so the admin
   just has to double-check details, set slots/duration, and hit Save. */
function useRequestForNewEquipment(id) {
  const req = equipmentRequestsCache.find((r) => r.id === id);
  if (!req) return;

  equipmentForm.reset();
  document.getElementById("equipmentId").value = "";
  document.getElementById("eqName").value = req.name;
  document.getElementById("eqCategory").value = req.category;
  document.getElementById("eqQuantity").value = req.quantity || 1;
  document.getElementById("eqDuration").value = "30";
  document.getElementById("eqDescription").value = req.description;
  selectedSlots = new Set();
  buildAdminSlotGrid();
  equipmentForm.classList.remove("hidden");

  // Jump to the Manage Equipment tab so the admin lands right on the form
  document.querySelector('.tab-btn[data-tab="manageEquipment"]').click();
  equipmentForm.scrollIntoView({ behavior: "smooth", block: "center" });

  setEquipmentRequestStatus(id, "Fulfilled");
}

/* ----- Slot editor, lives inline inside the add/edit equipment form ----- */
function buildAdminSlotGrid() {
  const duration = parseInt(document.getElementById("eqDuration").value, 10) || 30;
  const dayStart = 9 * 60;
  const dayEnd = 18 * 60;
  const generated = [];
  for (let t = dayStart; t + duration <= dayEnd; t += duration) generated.push(minutesToTime(t));

  const allTimes = Array.from(new Set([...generated, ...selectedSlots])).sort();
  const grid = document.getElementById("slotGrid");
  grid.innerHTML = "";

  allTimes.forEach((time) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "slot-btn" + (selectedSlots.has(time) ? " selected" : "");
    btn.textContent = time;
    btn.title = `${time} – ${addMinutes(time, duration)}`;
    btn.addEventListener("click", () => {
      if (selectedSlots.has(time)) selectedSlots.delete(time);
      else selectedSlots.add(time);
      buildAdminSlotGrid();
    });
    grid.appendChild(btn);
  });

  document.getElementById("slotCount").textContent =
    `${selectedSlots.size} slot${selectedSlots.size === 1 ? "" : "s"} selected`;
}
document.getElementById("eqDuration").addEventListener("input", buildAdminSlotGrid);

document.getElementById("addCustomSlotBtn").addEventListener("click", () => {
  const input = document.getElementById("customSlotInput");
  if (!input.value) return;
  selectedSlots.add(input.value);
  input.value = "";
  buildAdminSlotGrid();
});

/* ----- Add / edit equipment form ----- */
const equipmentForm = document.getElementById("equipmentForm");

document.getElementById("showAddFormBtn").addEventListener("click", () => {
  equipmentForm.reset();
  document.getElementById("equipmentId").value = "";
  document.getElementById("eqDuration").value = "30";
  selectedSlots = new Set();
  buildAdminSlotGrid();
  equipmentForm.classList.remove("hidden");
  equipmentForm.scrollIntoView({ behavior: "smooth", block: "center" });
});
document.getElementById("cancelEquipmentFormBtn").addEventListener("click", () => {
  equipmentForm.classList.add("hidden");
});

equipmentForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("equipmentId").value;

  const data = {
    name: document.getElementById("eqName").value.trim(),
    category: document.getElementById("eqCategory").value.trim(),
    quantity: parseInt(document.getElementById("eqQuantity").value, 10),
    duration: parseInt(document.getElementById("eqDuration").value, 10),
    description: document.getElementById("eqDescription").value.trim(),
    slots: Array.from(selectedSlots).sort(),
  };

  try {
    if (id) await apiSend(`/equipment/${id}`, "PUT", data);
    else await apiSend("/equipment", "POST", data);
    equipmentForm.classList.add("hidden");
    await renderEquipmentTable();
  } catch (err) {
    alert(err.message);
  }
});

function editEquipment(id) {
  const item = equipmentCache.find((e) => e.id === id);
  if (!item) return;
  document.getElementById("equipmentId").value = item.id;
  document.getElementById("eqName").value = item.name;
  document.getElementById("eqCategory").value = item.category;
  document.getElementById("eqQuantity").value = item.quantity;
  document.getElementById("eqDuration").value = item.duration;
  document.getElementById("eqDescription").value = item.description;
  selectedSlots = new Set(item.slots);
  buildAdminSlotGrid();
  equipmentForm.classList.remove("hidden");
  equipmentForm.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function deleteEquipment(id) {
  if (!confirm("Delete this equipment?")) return;
  try {
    await apiSend(`/equipment/${id}`, "DELETE", {});
    await renderEquipmentTable();
  } catch (err) {
    alert(err.message);
  }
}

/* =========================================================================
   STUDENT VIEW — browse equipment, book a slot, manage own bookings
   ========================================================================= */
let studentEquipmentCache = [];
let bookingsCache = [];

async function renderStudentView() {
  await renderEquipmentCards();
  await renderMyBookingsTable();
  await renderMyEquipmentRequestsTable();
}

async function renderEquipmentCards() {
  const grid = document.getElementById("equipmentCards");
  grid.innerHTML = `<p>Loading...</p>`;

  try {
    studentEquipmentCache = await apiGet("/equipment");
    grid.innerHTML = "";
    if (studentEquipmentCache.length === 0) {
      grid.innerHTML = `<p class="muted">No equipment has been added yet — check back soon.</p>`;
      return;
    }
    studentEquipmentCache.forEach((item) => {
      const card = document.createElement("div");
      card.className = "equipment-card";
      const outOfStock = item.quantity <= 0 || item.slots.length === 0;
      card.innerHTML = `
        <span class="tag">${item.category}</span>
        <h3>${item.name}</h3>
        <p>${item.description}</p>
        <p class="qty-line ${outOfStock ? "zero" : ""}">
          ${item.quantity <= 0 ? "Currently unavailable" : item.slots.length === 0 ? "No slots configured yet" : `${item.quantity} available`} · ${item.duration} min slot
        </p>
        <button class="btn btn-primary btn-small" ${outOfStock ? "disabled" : ""} data-book="${item.id}">Book</button>`;
      grid.appendChild(card);
    });
    grid.querySelectorAll("[data-book]").forEach((b) =>
      b.addEventListener("click", () => openBookingModal(b.dataset.book))
    );
  } catch (err) {
    grid.innerHTML = `<p>Could not load equipment. Is the server / Atlas connection working?</p>`;
  }
}

function sessionIsReady(b) {
  if (b.status !== "Booked") return false;
  return new Date() >= new Date(`${b.date}T${b.time}:00`);
}

async function renderMyBookingsTable() {
  const body = document.getElementById("myBookingsTableBody");
  body.innerHTML = `<tr><td colspan="5">Loading...</td></tr>`;

  try {
    const all = await apiGet("/bookings");
    bookingsCache = all.filter((b) => b.studentEmail === currentUser.email);
    body.innerHTML = "";
    if (bookingsCache.length === 0) {
      body.innerHTML = `<tr><td colspan="5">You haven't booked anything yet.</td></tr>`;
      return;
    }
    bookingsCache.forEach((b) => {
      const row = document.createElement("tr");
      let actions = "-";
      if (b.status === "Booked") {
        const cancelBtn = `<button class="btn btn-outline btn-small" data-cancel="${b.id}">Cancel</button>`;
        if (sessionIsReady(b)) {
          actions = `<button class="btn btn-primary btn-small" data-start="${b.id}">▶ Start Session</button> ${cancelBtn}`;
        } else {
          actions = `<button class="btn btn-outline btn-small" disabled title="Opens on ${b.date} at ${b.time}">⏳ Not started</button> ${cancelBtn}`;
        }
      }
      row.innerHTML = `
        <td>${b.equipmentName}</td>
        <td>${b.date}</td>
        <td>${b.time} – ${addMinutes(b.time, b.duration)}</td>
        <td><span class="status-pill status-${b.status}">${b.status}</span></td>
        <td>${actions}</td>`;
      body.appendChild(row);
    });
    body.querySelectorAll("[data-cancel]").forEach((btn) =>
      btn.addEventListener("click", () => cancelBooking(btn.dataset.cancel))
    );
    body.querySelectorAll("[data-start]").forEach((btn) =>
      btn.addEventListener("click", () => startSession(btn.dataset.start))
    );
  } catch (err) {
    body.innerHTML = `<tr><td colspan="5">Could not load bookings.</td></tr>`;
  }
}

/* ----- Booking modal: date + graphical (movie-ticket style) slot picker ----- */
const bookingModal = document.getElementById("bookingModal");
let currentBookingEquipmentId = null;
let selectedBookingTime = null;

function openBookingModal(id) {
  const item = studentEquipmentCache.find((e) => e.id === id);
  if (!item) return;
  currentBookingEquipmentId = id;
  selectedBookingTime = null;

  document.getElementById("bookingForm").reset();
  document.getElementById("bookingEquipmentId").value = id;
  document.getElementById("bookingSelectedTime").value = "";
  document.getElementById("bookingEquipmentName").textContent = `${item.name} · ${item.duration} minute slot`;
  document.getElementById("bookingDate").min = todayStr();
  document.getElementById("confirmBookingBtn").disabled = true;
  document.getElementById("bookingError").classList.add("hidden");
  document.getElementById("bookingSlotArea").innerHTML = `<p class="muted small">Choose a date to see available slots.</p>`;
  bookingModal.classList.remove("hidden");
}
document.getElementById("closeBookingModalBtn").addEventListener("click", () => {
  bookingModal.classList.add("hidden");
});

document.getElementById("bookingDate").addEventListener("change", async () => {
  const date = document.getElementById("bookingDate").value;
  const area = document.getElementById("bookingSlotArea");
  selectedBookingTime = null;
  document.getElementById("bookingSelectedTime").value = "";
  document.getElementById("confirmBookingBtn").disabled = true;
  if (!date || !currentBookingEquipmentId) return;

  area.innerHTML = `<p class="muted small">Loading slots...</p>`;
  try {
    const data = await apiGet(`/equipment/${currentBookingEquipmentId}/slots?date=${date}`);
    if (data.slots.length === 0) {
      area.innerHTML = `<p class="muted small">No time slots have been configured for this equipment yet.</p>`;
      return;
    }
    const grid = document.createElement("div");
    grid.className = "slot-grid";
    data.slots.forEach((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = s.time;
      btn.title = `${s.time} – ${addMinutes(s.time, data.duration)}`;
      btn.className = "slot-btn" + (s.status === "booked" ? " booked" : "");
      if (s.status === "booked") {
        btn.disabled = true;
      } else {
        btn.addEventListener("click", () => {
          grid.querySelectorAll(".slot-btn").forEach((b) => b.classList.remove("selected"));
          btn.classList.add("selected");
          selectedBookingTime = s.time;
          document.getElementById("bookingSelectedTime").value = s.time;
          document.getElementById("confirmBookingBtn").disabled = false;
        });
      }
      grid.appendChild(btn);
    });

    const legend = document.createElement("div");
    legend.className = "slot-legend";
    legend.innerHTML = `
      <span><span class="legend-dot available"></span>Available</span>
      <span><span class="legend-dot selected"></span>Selected</span>
      <span><span class="legend-dot booked"></span>Booked</span>`;

    area.innerHTML = "";
    area.appendChild(grid);
    area.appendChild(legend);
  } catch (err) {
    area.innerHTML = `<p class="muted small">Could not load slots.</p>`;
  }
});

document.getElementById("bookingForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const equipmentId = document.getElementById("bookingEquipmentId").value;
  const date = document.getElementById("bookingDate").value;
  const time = document.getElementById("bookingSelectedTime").value;
  const errorEl = document.getElementById("bookingError");
  errorEl.classList.add("hidden");

  if (!time) {
    errorEl.textContent = "Please pick a time slot.";
    errorEl.classList.remove("hidden");
    return;
  }

  try {
    await apiSend("/bookings", "POST", {
      equipmentId,
      date,
      time,
      studentName: currentUser.username,
      studentEmail: currentUser.email,
    });
    bookingModal.classList.add("hidden");
    await renderEquipmentCards();
    await renderMyBookingsTable();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove("hidden");
  }
});

async function cancelBooking(id) {
  try {
    await apiSend(`/bookings/${id}/cancel`, "PUT", {});
    await renderEquipmentCards();
    await renderMyBookingsTable();
  } catch (err) {
    alert(err.message);
  }
}

/* =========================================================================
   REQUEST EQUIPMENT — students suggest gear that isn't in the inventory
   yet; admins review it on their "Equipment Requests" tab.
   ========================================================================= */
document.getElementById("equipmentRequestForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById("equipmentRequestError");
  const successEl = document.getElementById("equipmentRequestSuccess");
  errorEl.classList.add("hidden");
  successEl.classList.add("hidden");

  const payload = {
    studentName: currentUser.username,
    studentEmail: currentUser.email,
    name: document.getElementById("reqName").value.trim(),
    category: document.getElementById("reqCategory").value.trim(),
    quantity: parseInt(document.getElementById("reqQuantity").value, 10) || 1,
    description: document.getElementById("reqDescription").value.trim(),
  };

  try {
    await apiSend("/equipment-requests", "POST", payload);
    document.getElementById("equipmentRequestForm").reset();
    document.getElementById("reqQuantity").value = 1;
    successEl.textContent = "Request submitted! An admin will review it.";
    successEl.classList.remove("hidden");
    await renderMyEquipmentRequestsTable();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove("hidden");
  }
});

async function renderMyEquipmentRequestsTable() {
  const body = document.getElementById("myEquipmentRequestsTableBody");
  body.innerHTML = `<tr><td colspan="5">Loading...</td></tr>`;

  try {
    const all = await apiGet("/equipment-requests");
    const mine = all.filter((r) => r.studentEmail === currentUser.email);
    body.innerHTML = "";
    if (mine.length === 0) {
      body.innerHTML = `<tr><td colspan="5">You haven't requested any equipment yet.</td></tr>`;
      return;
    }
    mine.forEach((r) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${r.name}</td>
        <td>${r.category || "-"}</td>
        <td>${r.quantity}</td>
        <td>${r.description}</td>
        <td><span class="status-pill status-${r.status}">${r.status}</span></td>`;
      body.appendChild(row);
    });
  } catch (err) {
    body.innerHTML = `<tr><td colspan="5">Could not load your requests.</td></tr>`;
  }
}

/* =========================================================================
   LIVE SESSION SIMULATOR — a demo experiment screen for a booked slot
   ========================================================================= */
const sessionOverlay = document.getElementById("sessionOverlay");
const sessionActiveEl = document.getElementById("sessionActive");
const sessionEndEl = document.getElementById("sessionEnd");
let activeSessionBooking = null;
let sessionInterval = null;

function updateTimerDisplay(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  document.getElementById("sessionTimer").textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

function drawWaveform(vSlider, fSlider, t) {
  const amp = 8 + vSlider * 0.22;
  const freqFactor = 0.04 + fSlider * 0.012;
  const points = [];
  for (let x = 0; x <= 400; x += 8) {
    const y = 40 - Math.sin(x * freqFactor + t * 3) * amp * 0.5;
    points.push(`${x},${y.toFixed(1)}`);
  }
  document.getElementById("waveformLine").setAttribute("points", points.join(" "));
}

function updateReadouts() {
  const t = Date.now() / 1000;
  const vSlider = parseInt(document.getElementById("voltageSlider").value, 10);
  const fSlider = parseInt(document.getElementById("freqSlider").value, 10);
  const voltage = (vSlider / 10 + Math.sin(t * 2) * 0.3).toFixed(2);
  const freq = (fSlider / 2 + Math.cos(t * 1.3) * 1.5).toFixed(2);
  const signal = (Math.sin(t * 3) * (vSlider / 60)).toFixed(2);
  document.getElementById("readoutVoltage").textContent = `${voltage} V`;
  document.getElementById("readoutFrequency").textContent = `${freq} Hz`;
  document.getElementById("readoutSignal").textContent = `${signal} A`;
  drawWaveform(vSlider, fSlider, t);
}

function startSession(bookingId) {
  const booking = bookingsCache.find((b) => b.id === bookingId);
  if (!booking) return;
  activeSessionBooking = booking;

  document.getElementById("sessionEquipmentName").textContent = booking.equipmentName;
  sessionActiveEl.classList.remove("hidden");
  sessionEndEl.classList.add("hidden");
  sessionOverlay.classList.remove("hidden");

  let remaining = (booking.duration || 30) * 60;
  updateTimerDisplay(remaining);
  updateReadouts();

  clearInterval(sessionInterval);
  sessionInterval = setInterval(() => {
    remaining -= 1;
    updateTimerDisplay(remaining);
    updateReadouts();
    if (remaining <= 0) endSession();
  }, 1000);
}

document.getElementById("powerToggle").addEventListener("click", function () {
  this.classList.toggle("active");
});
document.getElementById("calibrateToggle").addEventListener("click", function () {
  this.classList.toggle("active");
});
document.getElementById("voltageSlider").addEventListener("input", updateReadouts);
document.getElementById("freqSlider").addEventListener("input", updateReadouts);

async function endSession() {
  clearInterval(sessionInterval);
  const booking = activeSessionBooking;
  sessionActiveEl.classList.add("hidden");
  sessionEndEl.classList.remove("hidden");

  if (booking) {
    document.getElementById("sessionSummary").innerHTML = `
      <p><strong>Equipment:</strong> ${booking.equipmentName}</p>
      <p><strong>Scheduled:</strong> ${booking.date} at ${booking.time}</p>
      <p><strong>Duration:</strong> ${booking.duration} minutes</p>
      <p><strong>Completed at:</strong> ${new Date().toLocaleTimeString()}</p>`;
    try {
      await apiSend(`/bookings/${booking.id}/complete`, "PUT", {});
    } catch (err) {
      /* session still ends visually even if the network call fails */
    }
  }
}
document.getElementById("endSessionBtn").addEventListener("click", endSession);

document.getElementById("backToDashboardBtn").addEventListener("click", () => {
  sessionOverlay.classList.add("hidden");
  activeSessionBooking = null;
  renderStudentView();
});

/* =========================================================================
   Start the app
   ========================================================================= */
showApp();
