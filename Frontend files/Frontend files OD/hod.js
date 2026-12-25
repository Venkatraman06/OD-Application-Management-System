const API_BASE = 'https://od-application-backend.onrender.com';

function getOrdinal(n) {
    const num = parseInt(n, 10) || 0;
    const s = ['th', 'st', 'nd', 'rd'];
    const v = num % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
}

function escHtml(s) {
    const d = document.createElement('div');
    d.textContent = s ?? '';
    return d.innerHTML;
}

document.addEventListener('DOMContentLoaded', async () => {
    const hodId = localStorage.getItem('hodId');
    const dept  = localStorage.getItem('userDept');
    if (!hodId || !dept || !getAuthToken()) { window.location.href = 'index.html'; return; }

    const name       = localStorage.getItem('userName') || 'HOD';
    const rollNumber = localStorage.getItem('userRollNumber') || '';

    // ── Set HOD details ──
    setEl('hodName', name);
    setEl('hodDept', dept);
    setEl('hodID',   rollNumber || ('HOD' + hodId));
    const avatar = document.getElementById('hodAvatar');
    if (avatar) { const sp = avatar.querySelector('span'); if (sp) sp.textContent = name.charAt(0).toUpperCase(); }

    let allODs = [];
    let allCerts = [];
    let certsLoaded = false;
    let currentFilter = 'pending';

    // ── Time-period filter ──
    let currentPeriod = 'all'; // 'all' | 'week' | 'month' | 'year'

    function periodStart(period) {
        const now = new Date();
        if (period === 'week') {
            const d = new Date(now); d.setDate(d.getDate() - d.getDay()); d.setHours(0,0,0,0); return d;
        }
        if (period === 'month') {
            const d = new Date(now.getFullYear(), now.getMonth(), 1); d.setHours(0,0,0,0); return d;
        }
        if (period === 'year') {
            const d = new Date(now.getFullYear(), 0, 1); d.setHours(0,0,0,0); return d;
        }
        return null;
    }

    function filterByPeriod(ods, period) {
        const start = periodStart(period);
        if (!start) return ods;
        return ods.filter(o => {
            const raw = o.appliedDate ?? o.AppliedDate ?? o.fromDate ?? o.FromDate;
            if (!raw) return false;
            const d = new Date(raw);
            return !isNaN(d) && d >= start;
        });
    }

    // Wire up time filter buttons
    document.querySelectorAll('.time-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentPeriod = btn.dataset.period;
            if (currentFilter === 'analytics') {
                loadAnalytics();
            } else {
                applyFilter(currentFilter);
            }
        });
    });

    // ── Register number → student lookup (name, department, year) ──
    // Group OD data only carries register numbers for non-applicant members,
    // so we fetch the full student list once and use it to resolve each
    // member's name/class for the certificate details table.
    let studentLookup = {};
    let allStudentsData = [];
    async function loadStudentLookup() {
        try {
            const res = await authFetch(`${API_BASE}/api/Student?_=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) return;
            const students = await res.json();
            allStudentsData = Array.isArray(students) ? students : [];
            studentLookup = {};
            allStudentsData.forEach(s => {
                const reg = (s.registerNumber || s.RegisterNumber || '').trim().toLowerCase();
                if (reg) studentLookup[reg] = {
                    name: s.name || s.Name || '',
                    department: s.department || s.Department || '',
                    section: s.section || s.Section || '',
                    year: s.year || s.Year || ''
                };
            });
            if (window.setStudentNameLookup) {
                const nameMap = {};
                Object.keys(studentLookup).forEach(k => {
                    nameMap[k] = studentLookup[k].name;
                });
                window.setStudentNameLookup(nameMap);
            }
            if (currentFilter === 'certificates' && certsLoaded) {
                renderCertificates(searchFilterCerts(allCerts));
            }
        } catch (err) { console.error('Student lookup load error:', err); }
    }
    function lookupStudent(reg) {
        return studentLookup[(reg || '').trim().toLowerCase()] || null;
    }

    // True once today is on/after the OD's own FromDate — covers an OD
    // currently in progress AND one whose dates are already fully over.
    // Used to split "Pending" (not started yet) from "No Action" (window
    // has begun or passed with no decision ever made).
    function odHasStarted(o) {
        if (!o.fromDate) return false;
        const from = new Date(o.fromDate);
        if (isNaN(from.getTime())) return false;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        from.setHours(0, 0, 0, 0);
        return today >= from;
    }
    function isPendingOd(o)  { return o.hodStatus === 'Pending' && !odHasStarted(o); }
    function isNoActionOd(o) { return o.hodStatus === 'Pending' && odHasStarted(o); }

    const sectionMeta = {
        pending: {
            title: 'Pending HOD Approval',
            emptyTitle: 'No OD Requests Here',
            emptyText: 'No requests found in this category.',
            icon: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'
        },
        ongoing: {
            title: 'No Action OD Requests',
            emptyTitle: 'No OD Requests Here',
            emptyText: 'No OD requests are stuck without action.',
            icon: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>'
        },
        approved: {
            title: 'Accepted OD Requests',
            emptyTitle: 'No OD Requests Here',
            emptyText: 'No requests found in this category.',
            icon: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'
        },
        rejected: {
            title: 'Rejected OD Requests',
            emptyTitle: 'No OD Requests Here',
            emptyText: 'No requests found in this category.',
            icon: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>'
        },
        certificates: {
            title: 'Finished OD Certificates',
            emptyTitle: 'No Certificates Here',
            emptyText: 'Once an approved OD\'s dates are finished, it will appear here.',
            icon: '<circle cx="12" cy="8" r="6"/><path d="M15.5 13.5 17 22l-5-3-5 3 1.5-8.5"/>'
        },
        analytics: {
            title: 'Analytics & Reports',
            emptyTitle: '',
            emptyText: '',
            icon: '<path d="M18 20V10"/><path d="M12 20V4"/><path d="M6 20v-6"/>'
        },
        calendar: {
            title: 'Working-Days Calendar',
            emptyTitle: '',
            emptyText: '',
            icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'
        }
    };

    async function loadODs() {
        try {
            const res = await authFetch(`${API_BASE}/api/Hod/ApprovedByFaculty/${encodeURIComponent(dept)}?_=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) { console.error('Load ODs failed:', res.status); return; }
            allODs = await res.json();
            deriveCertificatesFromODs();
            updateCounts(allODs);
            if (currentFilter !== 'certificates' && currentFilter !== 'analytics') applyFilter(currentFilter);
            else if (currentFilter === 'certificates') renderCertificates(searchFilterCerts(allCerts));
        } catch (err) { console.error(err); showToast('error', 'Failed to load ODs'); }
    }

    function deriveCertificatesFromODs() {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        allCerts = (allODs || []).filter(o => {
            if (o.hodStatus !== 'Approved') return false;
            const to = o.toDate ? new Date(o.toDate) : null;
            if (!to || isNaN(to.getTime())) return false;
            to.setHours(0, 0, 0, 0);
            return to < today;
        });
        certsLoaded = true;
        setEl('certificatesCount', allCerts.length);
    }

    // ── HOD Analytics — four-box department analytics with filters ──
    let hodTrendChartInst   = null;
    let hodStatusChartInst  = null;
    let hodSectionChartInst = null;
    let hodTypeChartInst    = null;

    const hodFilters = {
        academicYear: '',
        year: '',
        semester: '',
        classFilter: '',
        section: '',
        category: '',
        eventName: ''
    };
    let lastHodAnalyticsSummary = null;

    function chartTextColor() {
        return document.documentElement.getAttribute('data-theme') === 'light' ? '#334155' : '#cbd5e1';
    }
    function chartGridColor() {
        return document.documentElement.getAttribute('data-theme') === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    }

    function setSelectOptionsPreservingValue(selectEl, defaultLabel, items, formatLabel) {
        if (!selectEl) return;
        const prev = selectEl.value;
        selectEl.innerHTML = `<option value="">${escHtml(defaultLabel)}</option>`;
        const list = Array.isArray(items) ? items : [];
        list.forEach(item => {
            const val = String(item);
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = formatLabel ? formatLabel(item) : val;
            selectEl.appendChild(opt);
        });
        if (prev && list.some(item => String(item) === prev)) {
            selectEl.value = prev;
        }
    }

    function populateHodFilterOptionsFromServer(summary) {
        if (!summary) return;
        const yearOrd = (y) => {
            const n = parseInt(y, 10);
            if (!n) return `Year ${y}`;
            const s = ['th', 'st', 'nd', 'rd'];
            const v = n % 100;
            return `${n}${s[(v - 20) % 10] || s[v] || s[0]} Year`;
        };
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterAcademicYear'),
            'All Academic Years',
            summary.availableAcademicYears || []
        );
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterYear'),
            'All Years',
            summary.availableStudyYears || [],
            yearOrd
        );
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterSemester'),
            'All Semesters',
            summary.availableSemesters || [],
            (sem) => `Semester ${sem}`
        );
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterClass'),
            'All Classes',
            summary.availableClasses || []
        );
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterSection'),
            'All Sections',
            summary.availableSections || [],
            (s) => `Section ${s}`
        );
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterCategory'),
            'All Categories',
            summary.availableCategories || []
        );
        setSelectOptionsPreservingValue(
            document.getElementById('hodFilterEvent'),
            'All Events',
            summary.availableEvents || []
        );
    }

    let hodFiltersWired = false;
    function wireHodFilters() {
        if (hodFiltersWired) return;
        hodFiltersWired = true;
        const acSelect    = document.getElementById('hodFilterAcademicYear');
        const yearSelect  = document.getElementById('hodFilterYear');
        const semSelect   = document.getElementById('hodFilterSemester');
        const classSelect = document.getElementById('hodFilterClass');
        const secSelect   = document.getElementById('hodFilterSection');
        const catSelect   = document.getElementById('hodFilterCategory');
        const evSelect    = document.getElementById('hodFilterEvent');
        const resetBtn    = document.getElementById('hodFilterReset');

        const syncStateAndFetch = async () => {
            hodFilters.academicYear = acSelect?.value    || '';
            hodFilters.year         = yearSelect?.value  || '';
            hodFilters.semester     = semSelect?.value   || '';
            hodFilters.classFilter  = classSelect?.value || '';
            hodFilters.section      = secSelect?.value   || '';
            hodFilters.category     = catSelect?.value   || '';
            hodFilters.eventName    = evSelect?.value    || '';
            await loadAnalytics();
        };
        [acSelect, yearSelect, semSelect, classSelect, secSelect, catSelect, evSelect].forEach(el => {
            if (el) el.addEventListener('change', syncStateAndFetch);
        });
        if (resetBtn) {
            resetBtn.addEventListener('click', async () => {
                [acSelect, yearSelect, semSelect, classSelect, secSelect, catSelect, evSelect].forEach(el => { if (el) el.value = ''; });
                hodFilters.academicYear = '';
                hodFilters.year = '';
                hodFilters.semester = '';
                hodFilters.classFilter = '';
                hodFilters.section = '';
                hodFilters.category = '';
                hodFilters.eventName = '';
                await loadAnalytics();
            });
        }
    }

    async function loadAnalytics() {
        try {
            wireHodFilters();
            const params = new URLSearchParams();
            if (hodFilters.academicYear) params.append('academicYear', hodFilters.academicYear);
            if (hodFilters.year)         params.append('year', hodFilters.year);
            if (hodFilters.semester)     params.append('semester', hodFilters.semester);
            if (hodFilters.classFilter)  params.append('classFilter', hodFilters.classFilter);
            if (hodFilters.section)      params.append('section', hodFilters.section);
            if (hodFilters.category)     params.append('category', hodFilters.category);
            if (hodFilters.eventName)    params.append('eventName', hodFilters.eventName);
            params.append('_', Date.now().toString());

            const res = await authFetch(`${API_BASE}/api/OdApply/Analytics/${encodeURIComponent(dept)}?${params.toString()}`, { cache: 'no-store' });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                showToast('error', err.message || 'Failed to load analytics');
                return;
            }
            const summary = await res.json();
            lastHodAnalyticsSummary = summary;
            populateHodFilterOptionsFromServer(summary);
            renderHodAnalyticsFromSummary(summary);
        } catch (err) {
            console.error('Analytics error:', err);
            showToast('error', 'Network error loading analytics');
        }
    }

    function renderHodAnalyticsFromSummary(summary) {
        const tc = chartTextColor();
        const gc = chartGridColor();
        const isDark = document.documentElement.getAttribute('data-theme') !== 'light';

        const totalApps = summary?.totalOdApplications ?? 0;
        const approvedCount = summary?.approvedOds ?? 0;
        const pendingCount = summary?.pendingOds ?? 0;
        const rejectedCount = summary?.rejectedOds ?? 0;
        const noActionCount = summary?.noActionOds ?? 0;
        const soloCount = summary?.soloOdCount ?? 0;
        const groupCount = summary?.groupOdCount ?? 0;

        const totalsBadge = document.getElementById('hodAnalyticsSummaryTotals');
        if (totalsBadge) {
            totalsBadge.textContent = `${totalApps} Total · ${approvedCount} Approved · ${pendingCount} Pending · ${rejectedCount} Rejected`;
        }

        // ── BOX 1: OD Application Trend ──
        const monthlyTrend = Array.isArray(summary?.monthlyTrend) ? summary.monthlyTrend : [];
        const trendLabels = monthlyTrend.map(item => {
            const parts = String(item.monthKey || '').split('-');
            if (parts.length === 2) {
                return new Date(+parts[0], +parts[1] - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
            }
            return item.monthKey || '';
        });
        const trendData = monthlyTrend.map(item => item.count ?? 0);

        const hodTrendBadge = document.getElementById('hodTrendBadge');
        if (hodTrendBadge) hodTrendBadge.textContent = `${totalApps} total`;

        const trendCtx = document.getElementById('hodOdTrendChart');
        if (trendCtx && window.Chart) {
            if (hodTrendChartInst) hodTrendChartInst.destroy();
            hodTrendChartInst = new Chart(trendCtx, {
                type: 'line',
                data: {
                    labels: trendLabels.length ? trendLabels : ['No Data'],
                    datasets: [{
                        label: 'OD Applications',
                        data: trendData.length ? trendData : [0],
                        borderColor: '#6366f1',
                        backgroundColor: 'rgba(99,102,241,0.12)',
                        fill: true,
                        tension: 0.4,
                        pointRadius: 4,
                        pointBackgroundColor: '#6366f1',
                        borderWidth: 2.5
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } },
                    scales: {
                        x: { ticks: { color: tc, font: { size: 10 } }, grid: { color: gc } },
                        y: { beginAtZero: true, ticks: { color: tc, stepSize: 1, precision: 0 }, grid: { color: gc } }
                    }
                }
            });
        }

        // ── BOX 2: OD Status Distribution ──
        const statusCounts = { Approved: approvedCount, Pending: pendingCount, Rejected: rejectedCount, 'No Action': noActionCount };
        const stLabels = Object.keys(statusCounts).filter(k => statusCounts[k] > 0);
        const stData   = stLabels.map(k => statusCounts[k]);
        const stColors = { Approved: '#10b981', Pending: '#f59e0b', Rejected: '#f43f5e', 'No Action': '#64748b' };

        const hodStatusBadge = document.getElementById('hodStatusBadge');
        if (hodStatusBadge) hodStatusBadge.textContent = approvedCount + ' approved';

        const statusCtx = document.getElementById('hodOdStatusChart');
        if (statusCtx && window.Chart) {
            if (hodStatusChartInst) hodStatusChartInst.destroy();
            hodStatusChartInst = new Chart(statusCtx, {
                type: 'doughnut',
                data: {
                    labels: stLabels.length ? stLabels : ['No Data'],
                    datasets: [{
                        data: stData.length ? stData : [1],
                        backgroundColor: stLabels.length ? stLabels.map(k => stColors[k] || '#64748b') : ['#334155'],
                        borderColor: isDark ? 'rgba(15,23,42,0.95)' : '#ffffff',
                        borderWidth: 2.5
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '68%',
                    plugins: {
                        legend: { position: 'bottom', labels: { color: tc, font: { size: 11 }, padding: 12 } }
                    }
                }
            });
        }

        // ── BOX 3: OD by Section / Year ──
        const secEntries = Array.isArray(summary?.sectionYearCounts) ? summary.sectionYearCounts : [];

        const hodSectionBadge = document.getElementById('hodSectionBadge');
        if (hodSectionBadge) hodSectionBadge.textContent = `${secEntries.length} groups`;

        const secCtx = document.getElementById('hodSectionChart');
        if (secCtx && window.Chart) {
            if (hodSectionChartInst) hodSectionChartInst.destroy();
            hodSectionChartInst = new Chart(secCtx, {
                type: 'bar',
                data: {
                    labels: secEntries.length ? secEntries.map(x => x.label) : ['No Data'],
                    datasets: [{
                        label: 'OD Count',
                        data: secEntries.length ? secEntries.map(x => x.count) : [0],
                        backgroundColor: '#8b5cf6',
                        borderRadius: 6,
                        maxBarThickness: 40
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    indexAxis: 'y',
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { beginAtZero: true, ticks: { color: tc, stepSize: 1, precision: 0 }, grid: { color: gc } },
                        y: { ticks: { color: tc, font: { size: 10 } }, grid: { display: false } }
                    }
                }
            });
        }

        // ── BOX 4: Individual vs Group OD ──
        const hodTypeBadge = document.getElementById('hodTypeBadge');
        if (hodTypeBadge) hodTypeBadge.textContent = `${groupCount} group`;

        const typeCtx = document.getElementById('hodTypeChart');
        if (typeCtx && window.Chart) {
            if (hodTypeChartInst) hodTypeChartInst.destroy();
            hodTypeChartInst = new Chart(typeCtx, {
                type: 'bar',
                data: {
                    labels: ['Individual OD', 'Group OD'],
                    datasets: [{
                        label: 'Applications',
                        data: [soloCount, groupCount],
                        backgroundColor: ['#6366f1', '#a855f7'],
                        borderRadius: 8,
                        maxBarThickness: 60
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { ticks: { color: tc, font: { size: 11 } }, grid: { display: false } },
                        y: { beginAtZero: true, ticks: { color: tc, stepSize: 1, precision: 0 }, grid: { color: gc } }
                    }
                }
            });
        }
    }


    // ============================================
    // 4th Box: OD Student / Report Search
    // ============================================
    let currentReportSearchResults = [];

    function applyDatePreset(preset) {
        const startInput = document.getElementById('rptStartDate');
        const endInput = document.getElementById('rptEndDate');
        const errEl = document.getElementById('rptDateError');
        if (errEl) errEl.style.display = 'none';

        if (!startInput || !endInput) return;

        const now = new Date();
        const fmt = (d) => {
            const yr = d.getFullYear();
            const mo = String(d.getMonth() + 1).padStart(2, '0');
            const da = String(d.getDate()).padStart(2, '0');
            return `${yr}-${mo}-${da}`;
        };

        if (preset === 'all') {
            startInput.value = '';
            endInput.value = '';
        } else if (preset === 'week') {
            const d = new Date(now);
            const day = d.getDay(); // 0=Sun
            const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday
            const monday = new Date(d.setDate(diff));
            monday.setHours(0,0,0,0);
            const sunday = new Date(monday);
            sunday.setDate(monday.getDate() + 6);
            startInput.value = fmt(monday);
            endInput.value = fmt(sunday);
        } else if (preset === 'month') {
            const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
            const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
            startInput.value = fmt(firstDay);
            endInput.value = fmt(lastDay);
        } else if (preset === 'year') {
            const firstDay = new Date(now.getFullYear(), 0, 1);
            const lastDay = new Date(now.getFullYear(), 11, 31);
            startInput.value = fmt(firstDay);
            endInput.value = fmt(lastDay);
        }
    }

    function initReportSearch() {
        const btnSearch = document.getElementById('btnSearchReport');
        const btnClear = document.getElementById('btnClearReport');
        const btnPrint = document.getElementById('btnPrintReport');
        const selOdType = document.getElementById('rptOdType');
        const selCert = document.getElementById('rptCertification');
        const selDatePreset = document.getElementById('rptDatePreset');
        const startInput = document.getElementById('rptStartDate');
        const endInput = document.getElementById('rptEndDate');

        if (btnSearch && btnSearch.dataset.bound === 'true') {
            return; // idempotent: prevent duplicate listener attachments
        }
        if (btnSearch) btnSearch.dataset.bound = 'true';

        btnSearch?.addEventListener('click', doSearchReport);
        btnClear?.addEventListener('click', doClearReport);
        btnPrint?.addEventListener('click', doPrintReport);
        selOdType?.addEventListener('change', () => doSearchReport());
        selCert?.addEventListener('change', () => doSearchReport());

        selDatePreset?.addEventListener('change', (e) => {
            applyDatePreset(e.target.value);
            doSearchReport();
        });

        startInput?.addEventListener('change', () => {
            const presetSel = document.getElementById('rptDatePreset');
            if (presetSel && presetSel.value !== 'custom') presetSel.value = 'custom';
            doSearchReport();
        });

        endInput?.addEventListener('change', () => {
            const presetSel = document.getElementById('rptDatePreset');
            if (presetSel && presetSel.value !== 'custom') presetSel.value = 'custom';
            doSearchReport();
        });

        const inputs = [
            'rptStudentName',
            'rptRegisterNumber',
            'rptClassYearSection',
            'rptEventName',
            'rptCollegeName'
        ];

        inputs.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        doSearchReport();
                    }
                });
            }
        });
    }

    async function doSearchReport() {
        const studentName = document.getElementById('rptStudentName')?.value.trim() || '';
        const registerNumber = document.getElementById('rptRegisterNumber')?.value.trim() || '';
        const classYearSection = document.getElementById('rptClassYearSection')?.value.trim() || '';
        const eventName = document.getElementById('rptEventName')?.value.trim() || '';
        const collegeName = document.getElementById('rptCollegeName')?.value.trim() || '';
        const odType = document.getElementById('rptOdType')?.value || 'All';
        const certification = document.getElementById('rptCertification')?.value || 'All';
        const startDate = document.getElementById('rptStartDate')?.value.trim() || '';
        const endDate = document.getElementById('rptEndDate')?.value.trim() || '';
        const errEl = document.getElementById('rptDateError');

        if (startDate && endDate && endDate < startDate) {
            if (errEl) {
                errEl.textContent = 'End date cannot be before start date';
                errEl.style.display = 'block';
            }
            showToast('error', 'End date cannot be before start date');
            return;
        } else {
            if (errEl) errEl.style.display = 'none';
        }

        const tbody = document.getElementById('odReportTableBody');
        const badge = document.getElementById('rptResultBadge');

        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="15" class="report-empty-cell">
                        <span class="spinner" style="display:inline-block;width:18px;height:18px;vertical-align:middle;margin-right:8px;border:2px solid #e2e8f0;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;"></span>
                        Searching OD records...
                    </td>
                </tr>
            `;
        }

        try {
            const params = new URLSearchParams();
            if (dept) params.append('department', dept);
            if (studentName) params.append('studentName', studentName);
            if (registerNumber) params.append('registerNumber', registerNumber);
            if (classYearSection) params.append('classYearSection', classYearSection);
            if (eventName) params.append('eventName', eventName);
            if (collegeName) params.append('collegeName', collegeName);
            if (odType && odType !== 'All') params.append('odType', odType);
            if (certification && certification !== 'All') params.append('certification', certification);
            if (startDate) params.append('startDate', startDate);
            if (endDate) params.append('endDate', endDate);
            params.append('_', Date.now());

            const res = await authFetch(`${API_BASE}/api/OdApply/ReportSearch?${params.toString()}`, { cache: 'no-store' });
            if (!res.ok) {
                if (tbody) tbody.innerHTML = '<tr><td colspan="15" class="report-empty-cell error">Failed to search OD records.</td></tr>';
                return;
            }

            const data = await res.json();
            currentReportSearchResults = Array.isArray(data) ? data : [];
            renderReportSearchResults(currentReportSearchResults);
        } catch (err) {
            console.error('Report search error:', err);
            if (tbody) tbody.innerHTML = '<tr><td colspan="15" class="report-empty-cell error">Network error occurred during search.</td></tr>';
        }
    }

    // Map certification/winning status string to result-tag CSS modifier class
    function resultTagClass(status) {
        if (!status) return 'empty';
        const s = String(status).trim().toLowerCase();
        if (s === 'not submitted' || s === 'none' || s === '-' || s === '') return 'empty';
        if (s.includes('1st') || s.includes('first') || s.includes('winner') || s.includes('gold')) return 'gold';
        if (s.includes('2nd') || s.includes('second') || s.includes('runner') || s.includes('silver')) return 'silver';
        if (s.includes('3rd') || s.includes('third') || s.includes('bronze')) return 'bronze';
        if (s.includes('submitted') || s.includes('participat')) return 'neutral';
        return 'other';
    }

    function renderReportSearchResults(list) {
        const tbody = document.getElementById('odReportTableBody');
        const badge = document.getElementById('rptResultBadge');

        if (badge) {
            badge.style.display = 'inline-block';
            badge.textContent = `${list.length} record(s) found`;
            badge.className = list.length > 0 ? 'report-status-badge success' : 'report-status-badge empty';
        }

        if (!tbody) return;

        if (!list || list.length === 0) {
            tbody.innerHTML = '<tr><td colspan="15" class="report-empty-cell">No matching OD records found.</td></tr>';
            return;
        }

        tbody.innerHTML = list.map((item, idx) => {
            const memberCount = item.members ? item.members.length : 0;
            const groupTag = item.isGroupOd
                ? `<span class="report-group-pill" title="Group: ${escHtml(item.groupName || 'Group')} (${memberCount} members)">Group (${memberCount})</span>`
                : '';

            let regDisplay = escHtml(item.registerNumber || '-');
            if (item.isGroupOd && item.members && item.members.length > 0) {
                const memberListStr = item.members.map(m => `${m.registerNumber} (${m.studentName})`).join(', ');
                regDisplay = `<div class="reg-lead">${escHtml(item.registerNumber || '-')}</div><div class="reg-members" title="${escHtml(memberListStr)}">Members: ${escHtml(item.members.map(m => m.registerNumber).join(', '))}</div>`;
            }

            const statusClass = (item.overallStatus || '').toLowerCase().includes('approved') ? 'badge-approved'
                : (item.overallStatus || '').toLowerCase().includes('rejected') ? 'badge-rejected'
                : 'badge-pending';

            const facStatusClass = (item.facultyStatus || '').toLowerCase().includes('approved') ? 'status-text-approved'
                : (item.facultyStatus || '').toLowerCase().includes('rejected') ? 'status-text-rejected'
                : 'status-text-pending';

            const hodStatusClass = (item.hodStatus || '').toLowerCase().includes('approved') ? 'status-text-approved'
                : (item.hodStatus || '').toLowerCase().includes('rejected') ? 'status-text-rejected'
                : 'status-text-pending';

            const certStatus = item.certificationStatus || 'Not Submitted';
            const certTagCls = resultTagClass(certStatus);

            return `
                <tr>
                    <td class="cell-index">${idx + 1}</td>
                    <td>
                        <div class="cell-student-name">
                            <b>${escHtml(item.studentName || '-')}</b>
                            ${groupTag}
                        </div>
                    </td>
                    <td>${regDisplay}</td>
                    <td>${escHtml(item.className || '-')}</td>
                    <td>${item.year ? 'Year ' + item.year : '-'}</td>
                    <td><span class="section-tag">${escHtml(item.section || '-')}</span></td>
                    <td>${escHtml(item.eventName || '-')}</td>
                    <td>${escHtml(item.collegeName || '-')}</td>
                    <td><span class="od-type-pill ${item.isGroupOd ? 'group' : 'solo'}">${escHtml(item.odType || (item.isGroupOd ? 'Group OD' : 'Solo OD'))}</span></td>
                    <td>${fmtDate(item.fromDate)}</td>
                    <td>${fmtDate(item.toDate)}</td>
                    <td>${fmtDate(item.appliedDate)}</td>
                    <td><span class="report-status-pill ${statusClass}">${escHtml(item.overallStatus || 'Pending')}</span></td>
                    <td class="cell-approval-details">
                        <div>Faculty: <span class="${facStatusClass}"><b>${escHtml(item.facultyStatus || 'Pending')}</b></span></div>
                        <div>HOD: <span class="${hodStatusClass}"><b>${escHtml(item.hodStatus || 'Pending')}</b></span></div>
                    </td>
                    <td><span class="result-tag ${certTagCls}">${escHtml(certStatus)}</span></td>
                </tr>
            `;
        }).join('');
    }

    function doClearReport() {
        const studentName = document.getElementById('rptStudentName');
        const registerNumber = document.getElementById('rptRegisterNumber');
        const classYearSection = document.getElementById('rptClassYearSection');
        const eventName = document.getElementById('rptEventName');
        const collegeName = document.getElementById('rptCollegeName');
        const odType = document.getElementById('rptOdType');
        const certEl = document.getElementById('rptCertification');
        const datePreset = document.getElementById('rptDatePreset');
        const startDate = document.getElementById('rptStartDate');
        const endDate = document.getElementById('rptEndDate');
        const errEl = document.getElementById('rptDateError');
        const tbody = document.getElementById('odReportTableBody');
        const badge = document.getElementById('rptResultBadge');

        if (studentName) studentName.value = '';
        if (registerNumber) registerNumber.value = '';
        if (classYearSection) classYearSection.value = '';
        if (eventName) eventName.value = '';
        if (collegeName) collegeName.value = '';
        if (odType) odType.value = 'All';
        if (certEl) certEl.value = 'All';
        if (datePreset) datePreset.value = 'all';
        if (startDate) startDate.value = '';
        if (endDate) endDate.value = '';
        if (errEl) errEl.style.display = 'none';

        currentReportSearchResults = [];

        if (badge) {
            badge.style.display = 'none';
            badge.textContent = '';
        }

        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="15" class="report-empty-cell">Use the filters above and click Search to display OD reports.</td></tr>';
        }
    }

    async function doPrintReport() {
        const studentName = document.getElementById('rptStudentName')?.value.trim() || '';
        const registerNumber = document.getElementById('rptRegisterNumber')?.value.trim() || '';
        const classYearSection = document.getElementById('rptClassYearSection')?.value.trim() || '';
        const eventName = document.getElementById('rptEventName')?.value.trim() || '';
        const collegeName = document.getElementById('rptCollegeName')?.value.trim() || '';
        const odType = document.getElementById('rptOdType')?.value || 'All';
        const certification = document.getElementById('rptCertification')?.value || 'All';
        const startDate = document.getElementById('rptStartDate')?.value.trim() || '';
        const endDate = document.getElementById('rptEndDate')?.value.trim() || '';

        const params = new URLSearchParams();
        if (dept) params.append('department', dept);
        if (studentName) params.append('studentName', studentName);
        if (registerNumber) params.append('registerNumber', registerNumber);
        if (classYearSection) params.append('classYearSection', classYearSection);
        if (eventName) params.append('eventName', eventName);
        if (collegeName) params.append('collegeName', collegeName);
        if (odType && odType !== 'All') params.append('odType', odType);
        if (certification && certification !== 'All') params.append('certification', certification);
        if (startDate) params.append('startDate', startDate);
        if (endDate) params.append('endDate', endDate);
        params.append('_', Date.now());

        showToast('info', 'Generating Excel report (.xlsx)...');

        const exportUrl = `${API_BASE}/api/OdApply/ReportExportExcel?${params.toString()}`;
        try {
            const res = await authFetch(exportUrl);
            if (!res.ok) {
                showToast('error', `Download failed (HTTP ${res.status})`);
                return;
            }
            const blob = await res.blob();
            const filename = `OD_Report_${dept || 'Dept'}_${new Date().toISOString().slice(0, 10)}.xlsx`;
            const blobUrl = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = filename;
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            setTimeout(() => {
                document.body.removeChild(link);
                window.URL.revokeObjectURL(blobUrl);
            }, 2000);
            showToast('success', 'Excel report downloaded successfully.');
        } catch (err) {
            console.error('Download error:', err);
            // Fallback for popup/iframe blockers
            window.open(exportUrl, '_blank');
        }
    }

    // ── Load certificates (view-only) — HOD-approved ODs whose dates have finished ──
    async function loadCertificates() {
        try {
            // Cache-bust: avoids a stale cached response masking a certificate
            // the student just uploaded.
            const res = await authFetch(`${API_BASE}/api/Hod/ApprovedByFaculty/${encodeURIComponent(dept)}?_=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) { console.error('Load certificates failed:', res.status); return; }
            const data = await res.json();
            const today = new Date(); today.setHours(0, 0, 0, 0);
            allCerts = data.filter(o => {
                if (o.hodStatus !== 'Approved') return false;
                const to = o.toDate ? new Date(o.toDate) : null;
                if (!to || isNaN(to.getTime())) return false;
                to.setHours(0, 0, 0, 0);
                return to < today;
            });
            certsLoaded = true;
            setEl('certificatesCount', allCerts.length);
            if (currentFilter === 'certificates') renderCertificates(searchFilterCerts(allCerts));
        } catch (err) { console.error(err); showToast('error', 'Failed to load certificates'); }
    }

    function updateCounts(ods) {
        const pending  = ods.filter(isPendingOd).length;
        const ongoing  = ods.filter(isNoActionOd).length;
        const approved = ods.filter(o => o.hodStatus === 'Approved').length;
        const rejected = ods.filter(o => o.hodStatus === 'Rejected').length;

        setEl('statTotal',    ods.length);
        setEl('statPending',  pending);
        setEl('statApproved', approved);
        setEl('pendingCount',  pending);
        setEl('ongoingCount',  ongoing);
        setEl('approvedCount', approved);
        setEl('rejectedCount', rejected);
    }

    function searchFilterCerts(certs) {
        const searchInput = document.getElementById('searchInput');
        if (searchInput && searchInput.value.trim()) {
            const q = searchInput.value.trim().toLowerCase();
            return certs.filter(o => {
                if ((o.registerNumber || '').toLowerCase().includes(q)) return true;
                const members = (o.registerNumbers || '').split(',').map(r => r.trim().toLowerCase());
                return members.some(m => m.includes(q));
            });
        }
        return certs;
    }

    /**
     * Returns [{ registerNumber, cert, isRejected }] for one OD — the member
     * list for a group OD, or a single-entry list for a solo OD. isRejected
     * is true when faculty rejected that member and HOD hasn't overridden it.
     */
    function getMemberCertRows(od) {
        const certList = od.certificates ?? od.Certificates ?? [];
        const findCert = (reg) => certList.find(c =>
            ((c.registerNumber ?? c.RegisterNumber ?? '').trim().toLowerCase()) === reg.trim().toLowerCase()
        ) || null;

        const rejectedList = (od.facultyRejectedRegisterNumbers ?? od.FacultyRejectedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);
        const overriddenList = (od.hodApprovedRegisterNumbers ?? od.HodApprovedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);
        const isRejected = (reg) => {
            const r = reg.trim().toLowerCase();
            return rejectedList.includes(r) && !overriddenList.includes(r);
        };

        if (od.isGroupOd) {
            const members = (od.registerNumbers || '').split(',').map(r => r.trim()).filter(r => r);
            return members.map(reg => ({ registerNumber: reg, cert: findCert(reg), isRejected: isRejected(reg) }));
        }
        const reg = od.registerNumber || '';
        return [{ registerNumber: reg, cert: findCert(reg), isRejected: isRejected(reg) }];
    }

    function applySectionMeta(filter) {
        const meta = sectionMeta[filter] || sectionMeta.pending;
        const titleEl = document.querySelector('#sectionTitle h2');
        if (titleEl) {
            const svg = titleEl.querySelector('svg');
            titleEl.innerHTML = '';
            if (svg) {
                svg.innerHTML = meta.icon;
                titleEl.appendChild(svg);
            } else {
                const newSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                newSvg.setAttribute('viewBox', '0 0 24 24');
                newSvg.setAttribute('fill', 'none');
                newSvg.setAttribute('stroke', 'currentColor');
                newSvg.setAttribute('stroke-width', '2');
                newSvg.innerHTML = meta.icon;
                titleEl.appendChild(newSvg);
            }
            const span = document.createElement('span');
            span.textContent = ' ' + meta.title;
            titleEl.appendChild(document.createTextNode(' '));
            titleEl.appendChild(span);
        }
        const emptyTitleEl = document.querySelector('#emptyState h3');
        const emptyTextEl  = document.querySelector('#emptyState p');
        if (emptyTitleEl) emptyTitleEl.textContent = meta.emptyTitle;
        if (emptyTextEl)  emptyTextEl.textContent  = meta.emptyText;
    }

    function applyFilter(filter) {
        currentFilter = filter;
        const searchBox = document.getElementById('searchBox');
        const requestsContainer = document.getElementById('requestsContainer');
        const emptyState = document.getElementById('emptyState');
        const analyticsView = document.getElementById('analyticsView');
        const calendarView = document.getElementById('calendarView');
        applySectionMeta(filter);

        const timeBar = document.getElementById('timeFilterBar');

        if (filter === 'calendar') {
            if (searchBox) searchBox.style.display = 'none';
            if (timeBar)   timeBar.style.display = 'none';
            if (requestsContainer) requestsContainer.style.display = 'none';
            if (emptyState) emptyState.style.display = 'none';
            if (analyticsView) analyticsView.style.display = 'none';
            if (calendarView) calendarView.style.display = 'block';
            setEl('sectionCount', '');
            loadCalendarData();
            return;
        }
        if (calendarView) calendarView.style.display = 'none';

        if (filter === 'analytics') {
            if (searchBox) searchBox.style.display = 'none';
            if (timeBar)   timeBar.style.display = 'flex';
            if (requestsContainer) requestsContainer.style.display = 'none';
            if (emptyState) emptyState.style.display = 'none';
            if (analyticsView) analyticsView.style.display = 'block';
            setEl('sectionCount', '');
            loadAnalytics();
            return;
        }
        if (requestsContainer) requestsContainer.style.display = '';
        if (analyticsView) analyticsView.style.display = 'none';

        if (filter === 'certificates') {
            if (timeBar)   timeBar.style.display = 'none';
            if (searchBox) searchBox.style.display = 'block';
            if (certsLoaded) {
                renderCertificates(searchFilterCerts(allCerts));
            } else {
                const c = document.getElementById('requestsContainer');
                if (c) c.innerHTML = '<div style="padding:24px;text-align:center;color:#94a3b8;font-size:14px">Loading certificates...</div>';
                loadCertificates();
            }
            return;
        }

        if (searchBox) searchBox.style.display = (filter === 'approved' || filter === 'rejected') ? 'block' : 'none';
        if (timeBar)   timeBar.style.display = 'flex';

        // "Pending"   = still awaiting HOD decision and the OD hasn't started
        // yet.
        // "No Action" = still awaiting HOD decision but the OD's window has
        // already begun OR fully finished (today is on/after FromDate) —
        // locked from approve/reject, so split out from Pending.
        let filtered;
        if      (filter === 'pending')  filtered = allODs.filter(isPendingOd);
        else if (filter === 'ongoing')  filtered = allODs.filter(isNoActionOd);
        else if (filter === 'approved') filtered = allODs.filter(o => o.hodStatus === 'Approved');
        else if (filter === 'rejected') filtered = allODs.filter(o => o.hodStatus === 'Rejected');
        else filtered = allODs;

        filtered = filterByPeriod(filtered, currentPeriod);

        const searchInput = document.getElementById('searchInput');
        if (searchInput && searchInput.value.trim()) {
            const q = searchInput.value.trim().toLowerCase();
            filtered = filtered.filter(o => (o.registerNumber||'').toLowerCase().includes(q));
        }

        // Pending requests are sorted by soonest-starting OD first, so the
        // most time-sensitive requests bubble to the top. Ongoing requests
        // are sorted by soonest-ending first.
        if (filter === 'pending') {
            filtered = [...filtered].sort((a, b) => {
                const da = a.fromDate ? new Date(a.fromDate).getTime() : Infinity;
                const db = b.fromDate ? new Date(b.fromDate).getTime() : Infinity;
                return da - db;
            });
        } else if (filter === 'ongoing') {
            filtered = [...filtered].sort((a, b) => {
                const da = a.toDate ? new Date(a.toDate).getTime() : Infinity;
                const db = b.toDate ? new Date(b.toDate).getTime() : Infinity;
                return da - db;
            });
        }

        renderODs(filtered, filter);
    }

    // Keeps full OD objects addressable by id so the "View Details" modal can
    // look up complete data (including group members) without stuffing it all
    // into onclick attributes.
    let odsById = {};

    function ecBadgeClassHod(status) {
        const s = (status || '').trim().toLowerCase();
        if (s === 'approved') return 'approved';
        if (s === 'rejected') return 'rejected';
        if (s === 'not assigned') return 'unassigned';
        return 'pending';
    }

    function renderEventCoordinatorAckBoxHod(od) {
        if (!od || !od.requiresEventCoordinatorAck) return '';
        const ecStatus = od.eventCoordinatorStatus || 'Pending';
        const ecName = od.eventCoordinatorName ? escHtml(od.eventCoordinatorName) : 'Not Assigned';
        const ackDate = od.eventCoordinatorActionDate ? fmtDT(od.eventCoordinatorActionDate) : '';
        const remarks = od.eventCoordinatorRemarks ? escHtml(od.eventCoordinatorRemarks) : '';
        const ecRejList = (od.eventCoordinatorRejectedRegisterNumbers || '').split(',').map(r => r.trim()).filter(Boolean);
        let auditMap = {};
        try { if (od.eventCoordinatorMemberRemarks) auditMap = JSON.parse(od.eventCoordinatorMemberRemarks) || {}; } catch {}

        let metaLines = `<div class="ec-ack-meta"><strong>Coordinator:</strong> ${ecName}`;
        if (od.competitionType) metaLines += ` &nbsp;|&nbsp; <strong>Type:</strong> ${escHtml(od.competitionType)}`;
        metaLines += `</div>`;
        if (ackDate) metaLines += `<div class="ec-ack-meta"><strong>Acknowledged On:</strong> ${escHtml(ackDate)}</div>`;
        if (remarks) metaLines += `<div class="ec-ack-meta"><strong>Remarks:</strong> ${remarks}</div>`;
        if (ecRejList.length > 0) {
            const parts = ecRejList.map(reg => {
                const info = auditMap[reg.toUpperCase()] || auditMap[reg] || {};
                return `${escHtml(reg)}${info.reason ? ' (' + escHtml(info.reason) + ')' : ''}`;
            });
            metaLines += `<div class="ec-ack-meta" style="color:#fca5a5;"><strong>EC Rejected Member(s):</strong> ${parts.join(', ')}</div>`;
        }
        if (od.isDateEdited) {
            metaLines += `<div class="ec-ack-meta" style="color:#5eead4;"><strong>Dates Updated ${od.dateEditedBy ? 'by ' + escHtml(od.dateEditedBy) : ''}:</strong> ${escHtml(fmtDate(od.originalFromDate) || '-')} → ${escHtml(fmtDate(od.originalToDate) || '-')} ⟶ <b>${escHtml(fmtDate(od.fromDate) || '-')} → ${escHtml(fmtDate(od.toDate) || '-')}</b></div>`;
        }

        let overrideHtml = '';
        if (od.staffOverrideUsed) {
            overrideHtml = `<div class="ec-override-tag"><strong>Staff Override Forwarded</strong>${od.staffOverrideByName ? ' by ' + escHtml(od.staffOverrideByName) : ''}${od.staffOverrideReason ? ' — ' + escHtml(od.staffOverrideReason) : ''}</div>`;
        }

        return `
            <div class="ec-ack-box">
                <div class="ec-ack-header">
                    <strong>Event Coordinator Acknowledgement:</strong>
                    <span class="ec-badge ${ecBadgeClassHod(ecStatus)}">${escHtml(ecStatus)}</span>
                </div>
                ${metaLines}
                ${overrideHtml}
            </div>`;
    }

    function renderODs(ods, filter) {
        const container = document.getElementById('requestsContainer');
        const empty     = document.getElementById('emptyState');
        setEl('sectionCount', `Total: ${ods.length}`);
        setEl('sectionTotalBadge', `Total: ${ods.length}`);

        if (!ods || ods.length === 0) {
            if (container) container.innerHTML = '';
            if (empty) empty.style.display = 'flex';
            return;
        }
        if (empty) empty.style.display = 'none';
        ods.forEach(od => { odsById[od.odId] = od; });
        if (container) container.innerHTML = ods.map(od => {
            const countdown = odDateCountdownLabel(od.fromDate, od.toDate);
            const missingCerts = od.missingPreviousCertificates || od.MissingPreviousCertificates || [];
            const members = (od.registerNumbers || od.RegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
            const totalGroupMembersCount = od.isGroupOd ? (members.length || 1) : 1;
            const missingCertBannerHtml = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missingCerts, od.isGroupOd, totalGroupMembersCount) : '';
            const regHtml = window.renderRegHover ? window.renderRegHover(od.registerNumber, od.studentName) : (od.registerNumber || '');

            return `
            <div class="request-card" data-odid="${od.odId}">
                ${missingCertBannerHtml}
                ${countdown.text ? `<div class="od-countdown-banner ${countdown.cls}">${countdown.text}</div>` : ''}
                <div class="card-header">
                    <div class="student-avatar">${(od.studentName||'S').charAt(0).toUpperCase()}</div>
                    <div class="student-info">
                        <h3>${od.studentName || ''} ${od.isGroupOd ? `<span class="status-badge" style="font-size:10px;padding:2px 8px;margin-left:6px;background:rgba(14,165,233,0.15);color:#7dd3fc;border:1px solid rgba(14,165,233,0.3)">GROUP: ${od.groupName || ''}</span>` : ''} ${od.competitionType ? `<span class="competition-tag" title="Competition Type" style="font-size:10px;padding:2px 8px;margin-left:4px">${escCompTypeHod(od.competitionType)}</span>` : ''}</h3>
                        <p>${regHtml} &bull; ${od.department || ''} &bull; Year ${od.year || ''}</p>
                    </div>
                    <span class="status-badge approved">Faculty ✓</span>
                </div>
                <div class="card-body">
                    <p><strong>OD #:</strong> ${window.formatOdId ? window.formatOdId(od.odId) : od.odId}</p>
                    <p><strong>Event:</strong> ${od.event || ''}</p>
                    <p><strong>College:</strong> ${od.collegeIndustry || ''}</p>
                    <p><strong>Dates:</strong> ${fmtDate(od.fromDate)} → ${fmtDate(od.toDate)} &nbsp;|&nbsp; <strong>Days:</strong> ${od.numberOfDays || ''}</p>
                    <p><strong>Applied On:</strong> ${fmtDT(od.appliedDate)}</p>
                    <p><strong>Reason:</strong> ${od.reason || ''}</p>
                    ${renderEventCoordinatorAckBoxHod(od)}
                    <p style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06)">
                        <strong>HOD Status:</strong>
                        <span class="status-badge ${bdg(od.hodStatus)}" style="font-size:11px;padding:2px 10px;margin-left:6px">${od.hodStatus || 'Pending'}</span>
                    </p>
                    ${od.isGroupOd ? renderMemberChipsHod(od) : ''}
                </div>
                <div class="card-actions">
                    <button type="button" class="view-details-btn" data-odid="${od.odId}">View Details</button>
                    ${od.hodStatus === 'Pending'
                        ? ((countdown.cls === 'od-countdown-ongoing' || countdown.cls === 'od-countdown-done')
                            ? `<p class="od-ongoing-lock-note">${countdown.cls === 'od-countdown-done' ? 'This OD has already ended — it can no longer be approved or rejected.' : 'This OD is already ongoing — it can no longer be approved or rejected.'}</p>`
                            : `<button class="btn-approve" onclick="approveOD(${od.odId},'${esc(od.studentName)}')">✓ Final Approve</button>
                    <button class="btn-reject"  onclick="rejectOD(${od.odId},'${esc(od.studentName)}')">✕ Reject</button>`)
                        : ''}
                </div>
            </div>`;
        }).join('');
    }

    // ── OD Full Details modal (view-only, mirrors the student page's modal) ──
    const odDetailOverlay = document.getElementById('odDetailOverlay');
    function openOdDetailModal(od) {
        if (!od) return;
        const overall = od.hodStatus === 'Approved' ? 'approved'
            : (od.hodStatus === 'Rejected' || od.facultyStatus === 'Rejected') ? 'rejected'
            : 'pending';
        const overallLabel = od.hodStatus === 'Approved' ? 'Fully Approved ✓'
            : od.hodStatus === 'Rejected' ? 'Rejected by HOD'
            : od.facultyStatus === 'Rejected' ? 'Rejected by Faculty'
            : od.facultyStatus === 'Approved' ? 'Awaiting HOD'
            : 'Pending';

        const modalMissingBannerEl = document.getElementById('odDetailMissingCertBanner');
        if (modalMissingBannerEl) {
            const missingCerts = od.missingPreviousCertificates || od.MissingPreviousCertificates || [];
            const members = (od.registerNumbers || od.RegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
            const totalGroupMembersCount = od.isGroupOd ? (members.length || 1) : 1;
            modalMissingBannerEl.innerHTML = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missingCerts, od.isGroupOd, totalGroupMembersCount) : '';
        }

        setEl('odDetailEvent', od.event || '');
        setEl('odDetailEventName', od.event || od.Event || '-');
        const compTypeEl = document.getElementById('odDetailCompetitionTypeHod');
        if (compTypeEl) compTypeEl.textContent = od.competitionType || '-';
        const overallBadge = document.getElementById('odDetailOverallBadge');
        if (overallBadge) { overallBadge.className = `badge-${bdg(overall === 'approved' ? 'Approved' : overall === 'rejected' ? 'Rejected' : 'Pending')}`; overallBadge.textContent = overallLabel; }

        setEl('odDetailStudent', od.studentName || '');
        const regEl = document.getElementById('odDetailRegNo');
        if (regEl) {
            const r = od.registerNumber || '';
            const n = od.studentName || '';
            regEl.innerHTML = window.renderRegHover ? window.renderRegHover(r, n) : escHtml(r);
        }
        setEl('odDetailDeptSection', [od.department, od.section ? `Section ${od.section}` : ''].filter(Boolean).join(' • '));
        setEl('odDetailYear', od.year || '-');
        setEl('odDetailCollege', od.collegeIndustry || '');
        setEl('odDetailFromDate', fmtDate(od.fromDate));
        setEl('odDetailToDate', fmtDate(od.toDate));
        // Start Time / End Time — display as 12-hr or '-' for old ODs
        function fmt12hHod(t) {
            if (!t) return '-';
            const [h, m] = t.split(':').map(Number);
            const ampm = h >= 12 ? 'PM' : 'AM';
            return `${h % 12 || 12}:${String(m).padStart(2,'0')} ${ampm}`;
        }
        setEl('odDetailStartTime', fmt12hHod(od.startTime ?? od.StartTime ?? null));
        setEl('odDetailEndTime',   fmt12hHod(od.endTime   ?? od.EndTime   ?? null));
        const countdown = odDateCountdownLabel(od.fromDate, od.toDate);
        setEl('odDetailDays', od.numberOfDays ? `${od.numberOfDays}${countdown.text ? ' (' + countdown.text + ')' : ''}` : '-');
        setEl('odDetailApplied', fmtDT(od.appliedDate));
        setEl('odDetailReason', od.reason || 'No reason provided');

        // Alter-days panel — show Edit button for pending ODs
        alterDaysOdId = od.odId;
        const isPending = (od.hodStatus === 'Pending' || od.facultyStatus === 'Pending');
        if (editDatesRow)  editDatesRow.style.display  = isPending ? 'flex' : 'none';
        if (alterPanel)    alterPanel.style.display    = 'none';
        if (alterFromInp)  alterFromInp.value          = toInputDate(od.fromDate);
        if (alterToInp)    alterToInp.value            = toInputDate(od.toDate);
        if (alterStartInp) alterStartInp.value         = od.startTime || od.StartTime || '';
        if (alterEndInp)   alterEndInp.value           = od.endTime   || od.EndTime   || '';
        if (alterDaysInp)  alterDaysInp.value          = od.numberOfDays ?? '';
        recomputeDaysAndTime();

        const ecDetailRow = document.getElementById('odDetailEventCoordRow');
        const ecDetailVal = document.getElementById('odDetailEventCoordValue');
        const ovDetailRow = document.getElementById('odDetailOverrideRow');
        const ovDetailVal = document.getElementById('odDetailOverrideValue');
        if (ecDetailRow && ecDetailVal) {
            if (od.requiresEventCoordinatorAck) {
                const ecStatus = od.eventCoordinatorStatus || 'Pending';
                let ecHtml = `<span class="ec-badge ${ecBadgeClassHod(ecStatus)}">${escHtml(ecStatus)}</span>`;
                if (od.eventCoordinatorName) ecHtml += ` <span style="margin-left:8px;">(${escHtml(od.eventCoordinatorName)})</span>`;
                if (od.eventCoordinatorActionDate) ecHtml += `<div style="font-size:12px;opacity:0.8;margin-top:4px;">Action Date: ${escHtml(fmtDT(od.eventCoordinatorActionDate))}</div>`;
                if (od.eventCoordinatorRemarks) ecHtml += `<div style="font-size:12px;opacity:0.9;margin-top:4px;">Remarks: ${escHtml(od.eventCoordinatorRemarks)}</div>`;
                ecDetailVal.innerHTML = ecHtml;
                ecDetailRow.style.display = 'flex';
            } else {
                ecDetailRow.style.display = 'none';
            }
        }
        if (ovDetailRow && ovDetailVal) {
            if (od.requiresEventCoordinatorAck && od.staffOverrideUsed) {
                let ovHtml = `<span class="ec-badge pending">Staff Override Forwarded</span>`;
                if (od.staffOverrideByName) ovHtml += ` <span style="margin-left:8px;">by ${escHtml(od.staffOverrideByName)}</span>`;
                if (od.staffOverrideDate) ovHtml += `<div style="font-size:12px;opacity:0.8;margin-top:4px;">Date: ${escHtml(fmtDT(od.staffOverrideDate))}</div>`;
                if (od.staffOverrideReason) ovHtml += `<div style="font-size:12px;opacity:0.9;margin-top:4px;">Reason: ${escHtml(od.staffOverrideReason)}</div>`;
                ovDetailVal.innerHTML = ovHtml;
                ovDetailRow.style.display = 'flex';
            } else {
                ovDetailRow.style.display = 'none';
            }
        }

        const facBadge = document.getElementById('odDetailFacultyStatus');
        if (facBadge) { facBadge.className = `badge-${bdg(od.facultyStatus)}`; facBadge.textContent = od.facultyStatus || 'Pending'; }
        const hodBadge = document.getElementById('odDetailHodStatus');
        if (hodBadge) { hodBadge.className = `badge-${bdg(od.hodStatus)}`; hodBadge.textContent = od.hodStatus || 'Pending'; }

        const groupSection = document.getElementById('odDetailGroupSection');
        if (od.isGroupOd) {
            setEl('odDetailGroupName', od.groupName || '-');
            const membersDiv = document.getElementById('odDetailMembers');
            if (membersDiv) {
                const members = (od.registerNumbers || '').split(',').map(r => r.trim()).filter(r => r);
                membersDiv.innerHTML = members.length
                    ? members.map(m => {
                        const known = m.toLowerCase() === (od.registerNumber || '').toLowerCase()
                            ? { name: od.studentName }
                            : lookupStudent(m);
                        const name = known?.name || '';
                        const regHtml = window.renderRegHover ? window.renderRegHover(m, name) : escHtml(m);
                        const label = name ? `${regHtml} — ${escHtml(name)}` : regHtml;
                        return `<span data-reg="${escHtml(m)}">${label}</span>`;
                    }).join('')
                    : '<span>No members listed</span>';
            }
            if (groupSection) groupSection.style.display = 'flex';
        } else if (groupSection) {
            groupSection.style.display = 'none';
        }

        odDetailOverlay?.classList.add('active');
    }
    function closeOdDetailModal() { odDetailOverlay?.classList.remove('active'); }
    document.getElementById('odDetailCloseBtn')?.addEventListener('click', closeOdDetailModal);
    odDetailOverlay?.addEventListener('click', (e) => { if (e.target === odDetailOverlay) closeOdDetailModal(); });

    // ── Alter OD Days & Time ────────────────────────────────────────────────
    let alterDaysOdId = null;

    const btnEditDates  = document.getElementById('btnEditDates');
    const alterPanel    = document.getElementById('alterDaysPanel');
    const editDatesRow  = document.getElementById('editDatesRow');
    const alterFromInp  = document.getElementById('alterFromDate');
    const alterToInp    = document.getElementById('alterToDate');
    const alterStartInp = document.getElementById('alterStartTime');
    const alterEndInp   = document.getElementById('alterEndTime');
    const alterDaysInp  = document.getElementById('alterDaysCount');
    const alterHoursEl  = document.getElementById('alterHoursText');
    const alterCancel   = document.getElementById('alterDaysCancel');
    const alterSave     = document.getElementById('alterDaysSave');

    function toInputDate(raw) {
        if (!raw) return '';
        const d = new Date(raw);
        if (isNaN(d)) return '';
        // Use local date components to avoid UTC-offset shift in IST (UTC+5:30)
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function recomputeDaysAndTime() {
        const f = alterFromInp?.value, t = alterToInp?.value;
        const s = alterStartInp?.value, e = alterEndInp?.value;

        if (f && t && t >= f) {
            // Parse using local date components to avoid UTC-offset shift (e.g. IST = UTC+5:30)
            const [fy, fm, fd] = f.split('-').map(Number);
            const [ty, tm, td] = t.split('-').map(Number);
            const dateFrom = new Date(fy, fm - 1, fd);
            const dateTo   = new Date(ty, tm - 1, td);
            const diff = Math.round((dateTo - dateFrom) / 86400000) + 1;
            if (alterDaysInp) alterDaysInp.value = diff;
        } else {
            if (alterDaysInp) alterDaysInp.value = '';
        }

        if (s && e) {
            if (e <= s) {
                if (alterHoursEl) {
                    alterHoursEl.style.display = 'block';
                    alterHoursEl.style.color = '#ef4444';
                    alterHoursEl.textContent = '⚠️ End Time must be later than Start Time.';
                }
            } else {
                const [sh, sm] = s.split(':').map(Number);
                const [eh, em] = e.split(':').map(Number);
                const diffMins = (eh * 60 + em) - (sh * 60 + sm);
                const hours = (diffMins / 60).toFixed(1).replace(/\.0$/, '');

                const format12 = (t24) => {
                    const [h, m] = t24.split(':').map(Number);
                    const p = h >= 12 ? 'PM' : 'AM';
                    return `${h % 12 || 12}:${m.toString().padStart(2, '0')} ${p}`;
                };

                if (alterHoursEl) {
                    alterHoursEl.style.display = 'block';
                    alterHoursEl.style.color = 'var(--primary, #3b82f6)';
                    alterHoursEl.textContent = `${format12(s)} → ${format12(e)} = ${hours} working hours/day`;
                }
            }
        } else {
            if (alterHoursEl) alterHoursEl.style.display = 'none';
        }
    }

    alterFromInp?.addEventListener('change', recomputeDaysAndTime);
    alterToInp?.addEventListener('change', recomputeDaysAndTime);
    alterStartInp?.addEventListener('change', recomputeDaysAndTime);
    alterStartInp?.addEventListener('input', recomputeDaysAndTime);
    alterEndInp?.addEventListener('change', recomputeDaysAndTime);
    alterEndInp?.addEventListener('input', recomputeDaysAndTime);

    btnEditDates?.addEventListener('click', () => {
        if (alterPanel) alterPanel.style.display = 'block';
        if (editDatesRow) editDatesRow.style.display = 'none';
        recomputeDaysAndTime();
    });

    alterCancel?.addEventListener('click', () => {
        if (alterPanel) alterPanel.style.display = 'none';
        if (editDatesRow) editDatesRow.style.display = 'flex';
    });

    alterSave?.addEventListener('click', async () => {
        const from  = alterFromInp?.value;
        const to    = alterToInp?.value;
        const start = alterStartInp?.value || null;
        const end   = alterEndInp?.value || null;
        const days  = parseInt(alterDaysInp?.value || '1', 10);

        if (!from || !to || to < from) {
            showToast('error', 'Invalid dates — To Date must be on or after From Date.');
            return;
        }
        if (start && end && end <= start) {
            showToast('error', 'Invalid time range — End Time must be later than Start Time.');
            return;
        }
        if (!alterDaysOdId) return;

        alterSave.disabled = true;
        alterSave.textContent = 'Saving…';
        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${alterDaysOdId}/AlterDays`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fromDate: from, toDate: to, startTime: start, endTime: end, numberOfDays: days, editedBy: 'HOD' })
            });
            if (!res.ok) {
                const msg = await res.text();
                showToast('error', msg || 'Failed to update dates & time.');
                return;
            }
            const updated = await res.json();
            setEl('odDetailFromDate',  fmtDate(updated.fromDate));
            setEl('odDetailToDate',    fmtDate(updated.toDate));
            setEl('odDetailStartTime', updated.startTime ? fmtTime(updated.startTime) : '-');
            setEl('odDetailEndTime',   updated.endTime   ? fmtTime(updated.endTime)   : '-');
            setEl('odDetailDays',      updated.numberOfDays?.toString() || '-');
            if (odsById[alterDaysOdId]) {
                odsById[alterDaysOdId].fromDate     = updated.fromDate;
                odsById[alterDaysOdId].toDate       = updated.toDate;
                odsById[alterDaysOdId].startTime    = updated.startTime;
                odsById[alterDaysOdId].endTime      = updated.endTime;
                odsById[alterDaysOdId].numberOfDays = updated.numberOfDays;
            }
            showToast('success', 'OD dates & time updated successfully.');
            if (alterPanel) alterPanel.style.display = 'none';
            if (editDatesRow) editDatesRow.style.display = 'flex';
            loadODs();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error — could not update dates.');
        } finally {
            alterSave.disabled = false;
            alterSave.textContent = 'Save Changes';
        }
    });

    document.getElementById('requestsContainer')?.addEventListener('click', (e) => {
        const btn = e.target.closest('.view-details-btn');
        if (btn) {
            const odId = parseInt(btn.dataset.odid, 10);
            openOdDetailModal(odsById[odId]);
        }
    });

    // ── Render certificate cards (view-only — HOD/staff cannot upload/verify) ──
    // ONE card per OD. Solo ODs show a single certificate row. Group ODs show
    // a summary ("2/4 uploaded") with a "View Member Details" toggle that
    // expands a table listing every member's register number, name, and
    // upload status.
    function renderCertificates(certs) {
        const container = document.getElementById('requestsContainer');
        const empty     = document.getElementById('emptyState');
        setEl('sectionCount', `Total: ${certs.length}`);
        setEl('sectionTotalBadge', `Total: ${certs.length}`);

        if (!certs || certs.length === 0) {
            if (container) container.innerHTML = '';
            if (empty) empty.style.display = 'flex';
            return;
        }
        if (empty) empty.style.display = 'none';

        if (container) container.innerHTML = certs.map(od => {
            const rows = getMemberCertRows(od);

            if (!od.isGroupOd) {
                // ── Solo OD: same single-member layout as before ──
                const { cert } = rows[0];
                const rawUrl = cert ? (cert.certificatePhotoUrl ?? cert.CertificatePhotoUrl ?? '') : '';
                const resolvedUrl = rawUrl ? (rawUrl.startsWith('http') ? rawUrl : `${API_BASE}${rawUrl}`) : '';
                const certUrl = resolvedUrl ? `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}_=${Date.now()}` : '';
                const isImage = /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(rawUrl);
                const isVerified = !!(cert && (cert.certificateVerified ?? cert.CertificateVerified));
                const badgeText = !rawUrl ? 'Not Uploaded' : isVerified ? 'Verified ✓' : 'Pending Staff Verification';
                const badgeClass = !rawUrl ? 'cert-badge' : isVerified ? 'cert-badge cert-badge-verified' : 'cert-badge';

                return `
                <div class="request-card cert-card">
                    <div class="card-header">
                        <div class="student-avatar">${(od.studentName||'S').charAt(0).toUpperCase()}</div>
                        <div class="student-info">
                            <h3>${od.studentName || ''}</h3>
                            <p>${od.registerNumber || ''} &bull; ${od.department || ''}</p>
                        </div>
                        <span class="status-badge ${badgeClass}">${badgeText}</span>
                    </div>
                    <div class="card-body">
                        <p><strong>Event:</strong> ${od.event || ''}</p>
                        <p><strong>College:</strong> ${od.collegeIndustry || ''}</p>
                        <p><strong>OD Finished:</strong> ${fmtDate(od.fromDate)} → ${fmtDate(od.toDate)}</p>
                    </div>
                    ${certUrl && isVerified ? `
                    <div class="cert-preview-row">
                        ${isImage
                            ? `<img src="${certUrl}" alt="Certificate" class="cert-thumb" onclick="openCertPreview('${certUrl}','${esc(od.studentName)}')">`
                            : `<div class="cert-file-icon" onclick="openCertPreview('${certUrl}','${esc(od.studentName)}')">
                                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="28" height="28">
                                       <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                                       <polyline points="14 2 14 8 20 8"/>
                                   </svg>
                               </div>`
                        }
                        <a href="#" onclick="event.preventDefault(); openCertPreview('${certUrl}','${esc(od.studentName)}')" class="cert-view-link">View Full Certificate ↗</a>
                    </div>` : certUrl && !isVerified
                        ? `<p class="cert-none-text">Student uploaded a certificate — awaiting staff verification. It will appear here once staff verifies it.</p>`
                        : `<p class="cert-none-text">OD finished — student has not uploaded a certificate yet.</p>`}
                </div>`;
            }

            // ── Group OD: one summary card + expandable member table ──
            // Rejected members (faculty rejected, not overridden by HOD) are
            // excluded from the counts — they never actually attended the OD.
            const activeRows = rows.filter(r => !r.isRejected);
            const uploadedCount = activeRows.filter(r => r.cert && (r.cert.certificatePhotoUrl ?? r.cert.CertificatePhotoUrl)).length;
            const verifiedCount = activeRows.filter(r => r.cert && (r.cert.certificateVerified ?? r.cert.CertificateVerified)).length;

            const memberRows = rows.map(({ registerNumber, cert, isRejected }) => {
                const rawUrl = cert ? (cert.certificatePhotoUrl ?? cert.CertificatePhotoUrl ?? '') : '';
                const resolvedUrl = rawUrl ? (rawUrl.startsWith('http') ? rawUrl : `${API_BASE}${rawUrl}`) : '';
                const certUrl = resolvedUrl ? `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}_=${Date.now()}` : '';
                const isVerified = !!(cert && (cert.certificateVerified ?? cert.CertificateVerified));
                const known = registerNumber === od.registerNumber
                    ? { name: od.studentName, department: od.department, section: od.section || od.Section || '' }
                    : lookupStudent(registerNumber);
                const displayName = known?.name || '';
                const className = known
                    ? [known.department, known.section ? `Sec ${known.section}` : '', known.year ? `Year ${known.year}` : ''].filter(Boolean).join(' • ')
                    : '';

                if (isRejected) {
                    return `
                        <div class="cert-member-row cert-member-row-rejected">
                            <div class="cert-mrow-name">
                                <span class="cert-mrow-reg">${registerNumber}${displayName ? ` — ${escHtml(displayName)}` : ''}</span>
                                <span class="cert-mrow-fullname">${className ? escHtml(className) : ''}</span>
                            </div>
                            <span class="cert-mrow-status cert-mrow-rejected">Rejected — Not Attending</span>
                            <div class="cert-mrow-actions"><span class="cert-mrow-none">No certificate needed</span></div>
                        </div>`;
                }

                const statusText = !rawUrl ? 'Not Uploaded' : isVerified ? 'Verified ✓' : 'Awaiting Staff Verification';
                const statusClass = !rawUrl ? 'cert-mrow-status' : isVerified ? 'cert-mrow-status cert-mrow-verified' : 'cert-mrow-status cert-mrow-uploaded';
                // HOD only gets to actually view a member's certificate once
                // staff has verified it — before that, just show the status.
                const actionHtml = rawUrl && isVerified
                    ? `<a href="#" onclick="event.preventDefault(); openCertPreview('${certUrl}','${esc(displayName || registerNumber)}')" class="cert-mrow-view">View</a>`
                    : rawUrl
                        ? `<span class="cert-mrow-none">Not yet verified</span>`
                        : `<span class="cert-mrow-none">—</span>`;

                return `
                    <div class="cert-member-row">
                        <div class="cert-mrow-name">
                            <span class="cert-mrow-reg">${registerNumber}${displayName ? ` — ${escHtml(displayName)}` : ''}</span>
                            <span class="cert-mrow-fullname">${className ? escHtml(className) : ''}</span>
                        </div>
                        <span class="${statusClass}">${statusText}</span>
                        <div class="cert-mrow-actions">${actionHtml}</div>
                    </div>`;
            }).join('');

            return `
            <div class="request-card cert-card cert-card-group">
                <div class="card-header">
                    <div class="student-avatar">G</div>
                    <div class="student-info">
                        <h3>Group: ${od.groupName || ''}</h3>
                        <p>${activeRows.length} member${activeRows.length !== 1 ? 's' : ''} &bull; ${od.department || ''}</p>
                    </div>
                    <span class="status-badge cert-badge">${uploadedCount}/${activeRows.length} uploaded${verifiedCount ? `, ${verifiedCount} verified` : ''}</span>
                </div>
                <div class="card-body">
                    <p><strong>Event:</strong> ${od.event || ''}</p>
                    <p><strong>College:</strong> ${od.collegeIndustry || ''}</p>
                    <p><strong>OD Finished:</strong> ${fmtDate(od.fromDate)} → ${fmtDate(od.toDate)}</p>
                </div>
                <button type="button" class="cert-expand-btn" onclick="toggleGroupCertDetails(this)">
                    <span>View Member Details</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" class="cert-expand-icon">
                        <polyline points="6 9 12 15 18 9"/>
                    </svg>
                </button>
                <div class="cert-group-details" style="display:none">
                    <div class="cert-member-row cert-member-row-head">
                        <div class="cert-mrow-name">Register Number / Name</div>
                        <span class="cert-mrow-status">Certificate</span>
                        <div class="cert-mrow-actions">Action</div>
                    </div>
                    ${memberRows}
                </div>
            </div>`;
        }).join('');
    }

    // ── Toggle the expandable member-details table on a group cert card ──
    window.toggleGroupCertDetails = (btn) => {
        const card = btn.closest('.cert-card-group');
        const details = card?.querySelector('.cert-group-details');
        if (!details) return;
        const opening = details.style.display === 'none';
        details.style.display = opening ? 'block' : 'none';
        btn.classList.toggle('expanded', opening);
        const label = btn.querySelector('span');
        if (label) label.textContent = opening ? 'Hide Member Details' : 'View Member Details';
    };

    // ── Certificate preview modal (view-only, no download/upload controls) ──
    const certPreviewOverlay = document.getElementById('certPreviewOverlay');
    window.openCertPreview = (url, studentName) => {
        setEl('certPreviewTitle', `${studentName || 'Student'}'s Certificate`);
        const img = document.getElementById('certPreviewImage');
        const openLink = document.getElementById('certPreviewOpenLink');
        const isImage = /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(url);

        if (openLink) { openLink.href = url; openLink.style.display = 'inline-block'; }

        if (img) {
            if (isImage) {
                img.style.display = 'block';
                img.src = url;
                img.onerror = () => { img.style.display = 'none'; };
            } else {
                img.style.display = 'none';
            }
        }
        if (certPreviewOverlay) certPreviewOverlay.classList.add('active');
    };
    document.getElementById('certPreviewCloseBtn')?.addEventListener('click', () => {
        certPreviewOverlay?.classList.remove('active');
    });
    certPreviewOverlay?.addEventListener('click', (e) => {
        if (e.target === certPreviewOverlay) certPreviewOverlay.classList.remove('active');
    });

    // ── Render group member chips for HOD (view faculty rejections, allow override) ──
    function renderMemberChipsHod(od) {
        const members = (od.registerNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const rejected = (od.facultyRejectedRegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const ecRejected = (od.eventCoordinatorRejectedRegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const overridden = (od.hodApprovedRegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);

        if (members.length === 0) return '';

        const chips = members.map(reg => {
            const wasRejected = rejected.some(r => r.toLowerCase() === reg.toLowerCase());
            const wasEcRejected = ecRejected.some(r => r.toLowerCase() === reg.toLowerCase());
            const isOverridden = overridden.some(r => r.toLowerCase() === reg.toLowerCase());
            const showAsRejected = (wasRejected || wasEcRejected) && !isOverridden;
            const known = reg.toLowerCase() === (od.registerNumber || '').toLowerCase()
                ? { name: od.studentName, section: od.section || od.Section || '' }
                : lookupStudent(reg);
            const memberSection = known?.section || '';
            const label = `${reg}${known?.name ? ' — ' + known.name : ''}${memberSection ? ` (Sec ${memberSection})` : ''}${wasEcRejected && !isOverridden ? ' [EC Rejected]' : ''}`;

            return `
                <div class="member-chip-wrap" style="display:inline-block;position:relative;margin:4px 6px 4px 0">
                    <button class="member-chip" ${showAsRejected ? `onclick="toggleMemberMenuHod(this, ${od.odId}, '${esc(reg)}')"` : ''}
                        style="padding:6px 14px;border-radius:100px;font-size:12px;font-weight:600;
                               cursor:${showAsRejected ? 'pointer' : 'default'};
                               border:1px solid ${showAsRejected ? 'rgba(239,68,68,0.4)' : isOverridden ? 'rgba(16,185,129,0.4)' : 'rgba(14,165,233,0.3)'};
                               background:${showAsRejected ? 'rgba(239,68,68,0.15)' : isOverridden ? 'rgba(16,185,129,0.15)' : 'rgba(14,165,233,0.1)'};
                               color:${showAsRejected ? '#ef4444' : isOverridden ? '#10b981' : '#7dd3fc'}">
                        ${showAsRejected ? '✕ ' : isOverridden ? '✓ ' : ''}${escHtml(label)}
                    </button>
                    ${showAsRejected ? `
                    <div class="member-menu" style="display:none;position:absolute;bottom:110%;left:0;z-index:10;
                         background:#1e293b;border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:6px;
                         box-shadow:0 8px 20px rgba(0,0,0,0.4);white-space:nowrap">
                        <button onclick="hodOverrideMember(${od.odId}, '${esc(reg)}')" style="background:rgba(16,185,129,0.15);color:#10b981;border:1px solid rgba(16,185,129,0.3);border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">Approve Anyway</button>
                    </div>` : ''}
                </div>`;
        }).join('');

        return `<div style="margin-top:10px"><strong style="font-size:12px;color:#94a3b8">Group Members:</strong><div style="margin-top:6px">${chips}</div></div>`;
    }

    // ── Working-Days Calendar (HOD) ──
    let calendarODs = null;      // department-scoped OD list, loaded once
    let calendarLoading = false;
    let calMonthIndex = 0;       // index into calMonthKeys
    let calMonthKeys = [];       // e.g. ['2025-12', '2026-01', ...]
    let calendarOverrides = {};  // { 'yyyy-MM-dd': { isWorking, dayType, name } }
    let calendarOverridesLoaded = false;
    let selectedCalYear = '';
    let selectedCalSection = '';
    let calFiltersInitialized = false;

    function isEffectiveWorkingDay(dateStr) {
        if (typeof CollegeWorkingDays !== 'undefined') {
            const myDept = (dept || '').trim();
            const spec = CollegeWorkingDays.getSpecialDay(dateStr, myDept, null, selectedCalYear, selectedCalSection);
            if (spec) {
                if (spec.dayType === 'Holiday' || spec.isWorking === false) return false;
                if (spec.dayType === 'Working' || spec.isWorking === true) return true;
            }
            return CollegeWorkingDays.isWorkingDay(dateStr, myDept, null, selectedCalYear, selectedCalSection);
        }
        return false;
    }

    async function loadCalendarOverrides() {
        if (calendarOverridesLoaded) return;
        try {
            const myDept = (dept || '').trim();
            const res = await authFetch(`${API_BASE}/api/WorkingDay?dept=${encodeURIComponent(myDept)}&_=${Date.now()}`, {
                cache: 'no-store'
            });
            if (res.ok) {
                const data = await res.json();
                calendarOverrides = {};
                (data.overrides || []).forEach(o => {
                    calendarOverrides[o.date] = {
                        isWorking: o.isWorking,
                        dayType: o.dayType || null,
                        name: o.name || null,
                        department: o.department || null,
                        course: o.course || null,
                        year: o.year || null,
                        section: o.section || null
                    };
                });
                if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
                    CollegeWorkingDays.specialDaysMap.clear();
                    const specialDays = data.specialDays || [];
                    specialDays.forEach(s => {
                        if (s && s.date) {
                            if (!CollegeWorkingDays.specialDaysMap.has(s.date)) {
                                CollegeWorkingDays.specialDaysMap.set(s.date, []);
                            }
                            CollegeWorkingDays.specialDaysMap.get(s.date).push({
                                id: s.id || 0,
                                date: s.date,
                                dayType: s.dayType || 'Holiday',
                                name: s.name || '',
                                department: s.department || null,
                                course: s.course || null,
                                year: s.year || null,
                                section: s.section || null,
                                addedBy: s.addedBy || s.AddedBy || s.updatedByName || s.createdByName || null,
                                createdByRole: s.createdByRole || s.CreatedByRole || null,
                                createdById: s.createdById ?? s.CreatedById ?? null,
                                createdByName: s.createdByName || s.CreatedByName || null,
                                updatedByRole: s.updatedByRole || s.UpdatedByRole || null,
                                updatedById: s.updatedById ?? s.UpdatedById ?? null,
                                updatedByName: s.updatedByName || s.UpdatedByName || null
                            });
                        }
                    });
                }
            }
        } catch (err) {
            console.error('loadCalendarOverrides error:', err);
        }
        calendarOverridesLoaded = true;
    }

    function buildCalMonthKeys() {
        if (calMonthKeys.length || typeof CollegeWorkingDays === 'undefined') return;
        const seen = new Set();
        CollegeWorkingDays.list.forEach(d => seen.add(d.slice(0, 7)));
        calMonthKeys = [...seen].sort();
    }

    function populateHodSections(selectedYear) {
        const sectionSelect = document.getElementById('calFilterSection');
        if (!sectionSelect) return;
        const sectionsSet = new Set();
        const myDept = (dept || '').trim().toLowerCase();

        if (Array.isArray(allStudentsData) && allStudentsData.length > 0) {
            allStudentsData.forEach(s => {
                const sDept = (s.department || s.Department || '').trim().toLowerCase();
                if (!myDept || sDept === myDept) {
                    const y = s.year || s.Year;
                    if (!selectedYear || String(y) === String(selectedYear)) {
                        const sec = (s.section || s.Section || '').trim();
                        if (sec) sectionsSet.add(sec.toUpperCase());
                    }
                }
            });
        }

        if (Array.isArray(calendarODs)) {
            calendarODs.forEach(o => {
                const y = o.year || o.Year;
                if (!selectedYear || String(y) === String(selectedYear)) {
                    const sec = (o.section || o.Section || '').trim();
                    if (sec) sectionsSet.add(sec.toUpperCase());
                }
            });
        }

        if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
            for (const [, list] of CollegeWorkingDays.specialDaysMap.entries()) {
                const items = Array.isArray(list) ? list : (list ? [list] : []);
                items.forEach(item => {
                    const sDept = (item.department || '').trim().toLowerCase();
                    if (!myDept || !sDept || sDept === myDept) {
                        const y = item.year;
                        if (!selectedYear || !y || String(y) === String(selectedYear)) {
                            const sec = (item.section || '').trim();
                            if (sec && sec !== 'All') sectionsSet.add(sec.toUpperCase());
                        }
                    }
                });
            }
        }

        if (sectionsSet.size === 0) ['A', 'B', 'C'].forEach(s => sectionsSet.add(s));
        const sortedSections = [...sectionsSet].sort();
        const prevVal = sectionSelect.value;

        sectionSelect.innerHTML = '<option value="">All Sections</option>' +
            sortedSections.map(s => `<option value="${s}">Section ${s}</option>`).join('');

        if (sortedSections.includes(prevVal)) {
            sectionSelect.value = prevVal;
        } else {
            sectionSelect.value = '';
            selectedCalSection = '';
        }
    }

    function initHodCalendarFilters() {
        if (calFiltersInitialized) return;
        const yearSelect = document.getElementById('calFilterYear');
        const sectionSelect = document.getElementById('calFilterSection');

        if (yearSelect && sectionSelect) {
            const myDept = (dept || '').trim().toLowerCase();
            const yearsSet = new Set();

            if (Array.isArray(allStudentsData) && allStudentsData.length > 0) {
                allStudentsData.forEach(s => {
                    const sDept = (s.department || s.Department || '').trim().toLowerCase();
                    if (!myDept || sDept === myDept) {
                        const y = s.year || s.Year;
                        if (y) yearsSet.add(parseInt(y, 10));
                    }
                });
            }

            if (Array.isArray(calendarODs)) {
                calendarODs.forEach(o => {
                    const y = o.year || o.Year;
                    if (y) yearsSet.add(parseInt(y, 10));
                });
            }

            if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
                for (const [, list] of CollegeWorkingDays.specialDaysMap.entries()) {
                    const items = Array.isArray(list) ? list : (list ? [list] : []);
                    items.forEach(item => {
                        const sDept = (item.department || '').trim().toLowerCase();
                        if (!myDept || !sDept || sDept === myDept) {
                            const y = item.year;
                            if (y) yearsSet.add(parseInt(y, 10));
                        }
                    });
                }
            }

            if (yearsSet.size === 0) [1, 2, 3].forEach(y => yearsSet.add(y));
            const sortedYears = [...yearsSet].sort((a,b) => a - b);

            yearSelect.innerHTML = '<option value="">All Years</option>' +
                sortedYears.map(y => `<option value="${y}">${y}${getOrdinal(y)} Year</option>`).join('');

            populateHodSections('');

            yearSelect.addEventListener('change', () => {
                selectedCalYear = yearSelect.value;
                populateHodSections(selectedCalYear);
                renderCalendarMonth();
            });

            sectionSelect.addEventListener('change', () => {
                selectedCalSection = sectionSelect.value;
                renderCalendarMonth();
            });

            calFiltersInitialized = true;
        }
    }

    async function loadCalendarData() {
        buildCalMonthKeys();
        if (!calMonthKeys.length) {
            const grid = document.getElementById('calendarGrid');
            if (grid) grid.innerHTML = '<div class="dd-empty">Working-days calendar not available.</div>';
            return;
        }
        if (calMonthIndex === 0 && calMonthKeys.length) {
            const todayKey = new Date().toISOString().slice(0, 7);
            const idx = calMonthKeys.indexOf(todayKey);
            calMonthIndex = idx >= 0 ? idx : 0;
        }

        if (!allStudentsData || allStudentsData.length === 0) {
            await loadStudentLookup();
        }

        await loadCalendarOverrides();

        if (calendarODs === null && !calendarLoading) {
            calendarLoading = true;
            try {
                const res = await authFetch(`${API_BASE}/api/OdApply?_=${Date.now()}`, { cache: 'no-store' });
                const all = res.ok ? await res.json() : [];
                const myDept = (dept || '').trim().toLowerCase();
                calendarODs = all.filter(o => ((o.department ?? o.Department ?? '').trim().toLowerCase()) === myDept);
            } catch (err) {
                console.error('loadCalendarData error:', err);
                calendarODs = [];
            } finally {
                calendarLoading = false;
            }
        }

        initHodCalendarFilters();
        renderCalendarMonth();
    }

    /** Every OD (row) whose FromDate..ToDate range covers dateStr and matches active filters. */
    function odsCoveringDate(dateStr) {
        if (!calendarODs) return [];
        return calendarODs.filter(o => {
            const from = o.fromDate ?? o.FromDate ?? '';
            const to   = o.toDate   ?? o.ToDate   ?? '';
            if (!from || !to) return false;
            if (dateStr < from || dateStr > to) return false;

            // Apply Year & Section filter
            if (selectedCalYear) {
                const oYear = String(o.year ?? o.Year ?? '');
                if (oYear && oYear !== String(selectedCalYear)) return false;
            }
            if (selectedCalSection) {
                const oSec = (o.section ?? o.Section ?? '').trim().toUpperCase();
                if (oSec && oSec !== selectedCalSection.toUpperCase()) return false;
            }
            return true;
        });
    }

    /** true if this OD row is rejected overall (faculty or HOD rejected it). */
    function isOdRowRejected(o) {
        const fac = o.facultyStatus ?? o.FacultyStatus ?? 'Pending';
        const hod = o.hodStatus ?? o.HodStatus ?? 'Pending';
        return fac === 'Rejected' || hod === 'Rejected';
    }

    function isOdRowApproved(o) {
        const hod = o.hodStatus ?? o.HodStatus ?? 'Pending';
        return hod === 'Approved';
    }

    function renderCalendarMonth() {
        const grid  = document.getElementById('calendarGrid');
        const label = document.getElementById('calendarMonthLabel');
        const prevBtn = document.getElementById('calendarPrevBtn');
        const nextBtn = document.getElementById('calendarNextBtn');
        if (!grid || !calMonthKeys.length) return;

        // Define todayStr here so it is available throughout the function
        const _today = new Date();
        const todayStr = `${_today.getFullYear()}-${String(_today.getMonth() + 1).padStart(2, '0')}-${String(_today.getDate()).padStart(2, '0')}`;

        const monthKey = calMonthKeys[calMonthIndex]; // 'YYYY-MM'
        const [yearStr, monStr] = monthKey.split('-');
        const year = parseInt(yearStr, 10);
        const month = parseInt(monStr, 10) - 1; // 0-based

        if (label) {
            label.textContent = new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        }
        if (prevBtn) prevBtn.disabled = calMonthIndex <= 0;
        if (nextBtn) nextBtn.disabled = calMonthIndex >= calMonthKeys.length - 1;

        const firstDow = new Date(year, month, 1).getDay(); // 0=Sun
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        let html = '';
        for (let i = 0; i < firstDow; i++) html += '<div class="calendar-day empty"></div>';

        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = `${yearStr}-${monStr}-${String(day).padStart(2, '0')}`;
            const isWorking = isEffectiveWorkingDay(dateStr);
            const wasEdited = Object.prototype.hasOwnProperty.call(calendarOverrides, dateStr);

            // Get all special day entries for this date
            const allDateSpecials = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysForDate
                ? CollegeWorkingDays.getSpecialDaysForDate(dateStr)
                : [];

            // Filter special days by active HOD filters (year and section)
            const specials = allDateSpecials.filter(s => {
                if (selectedCalYear && s.year && s.year !== parseInt(selectedCalYear, 10)) return false;
                if (selectedCalSection && s.section && s.section !== 'All' && s.section.toUpperCase() !== selectedCalSection.toUpperCase()) return false;
                return true;
            });

            const hasHoliday = specials.some(s => s.dayType === 'Holiday');
            const hasExam = specials.some(s => s.dayType === 'Examination');
            const primarySpecial = specials[0] || null;
            const primaryName = primarySpecial ? primarySpecial.name : '';

            // Format date for display: DD-MM-YYYY
            const formattedDate = `${String(day).padStart(2, '0')}-${monStr}-${yearStr}`;

            // Helper to format date string YYYY-MM-DD -> DD Mon YYYY
            function formatTooltipDate(dStr) {
                if (!dStr) return '';
                const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const parts = dStr.split('-');
                if (parts.length === 3) {
                    const y = parts[0];
                    const m = parseInt(parts[1], 10) - 1;
                    const d = String(parseInt(parts[2], 10)).padStart(2, '0');
                    return `${d} ${months[m] || parts[1]} ${y}`;
                }
                return dStr;
            }

            // Helper to find date range for a special day entry
            function findSpecialRangeForHod(dateStr, s) {
                let fromDate = dateStr;
                let toDate = dateStr;
                if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
                    const matchingDates = [];
                    for (const [d, list] of CollegeWorkingDays.specialDaysMap.entries()) {
                        const arr = Array.isArray(list) ? list : (list ? [list] : []);
                        const match = arr.find(item =>
                            item.name === s.name &&
                            item.dayType === s.dayType &&
                            (!s.department || !item.department || item.department.toLowerCase().includes(s.department.toLowerCase()) || s.department.toLowerCase().includes(item.department.toLowerCase())) &&
                            (!s.year || item.year === s.year) &&
                            (!s.section || s.section === 'All' || item.section === 'All' || item.section === s.section)
                        );
                        if (match) matchingDates.push(d);
                    }
                    if (matchingDates.length > 0) {
                        matchingDates.sort();
                        fromDate = matchingDates[0];
                        toDate = matchingDates[matchingDates.length - 1];
                    }
                }
                return { fromDate, toDate };
            }

            // Build multi-entry hover tooltip content
            let tooltipHtml = '';

            if (specials.length > 0) {
                tooltipHtml = `
                    <div class="cal-tt-body">
                        ${specials.map(s => {
                            const range = findSpecialRangeForHod(dateStr, s);
                            const fromFormatted = formatTooltipDate(range.fromDate);
                            const toFormatted = formatTooltipDate(range.toDate);
                            const sCourse = s.course || s.department || dept || 'Computer Science';
                            const sYearText = s.year ? `${s.year}${getOrdinal(s.year)} Year` : 'All Years';
                            const sSecText = s.section && s.section !== 'All' ? `Section ${s.section}` : 'All Sections';
                            const createdBy = s.createdByName || '';
                            const updatedBy = s.updatedByName || s.addedBy || '';
                            const addedByText = (updatedBy && createdBy && updatedBy !== createdBy)
                                ? `${updatedBy} (Created by: ${createdBy})`
                                : (updatedBy || createdBy || 'Not Recorded');
                            const badgeCls = s.dayType === 'Holiday' ? 'cal-tt-holiday' : 'cal-tt-exam';

                            return `
                                <div class="cal-tt-entry">
                                    <div class="cal-tt-type-row">
                                        <span class="cal-tt-badge ${badgeCls}">${escHtml(s.dayType)}</span>
                                    </div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">Name:</span> <span class="cal-tt-val"><strong>${escHtml(s.name || s.dayType)}</strong></span></div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">From:</span> <span class="cal-tt-val">${fromFormatted}</span></div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">To:</span> <span class="cal-tt-val">${toFormatted}</span></div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">Class:</span> <span class="cal-tt-val">${escHtml(sCourse)}</span></div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">Year:</span> <span class="cal-tt-val">${sYearText}</span></div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">Section:</span> <span class="cal-tt-val">${sSecText}</span></div>
                                    <div class="cal-tt-field"><span class="cal-tt-lbl">Added/Edited by:</span> <span class="cal-tt-val">${escHtml(addedByText)}</span></div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            if (!isWorking || hasHoliday) {
                const extraClass = hasHoliday ? ' cal-holiday' : '';
                html += `<div class="calendar-day non-working${wasEdited ? ' cal-edited' : ''}${extraClass}"
                            data-date="${dateStr}"
                            ${tooltipHtml ? `data-tooltip="${encodeURIComponent(tooltipHtml)}"` : ''}>
                            <span class="cal-day-num">${day}</span>
                            ${hasHoliday && primaryName ? `<span class="cal-special-label">${escHtml(primaryName)}</span>` : ''}
                            ${wasEdited ? '<span class="cal-edit-dot"></span>' : ''}
                         </div>`;
                continue;
            }

            // Working day — check for examination
            const examinationClass = hasExam ? ' cal-examination' : '';
            const covering = odsCoveringDate(dateStr);
            const appliedCount  = covering.length;
            const rejectedCount = covering.filter(isOdRowRejected).length;
            const hasActivity = appliedCount > 0;
            const isToday = dateStr === todayStr;
            const todayClass = isToday ? ' cal-today' : '';

            html += `<div class="calendar-day working${wasEdited ? ' cal-edited' : ''}${examinationClass}${todayClass}"
                        data-date="${dateStr}"
                        ${tooltipHtml ? `data-tooltip="${encodeURIComponent(tooltipHtml)}"` : ''}>
                        ${hasActivity ? '<span class="cal-dot"></span>' : ''}
                        <span class="cal-day-num">${day}</span>
                        ${hasExam && primaryName ? `<span class="cal-special-label">${escHtml(primaryName)}</span>` : ''}
                        ${wasEdited ? '<span class="cal-edit-dot"></span>' : ''}
                        ${hasActivity ? `<span class="cal-day-counts">
                            <span class="cal-count-applied">${appliedCount}</span>${rejectedCount ? `/<span class="cal-count-rejected">${rejectedCount}</span>` : ''}
                        </span>` : ''}
                     </div>`;
        }

        // Pad trailing empty cells so grid always has 35 or 42 cells (consistent vertical height)
        const totalCells = firstDow + daysInMonth;
        const targetCells = totalCells <= 35 ? 35 : 42;
        for (let i = totalCells; i < targetCells; i++) {
            html += '<div class="calendar-day empty"></div>';
        }

        grid.innerHTML = html;
        attachCalendarHoverTooltips(grid);
    }

    function attachCalendarHoverTooltips(container) {
        const tooltipEl = document.getElementById('calHoverTooltip');
        if (!tooltipEl || !container) return;

        container.querySelectorAll('.calendar-day[data-tooltip]').forEach(cell => {
            const raw = cell.getAttribute('data-tooltip');
            if (!raw) return;
            const rawHtml = decodeURIComponent(raw);

            cell.addEventListener('mouseenter', (e) => {
                tooltipEl.innerHTML = rawHtml;
                tooltipEl.style.display = 'block';
                positionTooltip(e, tooltipEl);
            });

            cell.addEventListener('mousemove', (e) => {
                positionTooltip(e, tooltipEl);
            });

            cell.addEventListener('mouseleave', () => {
                tooltipEl.style.display = 'none';
            });
        });
    }

    function positionTooltip(e, el) {
        const offset = 14;
        let left = e.clientX + offset;
        let top = e.clientY + offset;

        const rect = el.getBoundingClientRect();
        if (left + rect.width > window.innerWidth - 12) {
            left = e.clientX - rect.width - offset;
        }
        if (top + rect.height > window.innerHeight - 12) {
            top = e.clientY - rect.height - offset;
        }
        el.style.left = `${Math.max(8, left)}px`;
        el.style.top = `${Math.max(8, top)}px`;
    }

    document.getElementById('calendarPrevBtn')?.addEventListener('click', () => {
        if (calMonthIndex > 0) { calMonthIndex--; renderCalendarMonth(); }
    });
    document.getElementById('calendarNextBtn')?.addEventListener('click', () => {
        if (calMonthIndex < calMonthKeys.length - 1) { calMonthIndex++; renderCalendarMonth(); }
    });
    document.getElementById('calendarRefreshBtn')?.addEventListener('click', () => {
        const todayKey = new Date().toISOString().slice(0, 7);
        const idx = calMonthKeys.indexOf(todayKey);
        if (idx >= 0) {
            calMonthIndex = idx;
        }
        renderCalendarMonth();
    });

    let editingOriginalData = null;

    function openAddCalendarModalWithData(data) {
        closeDayDetail();
        editingOriginalData = data || null;
        const modal = document.getElementById('addCalendarModal');
        const fromInput = document.getElementById('addCalFromDate');
        const toInput   = document.getElementById('addCalToDate');
        const typeInput = document.getElementById('addCalDayType');
        const nameInput = document.getElementById('addCalName');
        const yearInput = document.getElementById('addCalYear');
        const secInput  = document.getElementById('addCalSection');

        if (fromInput) fromInput.value = data?.fromDate || '';
        if (toInput)   toInput.value   = data?.toDate   || '';
        if (typeInput) typeInput.value = data?.dayType  || 'Holiday';
        if (nameInput) nameInput.value = data?.name     || '';
        if (yearInput) yearInput.value = data?.year !== null && data?.year !== undefined ? data.year.toString() : '';
        if (secInput)  secInput.value  = data?.section  || '';

        if (modal) {
            modal.style.display = 'flex';
            modal.classList.add('active');
        }
    }

    function initAddCalendarModal() {
        const openBtn = document.getElementById('openAddCalendarModalBtn');
        const modal = document.getElementById('addCalendarModal');
        const closeBtn = document.getElementById('closeAddCalendarModalBtn');
        const cancelBtn = document.getElementById('cancelAddCalendarBtn');
        const form = document.getElementById('addCalendarForm');

        if (!modal) return;

        function open() {
            closeDayDetail();
            editingOriginalData = null;
            if (form) form.reset();
            const yearInput = document.getElementById('addCalYear');
            const secInput  = document.getElementById('addCalSection');
            if (yearInput && selectedCalYear) yearInput.value = selectedCalYear;
            if (secInput && selectedCalSection && selectedCalSection !== 'All') secInput.value = selectedCalSection;

            modal.style.display = 'flex';
            modal.classList.add('active');
        }
        function close() {
            editingOriginalData = null;
            modal.style.display = 'none';
            modal.classList.remove('active');
        }

        if (openBtn) openBtn.onclick = open;
        if (closeBtn) closeBtn.onclick = close;
        if (cancelBtn) cancelBtn.onclick = close;
        modal.addEventListener('click', (e) => {
            if (e.target === modal) close();
        });

        if (form) {
            let _calSaving = false;
            form.onsubmit = async (e) => {
                e.preventDefault();
                if (_calSaving) return;

                const fromDate = document.getElementById('addCalFromDate')?.value;
                const toDate = document.getElementById('addCalToDate')?.value;
                const dayType = document.getElementById('addCalDayType')?.value;
                const name = document.getElementById('addCalName')?.value?.trim();
                const yearVal = document.getElementById('addCalYear')?.value;
                const secVal = document.getElementById('addCalSection')?.value;

                if (!fromDate || !toDate) {
                    showToast('error', 'Please select both From Date and End Date.');
                    return;
                }
                if (toDate < fromDate) {
                    showToast('error', 'End Date must be on or after From Date.');
                    return;
                }
                if (!dayType) {
                    showToast('error', 'Please select a Day Type.');
                    return;
                }
                if (!name) {
                    showToast('error', 'Please enter a name for this calendar entry.');
                    return;
                }

                const saveBtn = form.querySelector('[type="submit"]');
                const origTxt = saveBtn ? saveBtn.textContent : '';
                _calSaving = true;
                if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

                const hodCourse = (localStorage.getItem('userCourse') || '').trim() || null;
                const hodName = (localStorage.getItem('userName') || 'HOD').trim();
                const payload = {
                    id: editingOriginalData?.id || null,
                    fromDate,
                    toDate,
                    dayType,
                    name,
                    department: dept || null,
                    course: hodCourse,
                    year: yearVal ? parseInt(yearVal, 10) : null,
                    section: secVal || null,
                    addedBy: hodName,
                    originalName: editingOriginalData?.originalName || null,
                    originalFromDate: editingOriginalData?.originalFromDate || null,
                    originalToDate: editingOriginalData?.originalToDate || null
                };

                try {
                    const res = await authFetch(`${API_BASE}/api/WorkingDay/EditCalendar`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload)
                    });

                    if (!res.ok) {
                        const errData = await res.json().catch(() => ({}));
                        throw new Error(errData.message || 'Failed to update calendar');
                    }

                    // Close modal and show toast immediately on success
                    close();
                    form.reset();
                    showToast('success', `Calendar updated: ${name} (${fromDate} – ${toDate}).`);

                    // Refresh calendar data cleanly before re-rendering
                    if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
                        await CollegeWorkingDays.syncWithBackend(API_BASE, dept);
                    }
                    calendarOverridesLoaded = false;
                    await loadCalendarOverrides();
                    renderCalendarMonth();
                } catch (err) {
                    console.error('Edit Calendar error:', err);
                    showToast('error', err.message || 'Failed to update calendar');
                } finally {
                    _calSaving = false;
                    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = origTxt; }
                }
            };
        }
    }
    initAddCalendarModal();

    document.getElementById('calendarGrid')?.addEventListener('click', (e) => {
        const cell = e.target.closest('.calendar-day[data-date]');
        if (!cell) return;
        openDayDetail(cell.dataset.date);
    });

    const dayDetailOverlay = document.getElementById('dayDetailOverlay');
    let dayDetailCurrentDate = null;

        function findSpecialDayRangeHod(dateStr, special) {
        if (!special || !special.name) {
            return {
                fromDate: dateStr,
                toDate: dateStr,
                dayType: special?.dayType || 'Holiday',
                name: special?.name || ''
            };
        }
        let fromDate = dateStr;
        let toDate = dateStr;
        if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
            const matchingDates = [];
            for (const [d, list] of CollegeWorkingDays.specialDaysMap.entries()) {
                const arr = Array.isArray(list) ? list : (list ? [list] : []);
                const match = arr.find(item =>
                    item.name === special.name &&
                    item.dayType === special.dayType &&
                    (!special.department || !item.department || item.department.toLowerCase().includes(special.department.toLowerCase()) || special.department.toLowerCase().includes(item.department.toLowerCase())) &&
                    (!special.year || item.year === special.year) &&
                    (!special.section || special.section === 'All' || item.section === 'All' || item.section === special.section)
                );
                if (match) matchingDates.push(d);
            }
            if (matchingDates.length > 0) {
                matchingDates.sort();
                fromDate = matchingDates[0];
                toDate = matchingDates[matchingDates.length - 1];
            }
        }
        return {
            fromDate,
            toDate,
            dayType: special.dayType,
            name: special.name
        };
    }

    function openDayDetail(dateStr) {
        dayDetailCurrentDate = dateStr;
        const allDateSpecials = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysForDate
            ? CollegeWorkingDays.getSpecialDaysForDate(dateStr)
            : [];
        const specials = allDateSpecials.filter(s => {
            if (selectedCalYear && s.year && s.year !== parseInt(selectedCalYear, 10)) return false;
            if (selectedCalSection && s.section && s.section !== 'All' && s.section.toUpperCase() !== selectedCalSection.toUpperCase()) return false;
            return true;
        });
        const special = specials[0] || (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay ? CollegeWorkingDays.getSpecialDay(dateStr, (dept || '').trim(), null, selectedCalYear, selectedCalSection) : null);

        const isWorking = isEffectiveWorkingDay(dateStr);
        const covering = isWorking ? odsCoveringDate(dateStr) : [];
        const applied  = covering.length;
        const approved = covering.filter(isOdRowApproved).length;
        const rejected = covering.filter(isOdRowRejected).length;
        const pending   = applied - approved - rejected;

        const dateLabel = new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        });
        setEl('dayDetailDate', dateLabel);

        const statsEl = document.getElementById('dayDetailStats');
        if (statsEl) {
            if (special) {
                const badgeCls = special.dayType === 'Holiday' ? 'rejected' : 'approved';
                statsEl.innerHTML = `
                    <span class="dd-pill ${badgeCls}">${escHtml(special.dayType)}: ${escHtml(special.name || special.dayType)}</span>
                    ${covering.length ? `<span class="dd-pill applied">${applied} OD Applied</span>` : ''}
                `;
            } else {
                statsEl.innerHTML = isWorking ? `
                    <span class="dd-pill applied">${applied} Applied</span>
                    <span class="dd-pill approved">${approved} Approved</span>
                    <span class="dd-pill rejected">${rejected} Rejected</span>
                    <span class="dd-pill pending">${Math.max(pending, 0)} Pending</span>
                ` : `<span class="dd-pill rejected">Holiday / Non-working day</span>`;
            }
        }

        const listEl = document.getElementById('dayDetailList');
        if (listEl) {
            const creator = special?.createdByName || '';
            const editor = special?.updatedByName || special?.addedBy || '';
            let attrHtml = '';
            if (special && (creator || editor)) {
                const parts = [];
                if (creator) parts.push(`<strong>Created by:</strong> ${escHtml(creator)}`);
                if (editor && editor !== creator) parts.push(`<strong>Last edited by:</strong> ${escHtml(editor)}`);
                else if (editor && !creator) parts.push(`<strong>Added/Edited by:</strong> ${escHtml(editor)}`);
                attrHtml = `<div style="margin-top:6px;font-size:12px;opacity:0.85;">${parts.join(' &nbsp;|&nbsp; ')}</div>`;
            }

            if (!covering.length) {
                listEl.innerHTML = special
                    ? `<div class="dd-empty">This date is marked as <strong>${escHtml(special.dayType)} (${escHtml(special.name || special.dayType)})</strong>.${attrHtml}</div>`
                    : '<div class="dd-empty">No OD requests cover this date.</div>';
            } else {
                listEl.innerHTML = (attrHtml ? `<div class="dd-empty" style="margin-bottom:8px;">${attrHtml}</div>` : '') + covering.map(o => {
                    const event   = o.event ?? o.Event ?? 'OD';
                    const student = o.studentName ?? o.StudentName ?? '';
                    const reg     = o.registerNumber ?? o.RegisterNumber ?? '';
                    const isGroup = o.isGroupOd ?? o.IsGroupOd ?? false;
                    const groupName = o.groupName ?? o.GroupName ?? '';
                    const rejected  = isOdRowRejected(o);
                    const approved  = isOdRowApproved(o);
                    const statusLabel = rejected ? 'Rejected' : approved ? 'Approved' : 'Pending';
                    const statusColor = rejected ? '#ef4444' : approved ? '#10b981' : '#f59e0b';
                    const who = isGroup ? `Group: ${groupName}` : `${student}${reg ? ' (' + reg + ')' : ''}`;
                    return `
                        <div class="dd-row">
                            <div>
                                <div class="dd-event">${escHtml(event)}</div>
                                <div class="dd-sub">${escHtml(who)}</div>
                            </div>
                            <span style="font-weight:700;color:${statusColor}">${statusLabel}</span>
                        </div>`;
                }).join('');
            }
        }

        const actionsEl = document.getElementById('dayDetailActions');
        if (actionsEl) {
            if (special) {
                actionsEl.innerHTML = `
                    <div class="day-detail-action-group">
                        <button type="button" class="day-detail-btn edit-btn" id="dayDetailEditSpecialBtn">Edit</button>
                        <button type="button" class="day-detail-btn delete-btn" id="dayDetailDeleteSpecialBtn">Delete</button>
                        <button type="button" class="day-detail-btn close-btn" id="dayDetailCloseSpecialBtn">Close</button>
                    </div>
                `;
            } else {
                actionsEl.innerHTML = `
                    <button type="button" class="dd-cal-action-btn dd-add-btn" id="dayDetailAddSpecialBtn">
                        + Add Holiday / Exam on this Date
                    </button>
                `;
            }
        }

        dayDetailOverlay?.classList.add('active');
    }
    function closeDayDetail() { dayDetailOverlay?.classList.remove('active'); }
    document.getElementById('dayDetailCloseBtn')?.addEventListener('click', closeDayDetail);
    dayDetailOverlay?.addEventListener('click', (e) => { if (e.target === dayDetailOverlay) closeDayDetail(); });

    document.getElementById('dayDetailActions')?.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('#dayDetailEditSpecialBtn');
        const deleteBtn = e.target.closest('#dayDetailDeleteSpecialBtn');
        const closeActionBtn = e.target.closest('#dayDetailCloseSpecialBtn');
        const addBtn = e.target.closest('#dayDetailAddSpecialBtn');
        const cancelDeleteBtn = e.target.closest('#dayDetailCancelDeleteBtn');
        const confirmDeleteBtn = e.target.closest('#dayDetailConfirmDeleteBtn');
        const actionsEl = document.getElementById('dayDetailActions');

        if (!dayDetailCurrentDate) return;

        if (closeActionBtn) {
            e.preventDefault();
            closeDayDetail();
            return;
        }

        if (addBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            closeDayDetail();
            openAddCalendarModalWithData({
                fromDate: curDate,
                toDate: curDate,
                dayType: 'Holiday',
                name: '',
                year: selectedCalYear ? parseInt(selectedCalYear, 10) : null,
                section: selectedCalSection !== 'All' ? selectedCalSection : null
            });
            return;
        }

        if (editBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            closeDayDetail();
            const allDateSpecials = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysForDate
                ? CollegeWorkingDays.getSpecialDaysForDate(curDate)
                : [];
            const specials = allDateSpecials.filter(s => {
                if (selectedCalYear && s.year && s.year !== parseInt(selectedCalYear, 10)) return false;
                if (selectedCalSection && s.section && s.section !== 'All' && s.section.toUpperCase() !== selectedCalSection.toUpperCase()) return false;
                return true;
            });
            const special = specials[0] || (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay ? CollegeWorkingDays.getSpecialDay(curDate) : null);
            const rangeInfo = findSpecialDayRangeHod(curDate, special);
            openAddCalendarModalWithData({
                id: special?.id || null,
                fromDate: rangeInfo.fromDate,
                toDate: rangeInfo.toDate,
                dayType: rangeInfo.dayType,
                name: rangeInfo.name,
                year: special?.year ?? (selectedCalYear ? parseInt(selectedCalYear, 10) : null),
                section: special?.section ?? (selectedCalSection !== 'All' ? selectedCalSection : null),
                originalName: rangeInfo.name,
                originalFromDate: rangeInfo.fromDate,
                originalToDate: rangeInfo.toDate
            });
            return;
        }

        if (deleteBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            const allDateSpecials = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysForDate
                ? CollegeWorkingDays.getSpecialDaysForDate(curDate)
                : [];
            const specials = allDateSpecials.filter(s => {
                if (selectedCalYear && s.year && s.year !== parseInt(selectedCalYear, 10)) return false;
                if (selectedCalSection && s.section && s.section !== 'All' && s.section.toUpperCase() !== selectedCalSection.toUpperCase()) return false;
                return true;
            });
            const special = specials[0] || (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay ? CollegeWorkingDays.getSpecialDay(curDate) : null);
            const rangeInfo = findSpecialDayRangeHod(curDate, special);
            const typeAndName = rangeInfo.name ? `${rangeInfo.dayType}: ${rangeInfo.name}` : rangeInfo.dayType;

            if (actionsEl) {
                actionsEl.innerHTML = `
                    <div class="day-detail-delete-confirm">
                        <div class="delete-confirm-title">Delete this calendar entry?</div>
                        <div class="delete-confirm-details">
                            <strong>${escHtml(typeAndName)}</strong><br>
                            <span>From: ${escHtml(rangeInfo.fromDate)}</span> &bull; <span>To: ${escHtml(rangeInfo.toDate)}</span>
                        </div>
                        <div class="delete-confirm-actions">
                            <button type="button" class="day-detail-btn cancel-delete-btn" id="dayDetailCancelDeleteBtn">Cancel</button>
                            <button type="button" class="day-detail-btn confirm-delete-btn" id="dayDetailConfirmDeleteBtn">Delete</button>
                        </div>
                    </div>
                `;
            }
            return;
        }

        if (cancelDeleteBtn) {
            e.preventDefault();
            if (actionsEl) {
                actionsEl.innerHTML = `
                    <div class="day-detail-action-group">
                        <button type="button" class="day-detail-btn edit-btn" id="dayDetailEditSpecialBtn">Edit</button>
                        <button type="button" class="day-detail-btn delete-btn" id="dayDetailDeleteSpecialBtn">Delete</button>
                        <button type="button" class="day-detail-btn close-btn" id="dayDetailCloseSpecialBtn">Close</button>
                    </div>
                `;
            }
            return;
        }

        if (confirmDeleteBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            const allDateSpecials = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysForDate
                ? CollegeWorkingDays.getSpecialDaysForDate(curDate)
                : [];
            const specials = allDateSpecials.filter(s => {
                if (selectedCalYear && s.year && s.year !== parseInt(selectedCalYear, 10)) return false;
                if (selectedCalSection && s.section && s.section !== 'All' && s.section.toUpperCase() !== selectedCalSection.toUpperCase()) return false;
                return true;
            });
            const special = specials[0] || (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay ? CollegeWorkingDays.getSpecialDay(curDate) : null);
            const rangeInfo = findSpecialDayRangeHod(curDate, special);

            confirmDeleteBtn.disabled = true;
            confirmDeleteBtn.textContent = 'Deleting...';

            try {
                const res = await authFetch(`${API_BASE}/api/WorkingDay/DeleteCalendar`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        fromDate: rangeInfo.fromDate,
                        toDate: rangeInfo.toDate,
                        date: curDate,
                        name: rangeInfo.name || null,
                        dayType: rangeInfo.dayType || null,
                        department: dept || null,
                        year: selectedCalYear ? parseInt(selectedCalYear, 10) : null,
                        section: selectedCalSection && selectedCalSection !== 'All' ? selectedCalSection : null
                    })
                });

                if (!res.ok) {
                    const errText = await res.text();
                    showToast('error', errText || 'Failed to delete calendar entry');
                    confirmDeleteBtn.disabled = false;
                    confirmDeleteBtn.textContent = 'Delete';
                    return;
                }

                showToast('success', 'Calendar entry deleted successfully.');
                closeDayDetail();

                if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
                    await CollegeWorkingDays.syncWithBackend(API_BASE, dept);
                }
                calendarOverridesLoaded = false;
                await loadCalendarOverrides();
                renderCalendarMonth();
            } catch (err) {
                console.error('Delete calendar error:', err);
                showToast('error', 'Network error deleting calendar entry');
                confirmDeleteBtn.disabled = false;
                confirmDeleteBtn.textContent = 'Delete';
            }
            return;
        }
    });

    // ── Nav filters ──
    document.querySelectorAll('.nav-item[data-filter]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const searchInput = document.getElementById('searchInput');
            if (searchInput) searchInput.value = '';
            const clearBtn = document.getElementById('clearSearch');
            if (clearBtn) clearBtn.style.display = 'none';
            applyFilter(btn.dataset.filter);
        });
    });

    // ── Search ──
    const searchInput = document.getElementById('searchInput');
    const clearBtn    = document.getElementById('clearSearch');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            if (clearBtn) clearBtn.style.display = searchInput.value ? 'block' : 'none';
            applyFilter(currentFilter);
        });
    }
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            clearBtn.style.display = 'none';
            applyFilter(currentFilter);
        });
    }

    document.getElementById('refreshBtn')?.addEventListener('click', () => {
        if (currentFilter === 'certificates') loadCertificates();
        else loadODs();
    });

    // ── Custom Themed Confirmation Modal ──────────────────────────────────────
    function showConfirmModal({ title, message, icon = '❓', confirmText = 'Confirm', cancelText = 'Cancel', isDanger = false, isSuccess = false }) {
        return new Promise((resolve) => {
            const overlay = document.getElementById('modalOverlay');
            const titleEl = document.getElementById('modalTitle');
            const msgEl   = document.getElementById('modalMessage');
            const iconEl  = document.getElementById('modalIcon');
            const confirmBtn = document.getElementById('modalConfirm');
            const cancelBtn  = document.getElementById('modalCancel');

            if (!overlay || !confirmBtn || !cancelBtn) {
                resolve(true);
                return;
            }

            if (titleEl) titleEl.textContent = title;
            if (msgEl)   msgEl.textContent   = message;
            if (iconEl)  {
                iconEl.textContent = icon;
                iconEl.className = 'modal-icon ' + (isDanger ? 'icon-danger' : (isSuccess ? 'icon-success' : ''));
            }
            if (confirmBtn) {
                confirmBtn.textContent = confirmText;
                confirmBtn.style.background = isDanger ? '#ef4444' : (isSuccess ? '#10b981' : '');
                confirmBtn.style.color = '#ffffff';
            }
            if (cancelBtn) cancelBtn.textContent = cancelText;

            const cleanup = () => {
                overlay.classList.remove('active');
                confirmBtn.removeEventListener('click', onConfirm);
                cancelBtn.removeEventListener('click', onCancel);
            };

            const onConfirm = () => { cleanup(); resolve(true); };
            const onCancel  = () => { cleanup(); resolve(false); };

            confirmBtn.addEventListener('click', onConfirm);
            cancelBtn.addEventListener('click', onCancel);

            overlay.classList.add('active');
        });
    }

    window.approveOD = async (odId, name) => {
        const ok = await showConfirmModal({
            title: 'Grant HOD Approval?',
            message: `Are you sure you want to grant final HOD approval for ${name || 'this student'}?`,
            icon: '✅',
            confirmText: 'Approve',
            cancelText: 'Cancel',
            isDanger: false,
            isSuccess: true
        });
        if (ok) await updateStatus(odId, 'Approved');
    };

    window.rejectOD = async (odId, name) => {
        const ok = await showConfirmModal({
            title: 'Reject OD?',
            message: `Are you sure you want to reject the OD request for ${name || 'this student'}?`,
            icon: '⚠️',
            confirmText: 'Reject',
            cancelText: 'Cancel',
            isDanger: true
        });
        if (ok) await updateStatus(odId, 'Rejected');
    };

    const hodPendingActions = new Set();
    async function updateStatus(odId, status) {
        if (hodPendingActions.has(odId)) return;
        hodPendingActions.add(odId);

        const cardEl = document.querySelector(`.request-card[data-odid="${odId}"]`);
        const actionBtns = cardEl ? [...cardEl.querySelectorAll('.btn-approve, .btn-reject')] : [];
        const origHtml = actionBtns.map(b => b.innerHTML);
        actionBtns.forEach(b => {
            b.disabled = true;
            b.classList.add('is-loading');
        });
        const clickedBtn = actionBtns.find(b =>
            status === 'Approved' ? b.classList.contains('btn-approve') : b.classList.contains('btn-reject')
        );
        if (clickedBtn) {
            clickedBtn.innerHTML = `<span class="btn-spinner"></span> ${status === 'Approved' ? 'Approving...' : 'Rejecting...'}`;
        }

        try {
            const res = await authFetch(`${API_BASE}/api/Hod/FinalApprove/${odId}?status=${status}`, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' }
            });
            if (res.ok) {
                showToast('success', `OD ${status.toLowerCase()} by HOD!`);
                if (odsById[odId]) {
                    odsById[odId].hodStatus = status;
                }
                const targetOd = (allODs || []).find(o => o.odId === odId);
                if (targetOd) {
                    targetOd.hodStatus = status;
                }
                deriveCertificatesFromODs();
                updateCounts(allODs);
                if (currentFilter !== 'certificates' && currentFilter !== 'analytics') {
                    applyFilter(currentFilter);
                }
                if (odDetailOverlay?.classList.contains('active')) {
                    const hodBadge = document.getElementById('odDetailHodStatus');
                    if (hodBadge) {
                        hodBadge.className = `badge-${bdg(status)}`;
                        hodBadge.textContent = status;
                    }
                }
                if (status === 'Approved') {
                    const overlay = document.getElementById('successOverlay');
                    if (overlay) {
                        overlay.style.display = 'flex';
                        document.getElementById('successClose')?.addEventListener('click', () => {
                            overlay.style.display = 'none';
                        }, { once: true });
                    }
                }
            } else {
                const errData = await res.json().catch(() => null);
                showToast('error', errData?.message || 'Failed to update');
                actionBtns.forEach((b, idx) => {
                    b.disabled = false;
                    b.classList.remove('is-loading');
                    b.innerHTML = origHtml[idx];
                });
                if (res.status === 409) {
                    loadODs();
                }
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error');
            actionBtns.forEach((b, idx) => {
                b.disabled = false;
                b.classList.remove('is-loading');
                b.innerHTML = origHtml[idx];
            });
        } finally {
            hodPendingActions.delete(odId);
        }
    }

    window.toggleMemberMenuHod = (btn, odId, reg) => {
        document.querySelectorAll('.member-menu').forEach(m => {
            if (m !== btn.nextElementSibling) m.style.display = 'none';
        });
        const menu = btn.nextElementSibling;
        if (menu) menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
    };

    window.hodOverrideMember = async (odId, reg) => {
        const ok = await showConfirmModal({
            title: 'HOD Override Approval?',
            message: `Approve register number ${reg} despite faculty rejection?`,
            icon: '⚡',
            confirmText: 'Override & Approve',
            cancelText: 'Cancel',
            isDanger: false
        });
        if (!ok) return;
        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${odId}/HodOverrideMember?registerNumber=${encodeURIComponent(reg)}`, {
                method: 'PUT'
            });
            if (res.ok) { showToast('success', `${reg} approved by HOD override`); loadODs(); }
            else showToast('error', 'Failed to override');
        } catch (err) { console.error(err); showToast('error', 'Network error'); }
    };

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.member-chip-wrap')) {
            document.querySelectorAll('.member-menu').forEach(m => m.style.display = 'none');
        }
    });

    // Auto-refresh disabled — use the manual Refresh button instead.

    function bdg(s) { return s === 'Approved' ? 'approved' : s === 'Rejected' ? 'rejected' : 'pending'; }
    function fmtDate(d) { if (!d) return ''; try { const dt = new Date(d); return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB'); } catch { return d; } }
    function fmtDT(d)   { if (!d) return ''; try { const dt = new Date(d); return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB') + ' ' + dt.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); } catch { return d; } }

    // ── Human-readable "how many days until/since this OD" label ──
    // Shown at the top of every OD card so HOD can immediately see which
    // requests are urgent (starting soon) without opening each one.
    function odDateCountdownLabel(fromDateRaw, toDateRaw) {
        const from = fromDateRaw ? new Date(fromDateRaw) : null;
        const to   = toDateRaw   ? new Date(toDateRaw)   : null;
        if (!from || isNaN(from.getTime()) || !to || isNaN(to.getTime())) return { text: '', cls: '' };

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        from.setHours(0, 0, 0, 0);
        to.setHours(0, 0, 0, 0);

        const msPerDay = 24 * 60 * 60 * 1000;

        if (today < from) {
            const daysUntilStart = Math.round((from - today) / msPerDay);
            const text = daysUntilStart === 1 ? 'Starts tomorrow' : `Starts in ${daysUntilStart} days`;
            const cls = daysUntilStart <= 1 ? 'od-countdown-urgent' : daysUntilStart <= 7 ? 'od-countdown-soon' : 'od-countdown-normal';
            return { text, cls };
        }
        if (today >= from && today <= to) {
            return { text: 'Ongoing', cls: 'od-countdown-ongoing' };
        }
        const daysSinceEnd = Math.round((today - to) / msPerDay);
        const text = daysSinceEnd === 1 ? 'Completed yesterday' : `Completed ${daysSinceEnd} days ago`;
        return { text, cls: 'od-countdown-done' };
    }

    function escCompTypeHod(t) {
        const icons = { hackathon: '⚡', cultural: '🎭', sports: '🏆', technical: '💡', 'paper presentation': '📄', workshop: '🔧', symposium: '🎓', other: '🏅' };
        return (icons[(t||'').toLowerCase()] || '🏅') + ' ' + t;
    }
    function esc(s) { return (s||'').replace(/'/g, "\'"); }
    function escHtml(s) { const d = document.createElement('div'); d.textContent = s ?? ''; return d.innerHTML; }
    function setEl(id, val) { const el = document.getElementById(id); if (el) el.textContent = val ?? ''; }
    function showToast(type, msg) {
        const c = document.getElementById('toastContainer'); if (!c) return;
        const t = document.createElement('div'); t.className = `toast ${type}`; t.textContent = msg;
        c.appendChild(t); setTimeout(() => t.remove(), 3500);
    }

    document.getElementById('logoutBtn')?.addEventListener('click', () => {
        const seenEntries = Object.keys(localStorage)
            .filter(k => k.startsWith('od_rejection_') || k.startsWith('odReject') || k.startsWith('odHodReject'))
            .map(k => [k, localStorage.getItem(k)]);
        localStorage.clear();
        seenEntries.forEach(([k, v]) => localStorage.setItem(k, v));
        window.location.href = 'index.html';
    });

    if (typeof AnalogClockPicker !== 'undefined') {
        AnalogClockPicker.attach(document.getElementById('alterStartTime'));
        AnalogClockPicker.attach(document.getElementById('alterEndTime'));
    }

    // Mobile Sidebar Toggle
    const menuToggleBtn = document.getElementById('menuToggle');
    const sidebarEl = document.getElementById('sidebar');
    const sidebarOverlayEl = document.getElementById('sidebarOverlay');

    if (menuToggleBtn && sidebarEl) {
        menuToggleBtn.addEventListener('click', () => {
            sidebarEl.classList.toggle('open');
            sidebarOverlayEl?.classList.toggle('active');
        });
    }

    if (sidebarOverlayEl && sidebarEl) {
        sidebarOverlayEl.addEventListener('click', () => {
            sidebarEl.classList.remove('open');
            sidebarOverlayEl.classList.remove('active');
        });
    }

    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            if (sidebarEl && sidebarEl.classList.contains('open')) {
                sidebarEl.classList.remove('open');
                sidebarOverlayEl?.classList.remove('active');
            }
        });
    });

    window.addEventListener('themechange', () => {
        if (hodTrendChartInst && document.getElementById('analyticsView')?.style.display !== 'none') {
            loadAnalytics();
        }
    });

    loadODs();
    loadStudentLookup();
    initReportSearch();
});
