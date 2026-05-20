/* ============================================================
   js/dashboard.js  —  TaskFlow Dashboard (Real API Version)
   All data comes from the Express/MongoDB backend via api.js
   ============================================================ */

// ============================================================
//  AUTH GUARD — redirect to login if no token
// ============================================================
(function authGuard() {
  if (!Auth.isLoggedIn()) {
    window.location.href = '../index.html';
  }
})();

// ============================================================
//  STATE
// ============================================================
let tasks         = [];       // All tasks fetched from backend
let currentFilter = 'all';   // Sidebar / tab filter
let currentSort   = 'due';   // Sort field
let searchQuery   = '';       // Live search string
let editingTaskId = null;     // null = create, string = edit

// ============================================================
//  UTILITIES
// ============================================================
function formatDate(str) {
  if (!str) return '—';
  const d = new Date(str + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function getDaysLeft(str) {
  if (!str) return null;
  return Math.ceil((new Date(str + 'T00:00:00') - new Date()) / 86400000);
}
function isOverdue(str) {
  if (!str) return false;
  return new Date(str + 'T00:00:00') < new Date();
}
function priorityLabel(p) { return { high:'High', medium:'Medium', low:'Low' }[p] || p; }
function statusLabel(s)   { return { todo:'To Do', inprogress:'In Progress', done:'Done' }[s] || s; }
function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
function setWidth(id, pct){ const el = document.getElementById(id); if (el) el.style.width = pct + '%'; }

// ============================================================
//  TOAST
// ============================================================
function showToast(message, type = 'info') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const icons = { info:'ti-info-circle', success:'ti-circle-check', error:'ti-alert-circle' };
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.innerHTML = '<i class="ti ' + (icons[type]||icons.info) + '"></i><span>' + message + '</span>';
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.transition = 'opacity .3s, transform .3s';
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    setTimeout(() => toast.remove(), 320);
  }, 3200);
}

// ============================================================
//  LOADING OVERLAY  — shown while fetching from API
// ============================================================
function showPageLoader() {
  const el = document.getElementById('pageLoader');
  if (el) el.style.display = 'flex';
}
function hidePageLoader() {
  const el = document.getElementById('pageLoader');
  if (el) el.style.display = 'none';
}

// ============================================================
//  DARK MODE
// ============================================================
function initDarkMode() {
  const saved = localStorage.getItem('taskflow-theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  updateDarkModeBtn(saved);
}
function toggleDarkMode() {
  const cur  = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('taskflow-theme', next);
  updateDarkModeBtn(next);
}
function updateDarkModeBtn(theme) {
  const btn = document.getElementById('darkToggle');
  if (!btn) return;
  btn.innerHTML = theme === 'dark' ? '<i class="ti ti-sun"></i>' : '<i class="ti ti-moon"></i>';
  btn.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
}

// ============================================================
//  SIDEBAR
// ============================================================
function initSidebar() {
  const sidebar = document.getElementById('sidebar');
  const wrapper = document.getElementById('mainWrapper');
  const toggle  = document.getElementById('sidebarToggle');
  const overlay = document.getElementById('sidebarOverlay');
  const isMobile = () => window.innerWidth <= 900;

  toggle.addEventListener('click', () => {
    if (isMobile()) {
      sidebar.classList.toggle('mobile-open');
      overlay.classList.toggle('show');
    } else {
      sidebar.classList.toggle('collapsed');
      wrapper.classList.toggle('expanded');
    }
  });

  overlay.addEventListener('click', () => {
    sidebar.classList.remove('mobile-open');
    overlay.classList.remove('show');
  });

  document.querySelectorAll('.nav-item[data-filter]').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      item.classList.add('active');
      applyFilter(item.dataset.filter);
      if (isMobile()) {
        sidebar.classList.remove('mobile-open');
        overlay.classList.remove('show');
      }
    });
  });

  // Logout button
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) logoutBtn.addEventListener('click', () => AuthAPI.logout());
}

// ============================================================
//  POPULATE USER INFO from stored profile
// ============================================================
function populateUserInfo() {
  const user = Auth.getUser();
  if (!user) return;
  const name    = user.name || 'User';
  const initials= name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0,2);

  // Sidebar avatar + name
  setText('sidebarUserName', name);
  setText('sidebarUserRole', user.email || 'Member');
  const sidebarAvatar = document.getElementById('sidebarAvatar');
  if (sidebarAvatar) sidebarAvatar.textContent = initials;

  // Topbar avatar
  const topbarAvatar = document.getElementById('topbarAvatar');
  if (topbarAvatar) topbarAvatar.textContent = initials;

  // Welcome banner
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  setText('welcomeName', greeting + ', ' + name.split(' ')[0] + '!');
}

// ============================================================
//  FETCH ALL TASKS FROM BACKEND
// ============================================================
async function fetchTasks() {
  showPageLoader();
  try {
    const filters = {};
    if (currentFilter !== 'all') filters.status = currentFilter;
    if (searchQuery)             filters.search  = searchQuery;

    const data = await TasksAPI.getAll(filters);
    tasks = data.tasks || [];

    // Client-side sort (backend supports it too, but we keep local sort smooth)
    sortTasksLocally();
    renderTasks();
    updateStats();
    renderCalendar();
    renderDueList();
  } catch (err) {
    showToast(err.message || 'Failed to load tasks.', 'error');
  } finally {
    hidePageLoader();
  }
}

// ============================================================
//  FETCH STATS FROM BACKEND  (dedicated /api/tasks/stats)
// ============================================================
async function fetchStats() {
  try {
    const data = await TasksAPI.getStats();
    const s    = data.stats;

    const total      = s.total;
    const done       = s.byStatus['Completed'] || 0;
    const inprogress = s.byStatus['In Progress'] || 0;
    const todo       = s.byStatus['Pending'] || 0;
    const overdue    = s.overdue || 0;
    const pct        = s.completionRate || 0;

    setText('statTotal',      total);
    setText('statDone',       done);
    setText('statInProgress', inprogress);
    setText('statPending',    todo);
    setText('statOverdue',    overdue);
    setText('progressValue',  pct + '%');
    setText('progressSublabel', done + ' of ' + total + ' tasks');
    setText('progressStatDone', done);
    setText('progressStatLeft', todo + inprogress);
    setText('statPendingInline', todo);
    setText('statDoneInline', done + ' completed');

    setWidth('statProgressTotal',      Math.min(100, (total / 10) * 100));
    setWidth('statProgressDone',       pct);
    setWidth('statProgressInProgress', total ? Math.round((inprogress / total) * 100) : 0);
    setWidth('statProgressPending',    total ? Math.round((todo / total) * 100) : 0);

    const circle = document.querySelector('.circular-fill');
    if (circle) {
      const offset = 283 - (pct / 100) * 283;
      circle.style.strokeDashoffset = offset;
    }

    setText('navBadgeTodo',       todo);
    setText('navBadgeInProgress', inprogress);
  } catch (err) {
    console.warn('Stats fetch failed:', err.message);
  }
}

// ============================================================
//  LOCAL SORT (applied after fetch)
// ============================================================
function sortTasksLocally() {
  tasks.sort((a, b) => {
    if (currentSort === 'due')      return (a.due || 'z') < (b.due || 'z') ? -1 : 1;
    if (currentSort === 'priority') {
      const o = { high:0, medium:1, low:2 };
      return (o[a.priority]||1) - (o[b.priority]||1);
    }
    if (currentSort === 'title')    return a.title.localeCompare(b.title);
    if (currentSort === 'created')  return a.created < b.created ? 1 : -1;
    return 0;
  });
}

// ============================================================
//  STATS (from local tasks array, for instant UI update)
// ============================================================
function updateStats() {
  const total      = tasks.length;
  const done       = tasks.filter(t => t.status === 'done').length;
  const inprogress = tasks.filter(t => t.status === 'inprogress').length;
  const todo       = tasks.filter(t => t.status === 'todo').length;
  const overdue    = tasks.filter(t => t.status !== 'done' && isOverdue(t.due)).length;
  const pct        = total ? Math.round((done / total) * 100) : 0;

  setText('statTotal',      total);
  setText('statDone',       done);
  setText('statInProgress', inprogress);
  setText('statPending',    todo);
  setText('statOverdue',    overdue);
  setText('progressValue',  pct + '%');
  setText('progressSublabel', done + ' of ' + total + ' tasks');
  setText('progressStatDone', done);
  setText('progressStatLeft', todo + inprogress);
  setText('statPendingInline', todo);
  setText('statDoneInline', done + ' completed');

  setWidth('statProgressTotal',      Math.min(100, (total / 10) * 100));
  setWidth('statProgressDone',       pct);
  setWidth('statProgressInProgress', total ? Math.round((inprogress / total) * 100) : 0);
  setWidth('statProgressPending',    total ? Math.round((todo / total) * 100) : 0);

  const circle = document.querySelector('.circular-fill');
  if (circle) circle.style.strokeDashoffset = 283 - (pct / 100) * 283;

  setText('navBadgeTodo',       todo);
  setText('navBadgeInProgress', inprogress);
}

// ============================================================
//  FILTER
// ============================================================
function applyFilter(filter) {
  currentFilter = filter;
  const labels = {
    all:        { title:'All Tasks',       sub:'Every task across all projects' },
    todo:       { title:'Pending Tasks',   sub:'Tasks waiting to be started' },
    inprogress: { title:'In Progress',     sub:'Tasks currently being worked on' },
    done:       { title:'Completed Tasks', sub:'Tasks you have finished' },
  };
  const info = labels[filter] || labels.all;
  setText('pageTitle',    info.title);
  setText('pageSubtitle', info.sub);
  fetchTasks();
}

// ============================================================
//  RENDER TASK CARDS
// ============================================================
function renderTasks() {
  const container = document.getElementById('taskList');
  if (!container) return;

  // Client-side search filter (backend also filters, but this makes it instant)
  let list = tasks;
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = tasks.filter(t =>
      t.title.toLowerCase().includes(q) ||
      (t.description || '').toLowerCase().includes(q) ||
      (t.category    || '').toLowerCase().includes(q)
    );
  }

  setText('taskCount', list.length + ' task' + (list.length !== 1 ? 's' : ''));

  if (!list.length) {
    container.innerHTML =
      '<div class="empty-state">' +
        '<div class="empty-icon"><i class="ti ti-mood-empty"></i></div>' +
        '<h4>No tasks here</h4>' +
        '<p>' + (searchQuery ? 'No results for your search.' : 'Click "Add Task" to get started.') + '</p>' +
      '</div>';
    return;
  }

  container.innerHTML = list.map((task, idx) => {
    const days        = getDaysLeft(task.due);
    const overdueFlag = task.status !== 'done' && days !== null && days < 0;
    const dueSoon     = task.status !== 'done' && days !== null && days >= 0 && days <= 3;
    const color       = task.color || '#2563EB';

    return (
      '<div class="task-card fade-in" style="animation-delay:' + (idx * 0.04) + 's">' +
        '<div class="task-card-header" style="background:linear-gradient(135deg,' + color + 'cc,' + color + ')">' +
          '<div class="task-card-header-left">' +
            '<span class="badge" style="background:rgba(255,255,255,.2);color:#fff;border:1px solid rgba(255,255,255,.25)">' +
              priorityLabel(task.priority) +
            '</span>' +
          '</div>' +
          '<span class="badge" style="background:rgba(255,255,255,.18);color:#fff;font-size:10px">' +
            (task.category || 'General') +
          '</span>' +
        '</div>' +

        '<div class="task-card-body">' +
          '<div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px">' + task.title + '</div>' +
          '<p class="task-card-desc">' + (task.description || '') + '</p>' +
          '<div class="task-card-meta">' +
            '<span class="task-meta-item' + (overdueFlag ? ' overdue' : '') + '">' +
              '<i class="ti ti-calendar' + (overdueFlag ? '-x' : '') + '"></i>' +
              (overdueFlag ? 'Overdue' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : formatDate(task.due)) +
            '</span>' +
            '<span class="badge badge-' + (task.status === 'todo' ? 'todo' : task.status === 'inprogress' ? 'inprogress' : 'done') + '">' +
              statusLabel(task.status) +
            '</span>' +
            (dueSoon && !overdueFlag ? '<span class="badge" style="background:var(--yellow-light);color:#92400e">Due soon</span>' : '') +
          '</div>' +
        '</div>' +

        '<div class="task-card-footer">' +
          '<span style="font-size:11px;color:var(--text3)">ID #' + task.id.slice(-6) + '</span>' +
          '<div class="task-actions">' +
            '<button class="task-action-btn" title="Edit"      onclick="openEditModal(\'' + task.id + '\')"><i class="ti ti-edit"></i></button>' +
            '<button class="task-action-btn" title="Mark done" onclick="markDone(\'' + task.id + '\')"><i class="ti ti-circle-check"></i></button>' +
            '<button class="task-action-btn delete" title="Delete" onclick="deleteTask(\'' + task.id + '\')"><i class="ti ti-trash"></i></button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }).join('');
}

// ============================================================
//  CALENDAR
// ============================================================
function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  if (!grid) return;
  const today = new Date();
  const year  = today.getFullYear();
  const month = today.getMonth();
  setText('calendarMonth', today.toLocaleDateString('en-US', { month:'long', year:'numeric' }));

  const taskDates  = new Set(tasks.filter(t => t.due).map(t => t.due));
  const firstDay   = new Date(year, month, 1).getDay();
  const daysInMonth= new Date(year, month + 1, 0).getDate();
  const dayLabels  = ['Su','Mo','Tu','We','Th','Fr','Sa'];

  let html = dayLabels.map(d => '<div class="cal-day-label">' + d + '</div>').join('');
  for (let i = 0; i < firstDay; i++) html += '<div class="cal-day other-month"></div>';
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = year + '-' + String(month+1).padStart(2,'0') + '-' + String(d).padStart(2,'0');
    const isToday = d === today.getDate();
    const hasTask = taskDates.has(dateStr);
    const cls = ['cal-day', isToday ? 'today' : '', (hasTask && !isToday) ? 'has-task' : ''].filter(Boolean).join(' ');
    html += '<div class="' + cls + '">' + d + '</div>';
  }
  grid.innerHTML = html;
}

// ============================================================
//  DUE LIST
// ============================================================
function renderDueList() {
  const container = document.getElementById('dueList');
  if (!container) return;
  const upcoming = tasks
    .filter(t => t.due && t.status !== 'done')
    .sort((a, b) => a.due < b.due ? -1 : 1)
    .slice(0, 5);

  if (!upcoming.length) {
    container.innerHTML = '<p style="font-size:13px;color:var(--text3);text-align:center;padding:12px">No upcoming deadlines.</p>';
    return;
  }
  container.innerHTML = upcoming.map(task => {
    const days   = getDaysLeft(task.due);
    const urgent = days !== null && days <= 2;
    return (
      '<div class="due-item" onclick="openEditModal(\'' + task.id + '\')">' +
        '<div class="due-dot" style="background:' + (task.color||'#2563EB') + '"></div>' +
        '<div class="due-item-title truncate">' + task.title + '</div>' +
        '<div class="due-item-date" style="' + (urgent ? 'color:var(--red)' : '') + '">' +
          (days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : formatDate(task.due)) +
        '</div>' +
      '</div>'
    );
  }).join('');
}

// ============================================================
//  COLOR PICKER
// ============================================================
function initColorPicker() {
  const colors = ['#2563EB','#7c3aed','#db2777','#ea580c','#16a34a','#0891b2','#d97706','#dc2626'];
  const picker = document.getElementById('colorPicker');
  if (!picker) return;
  picker.innerHTML = colors.map(c =>
    '<div class="color-dot" data-color="' + c + '" style="background:' + c + '" onclick="selectColor(this)" title="' + c + '"></div>'
  ).join('');
  picker.querySelector('[data-color="#2563EB"]').classList.add('selected');
}

function selectColor(el) {
  document.querySelectorAll('.color-dot').forEach(d => d.classList.remove('selected'));
  el.classList.add('selected');
}

// ============================================================
//  MODAL — OPEN / CLOSE
// ============================================================
function openAddModal() {
  editingTaskId = null;
  setText('modalTitle', 'Add New Task');
  document.getElementById('taskForm').reset();
  const picker = document.getElementById('colorPicker');
  if (picker) {
    picker.querySelectorAll('.color-dot').forEach(d => d.classList.remove('selected'));
    const defaultDot = picker.querySelector('[data-color="#2563EB"]');
    if (defaultDot) defaultDot.classList.add('selected');
  }
  document.getElementById('taskModalOverlay').style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function openEditModal(id) {
  const task = tasks.find(t => t.id === id);
  if (!task) return;
  editingTaskId = id;

  setText('modalTitle', 'Edit Task');
  document.getElementById('taskTitle').value    = task.title;
  document.getElementById('taskDesc').value     = task.description || '';
  document.getElementById('taskPriority').value = task.priority;
  document.getElementById('taskStatus').value   = task.status;
  document.getElementById('taskCategory').value = task.category || '';
  document.getElementById('taskDue').value      = task.due || '';

  document.querySelectorAll('.color-dot').forEach(d => {
    d.classList.toggle('selected', d.dataset.color === (task.color || '#2563EB'));
  });

  document.getElementById('taskModalOverlay').style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('taskModalOverlay').style.display = 'none';
  document.body.style.overflow = '';
}

// ============================================================
//  SAVE TASK  (Create or Update)
// ============================================================
async function saveTask() {
  const title    = document.getElementById('taskTitle').value.trim();
  const desc     = document.getElementById('taskDesc').value.trim();
  const priority = document.getElementById('taskPriority').value;
  const status   = document.getElementById('taskStatus').value;
  const category = document.getElementById('taskCategory').value.trim() || 'General';
  const due      = document.getElementById('taskDue').value;
  const color    = (document.querySelector('#colorPicker .color-dot.selected') || {}).dataset.color || '#2563EB';
  const saveBtn  = document.getElementById('saveTaskBtn');

  if (!title) { showToast('Please enter a task title.', 'error'); return; }

  const payload = { title, description: desc, priority, status, category, due, color };

  // Disable button while saving
  if (saveBtn) { saveBtn.disabled = true; saveBtn.innerHTML = '<div class="spinner" style="width:16px;height:16px"></div> Saving...'; }

  try {
    if (editingTaskId) {
      const updated = await TasksAPI.update(editingTaskId, payload);
      // Update local array immediately for instant UI
      const idx = tasks.findIndex(t => t.id === editingTaskId);
      if (idx !== -1) tasks[idx] = updated;
      showToast('Task updated successfully!', 'success');
    } else {
      const created = await TasksAPI.create(payload);
      tasks.unshift(created);
      showToast('Task created successfully!', 'success');
    }

    closeModal();
    sortTasksLocally();
    renderTasks();
    updateStats();
    renderCalendar();
    renderDueList();
  } catch (err) {
    showToast(err.message || 'Failed to save task.', 'error');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = '<i class="ti ti-check"></i> Save Task'; }
  }
}

// ============================================================
//  DELETE TASK
// ============================================================
async function deleteTask(id) {
  if (!confirm('Delete this task? This cannot be undone.')) return;
  try {
    await TasksAPI.delete(id);
    tasks = tasks.filter(t => t.id !== id);
    showToast('Task deleted.', 'info');
    renderTasks();
    updateStats();
    renderCalendar();
    renderDueList();
  } catch (err) {
    showToast(err.message || 'Failed to delete task.', 'error');
  }
}

// ============================================================
//  MARK DONE / REOPEN
// ============================================================
async function markDone(id) {
  const task = tasks.find(t => t.id === id);
  if (!task) return;
  const newStatus = task.status === 'done' ? 'todo' : 'done';
  try {
    const updated = await TasksAPI.update(id, { ...task, status: newStatus });
    const idx = tasks.findIndex(t => t.id === id);
    if (idx !== -1) tasks[idx] = updated;
    showToast(newStatus === 'done' ? 'Task completed! 🎉' : 'Task reopened.', 'success');
    renderTasks();
    updateStats();
  } catch (err) {
    showToast(err.message || 'Failed to update task.', 'error');
  }
}

// ============================================================
//  SEARCH & SORT
// ============================================================
function initSearchAndSort() {
  const searchInput = document.getElementById('globalSearch');
  if (searchInput) {
    let debounceTimer;
    searchInput.addEventListener('input', e => {
      searchQuery = e.target.value;
      clearTimeout(debounceTimer);
      // Debounce: wait 350ms after typing stops before hitting the API
      debounceTimer = setTimeout(() => fetchTasks(), 350);
    });
  }

  const sortSelect = document.getElementById('sortSelect');
  if (sortSelect) {
    sortSelect.addEventListener('change', e => {
      currentSort = e.target.value;
      sortTasksLocally();
      renderTasks();
    });
  }

  document.querySelectorAll('.filter-tab[data-filter]').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentFilter = tab.dataset.filter;
      fetchTasks();
    });
  });
}

// ============================================================
//  INIT — runs on DOMContentLoaded
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
  initDarkMode();
  initSidebar();
  initColorPicker();
  initSearchAndSort();
  populateUserInfo();

  // Today's date in welcome banner
  const todayEl = document.getElementById('todayDate');
  if (todayEl) {
    todayEl.textContent = new Date().toLocaleDateString('en-US', {
      weekday:'long', month:'long', day:'numeric'
    });
  }

  // Modal close on backdrop click
  const overlay = document.getElementById('taskModalOverlay');
  if (overlay) overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if ((e.key === 'n' || e.key === 'N') && !['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)) openAddModal();
    if (e.key === 'Escape') closeModal();
  });

  // Load tasks + stats from backend
  await fetchTasks();
  await fetchStats();
});
