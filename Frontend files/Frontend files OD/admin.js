const API_BASE = 'https://od-application-backend.onrender.com';

function resolveSigUrl(url) {
    if (!url) return '';
    const value = String(url).trim();
    if (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('data:')) {
        return value;
    }
    return `${API_BASE}${value.startsWith('/') ? '' : '/'}${value}`;
}

// ============================================
// JWT Admin Auth helpers
// ============================================

function getAdminToken() {
    return sessionStorage.getItem('adminToken') || localStorage.getItem('adminToken') || '';
}

function logoutAdmin() {
    sessionStorage.removeItem('adminToken');
    localStorage.removeItem('adminToken');
    window.location.href = 'admin.html';
}

/**
 * Authenticated fetch wrapper for all Admin API calls.
 * Injects Authorization: Bearer <token>.
 * On 401 → session expired → redirect to login.
 * On 403 → account deactivated → redirect to login.
 */
async function adminFetch(url, options = {}) {
    const token = getAdminToken();
    const headers = Object.assign({}, options.headers || {});
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
        sessionStorage.removeItem('adminToken');
        localStorage.removeItem('adminToken');
        alert('Your session has expired. Please log in again.');
        window.location.href = 'admin.html';
        throw new Error('Session expired');
    }
    if (res.status === 403) {
        sessionStorage.removeItem('adminToken');
        localStorage.removeItem('adminToken');
        alert('Your Admin account has been deactivated. Please contact another Admin.');
        window.location.href = 'admin.html';
        throw new Error('Account deactivated');
    }
    return res;
}

document.addEventListener('DOMContentLoaded', () => {
    const gateOverlay  = document.getElementById('gateOverlay');
    const adminShell   = document.getElementById('adminShell');
    const loginForm    = document.getElementById('adminLoginForm');
    const adminIdInput = document.getElementById('adminIdInput');
    const pwdInput     = document.getElementById('adminPasswordInput');
    const gateError    = document.getElementById('gateError');
    const gateBtn      = document.getElementById('gateSubmitBtn');

    function showGate() {
        gateOverlay.style.display = 'flex';
        adminShell.style.display  = 'none';
    }

    function unlock() {
        gateOverlay.style.display = 'none';
        adminShell.style.display  = 'flex';
        initAdminApp();
    }

    // If a valid token is already stored, go straight to the dashboard
    if (getAdminToken()) {
        unlock();
    } else {
        showGate();
    }

    let isAdminLoggingIn = false;

    loginForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isAdminLoggingIn) return;
        const adminId  = adminIdInput.value.trim();
        const password = pwdInput.value;

        if (!adminId || !password) {
            gateError.textContent = 'Please enter your Admin ID and password.';
            return;
        }

        isAdminLoggingIn = true;
        adminIdInput.disabled = true;
        pwdInput.disabled = true;
        gateBtn.disabled    = true;
        gateBtn.textContent = 'Signing in...';
        gateError.textContent = '';
        loginForm.setAttribute('aria-busy', 'true');

        try {
            const res = await fetch(`${API_BASE}/api/Admin/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ adminId, password })
            });

            if (!res.ok) {
                const text = await res.text().catch(() => '');
                let msg = 'Invalid Admin ID or password.';
                try {
                    const parsed = JSON.parse(text);
                    if (parsed.message) msg = parsed.message;
                } catch { /* plain text */ }
                gateError.textContent = msg;
                return;
            }

            const data = await res.json();
            if (!data.token) {
                gateError.textContent = 'Login failed: no token received.';
                return;
            }

            sessionStorage.setItem('adminToken', data.token);
            localStorage.setItem('adminToken', data.token);
            unlock();
        } catch (err) {
            console.error(err);
            gateError.textContent = 'Network error — could not connect to server.';
        } finally {
            isAdminLoggingIn = false;
            adminIdInput.disabled = false;
            pwdInput.disabled = false;
            gateBtn.disabled    = false;
            gateBtn.textContent = 'Sign In';
            loginForm.setAttribute('aria-busy', 'false');
        }
    });
});

// ============================================
// Main admin app (only runs after the gate is unlocked)
// ============================================
function initAdminApp() {
    let students = [];
    let staff = [];
    let hods = [];
    let competitionTypes = [];
    let competitionTypesLoaded = false;
    let competitionTypesPromise = null;
    let staffAssignmentOptions = { sections: [], years: [] };
    let staffAssignmentOptionsLoaded = false;
    let staffAssignmentOptionsPromise = null;

    // ── Tabs / Side Navigation ──
    const adminTabsNav = document.querySelector('.admin-tabs');
    if (adminTabsNav) {
        adminTabsNav.addEventListener('wheel', (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                adminTabsNav.scrollLeft += e.deltaY;
            }
        }, { passive: false });
    }

    // ── Logout buttons (header + sidebar) ──
    document.getElementById('adminLogoutBtn')?.addEventListener('click', () => logoutAdmin());
    document.getElementById('adminSidebarLogoutBtn')?.addEventListener('click', () => logoutAdmin());

    // ── Nested sidebar nav ──
    function activateTabPanel(tab) {
        document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
        const panel = document.getElementById(`panel-${tab}`);
        if (panel) panel.classList.add('active');
        if (tab === 'users')         { loadStudents(); loadStaff(); loadHods(); }
        else if (tab === 'requests')       loadRequests();
        else if (tab === 'odrequests')     loadOdRequests();
        else if (tab === 'certificates')   loadCertificates();
        else if (tab === 'events')         { ensureCompetitionTypes(); loadEvents(); }
        else if (tab === 'settings')       loadAdminSettings();
        else if (tab === 'accounts')       loadAdminAccounts();
    }

    // Parent (group header) buttons — toggle children open/closed
    document.querySelectorAll('.admin-nav-parent').forEach(btn => {
        btn.addEventListener('click', () => {
            const group = btn.dataset.group;
            const capGroup = group.charAt(0).toUpperCase() + group.slice(1);
            const childrenEl = document.getElementById(`navChildren${capGroup}`);
            const isOpen = childrenEl?.classList.contains('open');

            // Close all groups first
            document.querySelectorAll('.admin-nav-parent').forEach(other => {
                const og = other.dataset.group;
                const oc = document.getElementById(`navChildren${og.charAt(0).toUpperCase() + og.slice(1)}`);
                if (oc) oc.classList.remove('open');
                other.classList.remove('group-open', 'active');
            });
            document.querySelectorAll('.admin-nav-item:not(.admin-nav-parent)').forEach(b => b.classList.remove('active'));

            if (!isOpen) {
                if (childrenEl) childrenEl.classList.add('open');
                btn.classList.add('group-open', 'active');
                activateTabPanel(btn.dataset.tab);
            }
        });
    });

    // Standalone nav-item buttons (not parent groups)
    document.querySelectorAll('.admin-nav-item:not(.admin-nav-parent)').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.admin-nav-item').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.admin-nav-parent').forEach(b => b.classList.remove('group-open'));
            document.querySelectorAll('.admin-nav-children').forEach(c => c.classList.remove('open'));
            document.querySelectorAll('.admin-nav-child').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            activateTabPanel(btn.dataset.tab);
        });
    });

    // Child buttons inside groups
    document.querySelectorAll('.admin-nav-child').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            const userType = btn.dataset.userType;
            const settingsSubtab = btn.dataset.settingsSubtab;

            document.querySelectorAll('.admin-nav-child').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');

            const parentBtn = btn.closest('.admin-nav-group')?.querySelector('.admin-nav-parent');
            if (parentBtn) parentBtn.classList.add('active', 'group-open');
            btn.closest('.admin-nav-children')?.classList.add('open');

            document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
            const panel = document.getElementById(`panel-${tab}`);
            if (panel) panel.classList.add('active');

            if (userType) {
                switchUserSubSection(userType);
            } else if (settingsSubtab) {
                loadAdminSettings();
                requestAnimationFrame(() => switchSettingsSubtab(settingsSubtab));
            }
        });
    });

    // ── User Login Sub-Sections ──
    const userSectionStudent = document.getElementById('userSectionStudent');
    const userSectionStaff   = document.getElementById('userSectionStaff');
    const userSectionHod     = document.getElementById('userSectionHod');

    function switchUserSubSection(type) {
        const subtabUserStudent = document.getElementById('subtabUserStudent');
        const subtabUserStaff   = document.getElementById('subtabUserStaff');
        const subtabUserHod     = document.getElementById('subtabUserHod');
        [subtabUserStudent, subtabUserStaff, subtabUserHod].forEach(b => b?.classList.remove('active'));
        [userSectionStudent, userSectionStaff, userSectionHod].forEach(s => {
            if (s) { s.style.display = 'none'; s.classList.remove('active'); }
        });

        if (type === 'students' || type === 'student') {
            subtabUserStudent?.classList.add('active');
            if (userSectionStudent) { userSectionStudent.style.display = 'block'; userSectionStudent.classList.add('active'); }
            loadStudents();
        } else if (type === 'staff') {
            subtabUserStaff?.classList.add('active');
            if (userSectionStaff) { userSectionStaff.style.display = 'block'; userSectionStaff.classList.add('active'); }
            loadStaff();
        } else if (type === 'hod') {
            subtabUserHod?.classList.add('active');
            if (userSectionHod) { userSectionHod.style.display = 'block'; userSectionHod.classList.add('active'); }
            loadHods();
        }
    }

    document.getElementById('subtabUserStudent')?.addEventListener('click', () => switchUserSubSection('students'));
    document.getElementById('subtabUserStaff')?.addEventListener('click', () => switchUserSubSection('staff'));
    document.getElementById('subtabUserHod')?.addEventListener('click', () => switchUserSubSection('hod'));

    // ── Settings Sub-tab switcher ──
    function switchSettingsSubtab(subtab) {
        ['prefix', 'colors', 'academic', 'eventType', 'formTemplate'].forEach(s => {
            const cap = s.charAt(0).toUpperCase() + s.slice(1);
            const view = document.getElementById(`subtabViewSettings${cap}`);
            const btn  = document.getElementById(`subtabSettings${cap}`);
            if (view) view.style.display = (s === subtab) ? '' : 'none';
            if (btn)  btn.classList.toggle('active', s === subtab);
        });
        document.querySelectorAll('.admin-nav-child[data-settings-subtab]').forEach(c => {
            c.classList.toggle('active', c.dataset.settingsSubtab === subtab);
        });
        if (subtab === 'academic') {
            loadAcademicSemesters();
            checkPromoteCount();
        } else if (subtab === 'formTemplate') {
            loadFormTemplates();
        } else if (subtab === 'eventType') {
            clearCompetitionTypesAlert();
            ensureCompetitionTypes();
        }
    }
    document.getElementById('subtabSettingsPrefix')?.addEventListener('click', () => switchSettingsSubtab('prefix'));
    document.getElementById('subtabSettingsColors')?.addEventListener('click', () => switchSettingsSubtab('colors'));
    document.getElementById('subtabSettingsAcademic')?.addEventListener('click', () => switchSettingsSubtab('academic'));
    document.getElementById('subtabSettingsEventType')?.addEventListener('click', () => switchSettingsSubtab('eventType'));
    document.getElementById('subtabSettingsFormTemplate')?.addEventListener('click', () => switchSettingsSubtab('formTemplate'));



    // ── Toast ──
    function showToast(type, msg) {
        const c = document.getElementById('toastContainer');
        if (!c) return;
        const t = document.createElement('div');
        t.className = `toast ${type}`;
        t.textContent = msg;
        c.appendChild(t);
        setTimeout(() => t.remove(), 3500);
    }

    // ── Delete confirmation modal (shared across all tables) ──
    const deleteOverlay = document.getElementById('deleteConfirmOverlay');
    let pendingDelete = null; // { kind, id, label }

    function askDelete(kind, id, label) {
        pendingDelete = { kind, id, label };
        document.getElementById('deleteConfirmText').textContent =
            `This will permanently delete ${label}. This action cannot be undone.`;
        deleteOverlay.classList.add('active');
    }
    document.getElementById('deleteCancelBtn')?.addEventListener('click', () => {
        pendingDelete = null;
        deleteOverlay.classList.remove('active');
    });
    deleteOverlay?.addEventListener('click', (e) => {
        if (e.target === deleteOverlay) { pendingDelete = null; deleteOverlay.classList.remove('active'); }
    });
    document.getElementById('deleteConfirmBtn')?.addEventListener('click', async () => {
        if (!pendingDelete || pendingDelete.kind === 'adminaccount') return;
        const { kind, id, odId, registerNumber } = pendingDelete;
        deleteOverlay.classList.remove('active');
        try {
            const endpoint = kind === 'student' ? `Student/${id}`
                : kind === 'staff' ? `Faculty/${id}`
                : kind === 'request' ? `Admin/ContactRequests/${id}`
                : kind === 'odrequest' ? `Admin/ODRequests/${id}`
                : kind === 'event' ? `Events/${id}`
                : kind === 'competitionType' ? `Settings/CompetitionTypes/${id}`
                : kind === 'formTemplate' ? `Settings/FormTemplates/${id}` : kind === 'certificate' ? `Admin/Certificates/${id}?odId=${encodeURIComponent(odId || 0)}&registerNumber=${encodeURIComponent(registerNumber || '')}`
                : `Hod/${id}`;
            const res = await adminFetch(`${API_BASE}/api/${endpoint}`, { method: 'DELETE' });
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                let msg = 'Delete failed.';
                try {
                    const parsed = JSON.parse(text);
                    if (parsed.message) msg = parsed.message;
                } catch {
                    if (text && text.length < 220) msg = text;
                }
                showToast('error', msg);
                if (kind === 'competitionType') {
                    showCompetitionTypesAlert('error', msg);
                }
                pendingDelete = null;
                return;
            }
            showToast('success', 'Deleted.');
            if (kind === 'student') { staffAssignmentOptionsLoaded = false; loadStudents(); }
            else if (kind === 'staff') { staffAssignmentOptionsLoaded = false; competitionTypesLoaded = false; loadStaff(); }
            else if (kind === 'request') loadRequests();
            else if (kind === 'odrequest') loadOdRequests();
            else if (kind === 'event') { competitionTypesLoaded = false; loadEvents(); }
            else if (kind === 'competitionType') {
                clearCompetitionTypesAlert();
                await ensureCompetitionTypes(true);
            }
            else if (kind === 'formTemplate') await loadFormTemplates();
            else if (kind === 'certificate') loadCertificates();
            else loadHods();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while deleting.');
        }
        pendingDelete = null;
    });

    async function toggleAccountStatus(role, id) {
        try {
            const endpoint = role === 'student' ? `Admin/Students/${id}/ToggleStatus`
                : role === 'staff' ? `Admin/Staff/${id}/ToggleStatus`
                : role === 'event' ? `Events/${id}/ToggleStatus`
                : `Admin/Hod/${id}/ToggleStatus`;
            const res = await adminFetch(`${API_BASE}/api/${endpoint}`, { method: 'PUT' });
            if (!res.ok) {
                showToast('error', 'Failed to update status.');
                return;
            }
            const data = await res.json();
            showToast('success', data.message || 'Status updated.');
            if (role === 'student') loadStudents();
            else if (role === 'staff') loadStaff();
            else if (role === 'event') loadEvents();
            else if (kind === 'certificate') loadCertificates();
            else loadHods();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error updating status.');
        }
    }

    function esc(str) {
        return String(str ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    // ============================================
    // STUDENTS
    // ============================================
    const studentForm = document.getElementById('studentForm');
    const studentIdEl = document.getElementById('studentId');
    const studentSubmitBtn = document.getElementById('studentSubmitBtn');

    // ── Internal Sub-tabs for Students (All Students vs OD History) ──
    let odHistoryList = [];
    const subtabAllStudents = document.getElementById('subtabAllStudents');
    const subtabOdHistory = document.getElementById('subtabOdHistory');
    const subtabViewAllStudents = document.getElementById('subtabViewAllStudents');
    const subtabViewOdHistory = document.getElementById('subtabViewOdHistory');

    subtabAllStudents?.addEventListener('click', () => {
        subtabAllStudents.classList.add('active');
        subtabOdHistory?.classList.remove('active');
        if (subtabViewAllStudents) subtabViewAllStudents.style.display = 'block';
        if (subtabViewOdHistory) subtabViewOdHistory.style.display = 'none';
    });

    subtabOdHistory?.addEventListener('click', () => {
        subtabOdHistory.classList.add('active');
        subtabAllStudents?.classList.remove('active');
        if (subtabViewAllStudents) subtabViewAllStudents.style.display = 'none';
        if (subtabViewOdHistory) subtabViewOdHistory.style.display = 'block';
        loadOdHistory();
    });

    async function loadOdHistory() {
        const tbody = document.getElementById('odHistoryTableBody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="table-empty">Loading OD history...</td></tr>';
        try {
            const res = await adminFetch(API_BASE + '/api/Student/OdHistory?_=' + Date.now(), { cache: 'no-store' });
            odHistoryList = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            odHistoryList = [];
            showToast('error', 'Failed to load student OD history.');
        }
        renderOdHistory(odHistoryList);
        populateOdHistoryFilterDropdowns();
    }

    function renderOdHistory(list) {
        const tbody = document.getElementById('odHistoryTableBody');
        if (!tbody) return;
        const totalEl = document.getElementById('odHistoryPageTotal');
        if (totalEl) totalEl.textContent = 'Total: ' + list.length;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="9" class="table-empty">No OD history found.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(s => {
            const total = s.totalOdCount ?? s.TotalOdCount ?? 0;
            const approved = s.approvedCount ?? s.ApprovedCount ?? 0;
            const rejected = s.rejectedCount ?? s.RejectedCount ?? 0;
            const cat = s.category ?? s.Category ?? 'UG';
            return '<tr>' +
                '<td style="font-weight:600">' + esc(s.studentName ?? s.StudentName ?? s.name ?? s.Name) + '</td>' +
                '<td>' + esc(s.registerNumber ?? s.RegisterNumber) + '</td>' +
                '<td><span class="badge-category ' + (cat === 'PG' ? 'badge-pg' : '') + '">' + esc(cat) + '</span></td>' +
                '<td>' + esc(s.class ?? s.Class ?? s.department ?? s.Department) + '</td>' +
                '<td>' + esc(s.section ?? s.Section ?? '-') + '</td>' +
                '<td>' + esc(s.year ?? s.Year) + '</td>' +
                '<td style="text-align:center"><span class="od-count-badge od-count-total">' + total + '</span></td>' +
                '<td style="text-align:center"><span class="od-count-badge od-count-approved">' + approved + '</span></td>' +
                '<td style="text-align:center"><span class="od-count-badge od-count-rejected">' + rejected + '</span></td>' +
            '</tr>';
        }).join('');
    }

    function applyOdHistoryFilters() {
        const q    = (document.getElementById('odHistorySearch')?.value ?? '').trim().toLowerCase();
        const cat  = (document.getElementById('odHistoryCategoryFilter')?.value ?? '').trim().toUpperCase();
        const dept = (document.getElementById('odHistoryDeptFilter')?.value ?? '').trim().toLowerCase();
        const year = (document.getElementById('odHistoryYearFilter')?.value ?? '').trim();
        const sec  = (document.getElementById('odHistorySectionFilter')?.value ?? '').trim().toLowerCase();
        let list = odHistoryList;
        if (q)    list = list.filter(s =>
            (s.studentName ?? s.StudentName ?? s.name ?? s.Name ?? '').toLowerCase().includes(q) ||
            (s.registerNumber ?? s.RegisterNumber ?? '').toLowerCase().includes(q) ||
            (s.category ?? s.Category ?? '').toLowerCase().includes(q) ||
            (s.class ?? s.Class ?? s.department ?? s.Department ?? '').toLowerCase().includes(q) ||
            (s.section ?? s.Section ?? '').toLowerCase().includes(q)
        );
        if (cat)  list = list.filter(s => (s.category ?? s.Category ?? 'UG').toUpperCase() === cat);
        if (dept) list = list.filter(s => (s.class ?? s.Class ?? s.department ?? s.Department ?? '').trim().toLowerCase() === dept);
        if (year) list = list.filter(s => String(s.year ?? s.Year ?? '') === year);
        if (sec)  list = list.filter(s => (s.section ?? s.Section ?? '').trim().toLowerCase() === sec);
        renderOdHistory(list);
    }

    function populateOdHistoryFilterDropdowns() {
        const depts = [...new Set(odHistoryList.map(s => (s.class ?? s.Class ?? s.department ?? s.Department ?? '').trim()).filter(Boolean))].sort();
        const secs  = [...new Set(odHistoryList.map(s => (s.section ?? s.Section ?? '').trim()).filter(Boolean))].sort();
        const deptSel = document.getElementById('odHistoryDeptFilter');
        const secSel  = document.getElementById('odHistorySectionFilter');
        if (deptSel) {
            const prev = deptSel.value;
            deptSel.innerHTML = '<option value="">All Depts</option>' + depts.map(d => `<option value="${d}">${d}</option>`).join('');
            if (prev) deptSel.value = prev;
        }
        if (secSel) {
            const prev = secSel.value;
            secSel.innerHTML = '<option value="">All Sections</option>' + secs.map(s => `<option value="${s}">Sec ${s}</option>`).join('');
            if (prev) secSel.value = prev;
        }
    }

    document.getElementById('odHistorySearch')?.addEventListener('input', applyOdHistoryFilters);
    document.getElementById('odHistoryCategoryFilter')?.addEventListener('change', applyOdHistoryFilters);
    document.getElementById('odHistoryDeptFilter')?.addEventListener('change', applyOdHistoryFilters);
    document.getElementById('odHistoryYearFilter')?.addEventListener('change', applyOdHistoryFilters);
    document.getElementById('odHistorySectionFilter')?.addEventListener('change', applyOdHistoryFilters);

    document.getElementById('refreshOdHistoryBtn')?.addEventListener('click', () => {
        loadOdHistory();
    });

    async function loadStudents() {
        const tbody = document.getElementById('studentTableBody');
        try {
            const res = await adminFetch(`${API_BASE}/api/Student?_=${Date.now()}`, { cache: 'no-store' });
            students = res.ok ? await res.json() : [];
            if (window.setStudentNameLookup) {
                const map = {};
                students.forEach(s => {
                    const r = (s.registerNumber || s.RegisterNumber || '').trim();
                    const n = s.name || s.Name || '';
                    if (r) map[r] = n;
                });
                window.setStudentNameLookup(map);
            }
        } catch (err) {
            console.error(err);
            students = [];
            showToast('error', 'Failed to load students.');
        }
        setEl('studentTabCount', students.length);
        setEl('studentsPageTotal', 'Total: ' + students.length);
        renderStudents(students);
        populateStudentFilterDropdowns();
    }

    function renderStudents(list) {
        const tbody = document.getElementById('studentTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="10" class="table-empty">No students yet.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(s => {
            const id = s.studentId ?? s.StudentId;
            const sName = s.name ?? s.Name ?? '';
            const sReg = s.registerNumber ?? s.RegisterNumber ?? '';
            const cat = s.category ?? s.Category ?? 'UG';
            const active = (s.isActive ?? s.IsActive) !== false;
            const statusBtn = `<button type="button" class="account-toggle-switch ${active ? 'active' : 'inactive'}" data-toggle-id="${id}" data-role="student" title="Status: ${active ? 'Active (ON)' : 'Deactivated (OFF)'}. Click to turn ${active ? 'OFF' : 'ON'}"><span class="toggle-slider"></span><span class="toggle-text">${active ? 'ON' : 'OFF'}</span></button>`;
            return `
            <tr>
                <td>${esc(sName)}</td>
                <td>${window.renderRegHover(sReg, sName)}</td>
                <td><span class="badge-category ${cat === 'PG' ? 'badge-pg' : ''}">${esc(cat)}</span></td>
                <td>${esc(s.department ?? s.Department)}</td>
                <td>${esc(s.section ?? s.Section ?? '-')}</td>
                <td>${esc(s.year ?? s.Year)}</td>
                <td>${esc(s.semester ?? s.Semester)}</td>
                <td>${esc(s.email ?? s.Email ?? '-')}</td>
                <td>${statusBtn}</td>
                <td>
                    <div class="row-actions">
                        <button class="row-btn edit-btn" title="Edit" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        <button class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    function populateStudentFilterDropdowns() {
        const depts = [...new Set(students.map(s => (s.department ?? s.Department ?? '').trim()).filter(Boolean))].sort();
        const secs  = [...new Set(students.map(s => (s.section ?? s.Section ?? '').trim()).filter(Boolean))].sort();
        const deptSel = document.getElementById('studentDeptFilter');
        const secSel  = document.getElementById('studentSectionFilter');
        if (deptSel) {
            const prev = deptSel.value;
            deptSel.innerHTML = '<option value="">All Depts</option>' + depts.map(d => `<option value="${d}">${d}</option>`).join('');
            if (prev) deptSel.value = prev;
        }
        if (secSel) {
            const prev = secSel.value;
            secSel.innerHTML = '<option value="">All Sections</option>' + secs.map(s => `<option value="${s}">Sec ${s}</option>`).join('');
            if (prev) secSel.value = prev;
        }
    }

    function applyStudentFilters() {
        const q    = (document.getElementById('studentSearch')?.value ?? '').trim().toLowerCase();
        const cat  = (document.getElementById('studentCategoryFilter')?.value ?? '').trim().toUpperCase();
        const dept = (document.getElementById('studentDeptFilter')?.value ?? '').trim().toLowerCase();
        const year = (document.getElementById('studentYearFilter')?.value ?? '').trim();
        const sec  = (document.getElementById('studentSectionFilter')?.value ?? '').trim().toLowerCase();
        let list = students;
        if (q)    list = list.filter(s => (s.name ?? s.Name ?? '').toLowerCase().includes(q) || (s.registerNumber ?? s.RegisterNumber ?? '').toLowerCase().includes(q) || (s.email ?? s.Email ?? '').toLowerCase().includes(q));
        if (cat)  list = list.filter(s => (s.category ?? s.Category ?? 'UG').toUpperCase() === cat);
        if (dept) list = list.filter(s => (s.department ?? s.Department ?? '').trim().toLowerCase() === dept);
        if (year) list = list.filter(s => String(s.year ?? s.Year ?? '') === year);
        if (sec)  list = list.filter(s => (s.section ?? s.Section ?? '').trim().toLowerCase() === sec);
        renderStudents(list);
    }

    document.getElementById('studentSearch')?.addEventListener('input', applyStudentFilters);
    document.getElementById('studentCategoryFilter')?.addEventListener('change', applyStudentFilters);
    document.getElementById('studentDeptFilter')?.addEventListener('change', applyStudentFilters);
    document.getElementById('studentYearFilter')?.addEventListener('change', applyStudentFilters);
    document.getElementById('studentSectionFilter')?.addEventListener('change', applyStudentFilters);

    document.getElementById('studentTableBody')?.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('[data-toggle-id]');
        if (toggleBtn) {
            toggleAccountStatus('student', toggleBtn.dataset.toggleId);
            return;
        }

        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const student = students.find(s => String(s.studentId ?? s.StudentId) === String(id));
        if (!student) return;

        if (e.target.closest('.delete-btn')) {
            askDelete('student', id, `student "${student.name ?? student.Name}"`);
            return;
        }
        if (e.target.closest('.edit-btn')) {
            fillStudentForm(student);
        }
    });

    // ── User Modals Helper ──
    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add('active');
    }
    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove('active');
    }

    // Escape key closes any active modal
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
        }
    });

    // Student Modal Controls
    const studentModalOverlay = document.getElementById('studentModalOverlay');
    const openAddStudentModalBtn = document.getElementById('openAddStudentModalBtn');
    const studentModalCloseBtn = document.getElementById('studentModalCloseBtn');
    const studentCancelBtn = document.getElementById('studentCancelBtn');
    const studentModalTitle = document.getElementById('studentModalTitle');

    openAddStudentModalBtn?.addEventListener('click', () => {
        studentForm?.reset();
        studentIdEl.value = '';
        const catEl = document.getElementById('studentCategory');
        if (catEl) catEl.value = 'UG';
        const studentPasswordHint = document.getElementById('studentPasswordHint');
        if (studentPasswordHint) studentPasswordHint.textContent = '(required for new student)';
        studentSubmitBtn.textContent = 'Add Student';
        if (studentModalTitle) studentModalTitle.textContent = 'Add Student';
        openModal('studentModalOverlay');
    });

    studentModalCloseBtn?.addEventListener('click', () => closeModal('studentModalOverlay'));
    studentCancelBtn?.addEventListener('click', () => closeModal('studentModalOverlay'));
    studentModalOverlay?.addEventListener('click', (e) => {
        if (e.target === studentModalOverlay) closeModal('studentModalOverlay');
    });

    function fillStudentForm(s) {
        studentIdEl.value = s.studentId ?? s.StudentId ?? '';
        document.getElementById('studentName').value = s.name ?? s.Name ?? '';
        document.getElementById('studentRegNo').value = s.registerNumber ?? s.RegisterNumber ?? '';
        const catEl = document.getElementById('studentCategory');
        if (catEl) catEl.value = s.category ?? s.Category ?? 'UG';
        document.getElementById('studentDept').value = s.department ?? s.Department ?? '';
        document.getElementById('studentSection').value = s.section ?? s.Section ?? '';
        document.getElementById('studentYear').value = s.year ?? s.Year ?? '';
        document.getElementById('studentSemester').value = s.semester ?? s.Semester ?? '';
        const dob = s.dob ?? s.dOB ?? s.DOB ?? '';
        document.getElementById('studentDob').value = dob ? String(dob).slice(0, 10) : '';
        document.getElementById('studentEmail').value = s.email ?? s.Email ?? '';
        document.getElementById('studentPassword').value = ''; // never prefill a password
        const studentPasswordHint = document.getElementById('studentPasswordHint');
        if (studentPasswordHint) studentPasswordHint.textContent = '(leave blank to keep existing)';
        studentSubmitBtn.textContent = 'Update Student';
        if (studentModalTitle) studentModalTitle.textContent = 'Edit Student';
        openModal('studentModalOverlay');
    }

    document.getElementById('studentResetBtn')?.addEventListener('click', () => {
        studentForm.reset();
        studentIdEl.value = '';
        const catEl = document.getElementById('studentCategory');
        if (catEl) catEl.value = 'UG';
        const studentPasswordHint = document.getElementById('studentPasswordHint');
        if (studentPasswordHint) studentPasswordHint.textContent = '(required for new student)';
        studentSubmitBtn.textContent = 'Add Student';
    });

    studentForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = studentIdEl.value;
        const isEdit = !!id;

        const payload = {
            name: document.getElementById('studentName').value.trim(),
            registerNumber: document.getElementById('studentRegNo').value.trim(),
            category: document.getElementById('studentCategory')?.value || 'UG',
            department: document.getElementById('studentDept').value.trim(),
            section: document.getElementById('studentSection').value.trim(),
            year: parseInt(document.getElementById('studentYear').value, 10),
            semester: parseInt(document.getElementById('studentSemester').value, 10),
            dob: document.getElementById('studentDob').value || null,
            email: document.getElementById('studentEmail').value.trim(),
            password: document.getElementById('studentPassword').value
        };

        if (!payload.name || !payload.registerNumber || !payload.department || !payload.year || !payload.semester) {
            showToast('error', 'Please fill all required fields.');
            return;
        }
        if (!isEdit && !payload.password) {
            showToast('error', 'Password is required for a new student.');
            return;
        }

        studentSubmitBtn.disabled = true;
        try {
            let res;
            if (isEdit) {
                const body = { ...payload, studentId: parseInt(id, 10) };
                if (!body.password) delete body.password;
                res = await adminFetch(`${API_BASE}/api/Student/${id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
            } else {
                res = await adminFetch(`${API_BASE}/api/Student`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            }
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                showToast('error', text || 'Could not save student.');
                return;
            }
            showToast('success', isEdit ? 'Student updated.' : 'Student added.');
            closeModal('studentModalOverlay');
            studentForm.reset();
            studentIdEl.value = '';
            const catEl = document.getElementById('studentCategory');
            if (catEl) catEl.value = 'UG';
            const studentPasswordHint = document.getElementById('studentPasswordHint');
            if (studentPasswordHint) studentPasswordHint.textContent = '(required for new student)';
            studentSubmitBtn.textContent = 'Add Student';
            staffAssignmentOptionsLoaded = false;
            loadStudents();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error — could not save student.');
        } finally {
            studentSubmitBtn.disabled = false;
        }
    });

    // ============================================
    // STAFF  (backend route is "api/Faculty")
    // ============================================
    const staffForm = document.getElementById('staffForm');
    const staffIdEl = document.getElementById('staffId');
    const staffSubmitBtn = document.getElementById('staffSubmitBtn');

    async function loadStaff() {
        try {
            const res = await adminFetch(`${API_BASE}/api/Faculty?_=${Date.now()}`, { cache: 'no-store' });
            staff = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            staff = [];
            showToast('error', 'Failed to load staff.');
        }
        setEl('staffTabCount', staff.length);
        setEl('staffPageTotal', 'Total: ' + staff.length);
        renderStaff(staff);
        populateStaffFilterDropdowns();
    }

    function renderStaff(list) {
        const tbody = document.getElementById('staffTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="10" class="table-empty">No staff yet.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(s => {
            const id = s.staffId ?? s.StaffId;
            const cat = s.category ?? s.Category ?? 'UG';
            const active = (s.isActive ?? s.IsActive) !== false;
            const roleVal = (s.staffRole ?? s.StaffRole ?? '').trim();
            const compTypeName = s.competitionTypeName ?? s.CompetitionTypeName ?? '';
            const isDualRole = roleVal === 'Class & Event Coordinator';
            const isEventOnly = roleVal === 'Event Coordinator';
            const hasClass = !isEventOnly;
            const hasEvent = isEventOnly || isDualRole;
            const roleDisplay = isDualRole
                ? `<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                        <span class="staff-role-badge role-class">Class Coordinator</span>
                        <span class="staff-role-badge role-event">Event Coordinator</span>
                        ${compTypeName ? `<div class="staff-assignment-sub"><span class="competition-type-pill">${esc(compTypeName)}</span></div>` : ''}
                   </div>`
                : (hasEvent
                    ? `<span class="staff-role-badge role-event">Event Coordinator</span>${compTypeName ? `<div class="staff-assignment-sub"><span class="competition-type-pill">${esc(compTypeName)}</span></div>` : ''}`
                    : `<span class="staff-role-badge role-class">Class Coordinator</span>`);
            const secCell = hasClass ? esc(s.section ?? s.Section ?? '-') : '-';
            const yearCell = hasClass ? esc(s.year ?? s.Year ?? '-') : '-';
            const statusBtn = `<button type="button" class="account-toggle-switch ${active ? 'active' : 'inactive'}" data-toggle-id="${id}" data-role="staff" title="Status: ${active ? 'Active (ON)' : 'Deactivated (OFF)'}. Click to turn ${active ? 'OFF' : 'ON'}"><span class="toggle-slider"></span><span class="toggle-text">${active ? 'ON' : 'OFF'}</span></button>`;
            return `
            <tr>
                <td>${esc(s.name ?? s.Name)}</td>
                <td>${esc(s.rollNumber ?? s.RollNumber)}</td>
                <td>${roleDisplay}</td>
                <td><span class="badge-category ${cat === 'PG' ? 'badge-pg' : ''}">${esc(cat)}</span></td>
                <td>${esc(s.department ?? s.Department)}</td>
                <td>${secCell}</td>
                <td>${yearCell}</td>
                <td>${esc(s.email ?? s.Email)}</td>
                <td>${statusBtn}</td>
                <td>
                    <div class="row-actions">
                        <button class="row-btn edit-btn" title="Edit" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        <button class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    function populateStaffFilterDropdowns() {
        const depts = [...new Set(staff.map(s => (s.department ?? s.Department ?? '').trim()).filter(Boolean))].sort();
        const deptSel = document.getElementById('staffDeptFilter');
        if (deptSel) {
            const prev = deptSel.value;
            deptSel.innerHTML = '<option value="">All Depts</option>' + depts.map(d => `<option value="${d}">${d}</option>`).join('');
            if (prev) deptSel.value = prev;
        }
    }

    function applyStaffFilters() {
        const q    = (document.getElementById('staffSearch')?.value ?? '').trim().toLowerCase();
        const cat  = (document.getElementById('staffCategoryFilter')?.value ?? '').trim().toUpperCase();
        const dept = (document.getElementById('staffDeptFilter')?.value ?? '').trim().toLowerCase();
        const year = (document.getElementById('staffYearFilter')?.value ?? '').trim();
        let list = staff;
        if (q)    list = list.filter(s =>
            (s.name ?? s.Name ?? '').toLowerCase().includes(q) ||
            (s.rollNumber ?? s.RollNumber ?? '').toLowerCase().includes(q) ||
            (s.email ?? s.Email ?? '').toLowerCase().includes(q) ||
            (s.staffRole ?? s.StaffRole ?? '').toLowerCase().includes(q) ||
            (s.competitionTypeName ?? s.CompetitionTypeName ?? '').toLowerCase().includes(q)
        );
        if (cat)  list = list.filter(s => (s.category ?? s.Category ?? 'UG').toUpperCase() === cat);
        if (dept) list = list.filter(s => (s.department ?? s.Department ?? '').trim().toLowerCase() === dept);
        if (year) list = list.filter(s => String(s.year ?? s.Year ?? '') === year);
        renderStaff(list);
    }

    document.getElementById('staffSearch')?.addEventListener('input', applyStaffFilters);
    document.getElementById('staffCategoryFilter')?.addEventListener('change', applyStaffFilters);
    document.getElementById('staffDeptFilter')?.addEventListener('change', applyStaffFilters);
    document.getElementById('staffYearFilter')?.addEventListener('change', applyStaffFilters);

    document.getElementById('staffTableBody')?.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('[data-toggle-id]');
        if (toggleBtn) {
            toggleAccountStatus('staff', toggleBtn.dataset.toggleId);
            return;
        }

        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const member = staff.find(s => String(s.staffId ?? s.StaffId) === String(id));
        if (!member) return;

        if (e.target.closest('.delete-btn')) {
            askDelete('staff', id, `staff member "${member.name ?? member.Name}"`);
            return;
        }
        if (e.target.closest('.edit-btn')) {
            fillStaffForm(member);
        }
    });

    // Staff Modal Controls
    const staffModalOverlay = document.getElementById('staffModalOverlay');
    const openAddStaffModalBtn = document.getElementById('openAddStaffModalBtn');
    const staffModalCloseBtn = document.getElementById('staffModalCloseBtn');
    const staffCancelBtn = document.getElementById('staffCancelBtn');
    const staffModalTitle = document.getElementById('staffModalTitle');

    async function ensureStaffAssignmentOptions(force = false) {
        if (staffAssignmentOptionsLoaded && !force) {
            return staffAssignmentOptions;
        }
        if (staffAssignmentOptionsPromise && !force) {
            return staffAssignmentOptionsPromise;
        }
        staffAssignmentOptionsPromise = (async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/Admin/StaffAssignmentOptions?_=${Date.now()}`, { cache: 'no-store' });
                if (res.ok) {
                    const data = await res.json();
                    staffAssignmentOptions = {
                        sections: Array.isArray(data.sections) ? data.sections : [],
                        years: Array.isArray(data.years) ? data.years : []
                    };
                    staffAssignmentOptionsLoaded = true;
                }
            } catch (err) {
                console.error(err);
            } finally {
                staffAssignmentOptionsPromise = null;
            }
            return staffAssignmentOptions;
        })();
        return staffAssignmentOptionsPromise;
    }

    function populateStaffClassOptions(selectedSection = '', selectedYear = '') {
        const secSel = document.getElementById('staffSection');
        const yrSel = document.getElementById('staffYear');

        const sectionMap = new Map();
        (staffAssignmentOptions.sections || []).forEach(sec => {
            const clean = String(sec || '').trim();
            if (clean && !sectionMap.has(clean.toLowerCase())) sectionMap.set(clean.toLowerCase(), clean);
        });
        [...students, ...staff].forEach(item => {
            const clean = String(item.section ?? item.Section ?? '').trim();
            if (clean && !sectionMap.has(clean.toLowerCase())) sectionMap.set(clean.toLowerCase(), clean);
        });
        const cleanSelectedSec = String(selectedSection || '').trim();
        if (cleanSelectedSec && !sectionMap.has(cleanSelectedSec.toLowerCase())) {
            sectionMap.set(cleanSelectedSec.toLowerCase(), cleanSelectedSec);
        }
        const sortedSections = [...sectionMap.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

        if (secSel) {
            const prevSec = cleanSelectedSec || secSel.value || '';
            secSel.innerHTML = sortedSections.length
                ? '<option value="">Select section...</option>' + sortedSections.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')
                : '<option value="">No sections available</option>';
            if (prevSec) {
                const matched = sortedSections.find(s => s.toLowerCase() === prevSec.toLowerCase());
                secSel.value = matched || prevSec;
            }
        }

        const yearSet = new Set();
        (staffAssignmentOptions.years || []).forEach(y => {
            const num = parseInt(y, 10);
            if (!Number.isNaN(num) && num > 0) yearSet.add(num);
        });
        [...students, ...staff].forEach(item => {
            const num = parseInt(item.year ?? item.Year ?? '', 10);
            if (!Number.isNaN(num) && num > 0) yearSet.add(num);
        });
        if (typeof academicSemestersList !== 'undefined' && Array.isArray(academicSemestersList)) {
            academicSemestersList.forEach(sem => {
                const num = parseInt(sem.year ?? sem.Year ?? '', 10);
                if (!Number.isNaN(num) && num > 0) yearSet.add(num);
            });
        }
        const cleanSelectedYear = selectedYear ? parseInt(selectedYear, 10) : NaN;
        if (!Number.isNaN(cleanSelectedYear) && cleanSelectedYear > 0) yearSet.add(cleanSelectedYear);
        const sortedYears = [...yearSet].sort((a, b) => a - b);

        if (yrSel) {
            const prevYr = !Number.isNaN(cleanSelectedYear) ? String(cleanSelectedYear) : (yrSel.value || '');
            yrSel.innerHTML = sortedYears.length
                ? '<option value="">Select year...</option>' + sortedYears.map(y => `<option value="${y}">Year ${y}</option>`).join('')
                : '<option value="">No years available</option>';
            if (prevYr) yrSel.value = prevYr;
        }
    }

    async function updateStaffRoleFields(preserveValues = false) {
        const roleSel = document.getElementById('staffRole');
        const classFields = document.getElementById('staffClassCoordinatorFields');
        const eventFields = document.getElementById('staffEventCoordinatorFields');
        const secSel = document.getElementById('staffSection');
        const yrSel = document.getElementById('staffYear');
        const compSel = document.getElementById('staffCompetitionType');
        const role = roleSel?.value || 'Class Coordinator';

        const showClass = role === 'Class Coordinator' || role === 'Class & Event Coordinator';
        const showEvent = role === 'Event Coordinator' || role === 'Class & Event Coordinator';

        if (classFields) classFields.style.display = showClass ? '' : 'none';
        if (eventFields) eventFields.style.display = showEvent ? '' : 'none';

        if (!preserveValues) {
            if (!showClass) {
                if (secSel) secSel.value = '';
                if (yrSel) yrSel.value = '';
            }
            if (!showEvent && compSel) {
                compSel.value = '';
            }
        }

        const tasks = [];
        if (showEvent) tasks.push(ensureCompetitionTypes());
        if (showClass) {
            tasks.push(ensureStaffAssignmentOptions().then(() => {
                populateStaffClassOptions(preserveValues ? (secSel?.value || '') : '', preserveValues ? (yrSel?.value || '') : '');
            }));
        }
        await Promise.all(tasks);
    }

    document.getElementById('staffRole')?.addEventListener('change', () => {
        updateStaffRoleFields(false);
    });

    openAddStaffModalBtn?.addEventListener('click', async () => {
        staffForm?.reset();
        staffIdEl.value = '';
        const catEl = document.getElementById('staffCategory');
        if (catEl) catEl.value = 'UG';
        const roleEl = document.getElementById('staffRole');
        if (roleEl) roleEl.value = 'Class Coordinator';
        const staffPasswordHint = document.getElementById('staffPasswordHint');
        if (staffPasswordHint) staffPasswordHint.textContent = '(required for new staff)';
        staffSubmitBtn.textContent = 'Add Staff';
        if (staffModalTitle) staffModalTitle.textContent = 'Add Staff';
        const previewDiv = document.getElementById('staffCurrentSignaturePreview');
        if (previewDiv) previewDiv.style.display = 'none';
        openModal('staffModalOverlay');
        await updateStaffRoleFields(false);
    });

    staffModalCloseBtn?.addEventListener('click', () => closeModal('staffModalOverlay'));
    staffCancelBtn?.addEventListener('click', () => closeModal('staffModalOverlay'));
    staffModalOverlay?.addEventListener('click', (e) => {
        if (e.target === staffModalOverlay) closeModal('staffModalOverlay');
    });

    async function fillStaffForm(s) {
        staffIdEl.value = s.staffId ?? s.StaffId ?? '';
        document.getElementById('staffName').value = s.name ?? s.Name ?? '';
        document.getElementById('staffRollNumber').value = s.rollNumber ?? s.RollNumber ?? '';
        const catEl = document.getElementById('staffCategory');
        if (catEl) catEl.value = s.category ?? s.Category ?? 'UG';
        document.getElementById('staffDept').value = s.department ?? s.Department ?? '';
        const existingRole = (s.staffRole ?? s.StaffRole ?? 'Class Coordinator').trim();
        const roleEl = document.getElementById('staffRole');
        if (roleEl) {
            roleEl.value = (existingRole === 'Event Coordinator' || existingRole === 'Class & Event Coordinator')
                ? existingRole
                : 'Class Coordinator';
        }
        document.getElementById('staffEmail').value = s.email ?? s.Email ?? '';
        document.getElementById('staffPassword').value = '';
        const staffPasswordHint = document.getElementById('staffPasswordHint');
        if (staffPasswordHint) staffPasswordHint.textContent = '(leave blank to keep existing)';
        staffSubmitBtn.textContent = 'Update Staff';
        if (staffModalTitle) staffModalTitle.textContent = 'Edit Staff';

        await updateStaffRoleFields(false);
        const curRole = roleEl?.value || 'Class Coordinator';
        if (curRole === 'Event Coordinator' || curRole === 'Class & Event Coordinator') {
            const compSel = document.getElementById('staffCompetitionType');
            const compId = s.competitionTypeId ?? s.CompetitionTypeId ?? '';
            if (compSel && compId) compSel.value = String(compId);
        }
        if (curRole === 'Class Coordinator' || curRole === 'Class & Event Coordinator') {
            const existingSec = s.section ?? s.Section ?? '';
            const existingYear = s.year ?? s.Year ?? '';
            populateStaffClassOptions(existingSec, existingYear);
            const secSel = document.getElementById('staffSection');
            const yrSel = document.getElementById('staffYear');
            if (secSel && existingSec) secSel.value = existingSec;
            if (yrSel && existingYear) yrSel.value = String(existingYear);
        }

        // Show current signature preview if one exists
        const sigUrl = s.signatureUrl ?? s.DigitalSignature ?? null;
        const previewDiv = document.getElementById('staffCurrentSignaturePreview');
        const previewImg = document.getElementById('staffCurrentSignatureImg');
        const sigFile = document.getElementById('staffSignatureFile');
        if (sigUrl && previewDiv && previewImg) {
            previewImg.src = resolveSigUrl(sigUrl);
            previewDiv.style.display = 'block';
            previewImg.onerror = () => {
                previewDiv.style.display = 'none';
            };
        } else if (previewDiv) {
            previewDiv.style.display = 'none';
        }
        if (sigFile) sigFile.value = '';

        openModal('staffModalOverlay');
    }

    document.getElementById('staffSignatureFile')?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        const previewDiv = document.getElementById('staffCurrentSignaturePreview');
        const previewImg = document.getElementById('staffCurrentSignatureImg');
        if (file && previewDiv && previewImg) {
            const reader = new FileReader();
            reader.onload = (ev) => {
                previewImg.src = ev.target.result;
                previewDiv.style.display = 'block';
            };
            reader.readAsDataURL(file);
        }
    });

    document.getElementById('staffRemoveSignatureBtn')?.addEventListener('click', async () => {
        const id = staffIdEl.value;
        if (!id) return;
        // To remove, we cannot delete via API in this version — just clear the preview to indicate no new upload
        // (Backend will not delete the file without explicit delete endpoint)
        const previewDiv = document.getElementById('staffCurrentSignaturePreview');
        if (previewDiv) previewDiv.style.display = 'none';
        showToast('info', 'Signature preview cleared. Upload a new signature to replace it.');
    });

    document.getElementById('staffResetBtn')?.addEventListener('click', () => {
        staffForm.reset();
        staffIdEl.value = '';
        const catEl = document.getElementById('staffCategory');
        if (catEl) catEl.value = 'UG';
        const roleEl = document.getElementById('staffRole');
        if (roleEl) roleEl.value = 'Class Coordinator';
        updateStaffRoleFields(false);
        const staffPasswordHint = document.getElementById('staffPasswordHint');
        if (staffPasswordHint) staffPasswordHint.textContent = '(required for new staff)';
        staffSubmitBtn.textContent = 'Add Staff';
        const previewDiv = document.getElementById('staffCurrentSignaturePreview');
        if (previewDiv) previewDiv.style.display = 'none';
    });

    staffForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = staffIdEl.value;
        const isEdit = !!id;

        const staffRole = document.getElementById('staffRole')?.value || 'Class Coordinator';
        const hasClassRole = staffRole === 'Class Coordinator' || staffRole === 'Class & Event Coordinator';
        const hasEventRole = staffRole === 'Event Coordinator' || staffRole === 'Class & Event Coordinator';
        const secVal = (document.getElementById('staffSection')?.value || '').trim();
        const yearVal = document.getElementById('staffYear')?.value || '';
        const compTypeVal = document.getElementById('staffCompetitionType')?.value || '';

        const payload = {
            name: document.getElementById('staffName').value.trim(),
            rollNumber: document.getElementById('staffRollNumber').value.trim(),
            category: document.getElementById('staffCategory')?.value || 'UG',
            department: document.getElementById('staffDept').value.trim(),
            staffRole: staffRole,
            section: hasClassRole ? secVal : null,
            year: hasClassRole ? (yearVal ? parseInt(yearVal, 10) : null) : null,
            competitionTypeId: hasEventRole ? (compTypeVal ? parseInt(compTypeVal, 10) : null) : null,
            email: document.getElementById('staffEmail').value.trim(),
            password: document.getElementById('staffPassword').value
        };

        if (!payload.name || !payload.rollNumber || !payload.department || !payload.email) {
            showToast('error', 'Please fill all required fields.');
            return;
        }
        if (!isEdit && !payload.password) {
            showToast('error', 'Password is required for a new staff member.');
            return;
        }
        if (hasClassRole) {
            if (!payload.section || !payload.year) {
                showToast('error', 'Please select both Section and Year for Class Coordinator.');
                return;
            }
        }
        if (hasEventRole) {
            if (!competitionTypes.length) {
                showToast('error', 'No competition types available. Please add a competition type in Settings → Event Type.');
                return;
            }
            if (!payload.competitionTypeId) {
                showToast('error', 'Please select a Competition Type for Event Coordinator.');
                document.getElementById('staffCompetitionType')?.focus();
                return;
            }
        }

        staffSubmitBtn.disabled = true;
        try {
            let res;
            let savedId = id ? parseInt(id, 10) : null;
            if (isEdit) {
                const body = { ...payload, staffId: parseInt(id, 10) };
                if (!body.password) delete body.password;
                // UpdateStaff is a plain PUT api/Faculty (no id in the URL) — id lives in the body
                res = await adminFetch(`${API_BASE}/api/Faculty`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
            } else {
                res = await adminFetch(`${API_BASE}/api/Faculty`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            }
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                let msg = 'Could not save staff.';
                try { const p = JSON.parse(text); if (p.message) msg = p.message; } catch { if (text && text.length < 180) msg = text; }
                showToast('error', msg);
                return;
            }
            const saved = await res.json().catch(() => null);
            savedId = saved?.staffId ?? saved?.StaffId ?? savedId;

            // Upload signature if a file was selected
            const sigFile = document.getElementById('staffSignatureFile');
            if (sigFile?.files?.length && savedId) {
                const formData = new FormData();
                formData.append('signature', sigFile.files[0]);
                const sigRes = await adminFetch(`${API_BASE}/api/Faculty/${savedId}/UploadSignature`, {
                    method: 'POST',
                    body: formData
                });
                if (!sigRes.ok) {
                    const sigText = await sigRes.text().catch(() => '');
                    showToast('warning', `Staff saved but signature upload failed: ${sigText || 'Unknown error'}`);
                } else {
                    showToast('success', isEdit ? 'Staff updated with new signature.' : 'Staff added with signature.');
                }
            } else {
                showToast('success', isEdit ? 'Staff updated.' : 'Staff added.');
            }

            closeModal('staffModalOverlay');
            staffForm.reset();
            staffIdEl.value = '';
            const catEl = document.getElementById('staffCategory');
            if (catEl) catEl.value = 'UG';
            const roleEl = document.getElementById('staffRole');
            if (roleEl) roleEl.value = 'Class Coordinator';
            updateStaffRoleFields(false);
            const staffPasswordHint = document.getElementById('staffPasswordHint');
            if (staffPasswordHint) staffPasswordHint.textContent = '(required for new staff)';
            staffSubmitBtn.textContent = 'Add Staff';
            const previewDiv = document.getElementById('staffCurrentSignaturePreview');
            if (previewDiv) previewDiv.style.display = 'none';
            staffAssignmentOptionsLoaded = false;
            competitionTypesLoaded = false;
            loadStaff();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error — could not save staff.');
        } finally {
            staffSubmitBtn.disabled = false;
        }
    });

    // ============================================
    // HOD
    // ============================================
    const hodForm = document.getElementById('hodForm');
    const hodIdEl = document.getElementById('hodId');
    const hodSubmitBtn = document.getElementById('hodSubmitBtn');

    // HOD Modal Controls
    const hodModalOverlay = document.getElementById('hodModalOverlay');
    const openAddHodModalBtn = document.getElementById('openAddHodModalBtn');
    const hodModalCloseBtn = document.getElementById('hodModalCloseBtn');
    const hodCancelBtn = document.getElementById('hodCancelBtn');
    const hodModalTitle = document.getElementById('hodModalTitle');

    openAddHodModalBtn?.addEventListener('click', () => {
        hodForm?.reset();
        hodIdEl.value = '';
        const catEl = document.getElementById('hodCategory');
        if (catEl) catEl.value = 'UG';
        const hodPasswordHint = document.getElementById('hodPasswordHint');
        if (hodPasswordHint) hodPasswordHint.textContent = '(required for new HOD)';
        hodSubmitBtn.textContent = 'Add HOD';
        if (hodModalTitle) hodModalTitle.textContent = 'Add HOD';
        const previewDiv = document.getElementById('hodCurrentSignaturePreview');
        if (previewDiv) previewDiv.style.display = 'none';
        openModal('hodModalOverlay');
    });

    hodModalCloseBtn?.addEventListener('click', () => closeModal('hodModalOverlay'));
    hodCancelBtn?.addEventListener('click', () => closeModal('hodModalOverlay'));
    hodModalOverlay?.addEventListener('click', (e) => {
        if (e.target === hodModalOverlay) closeModal('hodModalOverlay');
    });

    async function loadHods() {
        try {
            const res = await adminFetch(`${API_BASE}/api/Hod?_=${Date.now()}`, { cache: 'no-store' });
            hods = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            hods = [];
            showToast('error', 'Failed to load HODs.');
        }
        setEl('hodTabCount', hods.length);
        setEl('hodsPageTotal', 'Total: ' + hods.length);
        renderHods(hods);
        populateHodFilterDropdowns();
    }

    function renderHods(list) {
        const tbody = document.getElementById('hodTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="table-empty">No HODs yet.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(h => {
            const id = h.hodId ?? h.HodId;
            const cat = h.category ?? h.Category ?? 'UG';
            const active = (h.isActive ?? h.IsActive) !== false;
            const statusBtn = `<button type="button" class="account-toggle-switch ${active ? 'active' : 'inactive'}" data-toggle-id="${id}" data-role="hod" title="Status: ${active ? 'Active (ON)' : 'Deactivated (OFF)'}. Click to turn ${active ? 'OFF' : 'ON'}"><span class="toggle-slider"></span><span class="toggle-text">${active ? 'ON' : 'OFF'}</span></button>`;
            return `
            <tr>
                <td>${esc(h.name ?? h.Name)}</td>
                <td>${esc(h.rollNumber ?? h.RollNumber ?? '-')}</td>
                <td><span class="badge-category ${cat === 'PG' ? 'badge-pg' : ''}">${esc(cat)}</span></td>
                <td>${esc(h.department ?? h.Department)}</td>
                <td>${esc(h.email ?? h.Email ?? '-')}</td>
                <td>${statusBtn}</td>
                <td>
                    <div class="row-actions">
                        <button class="row-btn edit-btn" title="Edit" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        <button class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    function populateHodFilterDropdowns() {
        const depts = [...new Set(hods.map(h => (h.department ?? h.Department ?? '').trim()).filter(Boolean))].sort();
        const deptSel = document.getElementById('hodDeptFilter');
        if (deptSel) {
            const prev = deptSel.value;
            deptSel.innerHTML = '<option value="">All Depts</option>' + depts.map(d => `<option value="${d}">${d}</option>`).join('');
            if (prev) deptSel.value = prev;
        }
    }

    function applyHodFilters() {
        const q    = (document.getElementById('hodSearch')?.value ?? '').trim().toLowerCase();
        const cat  = (document.getElementById('hodCategoryFilter')?.value ?? '').trim().toUpperCase();
        const dept = (document.getElementById('hodDeptFilter')?.value ?? '').trim().toLowerCase();
        let list = hods;
        if (q)    list = list.filter(h => (h.name ?? h.Name ?? '').toLowerCase().includes(q) || (h.rollNumber ?? h.RollNumber ?? '').toLowerCase().includes(q) || (h.email ?? h.Email ?? '').toLowerCase().includes(q));
        if (cat)  list = list.filter(h => (h.category ?? h.Category ?? 'UG').toUpperCase() === cat);
        if (dept) list = list.filter(h => (h.department ?? h.Department ?? '').trim().toLowerCase() === dept);
        renderHods(list);
    }

    document.getElementById('hodSearch')?.addEventListener('input', applyHodFilters);
    document.getElementById('hodCategoryFilter')?.addEventListener('change', applyHodFilters);
    document.getElementById('hodDeptFilter')?.addEventListener('change', applyHodFilters);

    document.getElementById('hodTableBody')?.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('[data-toggle-id]');
        if (toggleBtn) {
            toggleAccountStatus('hod', toggleBtn.dataset.toggleId);
            return;
        }

        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const hod = hods.find(h => String(h.hodId ?? h.HodId) === String(id));
        if (!hod) return;

        if (e.target.closest('.delete-btn')) {
            askDelete('hod', id, `HOD "${hod.name ?? hod.Name}"`);
            return;
        }
        if (e.target.closest('.edit-btn')) {
            fillHodForm(hod);
        }
    });

    function fillHodForm(h) {
        hodIdEl.value = h.hodId ?? h.HodId ?? '';
        document.getElementById('hodName').value = h.name ?? h.Name ?? '';
        document.getElementById('hodRollNumber').value = h.rollNumber ?? h.RollNumber ?? '';
        const catEl = document.getElementById('hodCategory');
        if (catEl) catEl.value = h.category ?? h.Category ?? 'UG';
        document.getElementById('hodDeptInput').value = h.department ?? h.Department ?? '';
        document.getElementById('hodEmail').value = h.email ?? h.Email ?? '';
        document.getElementById('hodPassword').value = '';
        const hodPasswordHint = document.getElementById('hodPasswordHint');
        if (hodPasswordHint) hodPasswordHint.textContent = '(leave blank to keep existing)';
        hodSubmitBtn.textContent = 'Update HOD';
        if (hodModalTitle) hodModalTitle.textContent = 'Edit HOD';

        // Show current signature preview if one exists
        const sigUrl = h.signatureUrl ?? h.DigitalSignature ?? null;
        const previewDiv = document.getElementById('hodCurrentSignaturePreview');
        const previewImg = document.getElementById('hodCurrentSignatureImg');
        const sigFile = document.getElementById('hodSignatureFile');
        if (sigUrl && previewDiv && previewImg) {
            previewImg.src = resolveSigUrl(sigUrl);
            previewDiv.style.display = 'block';
            previewImg.onerror = () => {
                previewDiv.style.display = 'none';
            };
        } else if (previewDiv) {
            previewDiv.style.display = 'none';
        }
        if (sigFile) sigFile.value = '';

        openModal('hodModalOverlay');
    }

    document.getElementById('hodSignatureFile')?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        const previewDiv = document.getElementById('hodCurrentSignaturePreview');
        const previewImg = document.getElementById('hodCurrentSignatureImg');
        if (file && previewDiv && previewImg) {
            const reader = new FileReader();
            reader.onload = (ev) => {
                previewImg.src = ev.target.result;
                previewDiv.style.display = 'block';
            };
            reader.readAsDataURL(file);
        }
    });

    document.getElementById('hodRemoveSignatureBtn')?.addEventListener('click', async () => {
        const id = hodIdEl.value;
        if (!id) return;
        const previewDiv = document.getElementById('hodCurrentSignaturePreview');
        if (previewDiv) previewDiv.style.display = 'none';
        showToast('info', 'Signature preview cleared. Upload a new signature to replace it.');
    });

    document.getElementById('hodResetBtn')?.addEventListener('click', () => {
        hodForm.reset();
        hodIdEl.value = '';
        const catEl = document.getElementById('hodCategory');
        if (catEl) catEl.value = 'UG';
        const hodPasswordHint = document.getElementById('hodPasswordHint');
        if (hodPasswordHint) hodPasswordHint.textContent = '(required for new HOD)';
        hodSubmitBtn.textContent = 'Add HOD';
        const previewDiv = document.getElementById('hodCurrentSignaturePreview');
        if (previewDiv) previewDiv.style.display = 'none';
    });

    hodForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = hodIdEl.value;
        const isEdit = !!id;

        const payload = {
            name: document.getElementById('hodName').value.trim(),
            rollNumber: document.getElementById('hodRollNumber').value.trim(),
            category: document.getElementById('hodCategory')?.value || 'UG',
            department: document.getElementById('hodDeptInput').value.trim(),
            email: document.getElementById('hodEmail').value.trim(),
            password: document.getElementById('hodPassword').value
        };

        if (!payload.name || !payload.department || !payload.email) {
            showToast('error', 'Please fill all required fields.');
            return;
        }
        if (!isEdit && !payload.password) {
            showToast('error', 'Password is required for a new HOD.');
            return;
        }

        hodSubmitBtn.disabled = true;
        try {
            let res;
            let savedId = id ? parseInt(id, 10) : null;
            if (isEdit) {
                const body = { ...payload, hodId: parseInt(id, 10) };
                if (!body.password) delete body.password;
                res = await adminFetch(`${API_BASE}/api/Hod`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
            } else {
                res = await adminFetch(`${API_BASE}/api/Hod`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            }
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                showToast('error', text || 'Could not save HOD.');
                return;
            }
            const saved = await res.json().catch(() => null);
            savedId = saved?.hodId ?? saved?.HodId ?? savedId;

            // Upload signature if a file was selected
            const sigFile = document.getElementById('hodSignatureFile');
            if (sigFile?.files?.length && savedId) {
                const formData = new FormData();
                formData.append('signature', sigFile.files[0]);
                const sigRes = await adminFetch(`${API_BASE}/api/Hod/${savedId}/UploadSignature`, {
                    method: 'POST',
                    body: formData
                });
                if (!sigRes.ok) {
                    const sigText = await sigRes.text().catch(() => '');
                    showToast('warning', `HOD saved but signature upload failed: ${sigText || 'Unknown error'}`);
                } else {
                    showToast('success', isEdit ? 'HOD updated with new signature.' : 'HOD added with signature.');
                }
            } else {
                showToast('success', isEdit ? 'HOD updated.' : 'HOD added.');
            }

            closeModal('hodModalOverlay');
            hodForm.reset();
            hodIdEl.value = '';
            const catEl = document.getElementById('hodCategory');
            if (catEl) catEl.value = 'UG';
            const hodPasswordHint = document.getElementById('hodPasswordHint');
            if (hodPasswordHint) hodPasswordHint.textContent = '(required for new HOD)';
            hodSubmitBtn.textContent = 'Add HOD';
            const previewDiv = document.getElementById('hodCurrentSignaturePreview');
            if (previewDiv) previewDiv.style.display = 'none';
            loadHods();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error — could not save HOD.');
        } finally {
            hodSubmitBtn.disabled = false;
        }
    });

    function setEl(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val ?? '';
    }

    // ============================================
    // CONTACT ADMIN REQUESTS
    // ============================================
    let requests = [];

    async function loadRequests() {
        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/ContactRequests?_=${Date.now()}`, { cache: 'no-store' });
            requests = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            requests = [];
            showToast('error', 'Failed to load contact requests.');
        }
        setEl('requestsTabCount', requests.filter(r => !(r.isResolved ?? r.IsResolved)).length);
        setEl('requestsPageTotal', 'Total: ' + requests.length);
        renderRequests(requests);
    }

    function renderRequests(list) {
        const tbody = document.getElementById('requestsTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="table-empty">No requests yet.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(r => {
            const id = r.id ?? r.Id;
            const resolved = r.isResolved ?? r.IsResolved;
            const submitted = r.submittedDate ?? r.SubmittedDate;
            const submittedLabel = submitted ? new Date(submitted).toLocaleString() : '-';
            return `
            <tr>
                <td>${esc(r.registerNumber ?? r.RegisterNumber)}</td>
                <td>${esc(r.role ?? r.Role)}</td>
                <td>${esc(r.dob ?? r.Dob ?? '-')}</td>
                <td class="requests-msg-cell">${esc(r.message ?? r.Message)}</td>
                <td>${esc(submittedLabel)}</td>
                <td><span class="status-pill ${resolved ? 'status-resolved' : 'status-pending'}">${resolved ? 'Resolved' : 'Pending'}</span></td>
                <td>
                    <div class="row-actions">
                        ${!resolved ? `
                        <button class="row-btn resolve-btn" title="Mark resolved" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>
                        </button>` : ''}
                        <button class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('.resolve-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.id;
                try {
                    const res = await adminFetch(`${API_BASE}/api/Admin/ContactRequests/${id}/Resolve`, { method: 'PUT' });
                    if (!res.ok) { showToast('error', 'Could not update request.'); return; }
                    showToast('success', 'Marked as resolved.');
                    loadRequests();
                } catch (err) {
                    console.error(err);
                    showToast('error', 'Network error while updating request.');
                }
            });
        });

        tbody.querySelectorAll('.delete-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                askDelete('request', btn.dataset.id, 'this contact request');
            });
        });
    }

    document.getElementById('requestsSearch')?.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        if (!q) { renderRequests(requests); return; }
        renderRequests(requests.filter(r =>
            (r.registerNumber ?? r.RegisterNumber ?? '').toLowerCase().includes(q) ||
            (r.role ?? r.Role ?? '').toLowerCase().includes(q) ||
            (r.message ?? r.Message ?? '').toLowerCase().includes(q)
        ));
    });

    // ============================================
    // OD REQUESTS MANAGEMENT
    // ============================================
    let odRequests = [];
    let currentOdSubtab = 'pending'; // 'pending' | 'approved' | 'rejected' | 'noaction'
    let pendingUndoId = null;

    function odHasStarted(o) {
        if (!o.fromDate) return false;
        const from = new Date(o.fromDate);
        if (isNaN(from.getTime())) return false;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        from.setHours(0, 0, 0, 0);
        return today >= from;
    }

    function isOdPending(o) {
        const fac = o.facultyStatus || 'Pending';
        const hod = o.hodStatus || 'Pending';
        if (fac === 'Rejected' || hod === 'Rejected' || hod === 'Approved') return false;
        return !odHasStarted(o);
    }

    function isOdApproved(o) {
        return (o.hodStatus === 'Approved');
    }

    function isOdRejected(o) {
        return (o.facultyStatus === 'Rejected' || o.hodStatus === 'Rejected');
    }

    function isOdNoAction(o) {
        const fac = o.facultyStatus || 'Pending';
        const hod = o.hodStatus || 'Pending';
        if (fac === 'Rejected' || hod === 'Rejected' || hod === 'Approved') return false;
        return odHasStarted(o);
    }

    function getFilteredOdList() {
        if (currentOdSubtab === 'pending') return odRequests.filter(isOdPending);
        if (currentOdSubtab === 'approved') return odRequests.filter(isOdApproved);
        if (currentOdSubtab === 'rejected') return odRequests.filter(isOdRejected);
        if (currentOdSubtab === 'noaction') return odRequests.filter(isOdNoAction);
        return odRequests;
    }

    // Sub-tab button event handlers
    document.querySelectorAll('[data-od-subtab]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('[data-od-subtab]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentOdSubtab = btn.dataset.odSubtab;

            const titleEl = document.getElementById('odRequestsListTitle');
            const subEl = document.getElementById('odRequestsListSub');
            if (currentOdSubtab === 'pending') {
                if (titleEl) titleEl.textContent = 'Pending OD Requests';
                if (subEl) subEl.textContent = 'Awaiting decision before the event begins';
            } else if (currentOdSubtab === 'approved') {
                if (titleEl) titleEl.textContent = 'Approved OD Requests';
                if (subEl) subEl.textContent = 'Successfully approved requests';
            } else if (currentOdSubtab === 'rejected') {
                if (titleEl) titleEl.textContent = 'Rejected OD Requests';
                if (subEl) subEl.textContent = 'Requests rejected by Staff or HOD';
            } else if (currentOdSubtab === 'noaction') {
                if (titleEl) titleEl.textContent = 'No Action OD Requests';
                if (subEl) subEl.textContent = 'Decision window closed — event date has started or finished';
            }

            filterAndRenderOdRequests();
        });
    });

    async function loadOdRequests() {
        const tbody = document.getElementById('odRequestsTableBody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="14" class="table-empty">Loading OD requests...</td></tr>';
        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/ODRequests?_=${Date.now()}`, { cache: 'no-store' });
            odRequests = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            odRequests = [];
            showToast('error', 'Failed to load OD requests.');
        }

        updateOdCounts();
        filterAndRenderOdRequests();
    }

    function updateOdCounts() {
        const totalPending = odRequests.filter(isOdPending).length;
        const totalApproved = odRequests.filter(isOdApproved).length;
        const totalRejected = odRequests.filter(isOdRejected).length;
        const totalNoAction = odRequests.filter(isOdNoAction).length;

        setEl('odRequestsTabCount', odRequests.length);
        setEl('odSubtabPendingCount', totalPending);
        setEl('odSubtabApprovedCount', totalApproved);
        setEl('odSubtabRejectedCount', totalRejected);
        setEl('odSubtabNoActionCount', totalNoAction);
    }

    function filterAndRenderOdRequests() {
        const q = (document.getElementById('odRequestsSearch')?.value || '').trim().toLowerCase();
        let list = getFilteredOdList();
        if (q) {
            list = list.filter(o =>
                (o.studentName || '').toLowerCase().includes(q) ||
                (o.registerNumber || '').toLowerCase().includes(q) ||
                (o.department || '').toLowerCase().includes(q) ||
                (o.section || '').toLowerCase().includes(q) ||
                (o.eventName || '').toLowerCase().includes(q) ||
                (o.collegeName || '').toLowerCase().includes(q) ||
                (o.groupName || '').toLowerCase().includes(q) ||
                (o.registerNumbers || '').toLowerCase().includes(q)
            );
        }
        renderOdRequests(list);
    }

    function fmtOdDate(dStr) {
        if (!dStr) return '-';
        const d = new Date(dStr);
        if (isNaN(d.getTime())) return esc(dStr);
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function renderOdRequests(list) {
        const tbody = document.getElementById('odRequestsTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="14" class="table-empty">No OD requests found in this category.</td></tr>';
            return;
        }

        tbody.innerHTML = list.map((item, idx) => {
            const odId = item.odId ?? item.OdId;
            const isGroup = item.isGroupOd ?? false;
            const groupTag = isGroup
                ? `<span class="report-group-pill" style="display:inline-block;padding:2px 8px;border-radius:100px;font-size:0.7rem;font-weight:700;background:rgba(99,102,241,0.15);color:#a5b4fc;border:1px solid rgba(99,102,241,0.3);margin-top:3px;">Group: ${esc(item.groupName || 'Group')}</span>`
                : '';

            let regDisplay = esc(item.registerNumber || '-');
            if (isGroup && item.registerNumbers) {
                regDisplay = `<div><b>${esc(item.registerNumber || '-')}</b></div><div style="font-size:0.72rem;color:var(--surface-400);" title="${esc(item.registerNumbers)}">Members: ${esc(item.registerNumbers)}</div>`;
            }

            const facStatus = item.facultyStatus || 'Pending';
            const hodStatus = item.hodStatus || 'Pending';

            let overallStatus = 'Pending';
            let statusBadgeClass = 'status-pending';
            if (hodStatus === 'Approved') {
                overallStatus = 'Approved';
                statusBadgeClass = 'status-resolved';
            } else if (hodStatus === 'Rejected' || facStatus === 'Rejected') {
                overallStatus = 'Rejected';
                statusBadgeClass = 'status-rejected';
            } else if (facStatus === 'Approved') {
                overallStatus = 'Pending (HOD)';
                statusBadgeClass = 'status-pending';
            } else if (odHasStarted(item)) {
                overallStatus = 'No Action';
                statusBadgeClass = 'status-noaction';
            }

            const canUndo = (facStatus !== 'Pending' || hodStatus !== 'Pending');
            const certStatus = item.certificationStatus || 'Not Submitted';

            return `
            <tr>
                <td style="color:var(--surface-400);font-size:0.78rem;">${idx + 1}</td>
                <td>
                    <div style="font-weight:600;color:white;">${esc(item.studentName || '-')} <span style="font-size:0.75rem;color:var(--surface-400);font-weight:normal;">(${window.formatOdId ? window.formatOdId(odId) : '#' + odId})</span></div>
                    ${groupTag}
                </td>
                <td>${regDisplay}</td>
                <td>${esc(item.department || '-')}</td>
                <td>${esc(item.section || '-')}</td>
                <td>${item.year ? 'Year ' + item.year : '-'}</td>
                <td><b>${esc(item.eventName || '-')}</b></td>
                <td>${esc(item.collegeName || '-')}</td>
                <td><span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:0.72rem;font-weight:600;background:rgba(255,255,255,0.06);">${isGroup ? 'Group OD' : 'Solo OD'}</span></td>
                <td>
                    <div style="font-size:0.78rem;white-space:nowrap;">${fmtOdDate(item.fromDate)} &rarr; ${fmtOdDate(item.toDate)}</div>
                    <div style="font-size:0.72rem;color:var(--surface-400);">${item.numberOfDays || 1} day(s)</div>
                </td>
                <td style="font-size:0.75rem;color:var(--surface-400);white-space:nowrap;">${fmtOdDate(item.appliedDate)}</td>
                <td>
                    <div><span class="status-pill ${statusBadgeClass}">${overallStatus}</span></div>
                    <div style="font-size:0.72rem;color:var(--surface-400);margin-top:3px;">
                        Staff: <b>${esc(facStatus)}</b> | HOD: <b>${esc(hodStatus)}</b>
                    </div>
                </td>
                <td><span style="font-size:0.75rem;color:#cbd5e1;">${esc(certStatus)}</span></td>
                <td>
                    <div class="row-actions" style="justify-content:center;">
                        <button class="row-btn edit-od-btn" title="Edit OD Details & Decision" data-id="${odId}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        ${canUndo ? `
                        <button class="row-btn undo-od-btn" title="Undo Decision (Reset to Pending for Staff/HOD review)" data-id="${odId}" style="color:#fbbf24;border-color:rgba(251,191,36,0.3);">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                        </button>` : ''}
                        <button class="row-btn delete-od-btn" title="Delete OD Request" data-id="${odId}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');

        // Wire click handlers on rendered rows
        tbody.querySelectorAll('.edit-od-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                const item = odRequests.find(o => String(o.odId ?? o.OdId) === String(id));
                if (item) openEditOdModal(item);
            });
        });

        tbody.querySelectorAll('.undo-od-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                const item = odRequests.find(o => String(o.odId ?? o.OdId) === String(id));
                if (item) openUndoConfirmModal(item);
            });
        });

        tbody.querySelectorAll('.delete-od-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.id;
                const item = odRequests.find(o => String(o.odId ?? o.OdId) === String(id));
                if (item) {
                    askDelete('odrequest', id, `OD request for "${item.studentName}" (${item.eventName || 'OD'})`);
                }
            });
        });
    }

    document.getElementById('odRequestsSearch')?.addEventListener('input', () => {
        filterAndRenderOdRequests();
    });

    // ── Bulk Clear All Modal & Handlers (Update 9) ──
    const bulkClearOverlay = document.getElementById('bulkClearConfirmOverlay');
    const bulkClearPhraseInput = document.getElementById('bulkClearPhraseInput');
    const bulkClearConfirmBtn = document.getElementById('bulkClearConfirmBtn');
    const bulkClearCancelBtn = document.getElementById('bulkClearCancelBtn');
    let pendingBulkClear = null;

    function closeBulkClearModal() {
        pendingBulkClear = null;
        if (bulkClearPhraseInput) bulkClearPhraseInput.value = '';
        if (bulkClearConfirmBtn) {
            bulkClearConfirmBtn.disabled = true;
            bulkClearConfirmBtn.textContent = 'Confirm Clear All';
        }
        if (bulkClearOverlay) bulkClearOverlay.classList.remove('active');
    }

    function openBulkClearModal(kind) {
        const isOd = kind === 'odrequests';
        const phrase = isOd ? 'CLEAR ALL OD REQUESTS' : 'CLEAR ALL CERTIFICATES';
        pendingBulkClear = { kind, phrase };
        const titleEl = document.getElementById('bulkClearTitle');
        const descEl = document.getElementById('bulkClearDesc');
        const lblEl = document.getElementById('bulkClearPhraseLabel');
        if (titleEl) titleEl.textContent = isOd ? 'Clear All OD Requests?' : 'Clear All Certificates?';
        if (descEl) {
            descEl.textContent = isOd
                ? 'This will permanently delete ALL OD applications and their associated certificate records from the database. Student, Staff, HOD, and Event records will remain untouched.'
                : 'This will permanently delete ALL uploaded certificate records and reset OD certificate references. OD applications, Students, Staff, and HOD records will remain untouched.';
        }
        if (lblEl) lblEl.innerHTML = `Type <code>${phrase}</code> to confirm:`;
        if (bulkClearPhraseInput) {
            bulkClearPhraseInput.value = '';
            bulkClearPhraseInput.placeholder = phrase;
        }
        if (bulkClearConfirmBtn) {
            bulkClearConfirmBtn.disabled = true;
            bulkClearConfirmBtn.textContent = isOd ? 'Clear All OD Requests' : 'Clear All Certificates';
        }
        if (bulkClearOverlay) bulkClearOverlay.classList.add('active');
        setTimeout(() => bulkClearPhraseInput?.focus(), 40);
    }

    bulkClearPhraseInput?.addEventListener('input', () => {
        if (!pendingBulkClear || !bulkClearConfirmBtn) return;
        bulkClearConfirmBtn.disabled = bulkClearPhraseInput.value.trim() !== pendingBulkClear.phrase;
    });
    bulkClearCancelBtn?.addEventListener('click', closeBulkClearModal);
    bulkClearOverlay?.addEventListener('click', (e) => {
        if (e.target === bulkClearOverlay) closeBulkClearModal();
    });

    bulkClearConfirmBtn?.addEventListener('click', async () => {
        if (!pendingBulkClear) return;
        const { kind, phrase } = pendingBulkClear;
        if ((bulkClearPhraseInput?.value || '').trim() !== phrase) return;

        bulkClearConfirmBtn.disabled = true;
        bulkClearConfirmBtn.textContent = 'Clearing...';
        try {
            const url = kind === 'odrequests'
                ? `${API_BASE}/api/Admin/ODRequests/ClearAll`
                : `${API_BASE}/api/Admin/Certificates/ClearAll`;
            const res = await adminFetch(url, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ confirmText: phrase })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast('error', data?.message || 'Failed to clear records.');
                return;
            }
            showToast('success', data?.message || 'Records cleared successfully.');
            closeBulkClearModal();
            if (kind === 'odrequests') {
                await loadOdRequests();
                await loadCertificates();
            } else {
                await loadCertificates();
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while clearing records.');
        } finally {
            if (bulkClearConfirmBtn) bulkClearConfirmBtn.disabled = false;
        }
    });

    document.getElementById('clearAllOdRequestsBtn')?.addEventListener('click', () => openBulkClearModal('odrequests'));
    document.getElementById('clearAllCertificatesBtn')?.addEventListener('click', () => openBulkClearModal('certificates'));

    document.getElementById('refreshOdRequestsBtn')?.addEventListener('click', () => {
        loadOdRequests();
    });

    // ── Edit OD Modal Handlers ──
    const editOdModalOverlay = document.getElementById('editOdModalOverlay');
    const editOdForm = document.getElementById('editOdForm');

    function openEditOdModal(od) {
        document.getElementById('editOdId').value = od.odId ?? od.OdId ?? '';
        document.getElementById('editOdStudentName').value = od.studentName ?? od.StudentName ?? '';
        document.getElementById('editOdRegNo').value = od.registerNumber ?? od.RegisterNumber ?? '';
        document.getElementById('editOdDept').value = od.department ?? od.Department ?? '';
        document.getElementById('editOdSection').value = od.section ?? od.Section ?? '';
        document.getElementById('editOdEvent').value = od.eventName ?? od.Event ?? '';
        document.getElementById('editOdCollege').value = od.collegeName ?? od.CollegeIndustry ?? '';
        document.getElementById('editOdFromDate').value = od.fromDate ? String(od.fromDate).slice(0, 10) : '';
        document.getElementById('editOdToDate').value = od.toDate ? String(od.toDate).slice(0, 10) : '';
        document.getElementById('editOdDays').value = od.numberOfDays ?? 1;
        document.getElementById('editOdCompType').value = od.competitionType ?? od.CompetitionType ?? '';
        document.getElementById('editOdStartTime').value = od.startTime ?? '';
        document.getElementById('editOdEndTime').value = od.endTime ?? '';
        document.getElementById('editOdReason').value = od.reason ?? od.Reason ?? '';
        document.getElementById('editOdFacultyStatus').value = od.facultyStatus ?? 'Pending';
        document.getElementById('editOdHodStatus').value = od.hodStatus ?? 'Pending';

        if (editOdModalOverlay) editOdModalOverlay.classList.add('active');
    }

    function closeEditOdModal() {
        if (editOdModalOverlay) editOdModalOverlay.classList.remove('active');
    }

    document.getElementById('editOdModalCloseBtn')?.addEventListener('click', closeEditOdModal);
    document.getElementById('editOdCancelBtn')?.addEventListener('click', closeEditOdModal);
    editOdModalOverlay?.addEventListener('click', (e) => {
        if (e.target === editOdModalOverlay) closeEditOdModal();
    });

    editOdForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('editOdId').value;
        if (!id) return;

        const payload = {
            studentName: document.getElementById('editOdStudentName').value.trim(),
            registerNumber: document.getElementById('editOdRegNo').value.trim(),
            department: document.getElementById('editOdDept').value.trim(),
            section: document.getElementById('editOdSection').value.trim(),
            event: document.getElementById('editOdEvent').value.trim(),
            collegeIndustry: document.getElementById('editOdCollege').value.trim(),
            fromDate: document.getElementById('editOdFromDate').value,
            toDate: document.getElementById('editOdToDate').value,
            numberOfDays: parseInt(document.getElementById('editOdDays').value, 10) || 1,
            competitionType: document.getElementById('editOdCompType').value.trim(),
            startTime: document.getElementById('editOdStartTime').value,
            endTime: document.getElementById('editOdEndTime').value,
            reason: document.getElementById('editOdReason').value.trim(),
            facultyStatus: document.getElementById('editOdFacultyStatus').value,
            hodStatus: document.getElementById('editOdHodStatus').value
        };

        if (!payload.studentName || !payload.registerNumber || !payload.department || !payload.event || !payload.fromDate || !payload.toDate) {
            showToast('error', 'Please fill all required fields.');
            return;
        }

        const saveBtn = document.getElementById('editOdSaveBtn');
        if (saveBtn) saveBtn.disabled = true;

        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/ODRequests/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const text = await res.text().catch(() => '');
                showToast('error', text || 'Could not update OD request.');
                return;
            }

            showToast('success', 'OD request updated successfully.');
            closeEditOdModal();
            loadOdRequests();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while updating OD request.');
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });

    // ── Undo Decision Modal Handlers ──
    const undoConfirmOverlay = document.getElementById('undoConfirmOverlay');

    function openUndoConfirmModal(od) {
        pendingUndoId = od.odId ?? od.OdId;
        document.getElementById('undoConfirmText').textContent =
            `This will reset the Staff and HOD decision for "${od.studentName}" (${od.eventName}) to Pending, allowing Staff and HOD to review and decide again.`;
        if (undoConfirmOverlay) undoConfirmOverlay.classList.add('active');
    }

    function closeUndoConfirmModal() {
        pendingUndoId = null;
        if (undoConfirmOverlay) undoConfirmOverlay.classList.remove('active');
    }

    document.getElementById('undoCancelBtn')?.addEventListener('click', closeUndoConfirmModal);
    undoConfirmOverlay?.addEventListener('click', (e) => {
        if (e.target === undoConfirmOverlay) closeUndoConfirmModal();
    });

    document.getElementById('undoConfirmBtn')?.addEventListener('click', async () => {
        if (!pendingUndoId) return;
        const id = pendingUndoId;
        closeUndoConfirmModal();

        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/ODRequests/${id}/UndoDecision`, {
                method: 'POST'
            });

            if (!res.ok) {
                const text = await res.text().catch(() => '');
                showToast('error', text || 'Could not undo decision.');
                return;
            }

            showToast('success', 'Decision reset to Pending. Staff and HOD can now review again.');
            loadOdRequests();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while resetting decision.');
        }
    });

    // ============================================
    // EVENTS MANAGEMENT
    // ============================================
    let events = [];
    const eventForm = document.getElementById('eventForm');
    const eventIdEl = document.getElementById('eventId');
    const eventSubmitBtn = document.getElementById('eventSubmitBtn');
    const eventFormTitle = document.getElementById('eventFormTitle');

    function getEventStatus(ev) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const start = ev.startingDate ? String(ev.startingDate).slice(0, 10) : '';
        const dead = ev.deadlineDate ? String(ev.deadlineDate).slice(0, 10) : '';

        if (start && todayStr < start) {
            return { label: 'Upcoming', badgeClass: 'badge-upcoming' };
        }
        if (dead && todayStr > dead) {
            return { label: 'Expired', badgeClass: 'badge-expired' };
        }
        return { label: 'Going on', badgeClass: 'badge-active' };
    }

    async function loadEvents() {
        if (!competitionTypesLoaded) {
            await ensureCompetitionTypes();
        }
        try {
            const res = await adminFetch(`${API_BASE}/api/Events?_=${Date.now()}`, { cache: 'no-store' });
            events = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            events = [];
            showToast('error', 'Failed to load events.');
        }
        setEl('eventsTabCount', events.length);
        setEl('eventsPageTotal', 'Total: ' + events.length);
        renderEvents(events);
    }

    function renderEvents(list) {
        const tbody = document.getElementById('eventsTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="table-empty">No events yet.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(ev => {
            const id = ev.id ?? ev.Id;
            const active = (ev.isActive ?? ev.IsActive) !== false;
            const statusInfo = getEventStatus(ev);
            const compTypeName = ev.competitionTypeName ?? ev.CompetitionTypeName ?? '';
            const compTypeHtml = compTypeName
                ? `<span class="competition-type-pill">${esc(compTypeName)}</span>`
                : `<span class="competition-type-empty">Not specified</span>`;
            const toggleSwitch = `<button type="button" class="account-toggle-switch ${active ? 'active' : 'inactive'}" data-toggle-id="${id}" data-role="event" title="Event Status: ${active ? 'Active (ON)' : 'Deactivated (OFF)'}. Click to turn ${active ? 'OFF' : 'ON'}"><span class="toggle-slider"></span><span class="toggle-text">${active ? 'ON' : 'OFF'}</span></button>`;
            return `
            <tr>
                <td><b>${esc(ev.eventName ?? ev.EventName)}</b></td>
                <td>${esc(ev.collegeName ?? ev.CollegeName)}</td>
                <td>${fmtOdDate(ev.startingDate ?? ev.StartingDate)}</td>
                <td>${fmtOdDate(ev.deadlineDate ?? ev.DeadlineDate)}</td>
                <td>${compTypeHtml}</td>
                <td><span class="${statusInfo.badgeClass}">${statusInfo.label}</span></td>
                <td>${toggleSwitch}</td>
                <td>
                    <div class="row-actions">
                        <button class="row-btn edit-btn" title="Edit" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        <button class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    document.getElementById('eventsSearch')?.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        if (!q) { renderEvents(events); return; }
        renderEvents(events.filter(ev =>
            (ev.eventName ?? ev.EventName ?? '').toLowerCase().includes(q) ||
            (ev.collegeName ?? ev.CollegeName ?? '').toLowerCase().includes(q) ||
            (ev.competitionTypeName ?? ev.CompetitionTypeName ?? '').toLowerCase().includes(q)
        ));
    });

    document.getElementById('eventsTableBody')?.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('.account-toggle-switch');
        if (toggleBtn) {
            toggleAccountStatus('event', toggleBtn.dataset.toggleId);
            return;
        }

        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const ev = events.find(x => String(x.id ?? x.Id) === String(id));
        if (!ev) return;

        if (e.target.closest('.delete-btn')) {
            askDelete('event', id, `event "${ev.eventName ?? ev.EventName}"`);
            return;
        }
        if (e.target.closest('.edit-btn')) {
            fillEventForm(ev);
        }
    });

    async function fillEventForm(ev) {
        await ensureCompetitionTypes();
        eventIdEl.value = ev.id ?? ev.Id ?? '';
        document.getElementById('eventInputName').value = ev.eventName ?? ev.EventName ?? '';
        document.getElementById('eventCollegeName').value = ev.collegeName ?? ev.CollegeName ?? '';
        const compSel = document.getElementById('eventCompetitionType');
        if (compSel) compSel.value = (ev.competitionTypeId ?? ev.CompetitionTypeId ?? '') ? String(ev.competitionTypeId ?? ev.CompetitionTypeId) : '';
        document.getElementById('eventStartingDate').value = ev.startingDate ? String(ev.startingDate).slice(0, 10) : '';
        document.getElementById('eventDeadlineDate').value = ev.deadlineDate ? String(ev.deadlineDate).slice(0, 10) : '';
        if (eventSubmitBtn) eventSubmitBtn.textContent = 'Update Event';
        if (eventFormTitle) eventFormTitle.textContent = 'Edit Event';
        document.getElementById('panel-events')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    document.getElementById('eventResetBtn')?.addEventListener('click', () => {
        eventForm.reset();
        eventIdEl.value = '';
        const compSel = document.getElementById('eventCompetitionType');
        if (compSel) compSel.value = '';
        if (eventSubmitBtn) eventSubmitBtn.textContent = 'Add Event';
        if (eventFormTitle) eventFormTitle.textContent = 'Add Event';
    });

    eventForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = eventIdEl.value;
        const isEdit = !!id;

        const compTypeVal = document.getElementById('eventCompetitionType')?.value || '';
        const payload = {
            eventName: document.getElementById('eventInputName').value.trim(),
            collegeName: document.getElementById('eventCollegeName').value.trim(),
            competitionTypeId: compTypeVal ? parseInt(compTypeVal, 10) : null,
            startingDate: document.getElementById('eventStartingDate').value,
            deadlineDate: document.getElementById('eventDeadlineDate').value
        };

        if (!payload.eventName || !payload.collegeName || !payload.startingDate || !payload.deadlineDate) {
            showToast('error', 'Please fill all required fields.');
            return;
        }
        if (!payload.competitionTypeId) {
            showToast('error', 'Please select a Competition Type.');
            document.getElementById('eventCompetitionType')?.focus();
            return;
        }
        if (payload.startingDate > payload.deadlineDate) {
            showToast('error', 'Deadline date cannot be earlier than Starting date.');
            return;
        }

        if (eventSubmitBtn) eventSubmitBtn.disabled = true;
        try {
            let res;
            if (isEdit) {
                res = await adminFetch(`${API_BASE}/api/Events/${id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            } else {
                res = await adminFetch(`${API_BASE}/api/Events`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            }
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                let msg = 'Could not save event.';
                try {
                    const parsed = JSON.parse(text);
                    if (parsed.message) msg = parsed.message;
                } catch {
                    if (text && text.length < 150) msg = text;
                }
                showToast('error', msg);
                return;
            }
            showToast('success', isEdit ? 'Event updated.' : 'Event added.');
            eventForm.reset();
            eventIdEl.value = '';
            if (eventSubmitBtn) eventSubmitBtn.textContent = 'Add Event';
            if (eventFormTitle) eventFormTitle.textContent = 'Add Event';
            competitionTypesLoaded = false;
            loadEvents();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error — could not save event.');
        } finally {
            if (eventSubmitBtn) eventSubmitBtn.disabled = false;
        }
    });

    // ============================================
    // CERTIFICATES (PENDING & SUBMITTED)
    // ============================================
    let certPendingList = [];
    let certSubmittedList = [];
    let currentCertSubtab = 'pending';

    const subtabCertPending = document.getElementById('subtabCertPending');
    const subtabCertSubmitted = document.getElementById('subtabCertSubmitted');
    const subtabViewCertPending = document.getElementById('subtabViewCertPending');
    const subtabViewCertSubmitted = document.getElementById('subtabViewCertSubmitted');

    subtabCertPending?.addEventListener('click', () => {
        subtabCertPending.classList.add('active');
        subtabCertSubmitted?.classList.remove('active');
        if (subtabViewCertPending) subtabViewCertPending.style.display = 'block';
        if (subtabViewCertSubmitted) subtabViewCertSubmitted.style.display = 'none';
        currentCertSubtab = 'pending';
        filterAndRenderCertificates();
    });

    subtabCertSubmitted?.addEventListener('click', () => {
        subtabCertSubmitted.classList.add('active');
        subtabCertPending?.classList.remove('active');
        if (subtabViewCertSubmitted) subtabViewCertSubmitted.style.display = 'block';
        if (subtabViewCertPending) subtabViewCertPending.style.display = 'none';
        currentCertSubtab = 'submitted';
        filterAndRenderCertificates();
    });

    async function loadCertificates() {
        const pBody = document.getElementById('certPendingTableBody');
        const sBody = document.getElementById('certSubmittedTableBody');
        if (pBody) pBody.innerHTML = '<tr><td colspan="12" class="table-empty">Loading pending certificates...</td></tr>';
        if (sBody) sBody.innerHTML = '<tr><td colspan="12" class="table-empty">Loading submitted certificates...</td></tr>';

        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/Certificates?_=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                certPendingList = data.pending || [];
                certSubmittedList = data.submitted || [];
            } else {
                certPendingList = [];
                certSubmittedList = [];
                showToast('error', 'Failed to load certificates.');
            }
        } catch (err) {
            console.error(err);
            certPendingList = [];
            certSubmittedList = [];
            showToast('error', 'Network error while loading certificates.');
        }

        setEl('certificatesTabCount', certPendingList.length + certSubmittedList.length);
        setEl('certPendingTabCount', certPendingList.length);
        setEl('certSubmittedTabCount', certSubmittedList.length);

        filterAndRenderCertificates();
    }

    function filterAndRenderCertificates() {
        if (currentCertSubtab === 'pending') {
            const q = (document.getElementById('certPendingSearch')?.value || '').trim().toLowerCase();
            let list = certPendingList;
            if (q) {
                list = list.filter(p =>
                    (p.studentName || '').toLowerCase().includes(q) ||
                    (p.registerNumber || '').toLowerCase().includes(q) ||
                    (p.department || '').toLowerCase().includes(q) ||
                    (p.section || '').toLowerCase().includes(q) ||
                    (p.eventName || '').toLowerCase().includes(q) ||
                    (p.collegeName || '').toLowerCase().includes(q) ||
                    (p.groupName || '').toLowerCase().includes(q)
                );
            }
            renderCertPending(list);
        } else {
            const q = (document.getElementById('certSubmittedSearch')?.value || '').trim().toLowerCase();
            let list = certSubmittedList;
            if (q) {
                list = list.filter(s =>
                    (s.studentName || '').toLowerCase().includes(q) ||
                    (s.registerNumber || '').toLowerCase().includes(q) ||
                    (s.department || '').toLowerCase().includes(q) ||
                    (s.section || '').toLowerCase().includes(q) ||
                    (s.eventName || '').toLowerCase().includes(q) ||
                    (s.collegeName || '').toLowerCase().includes(q) ||
                    (s.winningStatus || '').toLowerCase().includes(q)
                );
            }
            renderCertSubmitted(list);
        }
    }

    function renderCertPending(list) {
        const tbody = document.getElementById('certPendingTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="12" class="table-empty">No pending certificates found.</td></tr>';
            return;
        }

        tbody.innerHTML = list.map((item, idx) => {
            const groupTag = item.isGroupOd
                ? `<span class="report-group-pill" style="display:inline-block;padding:2px 8px;border-radius:100px;font-size:0.7rem;font-weight:700;background:rgba(99,102,241,0.15);color:#a5b4fc;border:1px solid rgba(99,102,241,0.3);margin-top:3px;">Group: ${esc(item.groupName || 'Group')}</span>`
                : '';

            return `
            <tr>
                <td style="color:var(--surface-400);font-size:0.78rem;">${idx + 1}</td>
                <td>
                    <div style="font-weight:600;color:white;">${esc(item.studentName || '-')}</div>
                    ${groupTag}
                </td>
                <td>${window.renderRegHover(item.registerNumber, item.studentName)}</td>
                <td>${esc(item.department || '-')}</td>
                <td>${esc(item.section || '-')}</td>
                <td>${item.year ? 'Year ' + item.year : '-'}</td>
                <td><b>${esc(item.eventName || '-')}</b></td>
                <td>${esc(item.collegeName || '-')}</td>
                <td><span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:0.72rem;font-weight:600;background:rgba(255,255,255,0.06);">${item.isGroupOd ? 'Group OD' : 'Solo OD'}</span></td>
                <td>
                    <div style="font-size:0.78rem;white-space:nowrap;">${fmtOdDate(item.fromDate)} &rarr; ${fmtOdDate(item.toDate)}</div>
                </td>
                <td>${item.numberOfDays || 1}</td>
                <td style="white-space:nowrap;">
                    <span class="status-badge badge-pending-cert" style="white-space:nowrap;display:inline-block;background:rgba(239,68,68,0.15);color:#fca5a5;border:1px solid rgba(239,68,68,0.3);padding:3px 8px;border-radius:6px;font-size:0.75rem;font-weight:600;">Certificate Pending</span>
                </td>
            </tr>`;
        }).join('');
    }

    function renderCertSubmitted(list) {
        const tbody = document.getElementById('certSubmittedTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="12" class="table-empty">No submitted certificates found.</td></tr>';
            return;
        }

        tbody.innerHTML = list.map((item, idx) => {
            const rawUrl = item.certificatePhotoUrl || '';
            const resolvedUrl = rawUrl ? (rawUrl.startsWith('http') ? rawUrl : `${API_BASE}${rawUrl}`) : '';
            const groupTag = item.isGroupOd
                ? `<span class="report-group-pill" style="display:inline-block;padding:2px 8px;border-radius:100px;font-size:0.7rem;font-weight:700;background:rgba(99,102,241,0.15);color:#a5b4fc;border:1px solid rgba(99,102,241,0.3);margin-top:3px;">Group: ${esc(item.groupName || 'Group')}</span>`
                : '';

            const verifiedBadge = item.certificateVerified
                ? `<span style="color:#4ade80;font-weight:600;font-size:0.78rem;">✓ Verified</span>`
                : `<span style="color:var(--surface-400);font-size:0.78rem;">Uploaded</span>`;

            return `
            <tr>
                <td style="color:var(--surface-400);font-size:0.78rem;">${idx + 1}</td>
                <td>
                    <div style="font-weight:600;color:white;">${esc(item.studentName || '-')}</div>
                    ${groupTag}
                </td>
                <td>${window.renderRegHover(item.registerNumber, item.studentName)}</td>
                <td>${esc(item.department || '-')}</td>
                <td>${esc(item.section || '-')}</td>
                <td>${item.year ? 'Year ' + item.year : '-'}</td>
                <td><b>${esc(item.eventName || '-')}</b></td>
                <td>${esc(item.collegeName || '-')}</td>
                <td>
                    <div style="font-size:0.78rem;white-space:nowrap;">${fmtOdDate(item.fromDate)} &rarr; ${fmtOdDate(item.toDate)}</div>
                </td>
                <td><span class="status-badge cert-badge">${esc(item.winningStatus || 'Participant')}</span></td>
                <td>${verifiedBadge}</td>
                <td>
                    <div class="row-actions" style="justify-content:center;gap:6px;">
                        <button type="button" class="action-btn view-cert-btn" style="background:rgba(99,102,241,0.2);border:1px solid rgba(99,102,241,0.4);color:#c7d2fe;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:0.78rem;display:inline-flex;align-items:center;gap:4px;" data-url="${esc(resolvedUrl)}" data-name="${esc(item.studentName)}" data-event="${esc(item.eventName)}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            View
                        </button>
                        <button type="button" class="action-btn delete-cert-btn" style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:0.78rem;display:inline-flex;align-items:center;gap:4px;" title="Delete Certificate" data-cert-id="${item.certId || 0}" data-od-id="${item.odId || 0}" data-reg="${esc(item.registerNumber || '')}" data-name="${esc(item.studentName || item.registerNumber || 'student')}" data-event="${esc(item.eventName || 'OD')}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                            Delete
                        </button>
                        <a href="${esc(resolvedUrl)}" download target="_blank" class="action-btn" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.15);color:#f1f5f9;padding:5px 10px;border-radius:6px;text-decoration:none;font-size:0.78rem;display:inline-flex;align-items:center;gap:4px;" title="Download Certificate">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                            Download
                        </a>
                    </div>
                </td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('.view-cert-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const url = btn.dataset.url;
                const name = btn.dataset.name;
                const ev = btn.dataset.event;
                openAdminCertPreview(url, name, ev);
            });
        });
    }

    document.getElementById('certSubmittedTableBody')?.addEventListener('click', (e) => {
        const btn = e.target.closest('.delete-cert-btn');
        if (!btn) return;
        const certId = parseInt(btn.dataset.certId || '0', 10) || 0;
        const odId = parseInt(btn.dataset.odId || '0', 10) || 0;
        const registerNumber = btn.dataset.reg || '';
        const studentName = btn.dataset.name || 'student';
        const eventName = btn.dataset.event || 'OD';
        pendingDelete = {
            kind: 'certificate',
            id: certId,
            odId,
            registerNumber,
            label: `the certificate for ${studentName} (${eventName})`
        };
        document.getElementById('deleteConfirmText').textContent =
            `This will permanently delete ${pendingDelete.label}. This action cannot be undone.`;
        deleteOverlay.classList.add('active');
    });

    document.getElementById('certPendingSearch')?.addEventListener('input', () => {
        filterAndRenderCertificates();
    });

    document.getElementById('certSubmittedSearch')?.addEventListener('input', () => {
        filterAndRenderCertificates();
    });

    document.getElementById('refreshCertPendingBtn')?.addEventListener('click', loadCertificates);
    document.getElementById('refreshCertSubmittedBtn')?.addEventListener('click', loadCertificates);

    // ── In-Page Certificate Preview Modal ──
    const adminCertOverlay = document.getElementById('adminCertPreviewOverlay');
    const adminCertImg = document.getElementById('adminCertPreviewImg');
    const adminCertIframe = document.getElementById('adminCertPreviewIframe');
    const adminCertFallback = document.getElementById('adminCertPreviewFallback');
    const adminCertDownloadBtn = document.getElementById('adminCertDownloadBtn');
    const adminCertTitle = document.getElementById('adminCertPreviewTitle');
    const adminCertSub = document.getElementById('adminCertPreviewSub');

    function openAdminCertPreview(url, studentName, eventName) {
        if (!url) { showToast('error', 'Certificate file not available.'); return; }

        if (adminCertTitle) adminCertTitle.textContent = `${studentName || 'Student'}'s Certificate`;
        if (adminCertSub) adminCertSub.textContent = eventName ? `Event: ${eventName}` : '';
        if (adminCertDownloadBtn) adminCertDownloadBtn.href = url;

        const isPdf = /\.pdf(\?.*)?$/i.test(url);
        const isImg = /\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(url);

        if (isPdf) {
            if (adminCertImg) adminCertImg.style.display = 'none';
            if (adminCertFallback) adminCertFallback.style.display = 'none';
            if (adminCertIframe) {
                adminCertIframe.style.display = 'block';
                adminCertIframe.src = url;
            }
        } else if (isImg || !isPdf) {
            if (adminCertIframe) adminCertIframe.style.display = 'none';
            if (adminCertFallback) adminCertFallback.style.display = 'none';
            if (adminCertImg) {
                adminCertImg.style.display = 'block';
                adminCertImg.src = url;
                adminCertImg.onerror = () => {
                    adminCertImg.style.display = 'none';
                    if (adminCertFallback) adminCertFallback.style.display = 'block';
                };
            }
        }

        if (adminCertOverlay) adminCertOverlay.style.display = 'flex';
    }

    function closeAdminCertPreview() {
        if (adminCertOverlay) adminCertOverlay.style.display = 'none';
        if (adminCertIframe) adminCertIframe.src = '';
        if (adminCertImg) adminCertImg.src = '';
    }

    document.getElementById('adminCertPreviewCloseBtn')?.addEventListener('click', closeAdminCertPreview);
    document.getElementById('adminCertPreviewCloseBtn2')?.addEventListener('click', closeAdminCertPreview);
    adminCertOverlay?.addEventListener('click', (e) => {
        if (e.target === adminCertOverlay) closeAdminCertPreview();
    });

    // ── Initial load ──
    loadStudents();
    loadStaff();
    loadHods();
    loadRequests();
    loadOdRequests();
    loadCertificates();
    loadEvents();

    // ============================================
    // ADMIN ACCOUNTS MANAGEMENT
    // ============================================
    let adminAccounts = [];
    const accountForm       = document.getElementById('accountForm');
    const accountIdEl       = document.getElementById('accountId');
    const accountSubmitBtn  = document.getElementById('accountSubmitBtn');
    const accountFormTitle  = document.getElementById('accountFormTitle');
    const accountPasswordHint = document.getElementById('accountPasswordHint');

    async function loadAdminAccounts() {
        const tbody = document.getElementById('accountsTableBody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="table-empty">Loading admin accounts…</td></tr>';
        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/Accounts?_=${Date.now()}`, { cache: 'no-store' });
            adminAccounts = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            adminAccounts = [];
            showToast('error', 'Failed to load admin accounts.');
        }
        setEl('accountsTabCount', adminAccounts.length);
        setEl('accountsPageTotal', 'Total: ' + adminAccounts.length);
        renderAdminAccounts(adminAccounts);
    }

    function renderAdminAccounts(list) {
        const tbody = document.getElementById('accountsTableBody');
        if (!tbody) return;
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="table-empty">No admin accounts found.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(a => {
            const id     = a.id ?? a.Id;
            const active = (a.isActive ?? a.IsActive) !== false;
            const created = a.createdAt ?? a.CreatedAt;
            const createdLabel = created ? new Date(created).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
            const statusPill = active
                ? `<span class="status-pill status-resolved">Active</span>`
                : `<span class="status-pill status-rejected">Inactive</span>`;
            return `
            <tr>
                <td><b>${esc(a.adminId ?? a.AdminId)}</b></td>
                <td>${esc(a.name ?? a.Name ?? '-')}</td>
                <td>${esc(a.email ?? a.Email ?? '-')}</td>
                <td>${statusPill}</td>
                <td style="font-size:0.78rem;color:var(--surface-400);">${createdLabel}</td>
                <td>
                    <div class="row-actions">
                        <button class="row-btn edit-btn" title="Edit" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        <button class="row-btn" title="${active ? 'Deactivate' : 'Activate'}" data-toggle-id="${id}" style="color:${active ? '#fbbf24' : '#4ade80'};" title="${active ? 'Deactivate' : 'Activate'}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="12" cy="12" r="10"/>${active ? '<line x1="8" y1="12" x2="16" y2="12"/>' : '<line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>'}</svg>
                        </button>
                        <button class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    document.getElementById('accountsTableBody')?.addEventListener('click', async (e) => {
        const toggleBtn = e.target.closest('[data-toggle-id]');
        if (toggleBtn) {
            const id = toggleBtn.dataset.toggleId;
            try {
                const res = await adminFetch(`${API_BASE}/api/Admin/Accounts/${id}/ToggleStatus`, { method: 'PUT' });
                if (!res.ok) { showToast('error', 'Failed to update status.'); return; }
                const data = await res.json();
                showToast('success', data.message || 'Status updated.');
                loadAdminAccounts();
            } catch (err) {
                console.error(err);
                showToast('error', 'Network error updating status.');
            }
            return;
        }

        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const account = adminAccounts.find(a => String(a.id ?? a.Id) === String(id));
        if (!account) return;

        if (e.target.closest('.delete-btn')) {
            askDelete('adminaccount', id, `admin account "${account.adminId ?? account.AdminId}"`);
            return;
        }
        if (e.target.closest('.edit-btn')) {
            fillAccountForm(account);
        }
    });

    // Route 'adminaccount' kind through the shared delete confirm handler
    const _origDeleteConfirmClick = document.getElementById('deleteConfirmBtn')?._adminAccountKindWired;
    if (!_origDeleteConfirmClick) {
        const deleteConfirmBtn = document.getElementById('deleteConfirmBtn');
        if (deleteConfirmBtn) {
            deleteConfirmBtn._adminAccountKindWired = true;
            // Patch the existing pendingDelete handler to support 'adminaccount' kind
            // by intercepting via the existing deleteOverlay flow already wired above.
            // We extend it by adding an extra handler for 'adminaccount' after the fact.
            // Re-wire using a capturing wrapper via a data-kind sentinel:
            const existingHandler = deleteConfirmBtn.onclick;
            deleteConfirmBtn.addEventListener('click', async () => {
                if (!pendingDelete || pendingDelete.kind !== 'adminaccount') return;
                const { id } = pendingDelete;
                pendingDelete = null;
                deleteOverlay.classList.remove('active');
                try {
                    const res = await adminFetch(`${API_BASE}/api/Admin/Accounts/${id}`, { method: 'DELETE' });
                    if (!res.ok) {
                        const text = await res.text().catch(() => '');
                        let msg = 'Delete failed.';
                        try { const p = JSON.parse(text); if (p.message) msg = p.message; } catch { if (text && text.length < 150) msg = text; }
                        showToast('error', msg);
                        return;
                    }
                    showToast('success', 'Admin account deleted.');
                    loadAdminAccounts();
                } catch (err) {
                    console.error(err);
                    showToast('error', 'Network error while deleting admin account.');
                }
            });
        }
    }

    function fillAccountForm(a) {
        accountIdEl.value = a.id ?? a.Id ?? '';
        document.getElementById('accountAdminId').value = a.adminId ?? a.AdminId ?? '';
        document.getElementById('accountName').value    = a.name ?? a.Name ?? '';
        document.getElementById('accountEmail').value   = a.email ?? a.Email ?? '';
        document.getElementById('accountPassword').value = '';
        if (accountFormTitle) accountFormTitle.textContent = 'Edit Admin Account';
        if (accountPasswordHint) accountPasswordHint.textContent = '(leave blank to keep existing)';
        if (accountSubmitBtn) accountSubmitBtn.textContent = 'Update Admin';
        document.getElementById('panel-accounts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    document.getElementById('accountResetBtn')?.addEventListener('click', () => {
        accountForm?.reset();
        if (accountIdEl) accountIdEl.value = '';
        if (accountFormTitle) accountFormTitle.textContent = 'Add Admin Account';
        if (accountPasswordHint) accountPasswordHint.textContent = '(required for new account)';
        if (accountSubmitBtn) accountSubmitBtn.textContent = 'Add Admin';
    });

    accountForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id     = accountIdEl.value;
        const isEdit = !!id;

        const payload = {
            adminId:  document.getElementById('accountAdminId').value.trim(),
            name:     document.getElementById('accountName').value.trim(),
            email:    document.getElementById('accountEmail').value.trim(),
            password: document.getElementById('accountPassword').value
        };

        if (!payload.adminId || !payload.name || !payload.email) {
            showToast('error', 'Please fill in Admin ID, Name, and Email.');
            return;
        }
        if (!isEdit && !payload.password) {
            showToast('error', 'Password is required for a new Admin account.');
            return;
        }

        if (accountSubmitBtn) accountSubmitBtn.disabled = true;
        try {
            let res;
            if (isEdit) {
                res = await adminFetch(`${API_BASE}/api/Admin/Accounts/${id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            } else {
                res = await adminFetch(`${API_BASE}/api/Admin/Accounts`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            }
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                let msg = 'Could not save admin account.';
                try { const p = JSON.parse(text); if (p.message) msg = p.message; } catch { if (text && text.length < 200) msg = text; }
                showToast('error', msg);
                return;
            }
            showToast('success', isEdit ? 'Admin account updated.' : 'Admin account created.');
            accountForm.reset();
            if (accountIdEl) accountIdEl.value = '';
            if (accountFormTitle) accountFormTitle.textContent = 'Add Admin Account';
            if (accountPasswordHint) accountPasswordHint.textContent = '(required for new account)';
            if (accountSubmitBtn) accountSubmitBtn.textContent = 'Add Admin';
            loadAdminAccounts();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error — could not save admin account.');
        } finally {
            if (accountSubmitBtn) accountSubmitBtn.disabled = false;
        }
    });

    // ============================================
    // ACADEMIC CALENDAR MANAGEMENT (ADMIN)
    // ============================================
    let adminCalKeys = [];
    let adminCalIdx = 0;

    function buildAdminCalKeys() {
        if (typeof CollegeWorkingDays === 'undefined') return;
        const seen = new Set();
        CollegeWorkingDays.list.forEach(d => seen.add(d.slice(0, 7)));
        adminCalKeys = [...seen].sort();
    }

    async function loadAdminCalendar() {
        const grid = document.getElementById('adminCalendarGrid');
        const label = document.getElementById('adminCalMonthLabel');
        const prevBtn = document.getElementById('adminCalPrevBtn');
        const nextBtn = document.getElementById('adminCalNextBtn');

        if (grid) grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;opacity:0.7;">Loading calendar…</div>';
        if (label) label.textContent = '…';

        if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
            await CollegeWorkingDays.syncWithBackend(API_BASE);
        }

        adminCalKeys = [];
        buildAdminCalKeys();
        if (!adminCalKeys.length) {
            if (grid) grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;opacity:0.6;">Calendar data not available.</div>';
            return;
        }

        const todayKey = new Date().toISOString().slice(0, 7);
        const idx = adminCalKeys.indexOf(todayKey);
        adminCalIdx = idx >= 0 ? idx : 0;

        renderAdminCalendarMonth();
    }

    function renderAdminCalendarMonth() {
        const grid = document.getElementById('adminCalendarGrid');
        const label = document.getElementById('adminCalMonthLabel');
        const prevBtn = document.getElementById('adminCalPrevBtn');
        const nextBtn = document.getElementById('adminCalNextBtn');

        if (!grid || !adminCalKeys.length) return;
        const monthKey = adminCalKeys[adminCalIdx];
        const [yearStr, monStr] = monthKey.split('-');
        const yearNum = parseInt(yearStr, 10);
        const monthNum = parseInt(monStr, 10) - 1;

        if (label) {
            label.textContent = new Date(yearNum, monthNum, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        }
        if (prevBtn) prevBtn.disabled = adminCalIdx <= 0;
        if (nextBtn) nextBtn.disabled = adminCalIdx >= adminCalKeys.length - 1;

        const firstDow = new Date(yearNum, monthNum, 1).getDay();
        const daysInMonth = new Date(yearNum, monthNum + 1, 0).getDate();

        let html = '';
        for (let i = 0; i < firstDow; i++) html += '<div class="calendar-day empty"></div>';

        const today = new Date();
        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = `${yearStr}-${monStr}-${String(day).padStart(2, '0')}`;
            const isWorking = typeof CollegeWorkingDays !== 'undefined' ? CollegeWorkingDays.isWorkingDay(dateStr) : true;
            const special = typeof CollegeWorkingDays !== 'undefined' ? CollegeWorkingDays.getSpecialDay(dateStr) : null;
            const isHoliday = special && special.dayType === 'Holiday';
            const isExam = special && special.dayType === 'Examination';
            const isToday = dateStr === todayStr;
            const specialName = special ? (special.name || special.dayType) : '';

            const formattedDate = `${String(day).padStart(2, '0')}-${monStr}-${yearStr}`;

            let classNames = 'calendar-day';
            if (!isWorking || isHoliday) {
                classNames += ' non-working';
                if (isHoliday) classNames += ' cal-holiday';
            } else {
                classNames += ' working';
                if (isExam) classNames += ' cal-examination';
            }
            if (isToday) classNames += ' cal-today';

            let tooltip = '';
            if (isToday) tooltip += `[Today] `;
            if (isHoliday) tooltip += `${formattedDate}\nHoliday\n${specialName}`;
            else if (!isWorking) tooltip += `Non-working day (${formattedDate})`;
            else if (isExam) tooltip += `${formattedDate}\nExamination\n${specialName}`;
            else tooltip += `Working day (${formattedDate})`;

            html += `<div class="${classNames}" title="${esc(tooltip)}">
                <span>${day}</span>
                ${specialName ? `<span class="cal-special-label">${esc(specialName)}</span>` : (isToday ? '<span class="cal-special-label today-tag">Today</span>' : '')}
            </div>`;
        }

        const totalCells = firstDow + daysInMonth;
        const targetCells = totalCells > 35 ? 42 : 35;
        for (let i = totalCells; i < targetCells; i++) {
            html += '<div class="calendar-day empty"></div>';
        }

        grid.innerHTML = html;
    }

    document.getElementById('adminCalPrevBtn')?.addEventListener('click', () => {
        if (adminCalIdx > 0) {
            adminCalIdx--;
            renderAdminCalendarMonth();
        }
    });

    document.getElementById('adminCalNextBtn')?.addEventListener('click', () => {
        if (adminCalIdx < adminCalKeys.length - 1) {
            adminCalIdx++;
            renderAdminCalendarMonth();
        }
    });

    document.getElementById('adminCalRefreshBtn')?.addEventListener('click', () => {
        loadAdminCalendar();
    });

    // ============================================
    // SETTINGS MANAGEMENT (OD PREFIX, CALENDAR COLORS, ACADEMIC CONFIG & PROMOTION)
    // ============================================
    let academicSemestersList = [];
    // Semesters filter & pagination state
    let semFilterCat = '';
    let semFilterYear = '';
    let semFilterSem = '';
    let semCurrentPage = 1;
    const SEM_PAGE_SIZE = 5;

    // Populate the Semester filter dropdown from actual data
    function updateSemesterFilterDropdown() {
        const sel = document.getElementById('semFilterSemester');
        if (!sel) return;
        const currentVal = sel.value;
        const semNums = [...new Set(academicSemestersList.map(i => i.semester ?? i.Semester).filter(Boolean))].sort((a, b) => a - b);
        sel.innerHTML = '<option value="">All</option>' + semNums.map(s => `<option value="${s}"${currentVal == s ? ' selected' : ''}>Semester ${s}</option>`).join('');
    }

    function getFilteredSemesters() {
        return academicSemestersList
            .filter(item => {
                const cat = (item.category ?? item.Category ?? '').toUpperCase();
                const yr = String(item.year ?? item.Year ?? '');
                const sem = String(item.semester ?? item.Semester ?? '');
                if (semFilterCat && cat !== semFilterCat.toUpperCase()) return false;
                if (semFilterYear && yr !== semFilterYear) return false;
                if (semFilterSem && sem !== semFilterSem) return false;
                return true;
            })
            // Latest first: sort by ID descending
            .sort((a, b) => ((b.id ?? b.Id ?? 0) - (a.id ?? a.Id ?? 0)));
    }



    async function loadAdminSettings() {
        try {
            const res = await adminFetch(`${API_BASE}/api/Settings?_=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                const settings = await res.json();
                // OD Prefix
                if (document.getElementById('settingOdPrefix')) {
                    document.getElementById('settingOdPrefix').value = settings.OdIdPrefix || settings.odIdPrefix || 'OD-';
                }
                // Colors
                const weekend = settings.CalendarWeekendColor || settings.calendarWeekendColor || '#ef4444';
                const holiday = settings.CalendarHolidayColor || settings.calendarHolidayColor || '#f97316';
                const exam = settings.CalendarExamColor || settings.calendarExamColor || '#10b981';
                const today = settings.CalendarTodayColor || settings.calendarTodayColor || '#3b82f6';
                const workingDay = settings.CalendarWorkingDayColor || settings.calendarWorkingDayColor || '#10b981';

                setCalColorField('settingCalWeekend', 'settingCalWeekendText', weekend);
                setCalColorField('settingCalHoliday', 'settingCalHolidayText', holiday);
                setCalColorField('settingCalExam', 'settingCalExamText', exam);
                setCalColorField('settingCalToday', 'settingCalTodayText', today);
                setCalColorField('settingCalWorkingDay', 'settingCalWorkingDayText', workingDay);
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Failed to load system settings.');
        }

        loadAcademicSemesters();
        checkPromoteCount();
        ensureCompetitionTypes();
    }

    // ============================================
    // COMPETITION TYPES (SETTINGS -> EVENT TYPE)
    // ============================================
    function showCompetitionTypesAlert(type, msg) {
        const el = document.getElementById('competitionTypesAlert');
        if (!el) return;
        el.className = `form-inline-alert active ${type === 'error' ? 'error' : 'success'}`;
        el.textContent = msg;
    }

    function clearCompetitionTypesAlert() {
        const el = document.getElementById('competitionTypesAlert');
        if (!el) return;
        el.className = 'form-inline-alert';
        el.textContent = '';
    }

    function setCompetitionTypeFormMsg(type, msg) {
        const el = document.getElementById('competitionTypeFormMsg');
        if (!el) return;
        if (!msg) {
            el.style.display = 'none';
            el.className = 'field-hint-msg';
            el.textContent = '';
            return;
        }
        el.style.display = 'block';
        el.className = `field-hint-msg ${type === 'error' ? 'field-hint-error' : ''}`;
        el.textContent = msg;
    }

    function populateCompetitionTypeDropdowns() {
        const eventSel = document.getElementById('eventCompetitionType');
        const eventHint = document.getElementById('eventCompetitionTypeHint');
        const staffSel = document.getElementById('staffCompetitionType');
        const staffEmptyMsg = document.getElementById('staffCompetitionTypeEmptyMsg');

        const optionsHtml = '<option value="">Select competition type...</option>' +
            competitionTypes.map(ct => `<option value="${ct.id ?? ct.Id}">${esc(ct.name ?? ct.Name)}</option>`).join('');

        if (eventSel) {
            const prev = eventSel.value;
            eventSel.innerHTML = competitionTypes.length ? optionsHtml : '<option value="">No competition types available</option>';
            if (prev && competitionTypes.some(ct => String(ct.id ?? ct.Id) === String(prev))) {
                eventSel.value = prev;
            }
        }
        if (eventHint) {
            if (!competitionTypes.length) {
                eventHint.textContent = 'No competition types available. Please add one in Settings → Event Type.';
                eventHint.className = 'field-hint-msg field-hint-warning';
                eventHint.style.display = 'block';
            } else {
                eventHint.style.display = 'none';
                eventHint.textContent = '';
            }
        }

        if (staffSel) {
            const prev = staffSel.value;
            staffSel.innerHTML = competitionTypes.length ? optionsHtml : '<option value="">No competition types available</option>';
            if (prev && competitionTypes.some(ct => String(ct.id ?? ct.Id) === String(prev))) {
                staffSel.value = prev;
            }
        }
        if (staffEmptyMsg) {
            staffEmptyMsg.style.display = competitionTypes.length ? 'none' : 'block';
        }
    }

    async function ensureCompetitionTypes(force = false) {
        if (competitionTypesLoaded && !force) {
            populateCompetitionTypeDropdowns();
            renderCompetitionTypes();
            return competitionTypes;
        }
        if (competitionTypesPromise && !force) {
            return competitionTypesPromise;
        }
        competitionTypesPromise = (async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/Settings/CompetitionTypes?_=${Date.now()}`, { cache: 'no-store' });
                competitionTypes = res.ok ? await res.json() : [];
                competitionTypesLoaded = true;
            } catch (err) {
                console.error(err);
                competitionTypes = [];
                showToast('error', 'Failed to load competition types.');
            } finally {
                competitionTypesPromise = null;
            }
            populateCompetitionTypeDropdowns();
            renderCompetitionTypes();
            return competitionTypes;
        })();
        return competitionTypesPromise;
    }

    function renderCompetitionTypes() {
        const tbody = document.getElementById('competitionTypesTableBody');
        const countEl = document.getElementById('competitionTypesCount');
        if (countEl) countEl.textContent = String(competitionTypes.length);
        if (!tbody) return;

        const q = (document.getElementById('competitionTypesSearch')?.value ?? '').trim().toLowerCase();
        const filtered = q
            ? competitionTypes.filter(ct => (ct.name ?? ct.Name ?? '').toLowerCase().includes(q))
            : competitionTypes;

        if (!filtered.length) {
            tbody.innerHTML = competitionTypes.length
                ? '<tr><td colspan="3" class="table-empty">No competition types match your search.</td></tr>'
                : '<tr><td colspan="3" class="table-empty">No competition types added yet.</td></tr>';
            return;
        }

        tbody.innerHTML = filtered.map(ct => {
            const id = ct.id ?? ct.Id;
            const name = ct.name ?? ct.Name ?? '';
            const evCount = ct.eventCount ?? ct.EventCount ?? 0;
            const stCount = ct.staffCount ?? ct.StaffCount ?? 0;
            const usageParts = [];
            if (evCount > 0) usageParts.push(`${evCount} event${evCount === 1 ? '' : 's'}`);
            if (stCount > 0) usageParts.push(`${stCount} staff`);
            const usageText = usageParts.length ? usageParts.join(', ') : 'Unused';
            return `
            <tr>
                <td><b>${esc(name)}</b></td>
                <td><span class="comp-type-usage-badge">${esc(usageText)}</span></td>
                <td>
                    <div class="row-actions" style="justify-content:flex-end;">
                        <button type="button" class="row-btn edit-btn" title="Edit" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                        </button>
                        <button type="button" class="row-btn delete-btn" title="Delete" data-id="${id}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    function resetCompetitionTypeForm() {
        const form = document.getElementById('competitionTypeForm');
        const idEl = document.getElementById('competitionTypeId');
        const titleEl = document.getElementById('competitionTypeFormTitle');
        const submitBtn = document.getElementById('competitionTypeSubmitBtn');
        const cancelBtn = document.getElementById('competitionTypeCancelBtn');
        form?.reset();
        if (idEl) idEl.value = '';
        if (titleEl) titleEl.textContent = 'Add Competition Type';
        if (submitBtn) submitBtn.textContent = 'Add';
        if (cancelBtn) cancelBtn.textContent = 'Clear';
        setCompetitionTypeFormMsg('', '');
    }

    document.getElementById('competitionTypesSearch')?.addEventListener('input', renderCompetitionTypes);
    document.getElementById('competitionTypeCancelBtn')?.addEventListener('click', () => {
        resetCompetitionTypeForm();
        clearCompetitionTypesAlert();
    });

    document.getElementById('competitionTypesTableBody')?.addEventListener('click', (e) => {
        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const ct = competitionTypes.find(c => String(c.id ?? c.Id) === String(id));
        if (!ct) return;

        if (e.target.closest('.delete-btn')) {
            askDelete('competitionType', id, `competition type "${ct.name ?? ct.Name}"`);
            return;
        }
        if (e.target.closest('.edit-btn')) {
            clearCompetitionTypesAlert();
            setCompetitionTypeFormMsg('', '');
            const idEl = document.getElementById('competitionTypeId');
            const nameEl = document.getElementById('competitionTypeNameInput');
            const titleEl = document.getElementById('competitionTypeFormTitle');
            const submitBtn = document.getElementById('competitionTypeSubmitBtn');
            const cancelBtn = document.getElementById('competitionTypeCancelBtn');
            if (idEl) idEl.value = String(ct.id ?? ct.Id);
            if (nameEl) {
                nameEl.value = ct.name ?? ct.Name ?? '';
                nameEl.focus();
            }
            if (titleEl) titleEl.textContent = 'Edit Competition Type';
            if (submitBtn) submitBtn.textContent = 'Update';
            if (cancelBtn) cancelBtn.textContent = 'Cancel';
        }
    });

    document.getElementById('competitionTypeForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearCompetitionTypesAlert();
        setCompetitionTypeFormMsg('', '');

        const idEl = document.getElementById('competitionTypeId');
        const nameEl = document.getElementById('competitionTypeNameInput');
        const submitBtn = document.getElementById('competitionTypeSubmitBtn');
        const id = idEl?.value ? parseInt(idEl.value, 10) : null;
        const isEdit = !!id;
        const cleanName = (nameEl?.value || '').trim();

        if (!cleanName) {
            setCompetitionTypeFormMsg('error', 'Competition type name is required.');
            showToast('error', 'Competition type name is required.');
            nameEl?.focus();
            return;
        }

        const duplicate = competitionTypes.some(ct => {
            const ctId = ct.id ?? ct.Id;
            const ctName = (ct.name ?? ct.Name ?? '').trim().toLowerCase();
            return ctName === cleanName.toLowerCase() && (!isEdit || ctId !== id);
        });
        if (duplicate) {
            const dupMsg = `Competition type "${cleanName}" already exists.`;
            setCompetitionTypeFormMsg('error', dupMsg);
            showToast('error', dupMsg);
            nameEl?.focus();
            return;
        }

        if (submitBtn) submitBtn.disabled = true;
        try {
            const url = isEdit
                ? `${API_BASE}/api/Settings/CompetitionTypes/${id}`
                : `${API_BASE}/api/Settings/CompetitionTypes`;
            const res = await adminFetch(url, {
                method: isEdit ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: cleanName })
            });

            if (!res.ok) {
                const text = await res.text().catch(() => '');
                let msg = 'Could not save competition type.';
                try { const p = JSON.parse(text); if (p.message) msg = p.message; } catch { if (text && text.length < 180) msg = text; }
                setCompetitionTypeFormMsg('error', msg);
                showToast('error', msg);
                return;
            }

            const data = await res.json().catch(() => null);
            const savedCt = data?.competitionType;
            const successMsg = data?.message || (isEdit ? 'Competition type updated.' : 'Competition type added.');
            showToast('success', successMsg);
            showCompetitionTypesAlert('success', successMsg);
            resetCompetitionTypeForm();

            if (isEdit && savedCt) {
                const updatedName = savedCt.name ?? savedCt.Name ?? cleanName;
                events.forEach(ev => {
                    if (String(ev.competitionTypeId ?? ev.CompetitionTypeId ?? '') === String(id)) {
                        ev.competitionTypeName = updatedName;
                    }
                });
                staff.forEach(st => {
                    if (String(st.competitionTypeId ?? st.CompetitionTypeId ?? '') === String(id)) {
                        st.competitionTypeName = updatedName;
                    }
                });
                renderEvents(events);
                renderStaff(staff);
            }

            await ensureCompetitionTypes(true);
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error saving competition type.');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });

    function setCalColorField(pickerId, textId, val) {
        const picker = document.getElementById(pickerId);
        const text = document.getElementById(textId);
        if (picker && val) picker.value = val;
        if (text && val) text.value = val;
    }

    // Two-way sync for color pickers and text inputs
    ['settingCalWeekend', 'settingCalHoliday', 'settingCalExam', 'settingCalToday', 'settingCalWorkingDay'].forEach(baseId => {
        const picker = document.getElementById(baseId);
        const text = document.getElementById(`${baseId}Text`);
        picker?.addEventListener('input', () => { if (text) text.value = picker.value; });
        text?.addEventListener('input', () => {
            if (/^#[0-9A-Fa-f]{6}$/.test(text.value.trim())) {
                if (picker) picker.value = text.value.trim();
            }
        });
    });

    // Reset Calendar Colors to default
    document.getElementById('resetCalColorsBtn')?.addEventListener('click', () => {
        setCalColorField('settingCalWeekend', 'settingCalWeekendText', '#ef4444');
        setCalColorField('settingCalHoliday', 'settingCalHolidayText', '#f97316');
        setCalColorField('settingCalExam', 'settingCalExamText', '#10b981');
        setCalColorField('settingCalToday', 'settingCalTodayText', '#3b82f6');
        setCalColorField('settingCalWorkingDay', 'settingCalWorkingDayText', '#10b981');
    });

    // Save OD ID Prefix
    document.getElementById('odPrefixForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const prefix = (document.getElementById('settingOdPrefix')?.value || '').trim();
        if (!prefix) {
            showToast('error', 'Please enter a valid OD ID prefix.');
            return;
        }

        const btn = document.getElementById('saveOdPrefixBtn');
        if (btn) btn.disabled = true;

        try {
            const res = await adminFetch(`${API_BASE}/api/Settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ OdIdPrefix: prefix })
            });
            if (res.ok) {
                localStorage.setItem('od_id_prefix', prefix);
                showToast('success', 'OD ID prefix saved successfully.');
            } else {
                const text = await res.text();
                showToast('error', text || 'Failed to save prefix.');
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error saving prefix.');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // Save Calendar Colors
    document.getElementById('calendarColorsForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            CalendarWeekendColor: (document.getElementById('settingCalWeekendText')?.value || '#ef4444').trim(),
            CalendarHolidayColor: (document.getElementById('settingCalHolidayText')?.value || '#f97316').trim(),
            CalendarExamColor: (document.getElementById('settingCalExamText')?.value || '#10b981').trim(),
            CalendarTodayColor: (document.getElementById('settingCalTodayText')?.value || '#3b82f6').trim(),
            CalendarWorkingDayColor: (document.getElementById('settingCalWorkingDayText')?.value || '#10b981').trim()
        };

        const btn = document.getElementById('saveCalColorsBtn');
        if (btn) btn.disabled = true;

        try {
            const res = await adminFetch(`${API_BASE}/api/Settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                if (window.applyCalendarColors) {
                    window.applyCalendarColors(payload);
                }
                localStorage.setItem('od_calendar_colors', JSON.stringify(payload));
                showToast('success', 'Calendar colors updated successfully across all portals.');
                renderAdminCalendarMonth();
            } else {
                const text = await res.text();
                showToast('error', text || 'Failed to save calendar colors.');
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error saving calendar colors.');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // ── Academic Semesters List & Management ──
    async function loadAcademicSemesters() {
        const tbody = document.getElementById('academicSemestersTableBody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="table-empty">Loading academic semesters…</td></tr>';

        try {
            const res = await adminFetch(`${API_BASE}/api/Settings/Academic?_=${Date.now()}`, { cache: 'no-store' });
            academicSemestersList = res.ok ? await res.json() : [];
        } catch (err) {
            console.error(err);
            academicSemestersList = [];
            showToast('error', 'Failed to load academic semesters.');
        }

        // Reset to page 1 whenever fresh data is loaded
        semCurrentPage = 1;
        updateSemesterFilterDropdown();
        renderAcademicSemesters();
    }

    function renderAcademicSemesters() {
        const tbody = document.getElementById('academicSemestersTableBody');
        if (!tbody) return;

        const filtered = getFilteredSemesters();
        const totalPages = Math.max(1, Math.ceil(filtered.length / SEM_PAGE_SIZE));
        if (semCurrentPage > totalPages) semCurrentPage = totalPages;

        const startIdx = (semCurrentPage - 1) * SEM_PAGE_SIZE;
        const pageItems = filtered.slice(startIdx, startIdx + SEM_PAGE_SIZE);

        // Update pagination UI
        const infoEl = document.getElementById('semPaginationInfo');
        const prevBtn = document.getElementById('semPrevBtn');
        const nextBtn = document.getElementById('semNextBtn');
        if (infoEl) infoEl.textContent = `Page ${semCurrentPage} of ${totalPages} (${filtered.length} record${filtered.length !== 1 ? 's' : ''})`;
        if (prevBtn) prevBtn.disabled = semCurrentPage <= 1;
        if (nextBtn) nextBtn.disabled = semCurrentPage >= totalPages;

        if (!pageItems.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="table-empty">No academic semesters match the selected filters.</td></tr>';
            return;
        }

        const todayStr = new Date().toISOString().slice(0, 10);

        tbody.innerHTML = pageItems.map(item => {
            const id = item.id ?? item.Id;
            const cat = item.category ?? item.Category ?? 'UG';
            const yr = item.year ?? item.Year;
            const sem = item.semester ?? item.Semester;
            const sDate = item.startDate ? String(item.startDate).slice(0, 10) : '';
            const eDate = item.endDate ? String(item.endDate).slice(0, 10) : '';

            let statusLabel = 'Upcoming';
            let statusBadgeClass = 'badge-upcoming';
            if (todayStr >= sDate && todayStr <= eDate) {
                statusLabel = 'Active';
                statusBadgeClass = 'badge-active';
            } else if (todayStr > eDate) {
                statusLabel = 'Completed';
                statusBadgeClass = 'badge-expired';
            }

            return `
            <tr>
                <td><span class="badge-category ${cat === 'PG' ? 'badge-pg' : ''}">${esc(cat)}</span></td>
                <td><b>Year ${yr}</b></td>
                <td><b>Semester ${sem}</b></td>
                <td>${fmtOdDate(sDate)}</td>
                <td>${fmtOdDate(eDate)}</td>
                <td><span class="${statusBadgeClass}">${statusLabel}</span></td>
                <td style="text-align:center;">
                    <button class="row-btn delete-academic-btn" title="Delete Semester" data-id="${id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>
                    </button>
                </td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('.delete-academic-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.id;
                if (!confirm('Are you sure you want to delete this configured semester?')) return;
                try {
                    const res = await adminFetch(`${API_BASE}/api/Settings/Academic/${id}`, { method: 'DELETE' });
                    if (res.ok) {
                        showToast('success', 'Academic semester deleted.');
                        staffAssignmentOptionsLoaded = false;
                        loadAcademicSemesters();
                    } else {
                        const t = await res.text();
                        showToast('error', t || 'Failed to delete semester.');
                    }
                } catch (err) {
                    console.error(err);
                    showToast('error', 'Network error deleting semester.');
                }
            });
        });
    }

    // Semester filter event listeners
    document.getElementById('semFilterCategory')?.addEventListener('change', (e) => {
        semFilterCat = e.target.value;
        semCurrentPage = 1;
        renderAcademicSemesters();
    });
    document.getElementById('semFilterYear')?.addEventListener('change', (e) => {
        semFilterYear = e.target.value;
        semCurrentPage = 1;
        renderAcademicSemesters();
    });
    document.getElementById('semFilterSemester')?.addEventListener('change', (e) => {
        semFilterSem = e.target.value;
        semCurrentPage = 1;
        renderAcademicSemesters();
    });
    document.getElementById('semFilterResetBtn')?.addEventListener('click', () => {
        semFilterCat = ''; semFilterYear = ''; semFilterSem = '';
        semCurrentPage = 1;
        const selCat = document.getElementById('semFilterCategory');
        const selYr = document.getElementById('semFilterYear');
        const selSem = document.getElementById('semFilterSemester');
        if (selCat) selCat.value = '';
        if (selYr) selYr.value = '';
        if (selSem) selSem.value = '';
        renderAcademicSemesters();
    });
    document.getElementById('semPrevBtn')?.addEventListener('click', () => {
        if (semCurrentPage > 1) { semCurrentPage--; renderAcademicSemesters(); }
    });
    document.getElementById('semNextBtn')?.addEventListener('click', () => {
        const filtered = getFilteredSemesters();
        const totalPages = Math.ceil(filtered.length / SEM_PAGE_SIZE);
        if (semCurrentPage < totalPages) { semCurrentPage++; renderAcademicSemesters(); }
    });

    // Add Academic Semester Form
    document.getElementById('academicSemesterForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            category: document.getElementById('academicCategory').value,
            year: parseInt(document.getElementById('academicYear').value, 10),
            semester: parseInt(document.getElementById('academicSemester').value, 10),
            startDate: document.getElementById('academicStartDate').value,
            endDate: document.getElementById('academicEndDate').value
        };

        if (!payload.category || !payload.year || !payload.semester || !payload.startDate || !payload.endDate) {
            showToast('error', 'Please fill all fields.');
            return;
        }

        if (payload.startDate >= payload.endDate) {
            showToast('error', 'End Date must be after Start Date.');
            return;
        }

        const btn = document.getElementById('addAcademicSemesterBtn');
        if (btn) btn.disabled = true;

        try {
            const res = await adminFetch(`${API_BASE}/api/Settings/Academic`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const text = await res.text();
                let msg = 'Failed to save academic semester.';
                try {
                    const p = JSON.parse(text);
                    if (p.message) msg = p.message;
                } catch {
                    if (text && text.length < 150) msg = text;
                }
                showToast('error', msg);
                return;
            }

            showToast('success', 'Academic semester configuration added.');
            document.getElementById('academicSemesterForm').reset();
            staffAssignmentOptionsLoaded = false;
            loadAcademicSemesters();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error saving semester.');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // ── Student Promotion Handlers ──
    async function checkPromoteCount() {
        const cat = document.getElementById('promoteCategory')?.value || 'UG';
        const fromYr = parseInt(document.getElementById('promoteFromYear')?.value || '1', 10);
        const display = document.getElementById('promoteCountDisplay');

        if (display) display.textContent = 'Checking…';

        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/PromoteEligibleCount?category=${encodeURIComponent(cat)}&fromYear=${fromYr}&_=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                const count = data.count ?? 0;
                if (display) display.textContent = `${count} active student${count === 1 ? '' : 's'} eligible`;
            } else {
                if (display) display.textContent = 'Could not fetch count';
            }
        } catch (err) {
            console.error(err);
            if (display) display.textContent = 'Error fetching count';
        }
    }

    document.getElementById('promoteCategory')?.addEventListener('change', checkPromoteCount);
    document.getElementById('promoteFromYear')?.addEventListener('change', () => {
        const fromYr = parseInt(document.getElementById('promoteFromYear').value, 10);
        const toYrSel = document.getElementById('promoteToYear');
        if (toYrSel) {
            toYrSel.value = String(fromYr + 1);
        }
        checkPromoteCount();
    });
    document.getElementById('checkPromoteCountBtn')?.addEventListener('click', checkPromoteCount);

    const promoteConfirmOverlay = document.getElementById('promoteConfirmOverlay');
    const promoteConfirmText = document.getElementById('promoteConfirmText');

    function openPromoteModal() {
        const cat = document.getElementById('promoteCategory')?.value || 'UG';
        const fromYr = document.getElementById('promoteFromYear')?.value || '1';
        const toYr = document.getElementById('promoteToYear')?.value || '2';
        const countText = document.getElementById('promoteCountDisplay')?.textContent || '';

        if (promoteConfirmText) {
            promoteConfirmText.textContent = `Are you sure you want to promote all eligible ${cat} Year ${fromYr} students to Year ${toYr}? (${countText}). Their semester will automatically be updated based on configured dates.`;
        }
        if (promoteConfirmOverlay) promoteConfirmOverlay.classList.add('active');
    }

    function closePromoteModal() {
        if (promoteConfirmOverlay) promoteConfirmOverlay.classList.remove('active');
    }

    document.getElementById('promoteStudentsBtn')?.addEventListener('click', openPromoteModal);
    document.getElementById('promoteCancelBtn')?.addEventListener('click', closePromoteModal);
    promoteConfirmOverlay?.addEventListener('click', (e) => {
        if (e.target === promoteConfirmOverlay) closePromoteModal();
    });

    document.getElementById('promoteConfirmDoBtn')?.addEventListener('click', async () => {
        closePromoteModal();
        const payload = {
            category: document.getElementById('promoteCategory')?.value || 'UG',
            fromYear: parseInt(document.getElementById('promoteFromYear')?.value || '1', 10),
            toYear: parseInt(document.getElementById('promoteToYear')?.value || '2', 10)
        };

        const btn = document.getElementById('promoteStudentsBtn');
        if (btn) btn.disabled = true;

        try {
            const res = await adminFetch(`${API_BASE}/api/Admin/PromoteStudents`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const text = await res.text();
                let msg = 'Promotion failed.';
                try {
                    const p = JSON.parse(text);
                    if (p.message) msg = p.message;
                } catch {
                    if (text && text.length < 150) msg = text;
                }
                showToast('error', msg);
                return;
            }

            const data = await res.json();
            showToast('success', data.message || 'Students promoted successfully.');
            checkPromoteCount();
            loadStudents();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error during student promotion.');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // ============================================
    // SETTINGS: FORM TEMPLATE MANAGEMENT
    // ============================================
    let formTemplates = [];
    let tplLeftSlots = [];
    let tplRightSlots = [];
    let tplSlotUid = 0;

    const MAX_TPL_LOGO_BYTES = 2 * 1024 * 1024;
    const ALLOWED_TPL_LOGO_MIMES = new Set([
        'image/png', 'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/gif', 'image/webp', 'image/svg+xml'
    ]);
    const ALLOWED_TPL_LOGO_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];

    function setFormTemplateAlert(targetId, type, msg) {
        const el = document.getElementById(targetId);
        if (!el) return;
        if (!msg) {
            el.className = 'form-inline-alert';
            el.textContent = '';
            return;
        }
        el.className = `form-inline-alert active ${type}`;
        el.textContent = msg;
    }

    async function loadFormTemplates() {
        const listEl = document.getElementById('formTemplatesList');
        if (listEl && !formTemplates.length) {
            listEl.innerHTML = '<div class="table-empty" style="padding:24px;">Loading form templates...</div>';
        }
        try {
            const res = await adminFetch(`${API_BASE}/api/Settings/FormTemplates?_=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) {
                setFormTemplateAlert('formTemplateListAlert', 'error', 'Failed to load form templates.');
                return;
            }
            formTemplates = await res.json();
            renderFormTemplates();
        } catch (err) {
            console.error(err);
            setFormTemplateAlert('formTemplateListAlert', 'error', 'Network error while loading form templates.');
        }
    }

    function renderFormTemplates() {
        const listEl = document.getElementById('formTemplatesList');
        if (!listEl) return;
        if (!Array.isArray(formTemplates) || formTemplates.length === 0) {
            listEl.innerHTML = '<div class="table-empty" style="padding:24px;">No templates configured yet.</div>';
            return;
        }

        listEl.innerHTML = formTemplates.map(tpl => {
            const id = tpl.id ?? tpl.Id;
            const isDefault = !!(tpl.isDefault ?? tpl.IsDefault);
            const isActive = !!(tpl.isActive ?? tpl.IsActive);
            const name = tpl.templateName ?? tpl.TemplateName ?? 'Template';
            const collegeName = tpl.collegeName ?? tpl.CollegeName ?? '';
            const collegeAddress = tpl.collegeAddress ?? tpl.CollegeAddress ?? '';
            const leftLogos = tpl.leftLogos ?? tpl.LeftLogos ?? [];
            const rightLogos = tpl.rightLogos ?? tpl.RightLogos ?? [];

            const logoThumbsHtml = (logos, defaultNote) => {
                if (logos && logos.length > 0) {
                    return `<div class="template-logo-stack-preview">${logos.map((l, idx) =>
                        `<img src="${esc(l.imageData || l.ImageData || '')}" alt="Logo ${idx + 1}">`
                    ).join('')}</div>`;
                }
                return `<span style="font-size:0.75rem;color:var(--surface-400);">${esc(defaultNote)}</span>`;
            };

            return `
            <div class="template-card ${isActive ? 'is-active' : ''}" data-template-id="${id}">
                <div class="template-card-head">
                    <h3 class="template-card-title">${esc(name)}</h3>
                    <div class="template-badges">
                        ${isDefault ? '<span class="template-badge template-badge-default">Default</span>' : ''}
                        <span class="template-badge ${isActive ? 'template-badge-active' : 'template-badge-inactive'}">${isActive ? 'Active' : 'Inactive'}</span>
                    </div>
                </div>
                <div class="template-college-name">${esc(collegeName)}</div>
                ${collegeAddress ? `<div class="template-college-address">${esc(collegeAddress)}</div>` : ''}
                <div class="template-logos-summary">
                    <div>
                        <span class="template-logo-col-label">Left Logos (${isDefault ? 'Built-in' : leftLogos.length})</span>
                        ${isDefault
                            ? '<div class="template-logo-stack-preview"><img src="https://www.nandhaarts.org/wp-content/uploads/2026/04/Nandha_arts_Logo.png" alt="Default Left Logo"></div>'
                            : logoThumbsHtml(leftLogos, 'None')}
                    </div>
                    <div>
                        <span class="template-logo-col-label">Right Logos (${isDefault ? 'Built-in' : rightLogos.length})</span>
                        ${logoThumbsHtml(rightLogos, isDefault ? 'Standard emblems' : 'None')}
                    </div>
                </div>
                <div class="template-card-actions">
                    <button type="button" class="btn-secondary tpl-preview-saved-btn" data-id="${id}">Preview</button>
                    ${isActive
                        ? `<button type="button" class="btn-secondary tpl-deactivate-btn" data-id="${id}">Deactivate</button>`
                        : `<button type="button" class="btn-primary tpl-activate-btn" data-id="${id}">Activate</button>`}
                    ${!isDefault ? `<button type="button" class="btn-secondary tpl-edit-btn" data-id="${id}">Edit</button>` : ''}
                    ${!isDefault ? `<button type="button" class="btn-danger tpl-delete-btn" data-id="${id}">Delete</button>` : ''}
                </div>
            </div>`;
        }).join('');
    }

    function renderLogoSlots(side) {
        const slots = side === 'left' ? tplLeftSlots : tplRightSlots;
        const container = document.getElementById(side === 'left' ? 'tplLeftLogosList' : 'tplRightLogosList');
        if (!container) return;

        if (!slots.length) {
            container.innerHTML = `<div style="font-size:0.78rem;color:var(--surface-400);padding:8px 0;">No ${side}-side logos added yet. Click "+ Add Logo" to upload.</div>`;
            return;
        }

        container.innerHTML = slots.map((slot, idx) => `
            <div class="logo-slot-item" data-side="${side}" data-uid="${slot.uid}">
                <div class="logo-slot-thumb">
                    ${slot.previewUrl
                        ? `<img src="${esc(slot.previewUrl)}" alt="${esc(side)} Logo ${idx + 1}">`
                        : `<span class="logo-slot-thumb-empty">#${idx + 1}</span>`}
                </div>
                <div class="logo-slot-body">
                    <div class="logo-slot-meta">${esc(side === 'left' ? 'Left' : 'Right')} Logo ${idx + 1}${slot.fileName ? ' — ' + esc(slot.fileName) : ''}</div>
                    <input type="file" class="logo-slot-file-input" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" data-side="${side}" data-uid="${slot.uid}">
                </div>
                <button type="button" class="logo-slot-remove-btn" data-side="${side}" data-uid="${slot.uid}" title="Remove logo" aria-label="Remove logo">&times;</button>
            </div>
        `).join('');
    }

    function addEmptyLogoSlot(side) {
        const target = side === 'left' ? tplLeftSlots : tplRightSlots;
        if (target.length >= 6) {
            showToast('error', `Maximum 6 ${side}-side logos allowed.`);
            return;
        }
        target.push({ uid: ++tplSlotUid, existingId: null, file: null, previewUrl: '', fileName: '' });
        renderLogoSlots(side);
    }

    function openTemplateEditor(tpl = null) {
        const card = document.getElementById('formTemplateEditorCard');
        const form = document.getElementById('formTemplateForm');
        form?.reset();
        setFormTemplateAlert('formTemplateFormAlert', '', '');
        setFormTemplateAlert('formTemplateListAlert', '', '');

        const editIdEl = document.getElementById('tplEditingId');
        const titleEl = document.getElementById('formTemplateFormTitle');
        const nameEl = document.getElementById('tplTemplateName');
        const colNameEl = document.getElementById('tplCollegeName');
        const colAddrEl = document.getElementById('tplCollegeAddress');
        const actCheck = document.getElementById('tplActivateOnSave');

        if (tpl) {
            if (editIdEl) editIdEl.value = String(tpl.id ?? tpl.Id);
            if (titleEl) titleEl.textContent = 'Edit Form Template';
            if (nameEl) nameEl.value = tpl.templateName ?? tpl.TemplateName ?? '';
            if (colNameEl) colNameEl.value = tpl.collegeName ?? tpl.CollegeName ?? '';
            if (colAddrEl) colAddrEl.value = tpl.collegeAddress ?? tpl.CollegeAddress ?? '';
            if (actCheck) actCheck.checked = !!(tpl.isActive ?? tpl.IsActive);

            tplLeftSlots = (tpl.leftLogos ?? tpl.LeftLogos ?? []).map(l => ({
                uid: ++tplSlotUid,
                existingId: l.id ?? l.Id,
                file: null,
                previewUrl: l.imageData || l.ImageData || '',
                fileName: l.fileName || l.FileName || 'Existing logo'
            }));
            tplRightSlots = (tpl.rightLogos ?? tpl.RightLogos ?? []).map(l => ({
                uid: ++tplSlotUid,
                existingId: l.id ?? l.Id,
                file: null,
                previewUrl: l.imageData || l.ImageData || '',
                fileName: l.fileName || l.FileName || 'Existing logo'
            }));
        } else {
            if (editIdEl) editIdEl.value = '';
            if (titleEl) titleEl.textContent = 'Add New Form Template';
            if (actCheck) actCheck.checked = false;
            tplLeftSlots = [{ uid: ++tplSlotUid, existingId: null, file: null, previewUrl: '', fileName: '' }];
            tplRightSlots = [{ uid: ++tplSlotUid, existingId: null, file: null, previewUrl: '', fileName: '' }];
        }

        renderLogoSlots('left');
        renderLogoSlots('right');
        if (card) {
            card.style.display = 'block';
            card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    function closeTemplateEditor() {
        const card = document.getElementById('formTemplateEditorCard');
        document.getElementById('formTemplateForm')?.reset();
        const editIdEl = document.getElementById('tplEditingId');
        if (editIdEl) editIdEl.value = '';
        tplLeftSlots = [];
        tplRightSlots = [];
        setFormTemplateAlert('formTemplateFormAlert', '', '');
        if (card) card.style.display = 'none';
    }

    function openTemplatePreviewModal(templatePayload) {
        const overlay = document.getElementById('formTemplatePreviewOverlay');
        const iframe = document.getElementById('formTemplatePreviewFrame');
        const titleEl = document.getElementById('tplPreviewModalTitle');
        if (!overlay || !iframe) return;

        const tplTitle = templatePayload?.templateName || templatePayload?.collegeName || 'Default Template';
        if (titleEl) titleEl.textContent = `OD Print Form Preview — ${tplTitle}`;

        const pushPreview = () => {
            try {
                if (iframe.contentWindow && typeof iframe.contentWindow.previewOdReportTemplate === 'function') {
                    iframe.contentWindow.previewOdReportTemplate(templatePayload, null);
                } else {
                    iframe.contentWindow?.postMessage({ type: 'PREVIEW_FORM_TEMPLATE', template: templatePayload }, '*');
                }
            } catch (err) {
                console.warn('Preview frame message error:', err);
            }
        };

        overlay.classList.add('active');
        if (!iframe.getAttribute('src')) {
            iframe.onload = pushPreview;
            iframe.setAttribute('src', 'od_report.html?preview=1');
        } else {
            iframe.onload = pushPreview;
            pushPreview();
        }
    }

    document.getElementById('tplPreviewCloseBtn')?.addEventListener('click', () => {
        document.getElementById('formTemplatePreviewOverlay')?.classList.remove('active');
    });
    document.getElementById('formTemplatePreviewOverlay')?.addEventListener('click', (e) => {
        if (e.target.id === 'formTemplatePreviewOverlay') {
            document.getElementById('formTemplatePreviewOverlay')?.classList.remove('active');
        }
    });

    document.getElementById('openAddTemplateBtn')?.addEventListener('click', () => openTemplateEditor(null));
    document.getElementById('tplCancelBtn')?.addEventListener('click', closeTemplateEditor);
    document.getElementById('tplAddLeftLogoBtn')?.addEventListener('click', () => addEmptyLogoSlot('left'));
    document.getElementById('tplAddRightLogoBtn')?.addEventListener('click', () => addEmptyLogoSlot('right'));

    ['tplLeftLogosList', 'tplRightLogosList'].forEach(listId => {
        const container = document.getElementById(listId);
        container?.addEventListener('change', (e) => {
            const inp = e.target.closest('.logo-slot-file-input');
            if (!inp) return;
            const side = inp.dataset.side;
            const uid = parseInt(inp.dataset.uid, 10);
            const slots = side === 'left' ? tplLeftSlots : tplRightSlots;
            const slot = slots.find(s => s.uid === uid);
            const file = inp.files?.[0];
            if (!slot || !file) return;

            const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
            if (!ALLOWED_TPL_LOGO_EXTS.includes(ext) && !ALLOWED_TPL_LOGO_MIMES.has((file.type || '').toLowerCase())) {
                showToast('error', 'Unsupported image format. Please choose PNG, JPG, GIF, WEBP, or SVG.');
                inp.value = '';
                return;
            }
            if (file.size > MAX_TPL_LOGO_BYTES) {
                showToast('error', 'Logo file size must not exceed 2 MB.');
                inp.value = '';
                return;
            }

            const reader = new FileReader();
            reader.onload = () => {
                slot.file = file;
                slot.existingId = null;
                slot.fileName = file.name;
                slot.previewUrl = String(reader.result || '');
                renderLogoSlots(side);
            };
            reader.readAsDataURL(file);
        });

        container?.addEventListener('click', (e) => {
            const btn = e.target.closest('.logo-slot-remove-btn');
            if (!btn) return;
            const side = btn.dataset.side;
            const uid = parseInt(btn.dataset.uid, 10);
            if (side === 'left') {
                tplLeftSlots = tplLeftSlots.filter(s => s.uid !== uid);
            } else {
                tplRightSlots = tplRightSlots.filter(s => s.uid !== uid);
            }
            renderLogoSlots(side);
        });
    });

    document.getElementById('tplPreviewBtn')?.addEventListener('click', () => {
        const collegeName = (document.getElementById('tplCollegeName')?.value || '').trim();
        const collegeAddress = (document.getElementById('tplCollegeAddress')?.value || '').trim();
        const templateName = (document.getElementById('tplTemplateName')?.value || '').trim() || collegeName || 'Custom Template';
        if (!collegeName) {
            setFormTemplateAlert('formTemplateFormAlert', 'error', 'Enter College Name before previewing.');
            document.getElementById('tplCollegeName')?.focus();
            return;
        }
        setFormTemplateAlert('formTemplateFormAlert', '', '');
        openTemplatePreviewModal({
            isDefault: false,
            templateName,
            collegeName,
            collegeAddress,
            leftLogos: tplLeftSlots.filter(s => s.previewUrl).map((s, idx) => ({ displayOrder: idx, imageData: s.previewUrl })),
            rightLogos: tplRightSlots.filter(s => s.previewUrl).map((s, idx) => ({ displayOrder: idx, imageData: s.previewUrl }))
        });
    });

    document.getElementById('formTemplateForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        setFormTemplateAlert('formTemplateFormAlert', '', '');

        const editId = document.getElementById('tplEditingId')?.value;
        const isEdit = !!editId;
        const templateName = (document.getElementById('tplTemplateName')?.value || '').trim();
        const collegeName = (document.getElementById('tplCollegeName')?.value || '').trim();
        const collegeAddress = (document.getElementById('tplCollegeAddress')?.value || '').trim();
        const activateNow = !!document.getElementById('tplActivateOnSave')?.checked;
        const saveBtn = document.getElementById('tplSaveBtn');

        if (!templateName) {
            setFormTemplateAlert('formTemplateFormAlert', 'error', 'Template Name is required.');
            document.getElementById('tplTemplateName')?.focus();
            return;
        }
        if (!collegeName) {
            setFormTemplateAlert('formTemplateFormAlert', 'error', 'College Name is required.');
            document.getElementById('tplCollegeName')?.focus();
            return;
        }

        const fd = new FormData();
        fd.append('TemplateName', templateName);
        fd.append('CollegeName', collegeName);
        fd.append('CollegeAddress', collegeAddress);
        fd.append('ActivateNow', activateNow ? 'true' : 'false');

        const buildSideForm = (slots, orderField, fileField) => {
            const orderArr = [];
            let newFileIdx = 0;
            slots.forEach(s => {
                if (s.file) {
                    orderArr.push({ newIndex: newFileIdx++ });
                    fd.append(fileField, s.file);
                } else if (s.existingId) {
                    orderArr.push({ existingId: s.existingId });
                }
            });
            fd.append(orderField, JSON.stringify(orderArr));
        };

        buildSideForm(tplLeftSlots, 'LeftLogoOrderJson', 'LeftLogos');
        buildSideForm(tplRightSlots, 'RightLogoOrderJson', 'RightLogos');

        if (saveBtn) saveBtn.disabled = true;
        try {
            const url = isEdit
                ? `${API_BASE}/api/Settings/FormTemplates/${encodeURIComponent(editId)}`
                : `${API_BASE}/api/Settings/FormTemplates`;
            const res = await adminFetch(url, { method: isEdit ? 'PUT' : 'POST', body: fd });
            const data = await res.json().catch(() => null);

            if (!res.ok) {
                const msg = data?.message || 'Could not save form template.';
                setFormTemplateAlert('formTemplateFormAlert', 'error', msg);
                showToast('error', msg);
                return;
            }

            const okMsg = data?.message || (isEdit ? 'Form template updated.' : 'Form template created.');
            showToast('success', okMsg);
            setFormTemplateAlert('formTemplateListAlert', 'success', okMsg);
            closeTemplateEditor();
            await loadFormTemplates();
        } catch (err) {
            console.error(err);
            setFormTemplateAlert('formTemplateFormAlert', 'error', 'Network error while saving form template.');
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });

    document.getElementById('formTemplatesList')?.addEventListener('click', async (e) => {
        const id = e.target.closest('[data-id]')?.dataset.id;
        if (!id) return;
        const tpl = formTemplates.find(t => String(t.id ?? t.Id) === String(id));
        if (!tpl) return;

        if (e.target.closest('.tpl-preview-saved-btn')) {
            openTemplatePreviewModal(tpl);
            return;
        }
        if (e.target.closest('.tpl-edit-btn')) {
            openTemplateEditor(tpl);
            return;
        }
        if (e.target.closest('.tpl-delete-btn')) {
            if (tpl.isActive ?? tpl.IsActive) {
                showToast('error', 'Cannot delete the currently active template. Activate another template first.');
                setFormTemplateAlert('formTemplateListAlert', 'error', 'Cannot delete the currently active template. Please activate another template or Default Template first.');
                return;
            }
            askDelete('formTemplate', id, `form template "${tpl.templateName ?? tpl.TemplateName}"`);
            return;
        }

        const isActivate = !!e.target.closest('.tpl-activate-btn');
        const isDeactivate = !!e.target.closest('.tpl-deactivate-btn');
        if (!isActivate && !isDeactivate) return;

        setFormTemplateAlert('formTemplateListAlert', '', '');
        try {
            const action = isActivate ? 'Activate' : 'Deactivate';
            const res = await adminFetch(`${API_BASE}/api/Settings/FormTemplates/${encodeURIComponent(id)}/${action}`, {
                method: 'PUT'
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                const msg = data?.message || `Failed to ${action.toLowerCase()} template.`;
                showToast('error', msg);
                setFormTemplateAlert('formTemplateListAlert', 'error', msg);
                return;
            }
            const msg = data?.message || `Template ${action.toLowerCase()}d.`;
            showToast('success', msg);
            setFormTemplateAlert('formTemplateListAlert', 'success', msg);
            await loadFormTemplates();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error updating template status.');
        }
    });
}
// ── Admin mobile navigation drawer ──
(function initAdminMobileNav() {
    const menuBtn  = document.getElementById('adminMobileMenuBtn');
    const sidebar  = document.querySelector('.admin-sidebar');
    const backdrop = document.getElementById('adminMobileBackdrop');

    function openMenu() {
        if (sidebar)  sidebar.classList.add('admin-mobile-open');
        if (backdrop) backdrop.classList.add('active');
        if (menuBtn)  menuBtn.setAttribute('aria-expanded', 'true');
    }
    function closeMenu() {
        if (sidebar)  sidebar.classList.remove('admin-mobile-open');
        if (backdrop) backdrop.classList.remove('active');
        if (menuBtn)  menuBtn.setAttribute('aria-expanded', 'false');
    }

    if (menuBtn) menuBtn.addEventListener('click', () => {
        sidebar && sidebar.classList.contains('admin-mobile-open') ? closeMenu() : openMenu();
    });
    if (backdrop) backdrop.addEventListener('click', closeMenu);

    // Close menu on nav item click (mobile only)
    document.querySelectorAll('.admin-nav-item, .admin-nav-child').forEach(btn => {
        btn.addEventListener('click', () => {
            if (window.innerWidth <= 900) closeMenu();
        });
    });
})();

// ── Bulk Student Import Modal (CSV & Excel .xlsx) ──
(function initBulkStudentCsvImport() {
    const openBtn = document.getElementById('openBulkStudentImportBtn');
    const overlay = document.getElementById('studentBulkImportOverlay');
    if (!openBtn || !overlay) return;

    const closeBtn = document.getElementById('bulkImportCloseBtn');
    const cancelBtn = document.getElementById('bulkImportCancelBtn');
    const fileInput = document.getElementById('bulkImportCsvFile');
    const selectedFileInfo = document.getElementById('bulkImportSelectedFileInfo');
    const previewBtn = document.getElementById('bulkImportPreviewBtn');
    const alertBox = document.getElementById('bulkImportStatusAlert');
    const previewSec = document.getElementById('bulkImportPreviewSection');
    const mappingBox = document.getElementById('biMappingBox');
    const tbody = document.getElementById('biPreviewTableBody');
    const confirmCheck = document.getElementById('bulkImportConfirmCheck');
    const confirmBtn = document.getElementById('bulkImportConfirmBtn');

    let latestSelectedFile = null;
    let latestPreviewOkToImport = false;

    function escHtml(s) {
        return String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function detectSupportedFileInfo(file) {
        if (!file) return null;
        const name = String(file.name || '').trim();
        const lower = name.toLowerCase();
        if (lower.endsWith('.xlsx')) {
            return { ok: true, format: 'Excel (.xlsx)', ext: '.xlsx', name };
        }
        if (lower.endsWith('.csv')) {
            return { ok: true, format: 'CSV (.csv)', ext: '.csv', name };
        }
        if (lower.endsWith('.xls')) {
            return { ok: false, error: 'Legacy .xls format is not supported. Supported formats: CSV and Excel (.xlsx).', name };
        }
        return { ok: false, error: 'Unsupported file format. Supported formats: CSV and Excel (.xlsx).', name };
    }

    function renderSelectedFileInfo(file) {
        if (!selectedFileInfo) return;
        const info = detectSupportedFileInfo(file);
        if (!info) {
            selectedFileInfo.style.display = 'none';
            selectedFileInfo.innerHTML = '';
            return;
        }
        const kb = Math.max(1, Math.round((file.size || 0) / 1024));
        selectedFileInfo.style.display = 'flex';
        selectedFileInfo.innerHTML = info.ok
            ? `<span><strong>Selected:</strong> ${escHtml(info.name)} (${kb} KB)</span><span class="bulk-import-file-badge">${escHtml(info.format)}</span>`
            : `<span><strong>Selected:</strong> ${escHtml(info.name)} (${kb} KB)</span><span class="bulk-import-file-badge" style="background:rgba(239,68,68,0.18);color:#fca5a5;border-color:rgba(239,68,68,0.35);">Unsupported</span>`;
    }

    function setAlert(kind, text) {
        if (!text) {
            alertBox.style.display = 'none';
            alertBox.textContent = '';
            alertBox.className = 'bulk-import-alert';
            return;
        }
        alertBox.className = `bulk-import-alert ${kind}`;
        alertBox.textContent = text;
        alertBox.style.display = 'block';
    }

    function resetState() {
        latestSelectedFile = null;
        latestPreviewOkToImport = false;
        if (fileInput) fileInput.value = '';
        renderSelectedFileInfo(null);
        setAlert('', '');
        previewSec.style.display = 'none';
        if (tbody) tbody.innerHTML = '';
        if (mappingBox) mappingBox.innerHTML = '';
        if (confirmCheck) confirmCheck.checked = false;
        if (confirmBtn) confirmBtn.disabled = true;
    }

    function updateConfirmButtonState() {
        confirmBtn.disabled = !(latestPreviewOkToImport && confirmCheck.checked && latestSelectedFile);
    }

    fileInput?.addEventListener('change', () => {
        const file = fileInput.files?.[0] || null;
        latestSelectedFile = file;
        latestPreviewOkToImport = false;
        confirmCheck.checked = false;
        previewSec.style.display = 'none';
        if (tbody) tbody.innerHTML = '';
        if (mappingBox) mappingBox.innerHTML = '';
        renderSelectedFileInfo(file);
        const info = detectSupportedFileInfo(file);
        if (info && !info.ok) {
            setAlert('error', info.error);
        } else {
            setAlert('', '');
        }
        updateConfirmButtonState();
    });

    openBtn.addEventListener('click', () => {
        resetState();
        overlay.classList.add('active');
    });
    closeBtn?.addEventListener('click', () => overlay.classList.remove('active'));
    cancelBtn?.addEventListener('click', () => overlay.classList.remove('active'));
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.remove('active');
    });
    confirmCheck?.addEventListener('change', updateConfirmButtonState);

    function renderClassMappings(mappings) {
        if (!Array.isArray(mappings) || mappings.length === 0) {
            return '<em>No valid student class records detected.</em>';
        }
        return mappings.map(m => {
            const hods = (m.matchedHods || []).map(h => `${escHtml(h.name)} (${escHtml(h.department)})`).join(', ') || 'None';
            const staff = (m.matchedClassStaff || []).map(s => `${escHtml(s.name)} (${escHtml(s.department)} Y${escHtml(s.year)} ${escHtml(s.section || 'All')})`).join(', ') || 'None';
            const statusText = m.mappingVerified ? 'Verified' : 'Mismatch / Missing';
            const warnHtml = (m.warnings && m.warnings.length)
                ? `<div style="margin-top:4px;color:#fbbf24;">${m.warnings.map(escHtml).join(' ')}</div>`
                : '';
            return `<div><strong>${escHtml(m.department)} &middot; ${escHtml(m.category)} &middot; Year ${escHtml(m.year)} &middot; Sec ${escHtml(m.section)}</strong> (${escHtml(m.recordCount)} row(s)) &mdash; <strong>${statusText}</strong><br>HOD: ${hods} | Class Staff: ${staff}${warnHtml}</div>`;
        }).join('<hr style="border-color:rgba(255,255,255,0.08);margin:6px 0;">');
    }

    previewBtn?.addEventListener('click', async () => {
        const file = fileInput?.files?.[0] || latestSelectedFile;
        if (!file) {
            setAlert('error', 'Please select a CSV or Excel (.xlsx) file first.');
            return;
        }
        const info = detectSupportedFileInfo(file);
        if (info && !info.ok) {
            setAlert('error', info.error);
            return;
        }

        previewBtn.disabled = true;
        confirmBtn.disabled = true;
        confirmCheck.checked = false;
        latestPreviewOkToImport = false;
        latestSelectedFile = file;
        renderSelectedFileInfo(file);
        setAlert('', '');

        try {
            const fd = new FormData();
            fd.append('file', file);
            const res = await adminFetch(`${API_BASE}/api/Admin/Students/BulkImport/Preview`, {
                method: 'POST',
                body: fd
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) {
                setAlert('error', data?.message || 'Failed to validate uploaded file.');
                previewSec.style.display = 'none';
                return;
            }

            document.getElementById('biStatTotal').textContent = String(data.totalRecords ?? 0);
            document.getElementById('biStatNew').textContent = String(data.validNewCount ?? 0);
            document.getElementById('biStatDup').textContent = String(data.duplicateCount ?? 0);
            document.getElementById('biStatInvalid').textContent = String(data.invalidCount ?? 0);
            mappingBox.innerHTML = renderClassMappings(data.classMappings);

            const rowsHtml = [];
            (data.invalidRecords || []).forEach(r => {
                rowsHtml.push(`<tr><td>${escHtml(r.rowNumber)}</td><td><span style="color:#f87171;font-weight:600;">Invalid</span></td><td>${escHtml(r.registerNumber)}</td><td>${escHtml(r.name)}</td><td>-</td><td>${escHtml((r.errors || []).join('; '))}</td></tr>`);
            });
            (data.duplicateRecords || []).forEach(r => {
                rowsHtml.push(`<tr><td>${escHtml(r.rowNumber)}</td><td><span style="color:#fbbf24;font-weight:600;">Duplicate</span></td><td>${escHtml(r.registerNumber)}</td><td>${escHtml(r.name)}</td><td>${escHtml(r.existingDepartment || '-')} Y${escHtml(r.existingYear || '-')} ${escHtml(r.existingSection || '-')}</td><td>${escHtml(r.reason)}</td></tr>`);
            });
            (data.newRecords || []).forEach(r => {
                rowsHtml.push(`<tr><td>${escHtml(r.rowNumber)}</td><td><span style="color:#34d399;font-weight:600;">New</span></td><td>${escHtml(r.registerNumber)}</td><td>${escHtml(r.name)}</td><td>${escHtml(r.department)} ${escHtml(r.category)} Y${escHtml(r.year)} ${escHtml(r.section)} (Sem ${escHtml(r.semester)})</td><td>${escHtml(r.email || '')}</td></tr>`);
            });
            tbody.innerHTML = rowsHtml.join('') || '<tr><td colspan="6" class="table-empty">No rows found in uploaded file.</td></tr>';
            previewSec.style.display = 'block';

            const fmtLabel = data.sourceFormat || info?.format || 'File';
            if ((data.validNewCount ?? 0) === 0) {
                setAlert('warning', `${fmtLabel} preview: No new valid student records to insert (${data.duplicateCount ?? 0} duplicate(s), ${data.invalidCount ?? 0} invalid row(s)).`);
            } else if (!data.departmentCheckPassed) {
                setAlert('error', 'Department / Class Staff / HOD verification failed. Review the mapping details above before importing.');
            } else {
                latestPreviewOkToImport = true;
                const invalidNote = (data.invalidCount ?? 0) > 0 ? ` (${data.invalidCount} invalid row(s) flagged below will be skipped)` : '';
                setAlert('success', `${fmtLabel} preview ready: ${data.validNewCount} new student(s) verified and ready for import${invalidNote}.`);
            }
            updateConfirmButtonState();
        } catch (err) {
            console.error(err);
            setAlert('error', 'Network error while previewing file.');
        } finally {
            previewBtn.disabled = false;
        }
    });

    confirmBtn?.addEventListener('click', async () => {
        const file = latestSelectedFile || fileInput?.files?.[0];
        if (!file || !confirmCheck.checked || !latestPreviewOkToImport) return;
        confirmBtn.disabled = true;
        previewBtn.disabled = true;
        try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('confirmImport', 'true');
            const res = await adminFetch(`${API_BASE}/api/Admin/Students/BulkImport/Confirm`, {
                method: 'POST',
                body: fd
            });
            const payload = await res.json().catch(() => null);
            const data = payload?.result || payload;
            if (!res.ok) {
                setAlert('error', payload?.message || 'Student bulk import failed.');
                return;
            }

            document.getElementById('biStatTotal').textContent = String(data?.totalRecords ?? 0);
            document.getElementById('biStatNew').textContent = String(data?.insertedCount ?? 0);
            document.getElementById('biStatDup').textContent = String(data?.skippedDuplicateCount ?? 0);
            document.getElementById('biStatInvalid').textContent = String(data?.failedCount ?? 0);

            const rowsHtml = [];
            (data?.importedRows || []).forEach(r => {
                rowsHtml.push(`<tr><td>${escHtml(r.rowNumber)}</td><td><span style="color:#34d399;font-weight:600;">Imported</span></td><td>${escHtml(r.registerNumber)}</td><td>${escHtml(r.name)}</td><td>${escHtml(r.department)} ${escHtml(r.category)} Y${escHtml(r.year)} ${escHtml(r.section)} (Sem ${escHtml(r.semester)})</td><td>Student ID #${escHtml(r.studentId)}</td></tr>`);
            });
            (data?.skippedDuplicates || []).forEach(r => {
                rowsHtml.push(`<tr><td>${escHtml(r.rowNumber)}</td><td><span style="color:#fbbf24;font-weight:600;">Skipped</span></td><td>${escHtml(r.registerNumber)}</td><td>${escHtml(r.name)}</td><td>-</td><td>${escHtml(r.reason)}</td></tr>`);
            });
            (data?.failedRows || []).forEach(r => {
                rowsHtml.push(`<tr><td>${escHtml(r.rowNumber)}</td><td><span style="color:#f87171;font-weight:600;">Failed</span></td><td>${escHtml(r.registerNumber)}</td><td>${escHtml(r.name)}</td><td>-</td><td>${escHtml((r.errors || []).join('; '))}</td></tr>`);
            });
            if (rowsHtml.length) tbody.innerHTML = rowsHtml.join('');

            latestPreviewOkToImport = false;
            confirmCheck.checked = false;
            setAlert('success', data?.message || 'Bulk import completed.');
            document.getElementById('openBulkStudentImportBtn')?.dispatchEvent(new CustomEvent('studentsImported'));
            if (typeof loadStudents === 'function') {
                // Trigger existing table reload if visible
                document.getElementById('subtabUserStudent')?.click();
            }
        } catch (err) {
            console.error(err);
            setAlert('error', 'Network error while confirming student import.');
        } finally {
            previewBtn.disabled = false;
            updateConfirmButtonState();
        }
    });
})();
