/* ============================================================
   js/api.js  —  TaskFlow API Service Layer
   ============================================================
   Every fetch() call in the app goes through this file.
   Benefits:
   - One place to change the base URL (dev → production)
   - Automatic JWT token injection on every request
   - Consistent error handling and response parsing
   - Easy to mock for testing
   ============================================================ */

// ---- Base URL — change this when you deploy ----
// During local development your backend runs on :5000
const API_BASE = 'https://task-manager-taa5.onrender.com/api';
// ============================================================
//  TOKEN HELPERS
//  JWT is stored in localStorage under 'taskflow_token'.
//  The protect middleware on the backend expects:
//    Authorization: Bearer <token>
// ============================================================
const Auth = {
  getToken()       { return localStorage.getItem('taskflow_token'); },
  setToken(token)  { localStorage.setItem('taskflow_token', token); },
  removeToken()    { localStorage.removeItem('taskflow_token'); },

  getUser()        {
    try { return JSON.parse(localStorage.getItem('taskflow_user')); }
    catch { return null; }
  },
  setUser(user)    { localStorage.setItem('taskflow_user', JSON.stringify(user)); },
  removeUser()     { localStorage.removeItem('taskflow_user'); },

  isLoggedIn()     { return !!Auth.getToken(); },

  // Call on logout or 401 response
  clear() {
    Auth.removeToken();
    Auth.removeUser();
  },
};

// ============================================================
//  CORE FETCH WRAPPER
//  All requests go through this. It:
//  1. Builds the full URL
//  2. Injects Content-Type + Authorization headers
//  3. Parses the JSON response
//  4. Throws a clean Error if the server returns success:false
//  5. Redirects to login on 401 (expired/invalid token)
// ============================================================
async function request(method, path, body = null) {
  const headers = { 'Content-Type': 'application/json' };

  const token = Auth.getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config = { method, headers };
  if (body) config.body = JSON.stringify(body);

  try {
    const response = await fetch(`${API_BASE}${path}`, config);
    const data     = await response.json();

    // 401 = token expired or invalid — send user back to login
    if (response.status === 401) {
      Auth.clear();
      window.location.href = _loginPath();
      return;
    }

    // Server returned an error (success: false)
    if (!response.ok) {
      throw new Error(data.message || `HTTP ${response.status}`);
    }

    return data;
  } catch (err) {
    // Network error (backend not running, CORS, etc.)
    if (err.message === 'Failed to fetch') {
      throw new Error('Cannot reach server. Is the backend running on port 5000?');
    }
    throw err;
  }
}

// Convenience wrappers
const get    = (path)        => request('GET',    path);
const post   = (path, body)  => request('POST',   path, body);
const put    = (path, body)  => request('PUT',    path, body);
const del    = (path)        => request('DELETE', path);

// Figure out relative login path from any page depth
function _loginPath() {
  // If we're inside /pages/, go up one level
  return window.location.pathname.includes('/pages/') ? '../index.html' : 'index.html';
}

// ============================================================
//  AUTH API
// ============================================================
const AuthAPI = {
  async register(name, email, password) {
    const data = await post('/auth/register', { name, email, password });
    Auth.setToken(data.token);
    Auth.setUser(data.user);
    return data;
  },

  async login(email, password) {
    const data = await post('/auth/login', { email, password });
    Auth.setToken(data.token);
    Auth.setUser(data.user);
    return data;
  },

  async logout() {
    try { await post('/auth/logout'); } catch (_) { /* ignore */ }
    Auth.clear();
    window.location.href = _loginPath();
  },

  async getProfile() {
    return get('/auth/profile');
  },
};

// ============================================================
//  TASKS API
//  All methods map 1-to-1 with backend endpoints.
//
//  Field name mapping (frontend → backend):
//    status:  'todo' → 'Pending' | 'inprogress' → 'In Progress' | 'done' → 'Completed'
//    priority:'high' → 'High'    | 'medium' → 'Medium'          | 'low'  → 'Low'
//    due      → dueDate
//
//  We normalise in toAPI() before sending and fromAPI() after receiving.
// ============================================================

// Convert frontend task object → backend payload
function toAPI(task) {
  const statusMap  = { all: '', todo: 'Pending', inprogress: 'In Progress', done: 'Completed' };
  const priorityMap= { low: 'Low', medium: 'Medium', high: 'High' };
  return {
    title:       task.title,
    description: task.description || '',
    status:      statusMap[task.status]   || task.status,
    priority:    priorityMap[task.priority] || task.priority,
    dueDate:     task.due || null,
    color:       task.color || '#2563EB',
    category:    task.category || 'General',
  };
}

// Convert backend task document → frontend task object
function fromAPI(t) {
  const statusMap  = { 'Pending': 'todo', 'In Progress': 'inprogress', 'Completed': 'done' };
  const priorityMap= { 'Low': 'low', 'Medium': 'medium', 'High': 'high' };
  return {
    id:          t._id,
    title:       t.title,
    description: t.description || '',
    status:      statusMap[t.status]   || 'todo',
    priority:    priorityMap[t.priority] || 'medium',
    due:         t.dueDate ? t.dueDate.slice(0, 10) : '',
    color:       t.color    || '#2563EB',
    category:    t.category || 'General',
    created:     t.createdAt ? t.createdAt.slice(0, 10) : '',
  };
}

const TasksAPI = {
  async getAll(filters = {}) {
    // Build query string: ?status=Pending&priority=High&search=xyz
    const params = new URLSearchParams();
    if (filters.status && filters.status !== 'all') {
      const map = { todo: 'Pending', inprogress: 'In Progress', done: 'Completed' };
      params.set('status', map[filters.status] || filters.status);
    }
    if (filters.search)   params.set('search',   filters.search);
    if (filters.sort)     params.set('sort',     filters.sort);
    if (filters.order)    params.set('order',    filters.order);
    if (filters.page)     params.set('page',     filters.page);
    if (filters.limit)    params.set('limit',    filters.limit);

    const qs   = params.toString();
    const data = await get(`/tasks${qs ? '?' + qs : ''}`);
    return { ...data, tasks: (data.tasks || []).map(fromAPI) };
  },

  async getById(id) {
    const data = await get(`/tasks/${id}`);
    return fromAPI(data.task);
  },

  async create(task) {
    const data = await post('/tasks', toAPI(task));
    return fromAPI(data.task);
  },

  async update(id, task) {
    const data = await put(`/tasks/${id}`, toAPI(task));
    return fromAPI(data.task);
  },

  async delete(id) {
    return del(`/tasks/${id}`);
  },

  async getStats() {
    return get('/tasks/stats');
  },
};

// Export everything to global scope (no bundler needed)
window.API_BASE  = API_BASE;
window.Auth      = Auth;
window.AuthAPI   = AuthAPI;
window.TasksAPI  = TasksAPI;
