// Crownkey User & Access Management Module
// Include this script in index.html right before js/app.js:
// <script src="js/users-module.js"></script>

function renderUsersPage() {
  return `
    <div class="pagehead">
      <div>
        <div class="crumb">Settings & Access</div>
        <h1>Team & User Management</h1>
      </div>
      <div class="row">
        <button class="btn primary" onclick="openAddUserModal()">+ Add New User</button>
      </div>
    </div>

    <div class="card flush">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role / Access Level</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="users-table-body">
            <tr><td colspan="4" class="empty">Loading users...</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div id="addUserModal" class="card" style="margin-top:20px; display:none;">
      <h3>Add New User & Assign Role</h3>
      <p class="muted small">Create a login profile and set their operational access level.</p>
      <form id="addUserForm" onsubmit="handleCreateUser(event)" style="margin-top:14px;" class="stack">
        <label class="field">
          Full Name
          <input type="text" id="new-user-name" class="input" required placeholder="e.g. Ali Ahmed">
        </label>
        <label class="field">
          Email Address
          <input type="email" id="new-user-email" class="input" required placeholder="user@crownkey.com">
        </label>
        <label class="field">
          Temporary Password
          <input type="password" id="new-user-password" class="input" required minlength="6" placeholder="At least 6 characters">
        </label>
        <label class="field">
          Access Role
          <select id="new-user-role" class="input">
            <option value="staff">Staff (Standard Access)</option>
            <option value="manager">Manager (Operations & Quotes)</option>
            <option value="admin">Admin (Full System & Settings Access)</option>
          </select>
        </label>
        <div class="row">
          <button type="submit" class="btn primary">Create User Account</button>
          <button type="button" class="btn" onclick="document.getElementById('addUserModal').style.display='none'">Cancel</button>
        </div>
      </form>
    </div>
  `;
}

function openAddUserModal() {
  const modal = document.getElementById('addUserModal');
  modal.style.display = 'block';
  modal.scrollIntoView({ behavior: 'smooth' });
}

function getSupabaseClient() {
  if (window.supabaseClient) return window.supabaseClient;
  if (window.supabase && window.CROWNKEY_CONFIG && window.CROWNKEY_CONFIG.SUPABASE_URL) {
    window.supabaseClient = window.supabase.createClient(
      window.CROWNKEY_CONFIG.SUPABASE_URL,
      window.CROWNKEY_CONFIG.SUPABASE_KEY
    );
    return window.supabaseClient;
  }
  return null;
}

async function loadUsersList() {
  const tbody = document.getElementById('users-table-body');
  if (!tbody) return;

  const sb = getSupabaseClient();
  if (!sb) {
    tbody.innerHTML = `
      <tr>
        <td>Demo Admin</td>
        <td>admin@crownkey.local</td>
        <td><span class="chip">admin</span></td>
        <td><span class="muted small">Demo mode (Local only)</span></td>
      </tr>`;
    return;
  }

  try {
    const { data, error } = await sb.from('profiles').select('*').order('created_at', { ascending: false });
    if (error) throw error;

    if (!data || data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty">No users found. Click "+ Add New User" to create one.</td></tr>`;
      return;
    }

    tbody.innerHTML = data.map(u => `
      <tr>
        <td><b>${u.full_name || 'Team Member'}</b></td>
        <td>${u.email}</td>
        <td><span class="chip">${u.role || 'staff'}</span></td>
        <td><button class="btn sm danger" onclick="deleteUserRecord('${u.id}')">Remove</button></td>
      </tr>
    `).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty">Error loading users: ${err.message}</td></tr>`;
  }
}

async function handleCreateUser(e) {
  e.preventDefault();
  const fullName = document.getElementById('new-user-name').value.trim();
  const email = document.getElementById('new-user-email').value.trim();
  const password = document.getElementById('new-user-password').value;
  const role = document.getElementById('new-user-role').value;

  const sb = getSupabaseClient();
  if (!sb) {
    alert("Supabase is not configured. Check config.js.");
    return;
  }

  try {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;

    const user = data.user;
    if (user) {
      const { error: profileError } = await sb
        .from('profiles')
        .insert([{ id: user.id, full_name: fullName, email: email, role: role }]);
      if (profileError) throw profileError;
    }

    alert("User created successfully! Note: If email confirmation is enabled in Supabase, they must confirm their email before logging in.");
    document.getElementById('addUserForm').reset();
    document.getElementById('addUserModal').style.display = 'none';
    loadUsersList();
  } catch (err) {
    alert("Failed to create user: " + err.message);
  }
}

async function deleteUserRecord(id) {
  if (!confirm("Remove this user's profile access?")) return;
  const sb = getSupabaseClient();
  if (!sb) return;

  try {
    const { error } = await sb.from('profiles').delete().eq('id', id);
    if (error) throw error;
    loadUsersList();
  } catch (err) {
    alert("Error removing user: " + err.message);
  }
}
