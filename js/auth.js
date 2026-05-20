/* ============================================================
   js/auth.js  —  TaskFlow Auth Pages (Login & Register)
   Connects to: POST /api/auth/register  and  POST /api/auth/login
   ============================================================ */

// ============================================================
//  REDIRECT GUARD — skip login if already logged in
// ============================================================
(function redirectIfLoggedIn() {
  if (typeof Auth !== 'undefined' && Auth.isLoggedIn()) {
    const isDashboardFolder = window.location.pathname.includes('/pages/');
    window.location.href = isDashboardFolder ? 'dashboard.html' : 'pages/dashboard.html';
  }
})();

// ============================================================
//  DARK MODE
// ============================================================
(function initDarkMode() {
  const saved = localStorage.getItem('taskflow-theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
})();

// ============================================================
//  UI HELPERS
// ============================================================
function showToast(message, type = 'info', duration = 3500) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const icons = { info: 'ti-info-circle', success: 'ti-circle-check', error: 'ti-alert-circle' };
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.innerHTML = '<i class="ti ' + (icons[type] || icons.info) + '"></i><span>' + message + '</span>';
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.transition = 'opacity .35s, transform .35s';
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(24px)';
    setTimeout(() => toast.remove(), 380);
  }, duration);
}

function setLoading(btn, loading) {
  if (loading) {
    btn.dataset.original = btn.innerHTML;
    btn.innerHTML = '<div class="spinner"></div>';
    btn.disabled = true;
  } else {
    btn.innerHTML = btn.dataset.original || btn.innerHTML;
    btn.disabled = false;
  }
}

function togglePassword(inputId, icon) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isPassword = input.type === 'password';
  input.type = isPassword ? 'text' : 'password';
  icon.className = isPassword
    ? 'ti ti-eye-off toggle-password input-icon-right'
    : 'ti ti-eye toggle-password input-icon-right';
}

function checkPasswordStrength(value) {
  const bars = document.querySelectorAll('.strength-bar');
  if (!bars.length) return;
  bars.forEach(b => { b.className = 'strength-bar'; });
  let score = 0;
  if (value.length >= 8)           score++;
  if (/[A-Z]/.test(value))         score++;
  if (/[0-9]/.test(value))         score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  const levels = ['', 'active-weak', 'active-fair', 'active-good', 'active-strong'];
  for (let i = 0; i < score; i++) bars[i].classList.add(levels[score]);
}

// ============================================================
//  LOGIN — calls POST /api/auth/login
// ============================================================
async function handleLogin(e) {
  e.preventDefault();
  const form     = e.target;
  const email    = form.querySelector('input[type="email"]').value.trim();
  const password = form.querySelector('input[type="password"]').value;
  const btn      = form.querySelector('button[type="submit"]');

  if (!email || !password) {
    showToast('Please enter your email and password.', 'error');
    return;
  }

  setLoading(btn, true);
  try {
    await AuthAPI.login(email, password);
    showToast('Welcome back! Redirecting...', 'success');
    setTimeout(() => { window.location.href = 'pages/dashboard.html'; }, 800);
  } catch (err) {
    showToast(err.message || 'Login failed. Please try again.', 'error');
    setLoading(btn, false);
  }
}

// ============================================================
//  REGISTER — calls POST /api/auth/register
// ============================================================
async function handleRegister(e) {
  e.preventDefault();
  const form      = e.target;
  const firstName = (form.querySelector('input[placeholder="John"]') || {}).value || '';
  const lastName  = (form.querySelector('input[placeholder="Doe"]')  || {}).value || '';
  const name      = (firstName + ' ' + lastName).trim();
  const email     = form.querySelector('input[type="email"]').value.trim();
  const password  = form.querySelector('#regPassword').value;
  const confirm   = form.querySelector('#regConfirm').value;
  const btn       = form.querySelector('button[type="submit"]');

  if (!name)             { showToast('Please enter your name.', 'error'); return; }
  if (!email)            { showToast('Please enter your email.', 'error'); return; }
  if (password.length < 6) { showToast('Password must be at least 6 characters.', 'error'); return; }
  if (password !== confirm) { showToast('Passwords do not match.', 'error'); return; }

  setLoading(btn, true);
  try {
    await AuthAPI.register(name, email, password);
    showToast('Account created! Redirecting...', 'success');
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 900);
  } catch (err) {
    showToast(err.message || 'Registration failed. Please try again.', 'error');
    setLoading(btn, false);
  }
}

// ============================================================
//  INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  const regPwd = document.getElementById('regPassword');
  if (regPwd) regPwd.addEventListener('input', e => checkPasswordStrength(e.target.value));
});
