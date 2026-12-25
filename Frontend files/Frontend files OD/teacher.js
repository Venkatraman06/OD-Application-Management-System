const API_BASE = 'https://od-application-backend.onrender.com';

document.addEventListener('DOMContentLoaded', async () => {
    const facultyId = localStorage.getItem('facultyId');
    const dept      = localStorage.getItem('userDept');
    const section   = localStorage.getItem('userSection') || '';
    if (!facultyId || !dept || !getAuthToken()) { window.location.href = 'index.html'; return; }

    const name       = localStorage.getItem('userName') || 'Faculty';
    const rollNumber = localStorage.getItem('userRollNumber') || '';
    function getOrdinal(n) {
        const s = ['th', 'st', 'nd', 'rd'];
        const v = n % 100;
        return s[(v - 20) % 10] || s[v] || s[0];
    }
    const year = localStorage.getItem('userYear') || '';
    let staffRole = (localStorage.getItem('staffRole') || '').trim();
    let staffIsClassFlag = localStorage.getItem('staffIsClassCoordinator');
    let staffIsEventFlag = localStorage.getItem('staffIsEventCoordinator');
    let staffCompetitionTypeName = (localStorage.getItem('staffCompetitionTypeName') || '').trim();

    function hasClassCoordinatorRole() {
        if (staffIsClassFlag === 'true') return true;
        if (staffIsClassFlag === 'false') return false;
        return staffRole !== 'Event Coordinator';
    }

    function hasEventCoordinatorRole() {
        if (staffIsEventFlag === 'true') return true;
        if (staffIsEventFlag === 'false') return false;
        return staffRole === 'Event Coordinator' || staffRole === 'Class & Event Coordinator';
    }

    function isDualRoleStaff() {
        return hasClassCoordinatorRole() && hasEventCoordinatorRole();
    }

    let activeDashboardMode = (!hasClassCoordinatorRole() && hasEventCoordinatorRole()) ? 'event' : 'class';

    function isEventCoordinatorRole() {
        return activeDashboardMode === 'event';
    }

    function configureRoleUI() {
        const dual = isDualRoleStaff();
        const ec = isEventCoordinatorRole();
        const roleTabsBar = document.getElementById('staffRoleTabsBar');
        const roleTabClass = document.getElementById('roleTabClass');
        const roleTabEvent = document.getElementById('roleTabEvent');
        const roleTabClassSub = document.getElementById('roleTabClassSub');
        const roleTabEventSub = document.getElementById('roleTabEventSub');

        if (roleTabsBar) {
            roleTabsBar.style.display = dual ? '' : 'none';
        }
        if (dual) {
            if (roleTabClass) roleTabClass.classList.toggle('active', !ec);
            if (roleTabEvent) roleTabEvent.classList.toggle('active', ec);
            if (roleTabClassSub) {
                const yrLabel = year ? `${year}${getOrdinal(parseInt(year, 10) || 0)} Year` : 'All Years';
                roleTabClassSub.textContent = `${dept || '-'} · ${yrLabel}${section ? ' · Sec ' + section : ''}`;
            }
            if (roleTabEventSub) {
                roleTabEventSub.textContent = `${dept || '-'} · ${staffCompetitionTypeName || 'Event Ack'}`;
            }
        }

        const roleEl = document.getElementById('teacherRoleText');
        const mobileTitle = document.querySelector('.mobile-title');
        const secDetail = document.getElementById('teacherSectionDetail');
        const yrDetail = document.getElementById('teacherYearDetail');
        const compDetail = document.getElementById('teacherCompTypeDetail');
        const compVal = document.getElementById('teacherCompType');

        if (ec) {
            if (roleEl) roleEl.textContent = dual ? 'Class & Event Coordinator (Acknowledgement Mode)' : 'Event Coordinator';
            if (mobileTitle) mobileTitle.textContent = dual ? 'Coordination Ack' : 'Event Coordinator';
            if (secDetail) secDetail.style.display = dual ? '' : 'none';
            if (yrDetail) yrDetail.style.display = dual ? '' : 'none';
            if (compDetail) compDetail.style.display = '';
            if (compVal) compVal.textContent = staffCompetitionTypeName || 'Competition Coordinator';
        } else {
            if (roleEl) roleEl.textContent = dual ? 'Class & Event Coordinator (Class Mode)' : 'Faculty / Class Advisor';
            if (mobileTitle) mobileTitle.textContent = 'Staff Dashboard';
            if (secDetail) secDetail.style.display = '';
            if (yrDetail) yrDetail.style.display = '';
            if (compDetail) compDetail.style.display = dual ? '' : 'none';
            if (dual && compVal) compVal.textContent = staffCompetitionTypeName || 'Competition Coordinator';
        }

        // My Students is strictly hidden in Event Coordinator / Coordination Acknowledgement mode.
        // Certificates & Analytics remain visible in BOTH modes.
        ['navStudents'].forEach(id => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.classList.toggle('ec-hidden-nav', ec);
            if (ec) btn.style.setProperty('display', 'none', 'important');
            else btn.style.removeProperty('display');
            const prev = btn.previousElementSibling;
            if (prev && prev.classList.contains('nav-label')) {
                prev.classList.toggle('ec-hidden-nav', ec);
                if (ec) prev.style.setProperty('display', 'none', 'important');
                else prev.style.removeProperty('display');
            }
        });
        ['navCertificates', 'navAnalytics'].forEach(id => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.classList.remove('ec-hidden-nav');
            btn.style.removeProperty('display');
            const prev = btn.previousElementSibling;
            if (prev && prev.classList.contains('nav-label')) {
                prev.classList.remove('ec-hidden-nav');
                prev.style.removeProperty('display');
            }
        });
    }

    let loadOdsController = null;
    let loadOdsSeq = 0;
    let analyticsController = null;
    let analyticsSeq = 0;

    function showRequestsLoading(msg = 'Loading requests...') {
        const container = document.getElementById('requestsContainer');
        const empty = document.getElementById('emptyState');
        if (empty) empty.style.display = 'none';
        if (container) {
            container.innerHTML = `<div class="dashboard-loading-box"><div class="dashboard-spinner"></div><span>${escHtml(msg)}</span></div>`;
        }
    }

    function showRequestsError(errMsg) {
        const container = document.getElementById('requestsContainer');
        const empty = document.getElementById('emptyState');
        if (empty) empty.style.display = 'none';
        if (container) {
            container.innerHTML = `
                <div class="dashboard-error-box">
                    <div class="dashboard-error-title">Unable to reach server</div>
                    <p>${escHtml(errMsg || 'Connection interrupted while loading dashboard data. Please try again.')}</p>
                    <button type="button" class="btn-primary" onclick="retryLoadODs()">Retry</button>
                </div>`;
        }
    }

    window.retryLoadODs = () => {
        loadODs();
    };

    async function switchDashboardMode(mode) {
        if (mode === activeDashboardMode) return;
        if (mode === 'event' && !hasEventCoordinatorRole()) return;
        if (mode === 'class' && !hasClassCoordinatorRole()) return;

        // Abort in-flight GET requests so stale dashboard data can never overwrite the new mode
        if (loadOdsController) loadOdsController.abort();
        if (analyticsController) analyticsController.abort();
        loadOdsSeq++;
        analyticsSeq++;

        activeDashboardMode = mode;
        if (mode === 'event' && currentFilter === 'students') {
            currentFilter = 'pending';
        }
        document.querySelectorAll('.nav-item[data-filter]').forEach(b => {
            b.classList.toggle('active', b.dataset.filter === currentFilter);
        });

        allODs = [];
        odsById = {};
        allCerts = [];
        certsLoaded = false;
        calendarODs = null;
        updateCounts([]);
        setEl('certificatesCount', 0);

        configureRoleUI();
        if (currentFilter !== 'analytics' && currentFilter !== 'calendar' && currentFilter !== 'students') {
            showRequestsLoading(mode === 'event' ? 'Loading Coordination Acknowledgement ODs...' : 'Loading Class Coordinator ODs...');
        }

        const tasks = [loadODs()];
        if (mode === 'class' && Object.keys(studentLookup).length === 0) {
            tasks.push(loadStudentLookup());
        }
        if (currentFilter === 'analytics') {
            tasks.push(loadAnalytics());
        } else if (currentFilter === 'calendar') {
            tasks.push(loadCalendarData());
        }
        await Promise.all(tasks);
    }

    document.getElementById('roleTabClass')?.addEventListener('click', () => switchDashboardMode('class'));
    document.getElementById('roleTabEvent')?.addEventListener('click', () => switchDashboardMode('event'));

    async function syncStaffProfile() {
        try {
            const res = await authFetch(`${API_BASE}/api/Faculty/${facultyId}?_=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) return;
            const p = await res.json();
            if (p.staffRole !== undefined) {
                staffRole = (p.staffRole || '').trim();
                localStorage.setItem('staffRole', staffRole);
            }
            if (p.isClassCoordinator !== undefined) {
                staffIsClassFlag = p.isClassCoordinator ? 'true' : 'false';
                localStorage.setItem('staffIsClassCoordinator', staffIsClassFlag);
            }
            if (p.isEventCoordinator !== undefined) {
                staffIsEventFlag = p.isEventCoordinator ? 'true' : 'false';
                localStorage.setItem('staffIsEventCoordinator', staffIsEventFlag);
            }
            if (p.competitionTypeId !== undefined) {
                localStorage.setItem('staffCompetitionTypeId', p.competitionTypeId ? String(p.competitionTypeId) : '');
            }
            if (p.competitionTypeName !== undefined) {
                staffCompetitionTypeName = (p.competitionTypeName || '').trim();
                localStorage.setItem('staffCompetitionTypeName', staffCompetitionTypeName);
            }
            if (!hasClassCoordinatorRole() && hasEventCoordinatorRole()) {
                activeDashboardMode = 'event';
            } else if (hasClassCoordinatorRole() && !hasEventCoordinatorRole()) {
                activeDashboardMode = 'class';
            }
            configureRoleUI();
        } catch (err) {
            console.warn('Staff profile sync error:', err);
        }
    }

    configureRoleUI();

    // ── Set faculty details ──
    setEl('teacherName', name);
    setEl('teacherDept', dept);
    setEl('teacherID',   rollNumber || facultyId);
    setEl('teacherSection', section || '-');
    setEl('teacherYear', year ? `${year}${getOrdinal(parseInt(year, 10) || 0)} Year` : '-');
    const teacherCat = localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '';
    setEl('teacherCategory', teacherCat || 'UG');
    const avatar = document.getElementById('teacherAvatar');
    if (avatar) { const sp = avatar.querySelector('span'); if (sp) sp.textContent = name.charAt(0).toUpperCase(); }

    // ── Stat pills: set correct IDs ──
    const statTotalEl   = document.querySelector('#statTotal .stat-number') || document.getElementById('statTotal');
    const statPendingEl = document.querySelector('#statPending .stat-number') || document.getElementById('statPending');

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
        return null; // 'all'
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
    function mergeGroupMembersIntoLookup(ods) {
        if (!Array.isArray(ods)) return;
        ods.forEach(o => {
            const members = o.groupMembers || o.GroupMembers || [];
            if (Array.isArray(members)) {
                members.forEach(m => {
                    const reg = (m.registerNumber || m.RegisterNumber || '').trim().toLowerCase();
                    if (reg) {
                        studentLookup[reg] = {
                            name: m.name || m.Name || studentLookup[reg]?.name || '',
                            department: m.department || m.Department || studentLookup[reg]?.department || '',
                            section: m.section || m.Section || studentLookup[reg]?.section || '',
                            year: m.year ?? m.Year ?? studentLookup[reg]?.year ?? ''
                        };
                    }
                });
            }
        });
        if (window.setStudentNameLookup) {
            const nameMap = {};
            Object.keys(studentLookup).forEach(k => {
                if (studentLookup[k].name) nameMap[k] = studentLookup[k].name;
            });
            window.setStudentNameLookup(nameMap);
        }
    }

    async function loadStudentLookup() {
        if (!hasClassCoordinatorRole()) return;
        try {
            const url = `${API_BASE}/api/Student/BySection?department=${encodeURIComponent(dept)}` +
                        `${section ? `&section=${encodeURIComponent(section)}` : ''}&_=${Date.now()}`;
            const res = await authFetch(url, { cache: 'no-store' });
            if (!res.ok) return;
            const students = await res.json();
            myStudentsList = Array.isArray(students) ? students : [];
            setEl('studentsCount', myStudentsList.length);
            myStudentsList.forEach(s => {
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

    function getApplicantInfo(od) {
        if (!od) return { name: '', reg: '' };
        const name = (od.appliedByName || od.AppliedByName || od.studentName || '').trim();
        const reg = (od.appliedByRegisterNumber || od.AppliedByRegisterNumber || od.registerNumber || '').trim();
        return { name, reg };
    }

    function getGroupMemberRecords(od) {
        if (!od) return [];
        const applicant = getApplicantInfo(od);
        const applicantRegLower = applicant.reg.toLowerCase();
        const members = (od.registerNumbers || od.RegisterNumbers || '')
            .split(',')
            .map(r => r.trim())
            .filter(Boolean);
        const gmList = od.groupMembers || od.GroupMembers || [];

        const resolveOne = (reg) => {
            const regLower = reg.trim().toLowerCase();
            const isApplicant = Boolean(applicantRegLower && regLower === applicantRegLower);
            const gm = Array.isArray(gmList)
                ? gmList.find(m => ((m.registerNumber || m.RegisterNumber || '').trim().toLowerCase()) === regLower)
                : null;
            const stu = lookupStudent(reg);
            const gmName = (gm?.name || gm?.Name || '').trim();
            const stuName = (stu?.name || '').trim();
            const gmDept = (gm?.department || gm?.Department || '').trim();
            const stuDept = (stu?.department || '').trim();
            const gmSec = (gm?.section || gm?.Section || '').trim();
            const stuSec = (stu?.section || '').trim();
            const gmYear = gm?.year ?? gm?.Year ?? '';
            const stuYear = stu?.year ?? '';
            const gmCat = (gm?.category || gm?.Category || '').trim();
            const stuCat = (stu?.category || '').trim();

            return {
                registerNumber: (gm?.registerNumber || gm?.RegisterNumber || reg).trim(),
                name: gmName || stuName || (isApplicant ? applicant.name : ''),
                department: gmDept || stuDept || (isApplicant ? (od.department || '') : ''),
                section: gmSec || stuSec || (isApplicant ? (od.section || od.Section || '') : ''),
                year: (gmYear !== '' && gmYear != null)
                    ? gmYear
                    : ((stuYear !== '' && stuYear != null) ? stuYear : (isApplicant ? (od.year ?? od.Year ?? '') : '')),
                category: gmCat || stuCat || (isApplicant ? (od.category || 'UG') : 'UG'),
                isApplicant
            };
        };

        if (od.isGroupOd) {
            return members.map(resolveOne);
        }
        return applicant.reg ? [resolveOne(applicant.reg)] : [];
    }

    function isMyClassMemberRecord(m) {
        if (!m) return false;
        const memberDept = (m.department || '').trim().toLowerCase();
        const memberSec = (m.section || '').trim().toLowerCase();
        const memberYear = m.year;
        const deptOk = memberDept === (dept || '').trim().toLowerCase();
        const secOk = !section || memberSec === (section || '').trim().toLowerCase();
        const yearOk = !year || memberYear === '' || memberYear == null || String(memberYear) === String(year);
        return deptOk && secOk && yearOk;
    }

    function formatOdDateTimeSummary(od) {
        if (!od) return '-';
        const dateRange = `${fmtDate(od.fromDate) || '-'} → ${fmtDate(od.toDate) || '-'}`;
        const timeRange = formatTimeRangeLabel(od.startTime ?? od.StartTime, od.endTime ?? od.EndTime);
        return timeRange ? `${dateRange} (${timeRange})` : dateRange;
    }

    function buildOdConfirmDetails(od, targetMembers = []) {
        if (!od) return [];
        const applicant = getApplicantInfo(od);
        const details = [];
        details.push(['Applied By', `${applicant.name || 'Unknown Student'}${applicant.reg ? ' (' + applicant.reg + ')' : ''}`]);

        const list = Array.isArray(targetMembers) && targetMembers.length > 0
            ? targetMembers
            : (!od.isGroupOd ? [{
                registerNumber: applicant.reg,
                name: applicant.name,
                department: od.department || '',
                category: od.category || 'UG',
                year: od.year ?? od.Year ?? '',
                section: od.section || od.Section || ''
            }] : []);

        if (list.length === 1) {
            const m = list[0];
            details.push(['Member Name', m.name || 'Unknown Student']);
            details.push(['Register Number', m.registerNumber || '-']);
            details.push(['Department', m.department || '-']);
            details.push(['Category', m.category || 'UG']);
            details.push(['Study Year', (m.year !== '' && m.year != null) ? String(m.year) : '-']);
            details.push(['Section', m.section || '-']);
        } else if (list.length > 1) {
            list.forEach((m, idx) => {
                const classParts = [
                    m.department || '-',
                    m.category || 'UG',
                    (m.year !== '' && m.year != null) ? `Year ${m.year}` : '',
                    m.section ? `Sec ${m.section}` : ''
                ].filter(Boolean).join(' · ');
                details.push([`Member ${idx + 1}`, `${m.name || 'Unknown Student'} (${m.registerNumber}) — ${classParts}`]);
            });
        }

        details.push(['OD Event Name', od.event || '-']);
        details.push(['OD Date & Time', formatOdDateTimeSummary(od)]);

        if (od.requiresEventCoordinatorAck) {
            const ecStat = od.eventCoordinatorStatus || 'Pending';
            details.push(['EC Acknowledgement', `${ecStat}${od.eventCoordinatorName ? ' (' + od.eventCoordinatorName + ')' : ''}`]);
        }
        return details;
    }

    // For a group OD, figures out which members belong to THIS staff's own
    // Department + Year + Section, and whether every one of them already has a
    // faculty decision recorded.
    function getMyDecisionState(od) {
        if (!od.isGroupOd) {
            return { mineTotal: 1, mineDecided: od.facultyStatus !== 'Pending' };
        }
        const approved = (od.facultyApprovedRegisterNumbers || '').split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
        const rejected = (od.facultyRejectedRegisterNumbers || '').split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
        const mine = getGroupMemberRecords(od).filter(isMyClassMemberRecord);

        const mineDecided = mine.length > 0 && mine.every(m => {
            const rLower = m.registerNumber.toLowerCase();
            return approved.includes(rLower) || rejected.includes(rLower);
        });
        return { mineTotal: mine.length, mineDecided };
    }

    const sectionMeta = {
        pending: {
            title: 'Pending OD Requests',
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
            emptyTitle: 'No Finished ODs Yet',
            emptyText: 'Once an approved OD\'s dates are finished, it will appear here.',
            icon: '<circle cx="12" cy="8" r="6"/><path d="M15.5 13.5 17 22l-5-3-5 3 1.5-8.5"/>'
        },
        analytics: {
            title: 'Analytics & Reports',
            emptyTitle: '',
            emptyText: '',
            icon: '<path d="M18 20V10"/><path d="M12 20V4"/><path d="M6 20v-6"/>'
        },
        students: {
            title: 'My Class Students',
            emptyTitle: 'No Students Found',
            emptyText: 'No students found for your department and section.',
            icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'
        }
    };

    // ── Load OD requests (pending/approved/rejected) ──
    // Restricted to this staff member's own Department + Section, so a
    // Section-B student's request is only ever visible to Section-B staff.
    async function loadODs() {
        if (loadOdsController) loadOdsController.abort();
        loadOdsController = new AbortController();
        const mySeq = ++loadOdsSeq;
        const requestedMode = activeDashboardMode;

        if (currentFilter !== 'analytics' && currentFilter !== 'calendar' && currentFilter !== 'students') {
            if (!allODs || allODs.length === 0) {
                showRequestsLoading(requestedMode === 'event' ? 'Loading Coordination Acknowledgement ODs...' : 'Loading OD requests...');
            }
        }

        try {
            const url = isEventCoordinatorRole()
                ? `${API_BASE}/api/Faculty/EventCoordinatorODs?_=${Date.now()}`
                : `${API_BASE}/api/Faculty/PendingODs/${encodeURIComponent(dept)}` +
                  `${section ? `?section=${encodeURIComponent(section)}&` : '?'}_=${Date.now()}`;
            const res = await authFetch(url, { cache: 'no-store', signal: loadOdsController.signal, timeoutMs: 15000, retries: 2 });
            if (mySeq !== loadOdsSeq || requestedMode !== activeDashboardMode) return;
            if (!res.ok) {
                console.error('Load ODs failed:', res.status);
                showRequestsError(`Server returned status ${res.status}. Please retry.`);
                showToast('error', `Failed to load ODs (status ${res.status})`);
                return;
            }
            const data = await res.json();
            if (mySeq !== loadOdsSeq || requestedMode !== activeDashboardMode) return;
            allODs = Array.isArray(data) ? data : [];
            odsById = {};
            mergeGroupMembersIntoLookup(allODs);
            deriveCertificatesFromODs();
            updateCounts(allODs);
            if (currentFilter !== 'certificates' && currentFilter !== 'analytics') applyFilter(currentFilter);
            else if (currentFilter === 'certificates') renderCertificates(searchFilterCerts(allCerts));
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            if (mySeq !== loadOdsSeq || requestedMode !== activeDashboardMode) return;
            console.error(err);
            const msg = err?.isTimeout
                ? 'Server took too long to respond. Please retry.'
                : 'Connection to server was interrupted. Please check your connection and retry.';
            showRequestsError(msg);
            showToast('error', msg);
        }
    }

    function deriveCertificatesFromODs() {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const ec = isEventCoordinatorRole();
        allCerts = (allODs || []).filter(o => {
            if (ec) {
                if (o.hodStatus !== 'Approved' && o.facultyStatus !== 'Approved') return false;
            } else {
                if (o.facultyStatus !== 'Approved') return false;
            }
            const to = o.toDate ? new Date(o.toDate) : null;
            if (!to || isNaN(to.getTime())) return false;
            to.setHours(0, 0, 0, 0);
            return to < today;
        });
        certsLoaded = true;
        setEl('certificatesCount', allCerts.length);
    }

    // ── Analytics — four-box class-scoped analytics ──
    let odTrendChartInst = null;
    let odStatusChartInst = null;
    let odBreakdownChartInst = null;
    let studentChartInst = null;

    function chartTextColor() {
        return document.documentElement.getAttribute('data-theme') === 'light' ? '#334155' : '#cbd5e1';
    }
    function chartGridColor() {
        return document.documentElement.getAttribute('data-theme') === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    }

    let ecAckStatusChartInst = null;
    let ecEventsChartInst = null;
    let ecYearSectionChartInst = null;
    let ecStudentChartInst = null;
    let ecFilterEventsBound = false;

    function initEcAnalyticsFilters() {
        if (ecFilterEventsBound) return;
        ecFilterEventsBound = true;

        ['ecFilterStudentYear', 'ecFilterCategory', 'ecFilterSection', 'ecFilterSemester'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', () => {
                if (isEventCoordinatorRole()) loadAnalytics();
            });
        });

        document.getElementById('ecFilterReset')?.addEventListener('click', () => {
            ['ecFilterStudentYear', 'ecFilterCategory', 'ecFilterSection', 'ecFilterSemester'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            if (isEventCoordinatorRole()) loadAnalytics();
        });
    }

    function setSelectOptionsKeepingValue(selectEl, defaultLabel, items, formatLabel) {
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

    function populateEcFilterDropdowns(serverData = null) {
        const yrSel = document.getElementById('ecFilterStudentYear');
        const catSel = document.getElementById('ecFilterCategory');
        const semSel = document.getElementById('ecFilterSemester');
        const secSel = document.getElementById('ecFilterSection');

        if (serverData) {
            setSelectOptionsKeepingValue(yrSel, 'All', [1, 2, 3]);
            const cats = Array.isArray(serverData.availableCategories) && serverData.availableCategories.length
                ? serverData.availableCategories
                : ['UG', 'PG'];
            setSelectOptionsKeepingValue(catSel, 'All', cats);
            setSelectOptionsKeepingValue(secSel, 'All', serverData.availableSections || [], s => `Section ${s}`);
            setSelectOptionsKeepingValue(semSel, 'All', serverData.availableSemesters || [], s => `Semester ${s}`);
            return;
        }

        if (secSel && secSel.options.length <= 1) {
            const secs = new Set();
            (allODs || []).forEach(o => {
                const s = (o.section || o.Section || '').trim().toUpperCase();
                if (s) secs.add(s);
            });
            setSelectOptionsKeepingValue(secSel, 'All', [...secs].sort(), s => `Section ${s}`);
        }
    }

    async function loadEcAnalytics() {
        initEcAnalyticsFilters();
        populateEcFilterDropdowns();
        initReportSearch();

        const titleEl = document.getElementById('ecAnalyticsTitle');
        const subEl = document.getElementById('ecAnalyticsSubtitle');
        if (titleEl) titleEl.textContent = `Competition Analytics${staffCompetitionTypeName ? ' — ' + staffCompetitionTypeName : ''}`;
        if (subEl) subEl.textContent = `Department: ${dept || '-'} · Competition Type: ${staffCompetitionTypeName || 'Assigned Competition'}`;

        if (analyticsController) analyticsController.abort();
        analyticsController = new AbortController();
        const mySeq = ++analyticsSeq;

        const params = new URLSearchParams();
        const stYr = document.getElementById('ecFilterStudentYear')?.value || '';
        const catV = document.getElementById('ecFilterCategory')?.value || '';
        const secV = document.getElementById('ecFilterSection')?.value || '';
        const semV = document.getElementById('ecFilterSemester')?.value || '';
        if (stYr) params.append('studentYear', stYr);
        if (catV) params.append('category', catV);
        if (secV) params.append('section', secV);
        if (semV) params.append('semester', semV);
        params.append('_', Date.now().toString());

        const res = await authFetch(`${API_BASE}/api/OdApply/EventCoordinatorAnalytics?${params.toString()}`, {
            cache: 'no-store',
            signal: analyticsController.signal,
            timeoutMs: 15000,
            retries: 2
        });
        if (mySeq !== analyticsSeq || !isEventCoordinatorRole()) return;
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            showToast('error', err.message || 'Failed to load Event Coordinator analytics.');
            return;
        }
        const data = await res.json();
        if (mySeq !== analyticsSeq || !isEventCoordinatorRole()) return;
        populateEcFilterDropdowns(data);
        renderEcAnalytics(data);
    }

    function renderEcAnalytics(data) {
        const tc = chartTextColor();
        const gc = chartGridColor();
        const isDark = document.documentElement.getAttribute('data-theme') !== 'light';

        const totalComp = data.totalCompetitionOds ?? 0;
        const noAct = data.noActionOds ?? 0;
        const ecPending = data.ecPendingCount ?? 0;
        const ecApproved = data.ecApprovedCount ?? 0;
        const ecRejected = data.ecRejectedCount ?? 0;

        setEl('ecAnalyticsTotalsBadge', `${totalComp} Total · ${noAct} No Action · ${ecPending} Pending Ack · ${ecApproved} Approved Ack · ${ecRejected} Rejected Ack`);
        setEl('ecKpiTotal', totalComp);
        setEl('ecKpiNoAction', noAct);
        setEl('ecKpiEcPending', ecPending);
        setEl('ecKpiEcApproved', ecApproved);
        setEl('ecKpiEcRejected', ecRejected);

        // Box 1: Competition OD Trend (monthly line chart)
        const monthlyTrend = Array.isArray(data?.monthlyTrend) ? data.monthlyTrend : [];
        const trendLabels = monthlyTrend.map(item => {
            const parts = String(item.monthKey || '').split('-');
            if (parts.length === 2) {
                return new Date(+parts[0], +parts[1] - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
            }
            return item.monthKey || '';
        });
        const trendData = monthlyTrend.map(item => item.count ?? 0);
        setEl('ecChartTrendBadge', `${totalComp} total`);
        const evCtx = document.getElementById('ecEventsChart');
        if (evCtx && window.Chart) {
            if (ecEventsChartInst) ecEventsChartInst.destroy();
            ecEventsChartInst = new Chart(evCtx, {
                type: 'line',
                data: {
                    labels: trendLabels.length ? trendLabels : ['No Data'],
                    datasets: [{
                        label: 'Competition ODs',
                        data: trendData.length ? trendData : [0],
                        borderColor: '#6366f1',
                        backgroundColor: 'rgba(99, 102, 241, 0.18)',
                        borderWidth: 2.5,
                        pointBackgroundColor: '#818cf8',
                        pointRadius: 4,
                        tension: 0.35,
                        fill: true
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { ticks: { color: tc, font: { size: 11 } }, grid: { color: gc } },
                        y: { beginAtZero: true, ticks: { color: tc, stepSize: 1, precision: 0 }, grid: { color: gc } }
                    }
                }
            });
        }

        // Box 2: Acknowledgement Distribution (Doughnut)
        setEl('ecChartAckBadge', `${ecPending} pending`);
        const ackCtx = document.getElementById('ecAckStatusChart');
        if (ackCtx && window.Chart) {
            if (ecAckStatusChartInst) ecAckStatusChartInst.destroy();
            ecAckStatusChartInst = new Chart(ackCtx, {
                type: 'doughnut',
                data: {
                    labels: ['Pending Ack', 'Approved Ack', 'Rejected Ack', 'No Action'],
                    datasets: [{
                        data: [ecPending, ecApproved, ecRejected, noAct],
                        backgroundColor: ['#f59e0b', '#10b981', '#f43f5e', '#64748b'],
                        borderColor: isDark ? 'rgba(15,23,42,0.95)' : '#ffffff',
                        borderWidth: 2.5
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '62%',
                    plugins: { legend: { position: 'bottom', labels: { color: tc, font: { size: 10 }, padding: 10 } } }
                }
            });
        }

        // Box 3: Individual vs Group Competition OD (Bar chart)
        const soloCount = data?.soloOdCount ?? 0;
        const groupCount = data?.groupOdCount ?? 0;
        setEl('ecChartBreakdownBadge', `${soloCount + groupCount} total`);
        const ysCtx = document.getElementById('ecYearSectionChart');
        if (ysCtx && window.Chart) {
            if (ecYearSectionChartInst) ecYearSectionChartInst.destroy();
            ecYearSectionChartInst = new Chart(ysCtx, {
                type: 'bar',
                data: {
                    labels: ['Solo OD', 'Group OD'],
                    datasets: [{
                        label: 'Competition ODs',
                        data: [soloCount, groupCount],
                        backgroundColor: ['rgba(99,102,241,0.8)', 'rgba(16,185,129,0.8)'],
                        borderRadius: 6
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { ticks: { color: tc, font: { size: 12 } }, grid: { display: false } },
                        y: { beginAtZero: true, ticks: { color: tc, stepSize: 1, precision: 0 }, grid: { color: gc } }
                    }
                }
            });
        }

        const participants = Array.isArray(data.students) ? data.students : [];
        setEl('ecParticipantsBadge', `${participants.length} record(s)`);
        const partBody = document.getElementById('ecStudentParticipationBody');
        if (partBody) {
            partBody.innerHTML = participants.length
                ? participants.map(st => `
                    <tr>
                        <td><strong>${escHtml(st.studentName || '-')}</strong></td>
                        <td>${escHtml(st.registerNumber || '-')}</td>
                        <td>${escHtml(st.section || '-')}</td>
                        <td>${escHtml(st.event || '-')}</td>
                        <td>${escHtml(st.collegeIndustry || '-')}</td>
                        <td>${escHtml(st.fromDate || '')}${st.toDate && st.toDate !== st.fromDate ? ' → ' + escHtml(st.toDate) : ''}</td>
                        <td><span class="status-badge ${resultTagClass(st.winningStatus)}">${escHtml(st.winningStatus || 'Participated')}</span></td>
                        <td>${st.certificateVerified ? '<span style="color:#10b981;font-weight:700;">✓ Verified</span>' : '<span style="color:#94a3b8;">Pending</span>'}</td>
                    </tr>`).join('')
                : '<tr><td colspan="8" class="table-empty">No certificate/participation records found yet.</td></tr>';
        }
    }

    let staffFilterEventsBound = false;
    function initStaffAnalyticsFilters() {
        if (staffFilterEventsBound) return;
        staffFilterEventsBound = true;
        ['staffFilterAcademicYear', 'staffFilterSemester'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', () => {
                if (!isEventCoordinatorRole()) loadAnalytics();
            });
        });
        document.getElementById('staffFilterReset')?.addEventListener('click', () => {
            ['staffFilterAcademicYear', 'staffFilterSemester'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            if (!isEventCoordinatorRole()) loadAnalytics();
        });
    }

    async function loadAnalytics() {
        try {
            const stdEl = document.getElementById('staffAnalyticsStandard');
            const ecEl = document.getElementById('ecAnalyticsContainer');
            const timeBar = document.getElementById('timeFilterBar');

            if (isEventCoordinatorRole()) {
                if (stdEl) stdEl.style.display = 'none';
                if (ecEl) ecEl.style.display = 'block';
                if (timeBar) timeBar.style.display = 'none';
                await loadEcAnalytics();
                return;
            }

            if (ecEl) ecEl.style.display = 'none';
            if (stdEl) stdEl.style.display = 'block';
            initStaffAnalyticsFilters();

            // Show class info banner
            const infoEl = document.getElementById('analyticsClassInfoText') || document.getElementById('analyticsClassInfo');
            if (infoEl) {
                const parts = [
                    dept    ? `Department: ${dept}` : null,
                    year    ? `Year: ${year}` : null,
                    section ? `Section: ${section}` : null
                ].filter(Boolean);
                infoEl.textContent = parts.join('  ·  ') || 'Analytics — all assigned classes';
            }

            const params = new URLSearchParams();
            const acYr = document.getElementById('staffFilterAcademicYear')?.value || '';
            const semV = document.getElementById('staffFilterSemester')?.value || '';
            if (acYr) params.append('academicYear', acYr);
            if (semV) params.append('semester', semV);
            if (currentPeriod && currentPeriod !== 'all') params.append('period', currentPeriod);
            params.append('_', Date.now().toString());

            const res = await authFetch(`${API_BASE}/api/OdApply/Analytics/${encodeURIComponent(dept)}?${params.toString()}`, { cache: 'no-store' });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                showToast('error', err.message || 'Failed to load analytics');
                return;
            }
            const summary = await res.json();
            setSelectOptionsKeepingValue(
                document.getElementById('staffFilterAcademicYear'),
                'All Academic Years',
                summary.availableAcademicYears || []
            );
            setSelectOptionsKeepingValue(
                document.getElementById('staffFilterSemester'),
                'All Semesters',
                summary.availableSemesters || [],
                s => `Semester ${s}`
            );
            renderStaffAnalyticsFromSummary(summary);
        } catch (err) {
            console.error('Analytics error:', err);
            showToast('error', 'Network error loading analytics');
        }
    }

    function renderStaffAnalyticsFromSummary(summary) {
        const tc = chartTextColor();
        const gc = chartGridColor();

        const totalApps = summary?.totalOdApplications ?? 0;
        const approvedCount = summary?.approvedOds ?? 0;
        const pendingCount = summary?.pendingOds ?? 0;
        const rejectedCount = summary?.rejectedOds ?? 0;
        const noActionCount = summary?.noActionOds ?? 0;
        const soloCount = summary?.soloOdCount ?? 0;
        const groupCount = summary?.groupOdCount ?? 0;

        const totalsBadge = document.getElementById('staffAnalyticsTotalsBadge');
        if (totalsBadge) {
            totalsBadge.textContent = `${totalApps} Total · ${approvedCount} Approved · ${pendingCount} Pending · ${rejectedCount} Rejected`;
        }

        // ── BOX 1: OD Application Trend (monthly line chart) ──
        const monthlyTrend = Array.isArray(summary?.monthlyTrend) ? summary.monthlyTrend : [];
        const trendLabels = monthlyTrend.map(item => {
            const parts = String(item.monthKey || '').split('-');
            if (parts.length === 2) {
                return new Date(+parts[0], +parts[1] - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
            }
            return item.monthKey || '';
        });
        const trendData = monthlyTrend.map(item => item.count ?? 0);

        const trendBadge = document.getElementById('trendBadge');
        if (trendBadge) trendBadge.textContent = `${totalApps} total`;

        const trendCtx = document.getElementById('odTrendChart');
        if (trendCtx && window.Chart) {
            if (odTrendChartInst) odTrendChartInst.destroy();
            odTrendChartInst = new Chart(trendCtx, {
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

        // ── BOX 2: OD Status Breakdown (Horizontal Bar Chart) ──
        const statusCounts = { Approved: approvedCount, Pending: pendingCount, Rejected: rejectedCount, 'No Action': noActionCount };
        const statusLabels = ['Approved', 'Pending', 'Rejected', 'No Action'];
        const statusData   = statusLabels.map(k => statusCounts[k]);
        const statusColors = { Approved: '#10b981', Pending: '#f59e0b', Rejected: '#f43f5e', 'No Action': '#64748b' };

        const statusBadge = document.getElementById('statusBadge');
        if (statusBadge) statusBadge.textContent = approvedCount + ' approved';

        const statusCtx = document.getElementById('odStatusChart');
        if (statusCtx && window.Chart) {
            if (odStatusChartInst) odStatusChartInst.destroy();
            odStatusChartInst = new Chart(statusCtx, {
                type: 'bar',
                data: {
                    labels: statusLabels,
                    datasets: [{
                        label: 'Applications',
                        data: statusData,
                        backgroundColor: statusLabels.map(k => statusColors[k] || '#64748b'),
                        borderRadius: 6,
                        maxBarThickness: 28
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    indexAxis: 'y',
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    return ` ${context.parsed.x} application${context.parsed.x === 1 ? '' : 's'}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            beginAtZero: true,
                            ticks: { color: tc, stepSize: 1, precision: 0 },
                            grid: { color: gc }
                        },
                        y: {
                            ticks: { color: tc, font: { size: 11, weight: '600' } },
                            grid: { display: false }
                        }
                    }
                }
            });
        }

        // ── BOX 3: Individual vs Group OD ──
        const breakdownBadge = document.getElementById('breakdownBadge');
        if (breakdownBadge) breakdownBadge.textContent = `${groupCount} group`;

        const breakCtx = document.getElementById('odBreakdownChart');
        if (breakCtx && window.Chart) {
            if (odBreakdownChartInst) odBreakdownChartInst.destroy();
            odBreakdownChartInst = new Chart(breakCtx, {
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
                        x: { ticks: { color: tc, font: { size: 12 } }, grid: { display: false } },
                        y: { beginAtZero: true, ticks: { color: tc, stepSize: 1, precision: 0 }, grid: { color: gc } }
                    }
                }
            });
        }
    }

    // ── BOX 4: Student register number search ──
    function renderStudentAnalytics(studentODs, regNum) {
        const resultEl = document.getElementById('studentAnalyticsResult');
        if (!resultEl) return;

        if (!studentODs || studentODs.length === 0) {
            resultEl.innerHTML = `<div class="student-analytics-empty"><span>⚠️</span><p>Student not found in your assigned class.</p></div>`;
            return;
        }

        const tc = chartTextColor();
        const first = studentODs[0];
        const sName = first.studentName || first.StudentName || first.name || first.Name || regNum;

        const sc = { Approved: 0, Pending: 0, Rejected: 0, 'No Action': 0 };
        studentODs.forEach(o => {
            const fs = (o.facultyStatus || o.FacultyStatus || '').toLowerCase();
            const hs = (o.hodStatus    || o.HodStatus    || '').toLowerCase();
            if (fs === 'approved' && hs === 'approved') sc['Approved']++;
            else if (fs === 'rejected' || hs === 'rejected') sc['Rejected']++;
            else if (fs === 'pending' || hs === 'pending') sc['Pending']++;
            else sc['No Action']++;
        });
        const stLabels = Object.keys(sc).filter(k => sc[k] > 0);
        const stData   = stLabels.map(k => sc[k]);
        const stColors = { Approved: '#10b981', Pending: '#f59e0b', Rejected: '#f43f5e', 'No Action': '#64748b' };

        resultEl.innerHTML = `
            <div class="student-info-header">
                <strong>${escHtml(sName)}</strong>
                <span>${escHtml(regNum.toUpperCase())}</span>
                <span>${studentODs.length} OD(s)</span>
            </div>
            <div class="student-chart-wrap">
                <canvas id="studentIndividualChart"></canvas>
            </div>
        `;

        if (studentChartInst) { studentChartInst.destroy(); studentChartInst = null; }
        const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
        const sCtx = document.getElementById('studentIndividualChart');
        if (sCtx && window.Chart) {
            studentChartInst = new Chart(sCtx, {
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
                    cutout: '65%',
                    plugins: {
                        legend: { position: 'bottom', labels: { color: tc, font: { size: 10 }, padding: 10 } }
                    }
                }
            });
        }
    }

    const analyticsSearchBtn = document.getElementById('analyticsSearchBtn');
    const analyticsRegInput  = document.getElementById('analyticsRegInput');

    if (analyticsSearchBtn && analyticsRegInput) {
        analyticsSearchBtn.addEventListener('click', () => {
            const rawReg = (analyticsRegInput.value || '').trim();
            if (!rawReg) {
                const el = document.getElementById('studentAnalyticsResult');
                if (el) el.innerHTML = `<div class="student-analytics-empty"><span>⚠️</span><p>Please enter a register number.</p></div>`;
                return;
            }
            const regLower = rawReg.toLowerCase();
            const myDeptL = (dept || '').trim().toLowerCase();
            const mySecL  = (section || '').trim().toLowerCase();
            const myYearS = String(year || '').trim();

            const studentODs = (allODs || []).filter(o => {
                const oReg  = (o.registerNumber || o.RegisterNumber || '').trim().toLowerCase();
                const oDept = (o.department    || o.Department    || '').trim().toLowerCase();
                const oSec  = (o.section       || o.Section       || '').trim().toLowerCase();
                const oYear = String(o.year ?? o.Year ?? '').trim();
                return oReg === regLower
                    && (myDeptL ? oDept === myDeptL : true)
                    && (mySecL  ? oSec  === mySecL  : true)
                    && (myYearS ? oYear === myYearS : true);
            });

            renderStudentAnalytics(studentODs, rawReg);
        });

        analyticsRegInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') analyticsSearchBtn.click();
        });
    }

    const ecAnalyticsSearchBtn = document.getElementById('ecAnalyticsSearchBtn');
    const ecAnalyticsRegInput  = document.getElementById('ecAnalyticsRegInput');

    if (ecAnalyticsSearchBtn && ecAnalyticsRegInput) {
        ecAnalyticsSearchBtn.addEventListener('click', () => {
            const rawReg = (ecAnalyticsRegInput.value || '').trim();
            const resultEl = document.getElementById('ecStudentAnalyticsResult');
            if (!resultEl) return;
            if (!rawReg) {
                resultEl.innerHTML = `<div class="student-analytics-empty"><span>⚠️</span><p>Please enter a register number.</p></div>`;
                return;
            }
            const regLower = rawReg.toLowerCase();
            const matched = (allODs || []).filter(o => {
                const mainReg = (o.registerNumber || o.RegisterNumber || '').trim().toLowerCase();
                if (mainReg === regLower) return true;
                const regs = (o.registerNumbers || o.RegisterNumbers || '').split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
                return regs.includes(regLower);
            });
            if (!matched.length) {
                resultEl.innerHTML = `<div class="student-analytics-empty"><span>⚠️</span><p>No assigned competition OD records found for ${escHtml(rawReg.toUpperCase())}.</p></div>`;
                return;
            }
            const sc = { Pending: 0, Approved: 0, Rejected: 0, 'No Action': 0 };
            matched.forEach(o => {
                if (isNoActionOd(o)) sc['No Action']++;
                else if ((o.eventCoordinatorStatus || 'Pending') === 'Approved') sc.Approved++;
                else if ((o.eventCoordinatorStatus || 'Pending') === 'Rejected') sc.Rejected++;
                else sc.Pending++;
            });
            const labels = Object.keys(sc).filter(k => sc[k] > 0);
            const colors = { Pending: '#f59e0b', Approved: '#10b981', Rejected: '#f43f5e', 'No Action': '#64748b' };
            const firstMatch = matched[0];
            const stuKnown = lookupStudent(rawReg);
            const dispName = stuKnown?.name || (firstMatch.registerNumber?.toLowerCase() === regLower ? firstMatch.studentName : rawReg.toUpperCase());
            resultEl.innerHTML = `
                <div class="student-info-header">
                    <strong>${escHtml(dispName || rawReg)}</strong>
                    <span>${escHtml(rawReg.toUpperCase())}</span>
                    <span>${matched.length} OD(s)</span>
                </div>
                <div class="student-chart-wrap"><canvas id="ecStudentIndividualChart"></canvas></div>
            `;
            if (ecStudentChartInst) { ecStudentChartInst.destroy(); ecStudentChartInst = null; }
            const ctx = document.getElementById('ecStudentIndividualChart');
            if (ctx && window.Chart) {
                const tc = chartTextColor();
                const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
                ecStudentChartInst = new Chart(ctx, {
                    type: 'doughnut',
                    data: {
                        labels: labels.length ? labels : ['No Data'],
                        datasets: [{
                            data: labels.length ? labels.map(k => sc[k]) : [1],
                            backgroundColor: labels.length ? labels.map(k => colors[k]) : ['#334155'],
                            borderColor: isDark ? 'rgba(15,23,42,0.95)' : '#ffffff',
                            borderWidth: 2.5
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '65%',
                        plugins: { legend: { position: 'bottom', labels: { color: tc, font: { size: 10 }, padding: 10 } } }
                    }
                });
            }
        });
        ecAnalyticsRegInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') ecAnalyticsSearchBtn.click();
        });
    }


    // ============================================
    // 4th Box: OD Student / Report Search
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
            if (isEventCoordinatorRole()) params.append('mode', 'ec');
            if (facultyId) params.append('staffId', facultyId);
            if (studentName) params.append('studentName', studentName);
            if (registerNumber) params.append('registerNumber', registerNumber);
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
            tbody.innerHTML = '\u003ctr\u003e\u003ctd colspan="16" class="report-empty-cell"\u003eNo matching OD records found.\u003c/td\u003e\u003c/tr\u003e';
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
                    <td style="font-size:11px;color:#94a3b8">#${item.odId || item.OdId || '-'}</td>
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
        const eventName = document.getElementById('rptEventName')?.value.trim() || '';
        const collegeName = document.getElementById('rptCollegeName')?.value.trim() || '';
        const odType = document.getElementById('rptOdType')?.value || 'All';
        const certification = document.getElementById('rptCertification')?.value || 'All';
        const startDate = document.getElementById('rptStartDate')?.value.trim() || '';
        const endDate = document.getElementById('rptEndDate')?.value.trim() || '';

        const params = new URLSearchParams();
        if (dept) params.append('department', dept);
        if (isEventCoordinatorRole()) params.append('mode', 'ec');
        if (facultyId) params.append('staffId', facultyId);
        if (studentName) params.append('studentName', studentName);
        if (registerNumber) params.append('registerNumber', registerNumber);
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


    // ── Load certificates (view-only) — faculty-approved ODs whose dates have finished ──
    // Shows BOTH uploaded and not-yet-uploaded, same as HOD page. Also
    // restricted to this staff member's own Department + Section.
    async function loadCertificates() {
        try {
            const url = isEventCoordinatorRole()
                ? `${API_BASE}/api/Faculty/EventCoordinatorODs?_=${Date.now()}`
                : `${API_BASE}/api/Faculty/PendingODs/${encodeURIComponent(dept)}` +
                  `${section ? `?section=${encodeURIComponent(section)}&` : '?'}_=${Date.now()}`;
            const res = await authFetch(url, { cache: 'no-store' });
            if (!res.ok) { console.error('Load certificates failed:', res.status); return; }
            allODs = await res.json();
            mergeGroupMembersIntoLookup(allODs);
            deriveCertificatesFromODs();
            if (currentFilter === 'certificates') renderCertificates(searchFilterCerts(allCerts));
        } catch (err) { console.error(err); showToast('error', 'Failed to load certificates'); }
    }

    // "Pending"   = still awaiting a decision and the OD hasn't started yet —
    // the normal queue staff needs to act on before the OD begins.
    // "No Action" = still awaiting a decision but the OD's own window has
    // already begun OR fully finished (today is on/after FromDate) — staff
    // never acted in time, and the backend blocks approve/reject once
    // ongoing, so these are stuck with no action possible. This covers both
    // an OD currently in progress and one whose dates are already over.
    function odHasStarted(o) {
        if (!o.fromDate) return false;
        const from = new Date(o.fromDate);
        if (isNaN(from.getTime())) return false;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        from.setHours(0, 0, 0, 0);
        return today >= from;
    }
    function getEcStatus(o) { return o.eventCoordinatorStatus || 'Pending'; }
    function isPendingOd(o) {
        if (isEventCoordinatorRole()) {
            return getEcStatus(o) === 'Pending' && o.facultyStatus === 'Pending' && !odHasStarted(o);
        }
        return o.facultyStatus === 'Pending' && !odHasStarted(o);
    }
    function isNoActionOd(o) {
        if (isEventCoordinatorRole()) {
            return getEcStatus(o) === 'Pending' && (odHasStarted(o) || o.facultyStatus !== 'Pending');
        }
        return o.facultyStatus === 'Pending' && odHasStarted(o);
    }

    function updateCounts(ods) {
        const total    = ods.length;
        const pending  = ods.filter(isPendingOd).length;
        const noAction = ods.filter(isNoActionOd).length;
        const approved = isEventCoordinatorRole()
            ? ods.filter(o => getEcStatus(o) === 'Approved').length
            : ods.filter(o => o.facultyStatus === 'Approved').length;
        const rejected = isEventCoordinatorRole()
            ? ods.filter(o => getEcStatus(o) === 'Rejected').length
            : ods.filter(o => o.facultyStatus === 'Rejected').length;

        if (statTotalEl)   statTotalEl.textContent   = total;
        if (statPendingEl) statPendingEl.textContent = pending;
        setEl('pendingCount',  pending);
        setEl('ongoingCount',  noAction);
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
     * is true when faculty rejected that member and HOD has not overridden
     * it back — such members don't need a certificate since they aren't
     * actually attending the OD.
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
        if (isEventCoordinatorRole()) {
            const ecTitles = {
                pending:  { title: 'Pending Acknowledgements', emptyTitle: 'No Pending Acknowledgements', emptyText: 'No competition OD requests awaiting your acknowledgement.' },
                ongoing:  { title: 'No Action Taken', emptyTitle: 'No Action Required', emptyText: 'No competition ODs missed the acknowledgement window or were already forwarded by Class Staff.' },
                approved: { title: 'Accepted Acknowledgements', emptyTitle: 'No Accepted ODs', emptyText: 'You have not approved any competition OD acknowledgements yet.' },
                rejected: { title: 'Rejected Acknowledgements', emptyTitle: 'No Rejected ODs', emptyText: 'You have not rejected any competition OD acknowledgements yet.' }
            };
            const ecMeta = ecTitles[filter] || meta;
            setEl('sectionTitleText', ecMeta.title);
            setEl('emptyStateTitle', ecMeta.emptyTitle);
            setEl('emptyStateText', ecMeta.emptyText);
        } else {
            setEl('sectionTitleText', meta.title);
            setEl('emptyStateTitle', meta.emptyTitle);
            setEl('emptyStateText', meta.emptyText);
        }
        const iconEl = document.getElementById('sectionTitleIcon');
        if (iconEl) iconEl.innerHTML = meta.icon;
    }

    function applyFilter(filter) {
        currentFilter = filter;
        const searchBox = document.getElementById('searchBox');
        const requestsContainer = document.getElementById('requestsContainer');
        const emptyState = document.getElementById('emptyState');
        const analyticsView = document.getElementById('analyticsView');
        const timeBar = document.getElementById('timeFilterBar');
        const calendarView = document.getElementById('calendarView');
        const studentsView = document.getElementById('studentsView');
        applySectionMeta(filter);

        if (filter === 'students') {
            if (isEventCoordinatorRole()) {
                currentFilter = 'pending';
                filter = 'pending';
            } else {
                if (searchBox) searchBox.style.display = 'none';
                if (timeBar)   timeBar.style.display = 'none';
                if (requestsContainer) requestsContainer.style.display = 'none';
                if (emptyState) emptyState.style.display = 'none';
                if (analyticsView) analyticsView.style.display = 'none';
                if (calendarView) calendarView.style.display = 'none';
                if (studentsView) studentsView.style.display = 'block';
                const mainRefreshBtn = document.getElementById('refreshBtn');
                if (mainRefreshBtn) mainRefreshBtn.style.display = 'none';
                setEl('sectionCount', '');
                if (staffSubtabOdHistory && staffSubtabOdHistory.classList.contains('active')) {
                    loadStaffOdHistory();
                } else {
                    loadMyStudents();
                }
                return;
            }
        }
        // Restore refresh btn for all non-students tabs
        const mainRefreshBtn = document.getElementById('refreshBtn');
        if (mainRefreshBtn) mainRefreshBtn.style.display = '';
        if (studentsView) studentsView.style.display = 'none';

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
                if (document.getElementById('requestsContainer')) {
                    document.getElementById('requestsContainer').innerHTML =
                        '<div style="padding:24px;text-align:center;color:#94a3b8;font-size:14px">Loading certificates...</div>';
                }
                loadCertificates();
            }
            return;
        }

        // show time filter and search for OD request views
        if (timeBar)   timeBar.style.display = 'flex';
        if (searchBox) searchBox.style.display = (filter === 'approved' || filter === 'rejected') ? 'block' : 'none';

        let filtered;
        if      (filter === 'pending')  filtered = allODs.filter(isPendingOd);
        else if (filter === 'ongoing')  filtered = allODs.filter(isNoActionOd);
        else if (filter === 'approved') filtered = allODs.filter(o => isEventCoordinatorRole() ? getEcStatus(o) === 'Approved' : o.facultyStatus === 'Approved');
        else if (filter === 'rejected') filtered = allODs.filter(o => isEventCoordinatorRole() ? getEcStatus(o) === 'Rejected' : o.facultyStatus === 'Rejected');
        else filtered = allODs;

        filtered = filterByPeriod(filtered, currentPeriod);

        const searchInput = document.getElementById('searchInput');
        if (searchInput && searchInput.value.trim()) {
            const q = searchInput.value.trim().toLowerCase();
            filtered = filtered.filter(o => {
                if ((o.registerNumber || '').toLowerCase().includes(q)) return true;
                if ((o.studentName || '').toLowerCase().includes(q)) return true;
                if ((o.appliedByName || '').toLowerCase().includes(q)) return true;
                if ((o.registerNumbers || '').toLowerCase().includes(q)) return true;
                const gmList = o.groupMembers || o.GroupMembers || [];
                return Array.isArray(gmList) && gmList.some(m =>
                    ((m.name || m.Name || '').toLowerCase().includes(q)) ||
                    ((m.registerNumber || m.RegisterNumber || '').toLowerCase().includes(q))
                );
            });
        }

        // Pending requests are sorted by soonest-starting OD first, so the
        // most time-sensitive requests bubble to the top and staff can react
        // before the OD date arrives instead of scrolling to find them.
        // No Action requests are sorted by soonest-ending first, since those
        // are closer to needing a certificate/closure follow-up.
        if (filter === 'pending') {
            const userSec = (localStorage.getItem('userSection') || section || '').trim().toLowerCase();
            filtered = [...filtered].sort((a, b) => {
                if (userSec) {
                    const secA = (a.section || '').trim().toLowerCase() === userSec;
                    const secB = (b.section || '').trim().toLowerCase() === userSec;
                    if (secA && !secB) return -1;
                    if (!secA && secB) return 1;
                }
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

    function ecBadgeClass(status) {
        const s = (status || '').trim().toLowerCase();
        if (s === 'approved') return 'approved';
        if (s === 'rejected') return 'rejected';
        if (s === 'not assigned') return 'unassigned';
        return 'pending';
    }

    function parseEcMemberRemarksMap(raw) {
        if (!raw) return {};
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    function formatTimeRangeLabel(startTime, endTime) {
        if (!startTime && !endTime) return '';
        const fmt = (t) => {
            if (!t) return '';
            const parts = String(t).split(':');
            if (parts.length < 2) return t;
            const h = parseInt(parts[0], 10);
            const m = parseInt(parts[1], 10);
            if (isNaN(h) || isNaN(m)) return t;
            const ampm = h >= 12 ? 'PM' : 'AM';
            return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`;
        };
        return `${fmt(startTime)}${endTime ? ' – ' + fmt(endTime) : ''}`;
    }

    function renderEventCoordinatorAckBox(od) {
        if (!od || !od.requiresEventCoordinatorAck) return '';
        const ecStatus = od.eventCoordinatorStatus || 'Pending';
        const stateCls = ecBadgeClass(ecStatus);
        const ecName = od.eventCoordinatorName ? escHtml(od.eventCoordinatorName) : 'Not Assigned';
        const ackDate = od.eventCoordinatorActionDate ? fmtDT(od.eventCoordinatorActionDate) : '';
        const remarks = od.eventCoordinatorRemarks ? escHtml(od.eventCoordinatorRemarks) : '';
        const ecRejList = (od.eventCoordinatorRejectedRegisterNumbers || '')
            .split(',').map(r => r.trim()).filter(Boolean);
        const auditMap = parseEcMemberRemarksMap(od.eventCoordinatorMemberRemarks);

        const stateHint = stateCls === 'pending'
            ? 'Awaiting Event Coordinator review before standard Staff approval.'
            : stateCls === 'approved'
                ? 'Event Coordinator verified and acknowledged this competition OD.'
                : stateCls === 'rejected'
                    ? 'Event Coordinator rejected acknowledgement — override confirmation required to approve.'
                    : 'No Event Coordinator is currently assigned.';

        let memberRejHtml = '';
        if (ecRejList.length > 0) {
            const items = ecRejList.map(reg => {
                const info = auditMap[reg.toUpperCase()] || auditMap[reg] || {};
                const stu = lookupStudent(reg) || (od.groupMembers || []).find(m => (m.registerNumber || '').toLowerCase() === reg.toLowerCase());
                const dispName = stu?.name ? `${stu.name} (${reg})` : reg;
                const reasonTxt = info.reason ? ` — "${escHtml(info.reason)}"` : '';
                return `<li><strong>${escHtml(dispName)}</strong>${reasonTxt}</li>`;
            }).join('');
            memberRejHtml = `<div class="ec-member-rej-alert"><strong>EC Rejected Group Member(s):</strong><ul>${items}</ul></div>`;
        }

        let dateEditHtml = '';
        if (od.isDateEdited) {
            const origDates = `${fmtDate(od.originalFromDate) || '-'} → ${fmtDate(od.originalToDate) || '-'}`;
            const origTime = formatTimeRangeLabel(od.originalStartTime, od.originalEndTime);
            const newDates = `${fmtDate(od.fromDate) || '-'} → ${fmtDate(od.toDate) || '-'}`;
            const newTime = formatTimeRangeLabel(od.startTime, od.endTime);
            dateEditHtml = `
                <div class="ec-date-diff-box">
                    <div class="ec-date-diff-title">📅 OD Date &amp; Time Updated ${od.dateEditedBy ? 'by ' + escHtml(od.dateEditedBy) : ''}</div>
                    <div class="ec-date-diff-row"><span class="ec-diff-old">Original: ${escHtml(origDates)}${origTime ? ' (' + escHtml(origTime) + ')' : ''}</span></div>
                    <div class="ec-date-diff-row"><span class="ec-diff-new">Updated: ${escHtml(newDates)}${newTime ? ' (' + escHtml(newTime) + ')' : ''}</span></div>
                </div>`;
        }

        let overrideHtml = '';
        if (od.staffOverrideUsed) {
            overrideHtml = `<div class="ec-override-tag"><strong>Staff Override Forwarded</strong>${od.staffOverrideByName ? ' by ' + escHtml(od.staffOverrideByName) : ''}${od.staffOverrideReason ? ' — ' + escHtml(od.staffOverrideReason) : ''}</div>`;
        }

        return `
            <div class="ec-status-card ec-state-${stateCls}">
                <div class="ec-status-card-top">
                    <div class="ec-status-title-group">
                        <span class="ec-status-dot ec-dot-${stateCls}"></span>
                        <strong>Event Coordinator Acknowledgement</strong>
                    </div>
                    <span class="ec-badge ${stateCls}">${escHtml(ecStatus)}</span>
                </div>
                <p class="ec-status-hint">${escHtml(stateHint)}</p>
                <div class="ec-status-grid">
                    <div><span class="ec-meta-label">Coordinator</span><strong>${ecName}</strong></div>
                    ${od.competitionType ? `<div><span class="ec-meta-label">Competition Type</span><strong>${escHtml(od.competitionType)}</strong></div>` : ''}
                    ${ackDate ? `<div><span class="ec-meta-label">Action Date</span><strong>${escHtml(ackDate)}</strong></div>` : ''}
                    ${remarks ? `<div class="ec-meta-span"><span class="ec-meta-label">Remarks</span><span>${remarks}</span></div>` : ''}
                </div>
                ${memberRejHtml}
                ${dateEditHtml}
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
        const isEc = isEventCoordinatorRole();
        ods.forEach(od => { odsById[od.odId] = od; });
        if (container) container.innerHTML = ods.map(od => {
            const countdown = odDateCountdownLabel(od.fromDate, od.toDate);
            const userSec = (localStorage.getItem('userSection') || section || '').trim().toLowerCase();
            const applicant = getApplicantInfo(od);
            const allMembers = getGroupMemberRecords(od);
            const myMembers = (!isEc && od.isGroupOd) ? allMembers.filter(isMyClassMemberRecord) : [];

            let headerName = applicant.name || '';
            let headerReg = applicant.reg || '';
            let headerDept = od.department || '';
            let headerYear = od.year || '';
            let headerSection = od.section || '';
            let regDisplayHtml = '';

            if (!isEc && od.isGroupOd && myMembers.length > 0) {
                headerName = myMembers.map(m => m.name || m.registerNumber).join(', ');
                headerDept = myMembers[0].department || od.department || '';
                headerYear = (myMembers[0].year !== '' && myMembers[0].year != null) ? myMembers[0].year : (od.year || '');
                headerSection = myMembers[0].section || od.section || '';
                if (myMembers.length === 1) {
                    headerReg = myMembers[0].registerNumber;
                    regDisplayHtml = window.renderRegHover ? window.renderRegHover(headerReg, headerName) : escHtml(headerReg);
                } else {
                    regDisplayHtml = myMembers.map(m =>
                        window.renderRegHover ? window.renderRegHover(m.registerNumber, m.name || '') : escHtml(m.registerNumber)
                    ).join(', ');
                }
            } else {
                regDisplayHtml = window.renderRegHover ? window.renderRegHover(headerReg, headerName) : escHtml(headerReg);
            }

            const isMySec = !isEc && userSec && (headerSection || '').trim().toLowerCase() === userSec;
            const secBadgeHtml = headerSection ? `<span class="status-badge" style="font-size:10px;padding:2px 8px;margin-left:4px;${isMySec ? 'background:rgba(16,185,129,0.2);color:#10b981;border:1px solid rgba(16,185,129,0.4);font-weight:600' : 'background:rgba(255,255,255,0.08);color:#94a3b8;border:1px solid rgba(255,255,255,0.12)'}">${isMySec ? '⭐ My ' : ''}Sec ${escHtml(headerSection)}</span>` : '';
            const missingCerts = od.missingPreviousCertificates || od.MissingPreviousCertificates || [];
            const members = (od.registerNumbers || od.RegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
            const totalGroupMembersCount = od.isGroupOd ? (members.length || 1) : 1;
            const missingCertBannerHtml = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missingCerts, od.isGroupOd, totalGroupMembersCount) : '';
            const topStatus = isEc ? (od.eventCoordinatorStatus || 'Pending') : (od.facultyStatus || 'Pending');

            return `
            <div class="request-card" data-odid="${od.odId}">
                ${missingCertBannerHtml}
                ${countdown.text ? `<div class="od-countdown-banner ${countdown.cls}">${countdown.text}</div>` : ''}
                <div class="card-header">
                    <div class="student-avatar">${(headerName || 'S').charAt(0).toUpperCase()}</div>
                    <div class="student-info">
                        <h3>${escHtml(headerName)} ${od.isGroupOd ? `<span class="status-badge" style="font-size:10px;padding:2px 8px;margin-left:6px;background:rgba(99,102,241,0.15);color:#a5b4fc;border:1px solid rgba(99,102,241,0.3)">GROUP: ${escHtml(od.groupName || '')}</span>` : ''} ${od.competitionType ? `<span class="competition-tag" title="Competition Type" style="font-size:10px;padding:2px 8px;margin-left:4px">${escCompType(od.competitionType)}</span>` : ''} ${secBadgeHtml}</h3>
                        <p>${regDisplayHtml} &bull; ${escHtml(headerDept)} &bull; Year ${escHtml(headerYear)}${headerSection ? ' &bull; Sec ' + escHtml(headerSection) : ''}</p>
                    </div>
                    <span class="status-badge ${bdg(topStatus)}">${escHtml(topStatus)}</span>
                </div>
                <div class="card-body">
                    <p><strong>OD #:</strong> ${window.formatOdId ? window.formatOdId(od.odId) : od.odId}</p>
                    ${od.isGroupOd ? `<p><strong>Applied By:</strong> ${escHtml(applicant.name || 'Unknown Student')}${applicant.reg ? ` (${escHtml(applicant.reg)})` : ''}</p>` : ''}
                    <p><strong>Event:</strong> ${od.event || ''}</p>
                    <p><strong>College:</strong> ${od.collegeIndustry || ''}</p>
                    <p><strong>Dates:</strong> ${fmtDate(od.fromDate)} → ${fmtDate(od.toDate)} &nbsp;|&nbsp; <strong>Days:</strong> ${od.numberOfDays || ''}</p>
                    <p><strong>Applied On:</strong> ${fmtDT(od.appliedDate)}</p>
                    <p><strong>Reason:</strong> ${od.reason || ''}</p>
                    ${renderEventCoordinatorAckBox(od)}
                    ${isEc ? `
                    <p style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06)">
                        <strong>Class Staff Status:</strong>
                        <span class="status-badge ${bdg(od.facultyStatus)}" style="font-size:11px;padding:2px 10px;margin-left:6px">${od.facultyStatus || 'Pending'}</span>
                        &nbsp;&nbsp;<strong>HOD Status:</strong>
                        <span class="status-badge ${bdg(od.hodStatus)}" style="font-size:11px;padding:2px 10px;margin-left:6px">${od.hodStatus || 'Pending'}</span>
                    </p>` : `
                    <p style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06)">
                        <strong>HOD Status:</strong>
                        <span class="status-badge ${bdg(od.hodStatus)}" style="font-size:11px;padding:2px 10px;margin-left:6px">${od.hodStatus || 'Pending'}</span>
                    </p>`}
                    ${od.isGroupOd ? renderMemberChips(od) : ''}
                </div>
                <div class="card-actions">
                    <button type="button" class="view-details-btn" data-odid="${od.odId}">View Details</button>
                    ${(() => {
                        if (isEc) {
                            const ecStat = od.eventCoordinatorStatus || 'Pending';
                            if (ecStat !== 'Pending') return '';
                            if (od.facultyStatus !== 'Pending') {
                                return `<p class="od-ongoing-lock-note">Class Staff has already decided this OD application.</p>`;
                            }
                            if (countdown.cls === 'od-countdown-ongoing' || countdown.cls === 'od-countdown-done') {
                                const msg = countdown.cls === 'od-countdown-done'
                                    ? 'This OD has already ended — acknowledgement window is closed.'
                                    : 'This OD is already ongoing — acknowledgement window is closed.';
                                return `<p class="od-ongoing-lock-note">${msg}</p>`;
                            }
                            return `<button class="btn-approve" onclick="acknowledgeOD(${od.odId},'Approved','${esc(applicant.name)}')">✓ Approve Acknowledgement</button>
                    <button class="btn-reject"  onclick="acknowledgeOD(${od.odId},'Rejected','${esc(applicant.name)}')">✕ Reject Acknowledgement</button>`;
                        }
                        if (od.facultyStatus !== 'Pending') return '';
                        if (countdown.cls === 'od-countdown-ongoing' || countdown.cls === 'od-countdown-done') {
                            const msg = countdown.cls === 'od-countdown-done'
                                ? 'This OD has already ended — it can no longer be approved or rejected.'
                                : 'This OD is already ongoing — it can no longer be approved or rejected.';
                            return `<p class="od-ongoing-lock-note">${msg}</p>`;
                        }
                        const myState = getMyDecisionState(od);
                        if (myState.mineTotal === 0) {
                            return `<p class="od-ongoing-lock-note">None of these students are in your class.</p>`;
                        }
                        if (myState.mineDecided) {
                            return `<p class="od-ongoing-lock-note">You've already decided for your class — waiting on another section's staff.</p>`;
                        }
                        const label = od.isGroupOd ? ' My Class' : '';
                        const targetSummaryName = od.isGroupOd ? headerName : applicant.name;
                        return `<button class="btn-approve" onclick="approveOD(${od.odId},'${esc(targetSummaryName)}')">✓ Approve${label}</button>
                    <button class="btn-reject"  onclick="rejectOD(${od.odId},'${esc(targetSummaryName)}')">✕ Reject${label}</button>`;
                    })()}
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
        const compTypeEl = document.getElementById('odDetailCompetitionType');
        if (compTypeEl) compTypeEl.textContent = od.competitionType || '-';
        const overallBadge = document.getElementById('odDetailOverallBadge');
        if (overallBadge) { overallBadge.className = `badge-${bdg(overall === 'approved' ? 'Approved' : overall === 'rejected' ? 'Rejected' : 'Pending')}`; overallBadge.textContent = overallLabel; }

        const applicant = getApplicantInfo(od);
        setEl('odDetailStudent', od.isGroupOd ? `${applicant.name || '-'} (Applied By)` : (applicant.name || ''));
        const regEl = document.getElementById('odDetailRegNo');
        if (regEl) {
            const r = applicant.reg || '';
            const n = applicant.name || '';
            regEl.innerHTML = window.renderRegHover ? window.renderRegHover(r, n) : escHtml(r);
        }
        setEl('odDetailDeptSection', [od.department, od.section ? `Section ${od.section}` : ''].filter(Boolean).join(' • '));
        setEl('odDetailYear', od.year || '-');
        setEl('odDetailCollege', od.collegeIndustry || '');
        setEl('odDetailFromDate', fmtDate(od.fromDate));
        setEl('odDetailToDate', fmtDate(od.toDate));
        // Start Time / End Time — display as 12-hr or '-' for old ODs
        function fmt12h(t) {
            if (!t) return '-';
            const [h, m] = t.split(':').map(Number);
            const ampm = h >= 12 ? 'PM' : 'AM';
            return `${h % 12 || 12}:${String(m).padStart(2,'0')} ${ampm}`;
        }
        setEl('odDetailStartTime', fmt12h(od.startTime ?? od.StartTime ?? null));
        setEl('odDetailEndTime',   fmt12h(od.endTime   ?? od.EndTime   ?? null));
        const countdown = odDateCountdownLabel(od.fromDate, od.toDate);
        setEl('odDetailDays', od.numberOfDays ? `${od.numberOfDays}${countdown.text ? ' (' + countdown.text + ')' : ''}` : '-');
        setEl('odDetailApplied', fmtDT(od.appliedDate));
        setEl('odDetailReason', od.reason || 'No reason provided');

        // Alter-days panel — Class Staff while Faculty pending OR Event Coordinator before HOD approval
        alterDaysOdId = od.odId;
        const canEditDates = isEventCoordinatorRole()
            ? (od.hodStatus !== 'Approved')
            : (od.facultyStatus === 'Pending');
        if (editDatesRow)  editDatesRow.style.display  = canEditDates ? 'flex' : 'none';
        if (alterPanel)    alterPanel.style.display    = 'none';
        if (alterFromInp)  alterFromInp.value          = toInputDate(od.fromDate);
        if (alterToInp)    alterToInp.value            = toInputDate(od.toDate);
        if (alterStartInp) alterStartInp.value         = od.startTime || '';
        if (alterEndInp)   alterEndInp.value           = od.endTime || '';
        if (alterDaysInp)  alterDaysInp.value          = od.numberOfDays ?? '';
        recomputeDaysAndTime();

        const ecDetailRow = document.getElementById('odDetailEventCoordRow');
        const ecDetailVal = document.getElementById('odDetailEventCoordValue');
        const ovDetailRow = document.getElementById('odDetailOverrideRow');
        const ovDetailVal = document.getElementById('odDetailOverrideValue');
        if (ecDetailRow && ecDetailVal) {
            if (od.requiresEventCoordinatorAck) {
                const ecStatus = od.eventCoordinatorStatus || 'Pending';
                let ecHtml = `<span class="ec-badge ${ecBadgeClass(ecStatus)}">${escHtml(ecStatus)}</span>`;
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
                const membersDetailed = getGroupMemberRecords(od);
                membersDiv.innerHTML = membersDetailed.length
                    ? membersDetailed.map(m => {
                        const regHtml = window.renderRegHover ? window.renderRegHover(m.registerNumber, m.name || '') : escHtml(m.registerNumber);
                        const meta = [m.department, m.category || 'UG', (m.year !== '' && m.year != null) ? `Yr ${m.year}` : '', m.section ? `Sec ${m.section}` : ''].filter(Boolean).join(' · ');
                        const label = `${regHtml} — ${escHtml(m.name || 'Unknown Student')}${meta ? ` (${escHtml(meta)})` : ''}`;
                        return `<span data-reg="${escHtml(m.registerNumber)}">${label}</span>`;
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
            const endpointUrl = isEventCoordinatorRole()
                ? `${API_BASE}/api/Faculty/EventCoordinatorUpdateDateTime/${alterDaysOdId}`
                : `${API_BASE}/api/OdApply/${alterDaysOdId}/AlterDays`;
            const res = await authFetch(endpointUrl, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(isEventCoordinatorRole()
                    ? { fromDate: from, toDate: to, startTime: start, endTime: end }
                    : { fromDate: from, toDate: to, startTime: start, endTime: end, numberOfDays: days, editedBy: 'Staff' })
            });
            if (!res.ok) {
                const msg = await res.text();
                showToast('error', msg || 'Failed to update dates & time.');
                return;
            }
            const updated = await res.json();
            // Refresh the display fields inside the modal
            setEl('odDetailFromDate',  fmtDate(updated.fromDate));
            setEl('odDetailToDate',    fmtDate(updated.toDate));
            setEl('odDetailStartTime', updated.startTime ? fmtTime(updated.startTime) : '-');
            setEl('odDetailEndTime',   updated.endTime   ? fmtTime(updated.endTime)   : '-');
            setEl('odDetailDays',      updated.numberOfDays?.toString() || '-');
            // Update local cache so the card in the list reflects new dates & time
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

    // ── Render certificate cards ──
    // ONE card per OD (not per member). Solo ODs show their single
    // certificate row directly. Group ODs show a summary ("2/4 uploaded")
    // and a "View Member Details" toggle that expands a table listing every
    // member's register number, name, upload status, and verify action —
    // so staff see the whole group at a glance instead of scrolling through
    // one card per student.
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
            const odId = od.odId ?? od.OdId;
            const rows = getMemberCertRows(od);

            if (!od.isGroupOd) {
                // ── Solo OD: same single-member layout as before ──
                const { cert } = rows[0];
                const rawUrl = cert ? (cert.certificatePhotoUrl ?? cert.CertificatePhotoUrl ?? '') : '';
                const resolvedUrl = rawUrl ? (rawUrl.startsWith('http') ? rawUrl : `${API_BASE}${rawUrl}`) : '';
                const certUrl = resolvedUrl ? `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}_=${Date.now()}` : '';
                const isImage = /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(rawUrl);
                const isVerified = !!(cert && (cert.certificateVerified ?? cert.CertificateVerified));
                const uploadedBadge = !rawUrl ? 'Not Uploaded' : isVerified ? 'Verified ✓' : 'Certificate Uploaded';
                const badgeClass = !rawUrl ? 'cert-badge' : isVerified ? 'cert-badge cert-badge-verified' : 'cert-badge';

                return `
                <div class="request-card cert-card">
                    <div class="card-header">
                        <div class="student-avatar">${(od.studentName||'S').charAt(0).toUpperCase()}</div>
                        <div class="student-info">
                            <h3>${od.studentName || ''}</h3>
                            <p>${od.registerNumber || ''} &bull; ${od.department || ''}</p>
                        </div>
                        <span class="status-badge ${badgeClass}">${uploadedBadge}</span>
                    </div>
                    <div class="card-body">
                        <p><strong>Event:</strong> ${od.event || ''}</p>
                        <p><strong>College:</strong> ${od.collegeIndustry || ''}</p>
                        <p><strong>OD Finished:</strong> ${fmtDate(od.fromDate)} → ${fmtDate(od.toDate)}</p>
                    </div>
                    ${certUrl ? `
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
                    </div>
                    <div class="cert-verify-row">
                        ${isVerified
                            ? `<span class="cert-verified-note">✓ Verified — student can no longer change this certificate</span>`
                            : `<button type="button" class="cert-verify-btn" onclick="verifyCertificate(${odId}, '${esc(od.registerNumber)}', '${esc(od.studentName)}')">
                                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                                       <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                                       <polyline points="22 4 12 14.01 9 11.01"/>
                                   </svg>
                                   Verify Certificate
                               </button>`
                        }
                    </div>` : `<p class="cert-none-text">OD finished — student has not uploaded a certificate yet.</p>`}
                </div>`;
            }

            // ── Group OD: one summary card + expandable member table ──
            // Rejected members (faculty rejected, not overridden by HOD) are
            // excluded from the counts and don't need a certificate — they
            // never actually attended the OD.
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

                const statusText = !rawUrl ? 'Not Uploaded' : isVerified ? 'Verified ✓' : 'Uploaded';
                const statusClass = !rawUrl ? 'cert-mrow-status' : isVerified ? 'cert-mrow-status cert-mrow-verified' : 'cert-mrow-status cert-mrow-uploaded';

                const actionHtml = !rawUrl
                    ? `<span class="cert-mrow-none">—</span>`
                    : `<a href="#" onclick="event.preventDefault(); openCertPreview('${certUrl}','${esc(displayName || registerNumber)}')" class="cert-mrow-view">View</a>` +
                      (isVerified
                        ? `<span class="cert-mrow-verified-tag">✓ Verified</span>`
                        : `<button type="button" class="cert-mrow-verify-btn" onclick="verifyCertificate(${odId}, '${esc(registerNumber)}', '${esc(displayName || registerNumber)}')">Verify</button>`);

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
                // If the image URL turns out not to actually load (wrong path,
                // deleted file, etc.), fall back to the "open in new tab" link
                // instead of leaving a blank box in the modal.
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

    // ── Render group member chips with per-member reject/unreject & EC member rejection ──
    function renderMemberChips(od) {
        const members = (od.registerNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const rejected = (od.facultyRejectedRegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const approved = (od.facultyApprovedRegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const ecRejected = (od.eventCoordinatorRejectedRegisterNumbers || '').split(',').map(r => r.trim()).filter(r => r);
        const ecAuditMap = parseEcMemberRemarksMap(od.eventCoordinatorMemberRemarks);
        const isEcMode = isEventCoordinatorRole();

        if (members.length === 0) return '';

        const resolvedByReg = {};
        getGroupMemberRecords(od).forEach(m => { resolvedByReg[m.registerNumber.toLowerCase()] = m; });

        const chips = members.map(reg => {
            const regLower = reg.toLowerCase();
            const isRejected = rejected.some(r => r.toLowerCase() === regLower);
            const isEcRejected = ecRejected.some(r => r.toLowerCase() === regLower);
            const ecInfo = ecAuditMap[reg.toUpperCase()] || ecAuditMap[reg] || null;
            const isApproved = !isRejected && !isEcRejected && approved.some(r => r.toLowerCase() === regLower);
            const known = resolvedByReg[regLower] || lookupStudent(reg) || {};

            const memberDept = known.department || '';
            const memberSection = known.section || '';
            const memberYear = known.year ?? '';

            const canManageAsClass = !isEcMode && isMyClassMemberRecord({ department: memberDept, section: memberSection, year: memberYear });
            const canManageAsEc = isEcMode && od.hodStatus !== 'Approved' && !isEcRejected;
            const isClickable = canManageAsClass || canManageAsEc;

            const classMeta = [memberDept, known.category || '', memberYear !== '' && memberYear != null ? `Yr ${memberYear}` : '', memberSection ? `Sec ${memberSection}` : ''].filter(Boolean).join(' · ');
            const label = `${reg} — ${known.name || 'Unknown Student'}${classMeta ? ` (${classMeta})` : ''}`;

            const showRed = isRejected || isEcRejected;
            const stateColor = showRed ? '#ef4444' : isApproved ? '#10b981' : '#a5b4fc';
            const stateBg = showRed ? 'rgba(239,68,68,0.15)' : isApproved ? 'rgba(16,185,129,0.15)' : 'rgba(99,102,241,0.1)';
            const stateBorder = showRed ? 'rgba(239,68,68,0.4)' : isApproved ? 'rgba(16,185,129,0.4)' : 'rgba(99,102,241,0.3)';
            const stateIcon = showRed ? '✕ ' : isApproved ? '✓ ' : '';
            const ecTag = isEcRejected ? ` <span class="ec-chip-badge" title="${escHtml(ecInfo?.reason || 'Rejected by Event Coordinator')}">[EC Rejected]</span>` : '';
            const titleText = isEcRejected
                ? `EC Rejected${ecInfo?.reason ? ': ' + ecInfo.reason : ''}`
                : (canManageAsEc
                    ? 'Click to reject this individual group member'
                    : (canManageAsClass ? 'Your class — click to manage' : 'Another section — only their own class staff can reject/approve them'));

            return `
                <div class="member-chip-wrap" style="display:inline-block;position:relative;margin:4px 6px 4px 0">
                    <button class="member-chip ${showRed ? 'rejected' : ''}"
                        ${isClickable ? `onclick="toggleMemberMenu(this, ${od.odId}, '${esc(reg)}')"` : ''}
                        title="${escHtml(titleText)}"
                        style="padding:6px 14px;border-radius:100px;font-size:12px;font-weight:600;
                               cursor:${isClickable ? 'pointer' : 'default'};
                               border:1px solid ${stateBorder};
                               background:${stateBg};
                               color:${stateColor};
                               ${isClickable ? 'box-shadow:0 0 0 1px rgba(255,255,255,0.25) inset;' : 'opacity:0.85;'}">
                        ${stateIcon}${escHtml(label)}${ecTag}${!isEcMode && !canManageAsClass ? ' <span style="opacity:0.6;font-weight:400">(other class)</span>' : ''}
                    </button>
                    ${canManageAsEc ? `
                    <div class="member-menu" style="display:none;position:absolute;bottom:110%;left:0;z-index:10;
                         background:#1e293b;border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:6px;
                         box-shadow:0 8px 20px rgba(0,0,0,0.4);white-space:nowrap">
                        <button type="button" onclick="openEcRejectMemberModal(${od.odId}, '${esc(reg)}')" style="background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.3);border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">Reject Member &amp; Edit Time</button>
                    </div>` : (canManageAsClass ? `
                    <div class="member-menu" style="display:none;position:absolute;bottom:110%;left:0;z-index:10;
                         background:#1e293b;border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:6px;
                         box-shadow:0 8px 20px rgba(0,0,0,0.4);white-space:nowrap">
                        ${isRejected
                            ? `<button onclick="unrejectMember(${od.odId}, '${esc(reg)}')" style="background:rgba(16,185,129,0.15);color:#10b981;border:1px solid rgba(16,185,129,0.3);border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">Undo Reject</button>`
                            : `<button onclick="rejectMember(${od.odId}, '${esc(reg)}')" style="background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.3);border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">Reject This Member</button>`
                        }
                    </div>` : '')}
                </div>`;
        }).join('');

        return `<div style="margin-top:10px"><strong style="font-size:12px;color:#94a3b8">Group Members:</strong><div style="margin-top:6px">${chips}</div></div>`;
    }

    // ── Nav filters (Pending / Accepted / Rejected / Certificates) ──
    document.querySelectorAll('.nav-item[data-filter]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const f = btn.dataset.filter;
            const searchInput = document.getElementById('searchInput');
            if (searchInput) searchInput.value = '';
            const clearBtn = document.getElementById('clearSearch');
            if (clearBtn) clearBtn.style.display = 'none';
            applyFilter(f);
        });
    });

    // ── Search (works for OD requests and for certificates) ──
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

    // Auto-refresh disabled — use the manual Refresh button instead.

    // ── Custom Themed Confirmation Modal ──────────────────────────────────────
    let lastModalRemarks = '';
    function showConfirmModal({ title, message, icon = '❓', confirmText = 'Confirm', cancelText = 'Cancel', isDanger = false, isSuccess = false, isWarning = false, details = [], showRemarks = false, remarksLabel = 'Remarks (Optional)', remarksPlaceholder = 'Enter optional remarks...' }) {
        return new Promise((resolve) => {
            lastModalRemarks = '';
            const overlay = document.getElementById('modalOverlay');
            const titleEl = document.getElementById('modalTitle');
            const msgEl   = document.getElementById('modalMessage');
            const iconEl  = document.getElementById('modalIcon');
            const confirmBtn = document.getElementById('modalConfirm');
            const cancelBtn  = document.getElementById('modalCancel');
            const remarksWrap  = document.getElementById('modalRemarksWrap');
            const remarksLbl   = document.getElementById('modalRemarksLabel');
            const remarksInput = document.getElementById('modalRemarksInput');

            if (!overlay || !confirmBtn || !cancelBtn) {
                resolve(true);
                return;
            }

            if (remarksWrap) remarksWrap.style.display = showRemarks ? 'block' : 'none';
            if (remarksLbl)  remarksLbl.textContent = remarksLabel;
            if (remarksInput) {
                remarksInput.placeholder = remarksPlaceholder;
                remarksInput.value = '';
            }

            const detailsEl = document.getElementById('modalDetails');
            if (detailsEl) {
                if (Array.isArray(details) && details.length > 0) {
                    detailsEl.innerHTML = details
                        .filter(row => Array.isArray(row) && row.length >= 2)
                        .map(([k, v]) => `<div class="md-row"><span>${escHtml(String(k))}</span><span>${escHtml(String(v ?? '-'))}</span></div>`)
                        .join('');
                    detailsEl.style.display = 'flex';
                } else {
                    detailsEl.innerHTML = '';
                    detailsEl.style.display = 'none';
                }
            }

            if (titleEl) titleEl.textContent = title;
            if (msgEl)   msgEl.textContent   = message;
            if (iconEl)  {
                if (icon) {
                    iconEl.textContent = icon;
                    iconEl.className = 'modal-icon ' + (isDanger ? 'icon-danger' : (isSuccess ? 'icon-success' : ''));
                    iconEl.style.display = 'flex';
                } else {
                    iconEl.textContent = '';
                    iconEl.className = 'modal-icon';
                    iconEl.style.display = 'none';
                }
            }
            if (confirmBtn) {
                confirmBtn.textContent = confirmText;
                confirmBtn.style.background = '';
                confirmBtn.style.color = '';
                const stateCls = isDanger
                    ? 'reject-confirm'
                    : (isSuccess ? 'accept-confirm' : (isWarning ? 'override-confirm' : 'primary-confirm'));
                confirmBtn.className = `modal-btn confirm ${stateCls}`;
            }
            if (cancelBtn) {
                cancelBtn.textContent = cancelText;
                cancelBtn.className = 'modal-btn cancel';
            }

            const onOverlayClick = (e) => {
                if (e.target === overlay) {
                    onCancel();
                }
            };

            const closeBtn = document.getElementById('modalCloseBtn');

            const cleanup = () => {
                overlay.classList.remove('active');
                overlay.style.display = 'none';
                if (remarksWrap) remarksWrap.style.display = 'none';
                confirmBtn.removeEventListener('click', onConfirm);
                cancelBtn.removeEventListener('click', onCancel);
                overlay.removeEventListener('click', onOverlayClick);
                if (closeBtn) closeBtn.removeEventListener('click', onCancel);
            };

            const onConfirm = () => {
                const remarksEl = document.getElementById('modalRemarksInput');
                lastModalRemarks = remarksEl ? remarksEl.value.trim() : '';
                cleanup();
                resolve(true);
            };
            const onCancel  = () => { lastModalRemarks = ''; cleanup(); resolve(false); };

            confirmBtn.addEventListener('click', onConfirm);
            cancelBtn.addEventListener('click', onCancel);
            overlay.addEventListener('click', onOverlayClick);
            if (closeBtn) closeBtn.addEventListener('click', onCancel);

            overlay.style.display = 'flex';
            overlay.classList.add('active');
        });
    }

    async function promptOverrideDialog(ecStatus, ecName, actionLabel, details = []) {
        if (ecStatus === 'Rejected') {
            return await showConfirmModal({
                title: 'Event Coordinator Rejected Acknowledgement',
                message: `Event Coordinator${ecName ? ' (' + ecName + ')' : ''} rejected the acknowledgement for this competition OD application.\n\nDo you still want to ${actionLabel === 'Rejected' ? 'reject' : 'approve and forward'} this application to the HOD?`,
                icon: '⚠️',
                confirmText: 'Yes, Forward to HOD',
                cancelText: 'Cancel',
                isDanger: true,
                details,
                showRemarks: true,
                remarksLabel: 'Override Reason (Optional)',
                remarksPlaceholder: 'Optional reason for overriding Event Coordinator rejection...'
            });
        }
        return await showConfirmModal({
            title: 'Event Coordinator Acknowledgement Pending',
            message: 'Event Coordinator has not acknowledged this OD application yet.\n\nDo you still want to forward this application to the HOD for final approval?',
            icon: '⚠️',
            confirmText: 'Yes, Forward to HOD',
            cancelText: 'Wait for Event Coordinator',
            isDanger: false,
            isWarning: true,
            details,
            showRemarks: true,
            remarksLabel: 'Override Reason (Optional)',
            remarksPlaceholder: 'Optional reason for proceeding before Event Coordinator acknowledgement...'
        });
    }

    window.acknowledgeOD = async (odId, ackStatus, studentName) => {
        const isApprove = ackStatus === 'Approved';
        const od = odsById[odId];
        const details = od ? buildOdConfirmDetails(od, od.isGroupOd ? getGroupMemberRecords(od) : []) : [];
        const ok = await showConfirmModal({
            title: isApprove ? 'Approve Competition Acknowledgement?' : 'Reject Competition Acknowledgement?',
            message: isApprove
                ? `Approve Event Coordinator acknowledgement for ${studentName || 'this student'}?`
                : `Reject Event Coordinator acknowledgement for ${studentName || 'this student'}?`,
            icon: isApprove ? '✅' : '⚠️',
            confirmText: isApprove ? 'Approve Acknowledgement' : 'Reject Acknowledgement',
            cancelText: 'Cancel',
            isDanger: !isApprove,
            isSuccess: isApprove,
            details,
            showRemarks: true,
            remarksLabel: 'Acknowledgement Remarks (Optional)',
            remarksPlaceholder: 'Optional notes for Class Staff / record...'
        });
        if (!ok) return;

        try {
            const res = await authFetch(`${API_BASE}/api/Faculty/EventCoordinatorAck/${odId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: ackStatus, remarks: lastModalRemarks || null })
            });
            if (res.ok) {
                showToast('success', `Event Coordinator acknowledgement ${ackStatus.toLowerCase()}!`);
                await loadODs();
            } else {
                const errObj = await res.json().catch(() => null);
                const errText = errObj?.message || errObj?.error || 'Failed to record acknowledgement.';
                showToast('error', errText);
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while submitting acknowledgement');
        }
    };

    window.approveOD = async (odId, name) => {
        const od = odsById[odId];
        const targetMembers = od?.isGroupOd ? getGroupMemberRecords(od).filter(isMyClassMemberRecord) : [];
        const details = od ? buildOdConfirmDetails(od, targetMembers) : [];
        const displayName = (od?.isGroupOd && targetMembers.length > 0)
            ? targetMembers.map(m => m.name || m.registerNumber).join(', ')
            : (name || od?.studentName || 'this student');

        if (od && od.requiresEventCoordinatorAck && (od.eventCoordinatorStatus === 'Pending' || od.eventCoordinatorStatus === 'Rejected')) {
            const ok = await promptOverrideDialog(od.eventCoordinatorStatus, od.eventCoordinatorName, 'Approved', details);
            if (ok) await updateStatus(odId, 'Approved', true, lastModalRemarks);
            return;
        }
        const ok = await showConfirmModal({
            title: od?.isGroupOd ? 'Approve Group OD (My Class)?' : 'Approve OD?',
            message: od?.isGroupOd
                ? `Approve group OD participation for ${displayName}? Other section members remain unaffected.`
                : `Are you sure you want to approve the OD request for ${displayName}?`,
            icon: '✅',
            confirmText: 'Approve',
            cancelText: 'Cancel',
            isDanger: false,
            isSuccess: true,
            details
        });
        if (ok) await updateStatus(odId, 'Approved', false, '');
    };

    window.rejectOD = async (odId, name) => {
        const od = odsById[odId];
        const targetMembers = od?.isGroupOd ? getGroupMemberRecords(od).filter(isMyClassMemberRecord) : [];
        const details = od ? buildOdConfirmDetails(od, targetMembers) : [];
        const displayName = (od?.isGroupOd && targetMembers.length > 0)
            ? targetMembers.map(m => m.name || m.registerNumber).join(', ')
            : (name || od?.studentName || 'this student');

        if (od && od.requiresEventCoordinatorAck && od.eventCoordinatorStatus === 'Pending') {
            const ok = await promptOverrideDialog('Pending', od.eventCoordinatorName, 'Rejected', details);
            if (ok) await updateStatus(odId, 'Rejected', true, lastModalRemarks);
            return;
        }
        const ok = await showConfirmModal({
            title: od?.isGroupOd ? 'Reject Group OD (My Class)?' : 'Reject OD?',
            message: od?.isGroupOd
                ? `Reject group OD participation for ${displayName}? Other section members remain unaffected.`
                : `Are you sure you want to reject the OD request for ${displayName}?`,
            icon: '⚠️',
            confirmText: 'Reject',
            cancelText: 'Cancel',
            isDanger: true,
            details
        });
        if (ok) await updateStatus(odId, 'Rejected', false, '');
    };

    // ── Verify certificate
    window.verifyCertificate = async (odId, registerNumber, studentName) => {
        const ok = await showConfirmModal({
            title: 'Verify Certificate',
            message: `Mark ${studentName}'s certificate as verified?\n\nOnce verified, this student will no longer be able to replace this certificate.`,
            icon: '📜',
            confirmText: 'Verify',
            cancelText: 'Cancel',
            isDanger: false
        });
        if (!ok) return;
        try {
            const modeParam = isEventCoordinatorRole() ? '&mode=ec' : '&mode=class';
            const res = await authFetch(`${API_BASE}/api/OdApply/${odId}/VerifyCertificate?registerNumber=${encodeURIComponent(registerNumber)}${modeParam}`, { method: 'PUT' });
            if (res.ok) {
                showToast('success', 'Certificate marked as verified');
                await loadODs();
            } else {
                const err = await res.json().catch(() => ({}));
                showToast('error', err.message || 'Failed to verify certificate');
            }
        } catch (err) { console.error(err); showToast('error', 'Network error'); }
    };

    const staffPendingActions = new Set();
    async function updateStatus(odId, status, overrideAck = false, overrideReason = '') {
        if (staffPendingActions.has(odId)) return;
        staffPendingActions.add(odId);
        try {
            let url = `${API_BASE}/api/Faculty/Approve/${odId}?status=${status}&staffId=${facultyId}`;
            if (overrideAck) {
                url += `&overrideAck=true&overrideReason=${encodeURIComponent(overrideReason || '')}`;
            }
            const res = await authFetch(url, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' }
            });
            if (res.status === 409 && !overrideAck) {
                const errData = await res.json().catch(() => null);
                if (errData && errData.requiresOverride) {
                    const od = odsById[odId];
                    staffPendingActions.delete(odId);
                    const ok = await promptOverrideDialog(errData.eventCoordinatorStatus || 'Pending', od?.eventCoordinatorName, status);
                    if (ok) {
                        await updateStatus(odId, status, true, lastModalRemarks);
                    }
                    return;
                }
            }
            if (res.ok) {
                const data = await res.json().catch(() => null);
                if (data && data.facultyStatus === 'Pending') {
                    showToast('success', `Your decision (${status.toLowerCase()}) was recorded. Still waiting on another section's staff for this group OD.`);
                } else {
                    showToast('success', `OD ${status.toLowerCase()}!`);
                }
                if (data && data.emailStatus === 'failed') {
                    showToast('error', `Warning: HOD was not emailed — ${data.emailDetail || 'unknown error'}`);
                }
                if (odsById[odId]) {
                    odsById[odId].facultyStatus = (data && data.facultyStatus) ? data.facultyStatus : status;
                    if (data && data.staffOverrideUsed !== undefined) odsById[odId].staffOverrideUsed = data.staffOverrideUsed;
                }
                if (odDetailOverlay?.classList.contains('active')) {
                    const facBadge = document.getElementById('odDetailFacultyStatus');
                    if (facBadge) {
                        facBadge.className = `badge-${bdg(status)}`;
                        facBadge.textContent = status;
                    }
                }
                deriveCertificatesFromODs();
                updateCounts(allODs);
                if (currentFilter !== 'certificates' && currentFilter !== 'analytics') {
                    applyFilter(currentFilter);
                }
                loadODs();
            } else {
                const errText = await res.text().catch(() => '');
                let msg = errText;
                try { const parsed = JSON.parse(errText); msg = parsed.message || errText; } catch {}
                showToast('error', msg || 'Failed to update');
            }
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error');
        } finally {
            staffPendingActions.delete(odId);
        }
    }

    // ── Group member menu toggle ──
    window.toggleMemberMenu = (btn, odId, reg) => {
        document.querySelectorAll('.member-menu').forEach(m => {
            if (m !== btn.nextElementSibling) m.style.display = 'none';
        });
        const menu = btn.nextElementSibling;
        if (menu) menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
    };

    window.rejectMember = async (odId, reg) => {
        const od = odsById[odId];
        const member = od
            ? getGroupMemberRecords(od).find(m => m.registerNumber.toLowerCase() === (reg || '').trim().toLowerCase())
            : null;
        const resolvedMember = member || {
            registerNumber: reg,
            name: lookupStudent(reg)?.name || '',
            department: lookupStudent(reg)?.department || '',
            category: lookupStudent(reg)?.category || 'UG',
            year: lookupStudent(reg)?.year ?? '',
            section: lookupStudent(reg)?.section || ''
        };
        const details = od ? buildOdConfirmDetails(od, [resolvedMember]) : [];
        const memberLabel = resolvedMember.name ? `${resolvedMember.name} (${reg})` : reg;

        const ok = await showConfirmModal({
            title: 'Reject Group Member?',
            message: `Are you sure you want to reject ${memberLabel} from this group OD?`,
            icon: '⚠️',
            confirmText: 'Reject Member',
            cancelText: 'Cancel',
            isDanger: true,
            details
        });
        if (!ok) return;
        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${odId}/RejectMember?registerNumber=${encodeURIComponent(reg)}&staffId=${facultyId}`, {
                method: 'PUT'
            });
            if (res.ok) { showToast('success', `${reg} rejected`); loadODs(); }
            else {
                const errText = await res.text().catch(() => '');
                showToast('error', errText || 'Failed to reject member');
            }
        } catch (err) { console.error(err); showToast('error', 'Network error'); }
    };

    window.unrejectMember = async (odId, reg) => {
        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${odId}/UnrejectMember?registerNumber=${encodeURIComponent(reg)}&staffId=${facultyId}`, {
                method: 'PUT'
            });
            if (res.ok) { showToast('success', `${reg} rejection undone`); loadODs(); }
            else {
                const errText = await res.text().catch(() => '');
                showToast('error', errText || 'Failed to undo rejection');
            }
        } catch (err) { console.error(err); showToast('error', 'Network error'); }
    };

    const ecRejectMemberOverlay = document.getElementById('ecRejectMemberOverlay');
    const ecRejectMemberForm = document.getElementById('ecRejectMemberForm');
    const ecRejectDatesCheck = document.getElementById('ecRejectUpdateDatesCheck');
    const ecRejectDatesSection = document.getElementById('ecRejectDatesSection');

    function closeEcRejectMemberModal() {
        if (ecRejectMemberOverlay) {
            ecRejectMemberOverlay.style.display = 'none';
            ecRejectMemberOverlay.classList.remove('active');
        }
    }

    ecRejectDatesCheck?.addEventListener('change', () => {
        if (ecRejectDatesSection) ecRejectDatesSection.style.display = ecRejectDatesCheck.checked ? 'grid' : 'none';
    });
    document.getElementById('ecRejectMemberCloseBtn')?.addEventListener('click', closeEcRejectMemberModal);
    document.getElementById('ecRejectMemberCancelBtn')?.addEventListener('click', closeEcRejectMemberModal);
    ecRejectMemberOverlay?.addEventListener('click', (e) => {
        if (e.target === ecRejectMemberOverlay) closeEcRejectMemberModal();
    });

    window.openEcRejectMemberModal = (odId, reg) => {
        document.querySelectorAll('.member-menu').forEach(m => m.style.display = 'none');
        const od = odsById[odId];
        if (!od || !ecRejectMemberOverlay) return;

        const gmList = od.groupMembers || od.GroupMembers || [];
        const gm = Array.isArray(gmList) ? gmList.find(m => (m.registerNumber || m.RegisterNumber || '').toLowerCase() === reg.toLowerCase()) : null;
        const known = reg.toLowerCase() === (od.registerNumber || '').toLowerCase()
            ? { name: od.studentName, department: od.department, section: od.section, year: od.year }
            : (gm || lookupStudent(reg));

        document.getElementById('ecRejectOdId').value = String(odId);
        document.getElementById('ecRejectRegNo').value = reg;
        document.getElementById('ecRejectMemberReason').value = '';
        if (ecRejectDatesCheck) ecRejectDatesCheck.checked = false;
        if (ecRejectDatesSection) ecRejectDatesSection.style.display = 'none';

        document.getElementById('ecRejectFromDate').value = toInputDate(od.fromDate);
        document.getElementById('ecRejectToDate').value = toInputDate(od.toDate);
        document.getElementById('ecRejectStartTime').value = od.startTime || '';
        document.getElementById('ecRejectEndTime').value = od.endTime || '';

        const infoBox = document.getElementById('ecRejectMemberInfoBox');
        if (infoBox) {
            infoBox.innerHTML = `
                <div><strong>${escHtml(known?.name || reg)}</strong> (${escHtml(reg)})</div>
                <div class="ec-member-info-meta">Dept: ${escHtml(known?.department || od.department || '-')} &bull; Year: ${escHtml(String(known?.year ?? '-'))} &bull; Section: ${escHtml(known?.section || '-')}</div>
                <div class="ec-member-info-meta">Current OD: ${escHtml(fmtDate(od.fromDate))} → ${escHtml(fmtDate(od.toDate))}${od.startTime ? ` (${escHtml(od.startTime)} - ${escHtml(od.endTime || '')})` : ''}</div>`;
        }

        ecRejectMemberOverlay.style.display = 'flex';
        ecRejectMemberOverlay.classList.add('active');
    };

    ecRejectMemberForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const odId = parseInt(document.getElementById('ecRejectOdId')?.value || '0', 10);
        const regNo = (document.getElementById('ecRejectRegNo')?.value || '').trim();
        const reason = (document.getElementById('ecRejectMemberReason')?.value || '').trim();
        if (!reason) {
            showToast('error', 'Please enter a rejection reason.');
            return;
        }

        const payload = { registerNumber: regNo, reason };
        if (ecRejectDatesCheck?.checked) {
            const fromDate = document.getElementById('ecRejectFromDate')?.value || '';
            const toDate = document.getElementById('ecRejectToDate')?.value || fromDate;
            const startTime = document.getElementById('ecRejectStartTime')?.value || '';
            const endTime = document.getElementById('ecRejectEndTime')?.value || '';
            if (!fromDate || !toDate || toDate < fromDate) {
                showToast('error', 'To Date must be on or after From Date.');
                return;
            }
            if ((startTime || endTime) && (!startTime || !endTime || endTime <= startTime)) {
                showToast('error', 'End Time must be later than Start Time.');
                return;
            }
            payload.fromDate = fromDate;
            payload.toDate = toDate;
            payload.startTime = startTime || null;
            payload.endTime = endTime || null;
        }

        const submitBtn = document.getElementById('ecRejectMemberSubmitBtn');
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving...'; }
        try {
            const res = await authFetch(`${API_BASE}/api/Faculty/EventCoordinatorRejectMember/${odId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (!res.ok) {
                const errObj = await res.json().catch(() => null);
                showToast('error', errObj?.message || 'Failed to reject group member.');
                return;
            }
            closeEcRejectMemberModal();
            showToast('success', `${regNo} rejected by Event Coordinator.`);
            await loadODs();
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while rejecting group member.');
        } finally {
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Reject Member'; }
        }
    });

    // Close member menus when clicking elsewhere
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.member-chip-wrap')) {
            document.querySelectorAll('.member-menu').forEach(m => m.style.display = 'none');
        }
    });

    function bdg(s) { return s === 'Approved' ? 'approved' : s === 'Rejected' ? 'rejected' : 'pending'; }
    function fmtDate(d) { if (!d) return ''; try { const dt = new Date(d); return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB'); } catch { return d; } }
    function fmtDT(d)   { if (!d) return ''; try { const dt = new Date(d); return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB') + ' ' + dt.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); } catch { return d; } }

    // ── Human-readable "how many days until/since this OD" label ──
    // Shown at the top of every OD card so staff can immediately see which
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
            // Urgency coloring: red if starting today/tomorrow, amber if within a week, else neutral.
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

    function escCompType(t) {
        const icons = { hackathon: '⚡', cultural: '🎭', sports: '🏆', technical: '💡', 'paper presentation': '📄', workshop: '🔧', symposium: '🎓', other: '🏅' };
        return (icons[(t||'').toLowerCase()] || '🏅') + ' ' + t;
    }

    // ── Working-Days Calendar View (Staff) ──
    let calendarODs = null;
    let calendarLoading = false;
    let calMonthKeys = [];
    let calMonthIndex = 0;
    let calendarOverrides = {};
    let calendarOverridesLoaded = false;

    function isEffectiveWorkingDay(dateStr) {
        const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
        const special = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay
            ? CollegeWorkingDays.getSpecialDay(dateStr, dept, year, section, myCourse)
            : null;
        if (special && special.dayType === 'Holiday') return false;
        if (special && special.dayType === 'Working') return true;
        return typeof CollegeWorkingDays !== 'undefined' ? CollegeWorkingDays.isWorkingDay(dateStr, dept, year, section, myCourse) : true;
    }

    async function loadCalendarOverrides() {
        if (calendarOverridesLoaded) return;
        try {
            const myDept = (dept || '').trim();
            const myYear = (year || '').trim();
            const mySec = (section || '').trim();
            const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
            const params = new URLSearchParams();
            params.append('_', Date.now().toString());
            if (myDept) params.append('dept', myDept);
            if (myYear) params.append('year', myYear);
            if (mySec) params.append('section', mySec);
            if (myCourse) {
                params.append('course', myCourse);
                params.append('category', myCourse);
            }

            const fetchFn = typeof authFetch === 'function' ? authFetch : fetch;
            const res = await fetchFn(`${API_BASE}/api/WorkingDay?${params.toString()}`, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                calendarOverrides = {};
                (data.overrides || []).forEach(o => {
                    calendarOverrides[o.date] = { isWorking: o.isWorking, dayType: o.dayType || null, name: o.name || null };
                });
                // Sync special days into CollegeWorkingDays
                if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
                    CollegeWorkingDays.specialDaysMap.clear();
                    (data.specialDays || []).forEach(s => {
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
                                addedBy: [s.addedBy, s.AddedBy, s.updatedByName, s.createdByName].find(v => v && String(v).trim().toLowerCase() !== 'system') || null,
                                createdByRole: s.createdByRole || s.CreatedByRole || null,
                                createdById: s.createdById ?? s.CreatedById ?? null,
                                createdByName: (s.createdByName || s.CreatedByName || '').trim().toLowerCase() === 'system' ? null : (s.createdByName || s.CreatedByName || null),
                                updatedByRole: s.updatedByRole || s.UpdatedByRole || null,
                                updatedById: s.updatedById ?? s.UpdatedById ?? null,
                                updatedByName: (s.updatedByName || s.UpdatedByName || '').trim().toLowerCase() === 'system' ? null : (s.updatedByName || s.UpdatedByName || null)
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

        await loadCalendarOverrides();

        if (calendarODs === null && !calendarLoading) {
            calendarLoading = true;
            const grid = document.getElementById('calendarGrid');
            if (grid) grid.innerHTML = '<div class="dd-empty">Loading OD data...</div>';
            try {
                const modeParam = isEventCoordinatorRole() ? 'mode=ec&' : '';
                const res = await authFetch(`${API_BASE}/api/OdApply?${modeParam}_=${Date.now()}`, { cache: 'no-store' });
                const all = res.ok ? await res.json() : [];
                const myDept = (dept || '').trim().toLowerCase();
                const mySec = (section || '').trim().toLowerCase();
                const myYear = (year || '').trim();

                if (isEventCoordinatorRole()) {
                    calendarODs = all;
                } else {
                    calendarODs = all.filter(o => {
                        const oDept = ((o.department ?? o.Department ?? '').trim().toLowerCase());
                        if (myDept && oDept !== myDept && !o.isGroupOd) return false;
                        return true;
                    });
                }
            } catch (err) {
                console.error('loadCalendarData error:', err);
                calendarODs = [];
                showToast('error', 'Failed to load calendar data');
            }
            calendarLoading = false;
        }

        renderCalendarMonth();
    }

    function odsCoveringDate(dateStr) {
        if (!calendarODs) return [];
        return calendarODs.filter(o => {
            const from = o.fromDate ?? o.FromDate ?? '';
            const to   = o.toDate   ?? o.ToDate   ?? '';
            if (!from || !to) return false;
            return dateStr >= from && dateStr <= to;
        });
    }

    function isOdRowRejected(o) {
        const fac = o.facultyStatus ?? o.FacultyStatus ?? 'Pending';
        const hod = o.hodStatus ?? o.HodStatus ?? 'Pending';
        return fac === 'Rejected' || hod === 'Rejected';
    }

    function renderCalendarMonth() {
        const grid  = document.getElementById('calendarGrid');
        const label = document.getElementById('calendarMonthLabel');
        const prevBtn = document.getElementById('calendarPrevBtn');
        const nextBtn = document.getElementById('calendarNextBtn');
        if (!grid || !calMonthKeys.length) return;

        const monthKey = calMonthKeys[calMonthIndex];
        const [yearStr, monStr] = monthKey.split('-');
        const yearNum = parseInt(yearStr, 10);
        const month = parseInt(monStr, 10) - 1;

        if (label) {
            label.textContent = new Date(yearNum, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        }
        if (prevBtn) prevBtn.disabled = calMonthIndex <= 0;
        if (nextBtn) nextBtn.disabled = calMonthIndex >= calMonthKeys.length - 1;

        const firstDow = new Date(yearNum, month, 1).getDay();
        const daysInMonth = new Date(yearNum, month + 1, 0).getDate();
        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

        const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();

        let html = '';
        for (let i = 0; i < firstDow; i++) html += '<div class="calendar-day empty"></div>';

        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = `${yearStr}-${monStr}-${String(day).padStart(2, '0')}`;
            const wasEdited = Object.prototype.hasOwnProperty.call(calendarOverrides, dateStr);
            const isToday   = dateStr === todayStr;
            const todayClass = isToday ? ' cal-today' : '';

            // Check for special day (Holiday / Examination) matching this staff member's scope
            const specialDay = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay
                ? CollegeWorkingDays.getSpecialDay(dateStr, dept, year, section, staffCourse)
                : null;
            const isWorking = isEffectiveWorkingDay(dateStr);
            const isHoliday     = specialDay && specialDay.dayType === 'Holiday';
            const isExamination = specialDay && specialDay.dayType === 'Examination';
            const specialName   = specialDay ? (specialDay.name || '') : '';

            // Format date: DD-MM-YYYY
            const formattedDate = `${String(day).padStart(2, '0')}-${monStr}-${yearStr}`;

            const editorLabel = specialDay
                ? ((specialDay.updatedByName && specialDay.createdByName && specialDay.updatedByName !== specialDay.createdByName)
                    ? `Edited by: ${specialDay.updatedByName} (Created by: ${specialDay.createdByName})`
                    : (specialDay.updatedByName || specialDay.createdByName || specialDay.addedBy || ''))
                : '';

            if (!isWorking || isHoliday) {
                const tooltipText = isHoliday
                    ? `Holiday: ${specialName} (${formattedDate})${editorLabel ? ' | ' + editorLabel : ''}${isToday ? ' [Today]' : ''}`
                    : wasEdited ? `Marked non-working${isToday ? ' [Today]' : ''}` : `Holiday / non-working day${isToday ? ' [Today]' : ''}`;
                const extraClass = isHoliday ? ' cal-holiday' : '';
                html += `<div class="calendar-day non-working${wasEdited ? ' cal-edited' : ''}${extraClass}${todayClass}" data-date="${dateStr}" title="${escHtml(tooltipText)}">
                            <span class="cal-day-num">${day}</span>
                            ${isHoliday && specialName ? `<span class="cal-special-label">${escHtml(specialName)}</span>` : ''}
                            ${wasEdited ? '<span class="cal-edit-dot" title="Edited day"></span>' : ''}
                         </div>`;
                continue;
            }

            const examinationClass = isExamination ? ' cal-examination' : '';
            const covering = odsCoveringDate(dateStr);
            const appliedCount  = covering.length;
            const rejectedCount = covering.filter(isOdRowRejected).length;
            const hasActivity = appliedCount > 0;
            const dayTitle = isExamination ? `Examination: ${specialName} (${formattedDate})${editorLabel ? ' | ' + editorLabel : ''}${isToday ? ' [Today]' : ''}` : `${dateStr}${isToday ? ' [Today]' : ''}`;

            html += `<div class="calendar-day working${wasEdited ? ' cal-edited' : ''}${examinationClass}${todayClass}" data-date="${dateStr}" title="${escHtml(dayTitle)}">
                        ${hasActivity ? '<span class="cal-dot"></span>' : ''}
                        <span class="cal-day-num">${day}</span>
                        ${isExamination && specialName ? `<span class="cal-special-label">${escHtml(specialName)}</span>` : ''}
                        ${wasEdited ? '<span class="cal-edit-dot" title="Edited day"></span>' : ''}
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
    }

    document.getElementById('calendarPrevBtn')?.addEventListener('click', () => {
        if (calMonthIndex > 0) { calMonthIndex--; renderCalendarMonth(); }
    });
    document.getElementById('calendarNextBtn')?.addEventListener('click', () => {
        if (calMonthIndex < calMonthKeys.length - 1) { calMonthIndex++; renderCalendarMonth(); }
    });
    document.getElementById('calendarRefreshBtn')?.addEventListener('click', async () => {
        const todayKey = new Date().toISOString().slice(0, 7);
        const idx = calMonthKeys.indexOf(todayKey);
        if (idx >= 0) {
            calMonthIndex = idx;
        }
        calendarOverridesLoaded = false;
        await loadCalendarOverrides();
        renderCalendarMonth();
    });

    let editingOriginalData = null;

    function openAddCalendarModalWithData(data) {
        closeStaffDayDetail();
        editingOriginalData = data || null;
        const modal = document.getElementById('addCalendarModal');
        const fromInput = document.getElementById('addCalFromDate');
        const toInput   = document.getElementById('addCalToDate');
        const typeInput = document.getElementById('addCalDayType');
        const nameInput = document.getElementById('addCalName');

        if (fromInput) fromInput.value = data?.fromDate || '';
        if (toInput)   toInput.value   = data?.toDate   || '';
        if (typeInput) typeInput.value = data?.dayType  || 'Holiday';
        if (nameInput) nameInput.value = data?.name     || '';

        if (modal) {
            modal.style.display = 'flex';
            modal.classList.add('active');
        }
    }

    function isOdRowApproved(o) {
        const fac = o.facultyStatus ?? o.FacultyStatus ?? 'Pending';
        return fac === 'Approved';
    }

    const dayDetailOverlay = document.getElementById('dayDetailOverlay');
    let dayDetailCurrentDate = null;

    function canStaffManageSpecialDay(special) {
        if (!special) return false;
        return String(special.createdByRole || '').trim().toLowerCase() === 'staff'
            && Number(special.createdById || 0) === Number(facultyId || 0);
    }

    function openStaffDayDetail(dateStr) {
        dayDetailCurrentDate = dateStr;
        const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
        const special = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay
            ? CollegeWorkingDays.getSpecialDay(dateStr, dept, year, section, staffCourse)
            : null;
        const isWorking = isEffectiveWorkingDay(dateStr);
        const covering = odsCoveringDate(dateStr);
        const applied  = covering.length;
        const approved = covering.filter(isOdRowApproved).length;
        const rejected = covering.filter(isOdRowRejected).length;
        const pending  = applied - approved - rejected;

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
                ` : `<span class="dd-pill rejected">Non-working Day</span>`;
            }
        }

        const listEl = document.getElementById('dayDetailList');
        if (listEl) {
            const creatorRaw = special?.createdByName || '';
            const editorRaw = special?.updatedByName || special?.addedBy || '';
            const creator = creatorRaw.trim().toLowerCase() === 'system' ? '' : creatorRaw;
            const editor = editorRaw.trim().toLowerCase() === 'system' ? '' : editorRaw;
            let attrHtml = '';
            if (special && (creator || editor)) {
                const parts = [];
                if (creator) parts.push(`<strong>Created by:</strong> ${escHtml(creator)}`);
                if (editor && editor !== creator) parts.push(`<strong>Last edited by:</strong> ${escHtml(editor)}`);
                else if (editor && !creator) parts.push(`<strong>Added/Edited by:</strong> ${escHtml(editor)}`);
                attrHtml = `<div class="dd-attribution">${parts.join(' &nbsp;|&nbsp; ')}</div>`;
            }

            if (!covering.length) {
                listEl.innerHTML = special
                    ? `<div class="dd-empty">This date is marked as <strong>${escHtml(special.dayType)} (${escHtml(special.name)})</strong>.${attrHtml}</div>`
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
                const canManage = canStaffManageSpecialDay(special);
                actionsEl.innerHTML = canManage
                    ? `<div class="day-detail-action-group">
                            <button type="button" class="day-detail-btn edit-btn" id="dayDetailEditSpecialBtn">Edit</button>
                            <button type="button" class="day-detail-btn delete-btn" id="dayDetailDeleteSpecialBtn">Delete</button>
                            <button type="button" class="day-detail-btn close-btn" id="dayDetailCloseSpecialBtn">Close</button>
                       </div>`
                    : `<div class="day-detail-action-group" style="justify-content:space-between;align-items:center;width:100%;">
                            <span class="day-detail-readonly-note">Managed by ${escHtml(special.createdByName || special.updatedByName || special.addedBy || 'HOD / Another Coordinator')} (View Only)</span>
                            <button type="button" class="day-detail-btn close-btn" id="dayDetailCloseSpecialBtn">Close</button>
                       </div>`;
            } else {
                actionsEl.innerHTML = `
                    <button type="button" class="dd-cal-action-btn dd-add-btn" id="dayDetailAddSpecialBtn">
                        Add Holiday / Exam on this Date
                    </button>
                `;
            }
        }

        if (dayDetailOverlay) {
            dayDetailOverlay.style.display = 'flex';
            dayDetailOverlay.classList.add('active');
        }
    }

    function closeStaffDayDetail() {
        if (dayDetailOverlay) {
            dayDetailOverlay.classList.remove('active');
            dayDetailOverlay.style.display = 'none';
        }
    }

    document.getElementById('dayDetailCloseBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeStaffDayDetail();
    });
    dayDetailOverlay?.addEventListener('click', (e) => {
        if (e.target === dayDetailOverlay) {
            e.stopPropagation();
            closeStaffDayDetail();
        }
    });

    document.getElementById('calendarGrid')?.addEventListener('click', (e) => {
        const cell = e.target.closest('.calendar-day[data-date]');
        if (!cell) return;
        e.stopPropagation();
        const dateStr = cell.dataset.date;
        openStaffDayDetail(dateStr);
    });

    function findSpecialDayRange(dateStr, special, targetDept, targetYear, targetSection) {
        if (!special || !special.name) {
            return {
                fromDate: dateStr,
                toDate: dateStr,
                dayType: special?.dayType || 'Holiday',
                name: special?.name || ''
            };
        }
        const matchingDates = [];
        if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.specialDaysMap) {
            for (const [dStr, list] of CollegeWorkingDays.specialDaysMap.entries()) {
                const items = Array.isArray(list) ? list : (list ? [list] : []);
                const match = items.find(s =>
                    s.name === special.name &&
                    s.dayType === special.dayType &&
                    (!targetDept || !s.department || s.department.toLowerCase().includes(targetDept.toLowerCase()) || targetDept.toLowerCase().includes(s.department.toLowerCase())) &&
                    (!targetYear || !s.year || s.year === parseInt(targetYear, 10)) &&
                    (!targetSection || targetSection === 'All' || !s.section || s.section === 'All' || s.section.toUpperCase() === targetSection.toUpperCase())
                );
                if (match) matchingDates.push(dStr);
            }
        }
        if (matchingDates.length === 0) matchingDates.push(dateStr);
        matchingDates.sort();
        return {
            fromDate: matchingDates[0],
            toDate: matchingDates[matchingDates.length - 1],
            dayType: special.dayType,
            name: special.name
        };
    }

    document.getElementById('dayDetailActions')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        const editBtn = e.target.closest('#dayDetailEditSpecialBtn');
        const deleteBtn = e.target.closest('#dayDetailDeleteSpecialBtn');
        const closeActionBtn = e.target.closest('#dayDetailCloseSpecialBtn');
        const addBtn = e.target.closest('#dayDetailAddSpecialBtn');
        if (!dayDetailCurrentDate) return;

        if (closeActionBtn) {
            e.preventDefault();
            closeStaffDayDetail();
            return;
        }

        if (editBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            closeStaffDayDetail();
            const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
            const special = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay
                ? CollegeWorkingDays.getSpecialDay(curDate, dept, year, section, staffCourse)
                : null;
            const rangeInfo = findSpecialDayRange(curDate, special, dept, year, section);
            openAddCalendarModalWithData({
                id: special?.id || null,
                fromDate: rangeInfo.fromDate,
                toDate: rangeInfo.toDate,
                dayType: rangeInfo.dayType,
                name: rangeInfo.name,
                originalName: rangeInfo.name,
                originalFromDate: rangeInfo.fromDate,
                originalToDate: rangeInfo.toDate
            });
            return;
        }

                const actionsEl = document.getElementById('dayDetailActions');

        if (deleteBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
            const special = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay
                ? CollegeWorkingDays.getSpecialDay(curDate, dept, year, section, staffCourse)
                : null;
            const rangeInfo = findSpecialDayRange(curDate, special, dept, year, section);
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

        const cancelDeleteBtn = e.target.closest('#dayDetailCancelDeleteBtn');
        if (cancelDeleteBtn) {
            e.preventDefault();
            if (actionsEl) {
                actionsEl.innerHTML = `
                    <div class="day-detail-action-group">
                        <button type="button" class="day-detail-btn edit-btn" id="dayDetailEditSpecialBtn">
                            Edit
                        </button>
                        <button type="button" class="day-detail-btn delete-btn" id="dayDetailDeleteSpecialBtn">
                            Delete
                        </button>
                        <button type="button" class="day-detail-btn close-btn" id="dayDetailCloseSpecialBtn">
                            Close
                        </button>
                    </div>
                `;
            }
            return;
        }

        const confirmDeleteBtn = e.target.closest('#dayDetailConfirmDeleteBtn');
        if (confirmDeleteBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
            const special = typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDay
                ? CollegeWorkingDays.getSpecialDay(curDate, dept, year, section, staffCourse)
                : null;
            const rangeInfo = findSpecialDayRange(curDate, special, dept, year, section);

            confirmDeleteBtn.disabled = true;
            confirmDeleteBtn.textContent = 'Deleting...';

            try {
                const res = await authFetch(`${API_BASE}/api/WorkingDay/DeleteCalendar`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id: special?.id || null,
                        fromDate: rangeInfo.fromDate,
                        toDate: rangeInfo.toDate,
                        date: curDate,
                        name: rangeInfo.name || null,
                        dayType: rangeInfo.dayType || null,
                        department: dept || null,
                        year: year ? parseInt(year, 10) : null,
                        section: section || null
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
                closeStaffDayDetail();

                if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
                    const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim() || null;
                    await CollegeWorkingDays.syncWithBackend(API_BASE, dept, year, section, staffCourse);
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

        if (addBtn) {
            e.preventDefault();
            const curDate = dayDetailCurrentDate;
            closeStaffDayDetail();
            openAddCalendarModalWithData({
                fromDate: curDate,
                toDate: curDate,
                dayType: 'Holiday',
                name: ''
            });
            return;
        }
    });

    function initAddCalendarModal() {
        const openBtn = document.getElementById('openAddCalendarModalBtn');
        const modal = document.getElementById('addCalendarModal');
        const closeBtn = document.getElementById('closeAddCalendarModalBtn');
        const cancelBtn = document.getElementById('cancelAddCalendarBtn');
        const form = document.getElementById('addCalendarForm');

        if (!modal) return;

        function open() {
            closeStaffDayDetail();
            editingOriginalData = null;
            modal.style.display = 'flex';
            modal.classList.add('active');
        }
        function close() {
            editingOriginalData = null;
            modal.style.display = 'none';
            modal.classList.remove('active');
        }

        if (openBtn) openBtn.onclick = (e) => { e.stopPropagation(); open(); };
        if (closeBtn) closeBtn.onclick = (e) => { e.stopPropagation(); close(); };
        if (cancelBtn) cancelBtn.onclick = (e) => { e.stopPropagation(); close(); };
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                e.stopPropagation();
                close();
            }
        });

        if (form) {
            let _calSaving = false;
            form.onsubmit = async (e) => {
                e.preventDefault();
                if (_calSaving) return;

                const fromDate = document.getElementById('addCalFromDate')?.value;
                const toDate   = document.getElementById('addCalToDate')?.value;
                const dayType  = document.getElementById('addCalDayType')?.value;
                const name     = document.getElementById('addCalName')?.value?.trim();

                if (!fromDate || !toDate) {
                    showToast('error', 'Please select both From Date and End Date.');
                    return;
                }
                if (toDate < fromDate) {
                    showToast('error', 'End Date must be on or after From Date.');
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

                const staffCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim() || null;
                const payload = {
                    id: editingOriginalData?.id || null,
                    fromDate,
                    toDate,
                    dayType,
                    name,
                    department: dept || null,
                    course: staffCourse,
                    year: year ? parseInt(year, 10) : null,
                    section: section || null,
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

                    // Refresh calendar data in background (non-blocking)
                    (async () => {
                        try {
                            if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
                                await CollegeWorkingDays.syncWithBackend(API_BASE, dept, year, section, staffCourse);
                            }
                            calendarOverridesLoaded = false;
                            await loadCalendarOverrides();
                            renderCalendarMonth();
                        } catch (bgErr) {
                            console.warn('Calendar refresh error:', bgErr);
                        }
                    })();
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

    // ============================================
    // My Students (Sub-tabs: All Students & OD History)
    // ============================================
    let myStudentsList = [];
    let staffOdHistoryList = [];

    const staffSubtabAllStudents = document.getElementById('staffSubtabAllStudents');
    const staffSubtabOdHistory = document.getElementById('staffSubtabOdHistory');
    const staffSubtabViewAllStudents = document.getElementById('staffSubtabViewAllStudents');
    const staffSubtabViewOdHistory = document.getElementById('staffSubtabViewOdHistory');

    staffSubtabAllStudents?.addEventListener('click', () => {
        staffSubtabAllStudents.classList.add('active');
        staffSubtabOdHistory?.classList.remove('active');
        if (staffSubtabViewAllStudents) staffSubtabViewAllStudents.style.display = 'block';
        if (staffSubtabViewOdHistory) staffSubtabViewOdHistory.style.display = 'none';
        loadMyStudents();
    });

    staffSubtabOdHistory?.addEventListener('click', () => {
        staffSubtabOdHistory.classList.add('active');
        staffSubtabAllStudents?.classList.remove('active');
        if (staffSubtabViewAllStudents) staffSubtabViewAllStudents.style.display = 'none';
        if (staffSubtabViewOdHistory) staffSubtabViewOdHistory.style.display = 'block';
        loadStaffOdHistory();
    });

    async function loadMyStudents() {
        const tbody = document.getElementById('studentsTableBody');
        const sub = document.getElementById('studentsSubtitle');
        const yrDisplay = year ? `${year}${getOrdinal(parseInt(year, 10) || 0)} Year` : 'All Years';
        if (sub) sub.textContent = `Department: ${dept || '-'} | Year: ${yrDisplay} | Section: ${section || 'All'}`;
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="table-empty">Loading students...</td></tr>';

        try {
            const url = `${API_BASE}/api/Student/BySection?department=${encodeURIComponent(dept)}` +
                        `${section ? `&section=${encodeURIComponent(section)}` : ''}&_=${Date.now()}`;
            const res = await authFetch(url, { cache: 'no-store' });
            if (!res.ok) {
                if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="table-empty">Failed to load students.</td></tr>';
                showToast('error', 'Failed to load class students.');
                return;
            }
            myStudentsList = await res.json();
            setEl('studentsCount', myStudentsList.length);
            setEl('sectionTotalBadge', 'Total: ' + myStudentsList.length);
            setEl('sectionCount', 'Total: ' + myStudentsList.length);
            renderMyStudents(myStudentsList);
        } catch (err) {
            console.error(err);
            if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="table-empty">Error loading students.</td></tr>';
            showToast('error', 'Network error while loading students.');
        }
    }

    function renderMyStudents(list) {
        const tbody = document.getElementById('studentsTableBody');
        if (!tbody) return;
        if (!list || !list.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="table-empty">No students found for your section.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(s => {
            const id = s.studentId ?? s.StudentId;
            const active = (s.isActive ?? s.IsActive) !== false;
            const reg = s.registerNumber ?? s.RegisterNumber ?? '';
            const statusBadge = active
                ? `<span class="badge-active" id="badge-status-${id}">Active</span>`
                : `<span class="badge-deactivated" id="badge-status-${id}">Deactivated</span>`;

            return `
            <tr data-student-row="${id}">
                <td style="font-weight:600;color:var(--text-primary, #f1f5f9);">${escHtml(s.name ?? s.Name)}</td>
                <td><span class="reg-badge">${escHtml(reg)}</span></td>
                <td>${escHtml(s.year ?? s.Year ?? '-')}</td>
                <td>${escHtml(s.section ?? s.Section ?? '-')}</td>
                <td>${escHtml(s.email ?? s.Email ?? '-')}</td>
                <td>${statusBadge}</td>
                <td>
                    <label class="switch-toggle" title="${active ? 'Deactivate student account' : 'Activate student account'}">
                        <input type="checkbox" ${active ? 'checked' : ''} data-student-id="${id}" class="student-status-toggle">
                        <span class="switch-slider"></span>
                    </label>
                </td>
            </tr>`;
        }).join('');
    }

    // ── OD History Sub-tab for Staff ──
    async function loadStaffOdHistory() {
        const tbody = document.getElementById('staffOdHistoryTableBody');
        const sub = document.getElementById('staffOdHistorySubtitle');
        if (sub) sub.textContent = `Department: ${dept || 'All'} | Section: ${section || 'All'}`;
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="table-empty">Loading OD history...</td></tr>';

        try {
            const url = `${API_BASE}/api/Student/OdHistory?department=${encodeURIComponent(dept || '')}` +
                        `${section ? `&section=${encodeURIComponent(section)}` : ''}&_=${Date.now()}`;
            const res = await authFetch(url, { cache: 'no-store' });
            if (!res.ok) {
                if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="table-empty">Failed to load OD history.</td></tr>';
                showToast('error', 'Failed to load OD history.');
                return;
            }
            staffOdHistoryList = await res.json();
            renderStaffOdHistory(staffOdHistoryList);
        } catch (err) {
            console.error(err);
            staffOdHistoryList = [];
            if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="table-empty">Error loading OD history.</td></tr>';
            showToast('error', 'Network error while loading OD history.');
        }
    }

    function renderStaffOdHistory(list) {
        const tbody = document.getElementById('staffOdHistoryTableBody');
        if (!tbody) return;
        if (!list || !list.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="table-empty">No OD history found.</td></tr>';
            return;
        }
        tbody.innerHTML = list.map(s => {
            const total = s.totalOdCount ?? s.TotalOdCount ?? 0;
            const approved = s.approvedCount ?? s.ApprovedCount ?? 0;
            const rejected = s.rejectedCount ?? s.RejectedCount ?? 0;
            return `
            <tr>
                <td style="font-weight:600;color:var(--text-primary, #f1f5f9);">${escHtml(s.studentName ?? s.StudentName ?? s.name ?? s.Name)}</td>
                <td><span class="reg-badge">${escHtml(s.registerNumber ?? s.RegisterNumber)}</span></td>
                <td>${escHtml(s.class ?? s.Class ?? s.department ?? s.Department ?? '-')}</td>
                <td>${escHtml(s.section ?? s.Section ?? '-')}</td>
                <td>${escHtml(s.year ?? s.Year ?? '-')}</td>
                <td style="text-align:center"><span class="od-count-badge od-count-total">${total}</span></td>
                <td style="text-align:center"><span class="od-count-badge od-count-approved">${approved}</span></td>
                <td style="text-align:center"><span class="od-count-badge od-count-rejected">${rejected}</span></td>
            </tr>`;
        }).join('');
    }

    document.getElementById('staffOdHistorySearch')?.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        if (!q) { renderStaffOdHistory(staffOdHistoryList); return; }
        renderStaffOdHistory(staffOdHistoryList.filter(s =>
            (s.studentName ?? s.StudentName ?? s.name ?? s.Name ?? '').toLowerCase().includes(q) ||
            (s.registerNumber ?? s.RegisterNumber ?? '').toLowerCase().includes(q) ||
            (s.class ?? s.Class ?? s.department ?? s.Department ?? '').toLowerCase().includes(q) ||
            (s.section ?? s.Section ?? '').toLowerCase().includes(q)
        ));
    });

    document.getElementById('staffOdHistoryRefreshBtn')?.addEventListener('click', () => {
        loadStaffOdHistory();
    });

    document.getElementById('studentsSearch')?.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        if (!q) { renderMyStudents(myStudentsList); return; }
        renderMyStudents(myStudentsList.filter(s =>
            (s.name ?? s.Name ?? '').toLowerCase().includes(q) ||
            (s.registerNumber ?? s.RegisterNumber ?? '').toLowerCase().includes(q) ||
            (s.email ?? s.Email ?? '').toLowerCase().includes(q)
        ));
    });

    document.getElementById('studentsRefreshBtn')?.addEventListener('click', () => {
        loadMyStudents();
    });

    document.getElementById('studentsTableBody')?.addEventListener('change', async (e) => {
        if (!e.target.classList.contains('student-status-toggle')) return;
        const checkbox = e.target;
        const studentId = checkbox.dataset.studentId;
        const previousChecked = !checkbox.checked;
        checkbox.disabled = true;

        try {
            const res = await authFetch(`${API_BASE}/api/Student/${studentId}/ToggleStatus?staffId=${facultyId}`, {
                method: 'PUT'
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                checkbox.checked = previousChecked;
                showToast('error', errData.message || 'Failed to update student status.');
                return;
            }
            const data = await res.json();
            const newStatus = data.isActive;
            checkbox.checked = newStatus;

            // Update in myStudentsList array
            const student = myStudentsList.find(s => String(s.studentId ?? s.StudentId) === String(studentId));
            if (student) {
                student.isActive = newStatus;
                student.IsActive = newStatus;
            }

            const badge = document.getElementById(`badge-status-${studentId}`);
            if (badge) {
                badge.className = newStatus ? 'badge-active' : 'badge-deactivated';
                badge.textContent = newStatus ? 'Active' : 'Deactivated';
            }
            checkbox.closest('.switch-toggle').title = newStatus ? 'Deactivate student account' : 'Activate student account';
            showToast('success', data.message || (newStatus ? 'Student activated.' : 'Student deactivated.'));
        } catch (err) {
            console.error(err);
            checkbox.checked = previousChecked;
            showToast('error', 'Network error while updating student status.');
        } finally {
            checkbox.disabled = false;
        }
    });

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
        if (document.getElementById('analyticsView')?.style.display !== 'none') {
            loadAnalytics();
        }
    });

    await syncStaffProfile();
    await Promise.all([
        loadODs(),
        loadStudentLookup()
    ]);
    initReportSearch();
});
