const API_BASE = 'https://od-application-backend.onrender.com';

// Register number → student name lookup, used to show real names next to
// register numbers in the Group Members list (group OD data only ever
// carries register numbers for non-applicant members).
let studentNameLookup = {};
async function loadStudentNameLookup() {
    try {
        const res = await authFetch(`${API_BASE}/api/Student`);
        if (!res.ok) return;
        const students = await res.json();
        students.forEach(s => {
            const reg = (s.registerNumber || s.RegisterNumber || '').trim().toLowerCase();
            if (reg) studentNameLookup[reg] = s.name || s.Name || '';
        });
        if (window.setStudentNameLookup) {
            window.setStudentNameLookup(studentNameLookup);
        }
    } catch (err) {
        console.error('Failed to load student name lookup:', err);
    }
}

let activeEventsList = [];
let competitionTypesList = [];

function populateCompetitionTypeDropdown(selectId, selectedVal) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const prev = selectedVal !== undefined ? selectedVal : sel.value;
    let html = `<option value="" disabled selected hidden>Select competition type...</option>`;
    competitionTypesList.forEach(ct => {
        const name = (ct.name || ct.Name || '').trim();
        const id = ct.id ?? ct.Id ?? '';
        if (name) {
            html += `<option value="${escapeHtml(name)}" data-ctid="${id}">${escapeHtml(name)}</option>`;
        }
    });
    if (!competitionTypesList.some(ct => (ct.name || ct.Name || '').trim().toLowerCase() === 'other')) {
        html += `<option value="Other" data-ctid="">Other</option>`;
    }
    sel.innerHTML = html;
    if (prev) sel.value = prev;
}

async function loadCompetitionTypes() {
    try {
        const res = await authFetch(`${API_BASE}/api/Settings/CompetitionTypes?_=${Date.now()}`);
        competitionTypesList = res.ok ? await res.json() : [];
    } catch { competitionTypesList = []; }

    populateCompetitionTypeDropdown('competitionType');
    populateCompetitionTypeDropdown('groupCompetitionType');
    populateCompetitionTypeDropdown('editGroupCompetitionType');
}

function applyCompetitionTypeForEvent(eventVal, compSelectId) {
    const compSel = document.getElementById(compSelectId);
    if (!compSel) return;

    if (eventVal === '__other__') {
        const otherOpt = Array.from(compSel.options).find(o => o.value.toLowerCase() === 'other');
        if (otherOpt) compSel.value = otherOpt.value;
        return;
    }

    if (eventVal && eventVal.trim()) {
        const ev = activeEventsList.find(e =>
            (e.eventName || e.EventName || '').trim().toLowerCase() === eventVal.trim().toLowerCase()
        );
        if (ev) {
            const ctId = ev.competitionTypeId ?? ev.CompetitionTypeId;
            const ctName = (ev.competitionTypeName || ev.CompetitionTypeName || ev.competitionType || ev.CompetitionType || '').trim();
            let matchedOpt = null;
            if (ctId) {
                matchedOpt = Array.from(compSel.options).find(o => String(o.dataset?.ctid || '') === String(ctId));
            }
            if (!matchedOpt && ctName) {
                matchedOpt = Array.from(compSel.options).find(o => o.value.toLowerCase() === ctName.toLowerCase());
            }
            if (matchedOpt) compSel.value = matchedOpt.value;
        }
    }
}

function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function escHtml(s) {
    const d = document.createElement('div');
    d.textContent = s ?? '';
    return d.innerHTML;
}

function populateCollegesForEvent(eventName, selectId) {
    const sel = document.getElementById(selectId);
    if (!sel) return;

    let colleges = [];
    if (eventName && eventName.trim() && eventName !== '__other__') {
        const matching = activeEventsList.filter(ev =>
            (ev.eventName || ev.EventName || '').trim().toLowerCase() === eventName.trim().toLowerCase()
        );
        matching.forEach(ev => {
            const c = (ev.collegeName || ev.CollegeName || '').trim();
            if (c && !colleges.some(e => e.toLowerCase() === c.toLowerCase())) colleges.push(c);
        });
    }
    if (colleges.length === 0) {
        activeEventsList.forEach(ev => {
            const c = (ev.collegeName || ev.CollegeName || '').trim();
            if (c && !colleges.some(e => e.toLowerCase() === c.toLowerCase())) colleges.push(c);
        });
    }

    let html = `<option value="" disabled selected hidden>Select college / industry name...</option>`;
    colleges.forEach(c => { html += `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`; });
    html += `<option value="__other__">Other</option>`;
    sel.innerHTML = html;
    sel.value = '';

    // Auto-select if only one college matches the chosen event
    if (eventName && eventName.trim() && eventName !== '__other__' && colleges.length === 1) {
        sel.value = colleges[0];
    }
}

async function loadActiveEvents() {
    try {
        const res = await fetch(`${API_BASE}/api/Events/Active?_=${Date.now()}`);
        activeEventsList = res.ok ? await res.json() : [];
    } catch { activeEventsList = []; }

    const uniqueNames = [];
    activeEventsList.forEach(ev => {
        const n = (ev.eventName || ev.EventName || '').trim();
        if (n && !uniqueNames.some(x => x.toLowerCase() === n.toLowerCase())) uniqueNames.push(n);
    });

    let optHtml = `<option value="" disabled selected hidden>Select event name...</option>`;
    uniqueNames.forEach(n => { optHtml += `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`; });
    optHtml += `<option value="__other__">Other</option>`;

    const soloSel = document.getElementById('eventName');
    const grpSel  = document.getElementById('groupEventName');
    if (soloSel) soloSel.innerHTML = optHtml;
    if (grpSel)  grpSel.innerHTML  = optHtml;

    populateCollegesForEvent('', 'collegeName');
    populateCollegesForEvent('', 'groupCollegeName');
}

async function checkSoloMissingCertificates() {
    const reg = (localStorage.getItem('registerNumber') || '').trim();
    const bannerEl = document.getElementById('soloMissingCertBanner');
    if (!bannerEl || !reg) return;
    try {
        const res = await fetch(`${API_BASE}/api/OdApply/CheckMissingCertificates?registerNumbers=${encodeURIComponent(reg)}&_=${Date.now()}`);
        if (res.ok) {
            const missing = await res.json();
            if (missing && missing.length > 0) {
                bannerEl.innerHTML = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missing, false, 1) : '';
            } else {
                bannerEl.innerHTML = '';
            }
        }
    } catch (err) {
        console.error('Check solo missing certs error:', err);
    }
}

async function checkGroupMissingCertificates() {
    const myReg = (localStorage.getItem('registerNumber') || '').trim();
    const bannerEl = document.getElementById('groupMissingCertBanner');
    if (!bannerEl) return;

    const allRegs = [];
    if (myReg) allRegs.push(myReg);
    if (Array.isArray(window.groupMemberList)) {
        window.groupMemberList.forEach(m => {
            const r = (typeof m === 'string' ? m : (m.regNo || m.registerNumber || m.RegisterNumber || '')).trim();
            if (r && !allRegs.some(x => x.toLowerCase() === r.toLowerCase())) {
                allRegs.push(r);
            }
        });
    }

    if (allRegs.length === 0) {
        bannerEl.innerHTML = '';
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/api/OdApply/CheckMissingCertificates?registerNumbers=${encodeURIComponent(allRegs.join(','))}&_=${Date.now()}`);
        if (res.ok) {
            const missing = await res.json();
            if (missing && missing.length > 0) {
                bannerEl.innerHTML = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missing, true, allRegs.length) : '';
            } else {
                bannerEl.innerHTML = '';
            }
        }
    } catch (err) {
        console.error('Check group missing certs error:', err);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    // ── Instant profile render from login handoff ──
    function renderCachedStudentProfile() {
        try {
            const name  = localStorage.getItem('userName')       || '';
            const dept  = localStorage.getItem('userDept')       || '';
            const sect  = localStorage.getItem('userSection')    || '';
            const regNo = localStorage.getItem('registerNumber') || '';
            const yr    = localStorage.getItem('userYear')       || '';
            const sem   = localStorage.getItem('userSemester')   || '';
            const dob   = localStorage.getItem('userDob')        || '';
            const email = localStorage.getItem('userEmail')      || '';

            if (name)  setEl('studentName', name);
            if (dept)  setEl('studentDept', sect ? `${dept} • Section ${sect}` : dept);
            if (regNo) setEl('studentRollNo', regNo);
            if (yr || sem) setEl('studentYear', `Year ${yr || '-'} / Sem ${sem || '-'}`);
            if (email) setEl('studentEmail', email);
            const cachedCat = localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '';
            if (cachedCat) setEl('studentCategory', cachedCat);

            const dobEl = document.getElementById('studentDOB');
            if (dobEl && dob) {
                try {
                    const d = new Date(dob);
                    dobEl.textContent = isNaN(d.getTime()) ? dob : d.toLocaleDateString('en-GB');
                } catch { dobEl.textContent = dob; }
            }

            const avatar = document.getElementById('studentAvatar');
            if (avatar && name) {
                const sp = avatar.querySelector('span');
                if (sp) sp.textContent = name.charAt(0).toUpperCase();
            }
        } catch (e) {}
    }

    // Hydrate immediately
    renderCachedStudentProfile();

    // ── Guard: must be logged in ──
    const studentId = localStorage.getItem('studentId');
    if (!studentId || !getAuthToken()) { window.location.href = 'index.html'; return; }

    const parsedStudentId = parseInt(studentId, 10);
    if (isNaN(parsedStudentId)) {
        console.error('Invalid studentId in localStorage:', studentId);
        window.location.href = 'index.html';
        return;
    }

    // ── Parallelized background data loading ──
    loadStudentNameLookup();
    loadCompetitionTypes();
    loadActiveEvents();

    const myDeptCached = (localStorage.getItem('userDept') || '').trim();
    const myYearCached = (localStorage.getItem('userYear') || '').trim();
    const mySecCached  = (localStorage.getItem('userSection') || '').trim();
    const myCourseCached = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();

    if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
        CollegeWorkingDays.syncWithBackend(API_BASE, myDeptCached, myYearCached, mySecCached, myCourseCached)
            .catch(err => console.warn('Working-days sync error:', err));
    }

    checkSoloMissingCertificates();
    checkGroupMissingCertificates();

    // Background authoritative profile refresh
    try {
        const res = await authFetch(`${API_BASE}/api/Student/${parsedStudentId}`);
        if (res.ok) {
            const s = await res.json();
            const name  = s.name           || s.Name           || '';
            const dept  = s.department     || s.Department     || '';
            const sect  = s.section        || s.Section        || '';
            const regNo = s.registerNumber || s.RegisterNumber || '';
            const yr    = s.year           || s.Year           || '';
            const sem   = s.semester       || s.Semester       || '';
            const dob   = s.dob            || s.Dob            || s.DOB || '';
            const email = s.email          || s.Email          || localStorage.getItem('userEmail') || '';

            setEl('studentName',   name);
            setEl('studentDept',   sect ? `${dept} • Section ${sect}` : dept);
            setEl('studentRollNo', regNo);
            setEl('studentYear',   `Year ${yr} / Sem ${sem}`);
            setEl('studentEmail',  email || '-');
            const cat = s.category || s.Category || '';
            setEl('studentCategory', cat || 'UG');

            const dobEl = document.getElementById('studentDOB');
            if (dobEl && dob) {
                try {
                    const d = new Date(dob);
                    dobEl.textContent = isNaN(d.getTime()) ? dob : d.toLocaleDateString('en-GB');
                } catch { dobEl.textContent = dob; }
            }

            const avatar = document.getElementById('studentAvatar');
            if (avatar && name) {
                const sp = avatar.querySelector('span');
                if (sp) sp.textContent = name.charAt(0).toUpperCase();
            }

            localStorage.setItem('userName',       name);
            localStorage.setItem('registerNumber', regNo);
            localStorage.setItem('userDept',       dept);
            localStorage.setItem('userSection',    sect);
            localStorage.setItem('userYear',       yr ? yr.toString() : '');
            localStorage.setItem('userSemester',   sem ? sem.toString() : '');
            localStorage.setItem('userCategory',   s.category || s.Category || 'UG');
            localStorage.setItem('userCourse',     s.course || s.Course || 'B.Sc Computer Science');
            if (email) localStorage.setItem('userEmail', email);
        }
    } catch (err) { console.error('Student background refresh error:', err); }

    // ============================================
    // Working-days-only helpers
    // OD can only be applied for dates that are on the college's
    // published working-days calendar (see working-days.js, generated
    // from the college_working_days.xlsx sheet). Holidays, weekends,
    // and any date outside the published semester period are blocked
    // on date pick, and the day count only counts actual working days.
    // ============================================

    const workingDaysCalendar = (typeof CollegeWorkingDays !== 'undefined') ? CollegeWorkingDays : null;

    const todayStr = new Date().toISOString().slice(0, 10);
    ['fromDate', 'toDate', 'groupFromDate', 'groupToDate'].forEach(id => {
        const el = document.getElementById(id);
        if (el && workingDaysCalendar) {
            el.min = todayStr > workingDaysCalendar.minDate ? todayStr : workingDaysCalendar.minDate;
            el.max = workingDaysCalendar.maxDate;
        }
    });

    // Set of user-confirmed non-working/Saturday dates (by input id + date)
    window.confirmedNonWorkingDates = window.confirmedNonWorkingDates || new Set();

    function showSaturdayConfirmModal(dateStr, dayName, onConfirm, onCancel) {
        const modal = document.getElementById('saturdayConfirmModal');
        const title = document.getElementById('saturdayModalTitle');
        const msg = document.getElementById('saturdayModalMsg');
        const confirmBtn = document.getElementById('saturdayModalConfirmBtn');
        const skipBtn = document.getElementById('saturdayModalSkipBtn');

        // Look up special day entries for this date scoped to student department/year/section/category
        const dept = (localStorage.getItem('userDept') || '').trim();
        const year = (localStorage.getItem('userYear') || '').trim();
        const section = (localStorage.getItem('userSection') || '').trim();
        const category = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();

        let specialLines = [];
        if (typeof CollegeWorkingDays !== 'undefined') {
            const allDateSpecials = CollegeWorkingDays.getSpecialDaysForDate
                ? CollegeWorkingDays.getSpecialDaysForDate(dateStr, dept, year, section, category)
                : [];

            if (allDateSpecials.length > 0) {
                allDateSpecials.forEach(s => {
                    const labelType = s.dayType === 'Examination' ? 'Examination' : 'Holiday';
                    const nameLabel = s.name || s.dayType || labelType;
                    specialLines.push(`${labelType}: ${nameLabel}`);
                });
            } else {
                const single = CollegeWorkingDays.getSpecialDay ? CollegeWorkingDays.getSpecialDay(dateStr, dept, year, section, category) : null;
                if (single && (single.name || single.dayType)) {
                    const labelType = single.dayType === 'Examination' ? 'Examination' : 'Holiday';
                    const nameLabel = single.name || single.dayType || labelType;
                    specialLines.push(`${labelType}: ${nameLabel}`);
                }
            }
        }

        let messageText = `The selected date (${dateStr} - ${dayName}) falls on a non-working day.`;
        if (specialLines.length > 0) {
            messageText += `\n\n${specialLines.join('\n')}`;
        }
        messageText += `\n\nDo you want to include ${dayName} in your OD application?`;

        if (!modal) {
            if (confirm(messageText)) {
                if (onConfirm) onConfirm();
            } else {
                if (onCancel) onCancel();
            }
            return;
        }

        if (title) title.textContent = specialLines.length > 0 ? `Special Date Selected` : `${dayName} Selected`;
        if (msg) msg.textContent = messageText;
        if (confirmBtn) confirmBtn.textContent = `Yes, Include ${dayName}`;
        if (skipBtn) skipBtn.textContent = `Skip / Clear`;

        modal.style.display = 'flex';

        const cleanUp = () => {
            modal.style.display = 'none';
            if (confirmBtn) confirmBtn.onclick = null;
            if (skipBtn) skipBtn.onclick = null;
        };

        if (confirmBtn) {
            confirmBtn.onclick = () => {
                cleanUp();
                if (onConfirm) onConfirm();
            };
        }

        if (skipBtn) {
            skipBtn.onclick = () => {
                cleanUp();
                if (onCancel) onCancel();
            };
        }
    }

    function formatLocalDate(d) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    /** true if the given YYYY-MM-DD date string is Saturday, Sunday, or a college non-working day */
    function isWeekend(dateStr) {
        if (!dateStr) return false;
        try {
            const [y, m, d] = dateStr.split('-').map(Number);
            const dateObj = new Date(y, m - 1, d);
            const day = dateObj.getDay();
            // 6 = Saturday, 0 = Sunday
            if (day === 6 || day === 0) return true;
            if (workingDaysCalendar && typeof workingDaysCalendar.isWorkingDay === 'function') {
                return !workingDaysCalendar.isWorkingDay(dateStr);
            }
        } catch (e) {
            console.warn('isWeekend check error:', e);
        }
        return false;
    }

    /** counts working days (inclusive) between two YYYY-MM-DD strings, including confirmed weekend overrides */
    function countWorkingDays(fromStr, toStr) {
        if (!fromStr || !toStr || fromStr > toStr) return 0;
        let count = 0;
        try {
            const [fy, fm, fd] = fromStr.split('-').map(Number);
            const [ty, tm, td] = toStr.split('-').map(Number);
            const cur = new Date(fy, fm - 1, fd);
            const end = new Date(ty, tm - 1, td);

            while (cur <= end) {
                const day = cur.getDay(); // 0 = Sunday, 6 = Saturday
                const curStr = formatLocalDate(cur);
                const isConfirmed = Array.from(window.confirmedNonWorkingDates || []).some(k => k.endsWith(`_${curStr}`));

                if (day !== 0 && day !== 6) {
                    // Monday to Friday: working day unless specifically marked as holiday in calendar AND not confirmed
                    if (!workingDaysCalendar || workingDaysCalendar.isWorkingDay(curStr) || isConfirmed) {
                        count++;
                    }
                } else if (day === 6) {
                    // Saturday: if user included/confirmed Saturday, add +1 to working days
                    if (isConfirmed || (workingDaysCalendar && workingDaysCalendar.isWorkingDay(curStr))) {
                        count++;
                    }
                } else if (day === 0) {
                    // Sunday: only if user explicitly confirmed it
                    if (isConfirmed) {
                        count++;
                    }
                }
                cur.setDate(cur.getDate() + 1);
            }
        } catch (e) {
            console.warn('countWorkingDays error:', e);
        }

        return Math.max(1, count > 0 ? count : 1);
    }

    /**
     * Guards a date input against non-working-day selection.
     * If the picked date is a holiday or Saturday/weekend, shows an interactive
     * alert modal asking if the user wants to include it.
     * If the picked date is Sunday, it is strictly invalid and rejected immediately.
     */
    function guardWeekendInput(inputEl, errorElId, label, onDone) {
        if (!inputEl) return true;
        const val = inputEl.value;
        const isFrom = inputEl.id.toLowerCase().includes('from');

        if (!val) {
            Array.from(window.confirmedNonWorkingDates || []).forEach(k => {
                if (k.startsWith(`${inputEl.id}_`)) window.confirmedNonWorkingDates.delete(k);
            });
            clearFieldError(inputEl, errorElId);
            if (onDone) onDone();
            return true;
        }

        const dateKey = `${inputEl.id}_${val}`;
        Array.from(window.confirmedNonWorkingDates || []).forEach(k => {
            if (k.startsWith(`${inputEl.id}_`) && k !== dateKey) {
                window.confirmedNonWorkingDates.delete(k);
            }
        });

        const d = new Date(val + 'T00:00:00');
        const day = isNaN(d.getDay()) ? -1 : d.getDay();
        const isSat = day === 6;
        const isSun = day === 0;

        if (isSun) {
            const sundayMsg = isFrom ? 'Sunday cannot be chosen as from date' : 'Sunday cannot be chosen as to date';
            showFieldError(inputEl, errorElId, sundayMsg);
            if (onDone) onDone();
            return false;
        }

        const isNonWorking = isWeekend(val);

        if ((isSat || isNonWorking) && !window.confirmedNonWorkingDates.has(dateKey)) {
            const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            const dayName = isSat ? 'Saturday' : (day >= 0 ? dayNames[day] : 'Non-working Day');

            showSaturdayConfirmModal(val, dayName,
                () => {
                    // User confirmed — include this specific date only
                    window.confirmedNonWorkingDates.add(dateKey);
                    clearFieldError(inputEl, errorElId);
                    showToast('success', `Included ${dayName} (${val}) in OD request.`);
                    if (onDone) onDone();
                },
                () => {
                    // User chose to skip — clear the field and remove any confirmed keys
                    inputEl.value = '';
                    window.confirmedNonWorkingDates.delete(dateKey);
                    clearFieldError(inputEl, errorElId);
                    showToast('info', `Skipped ${dayName} (${val}).`);
                    if (onDone) onDone();
                }
            );
            return false;
        }

        clearFieldError(inputEl, errorElId);
        if (onDone) onDone();
        return true;
    }

    function showFieldError(inputEl, errorElId, msg) {
        const group = inputEl.closest('.input-group');
        if (group) group.classList.add('error');
        const errEl = document.getElementById(errorElId);
        if (errEl) errEl.textContent = msg;
    }

    function clearFieldError(inputEl, errorElId) {
        const group = inputEl.closest('.input-group');
        if (group) group.classList.remove('error');
        const errEl = document.getElementById(errorElId);
        if (errEl) errEl.textContent = '';
    }

    // ── Auto-calculate days (solo OD) ──
    const fromEl = document.getElementById('fromDate');
    const toEl   = document.getElementById('toDate');
    const daysEl = document.getElementById('numberOfDays');
    const startTimeEl = document.getElementById('startTime');
    const endTimeEl   = document.getElementById('endTime');

    // Convert HH:MM string to total minutes
    function timeToMinutes(t) {
        if (!t) return null;
        const [h, m] = t.split(':').map(Number);
        return h * 60 + m;
    }

    // Format HH:MM (24-hr) to 12-hr AM/PM string
    function formatTime12h(t) {
        if (!t) return '-';
        const [h, m] = t.split(':').map(Number);
        const ampm = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `${h12}:${String(m).padStart(2,'0')} ${ampm}`;
    }

    function buildDaysText(days, startTime, endTime) {
        if (!days || days <= 0) return '1 working day';
        const label = days === 1 ? 'working day' : 'working days';
        const sMin = timeToMinutes(startTime);
        const eMin = timeToMinutes(endTime);
        if (sMin !== null && eMin !== null && eMin > sMin) {
            const diffH = (eMin - sMin) / 60;
            const hoursLabel = diffH % 1 === 0 ? `${diffH} working hours` : `${diffH.toFixed(1)} working hours`;
            return `${days} ${label} (${hoursLabel}/day)`;
        }
        return `${days} ${label}`;
    }

    function calcDays() {
        if (!fromEl || !toEl) return;
        const fromVal = fromEl.value;
        const toVal = toEl.value;

        // Check Sunday on both
        if (fromVal) {
            const dFrom = new Date(fromVal + 'T00:00:00');
            if (dFrom.getDay() === 0) {
                showFieldError(fromEl, 'fromDate-error', 'Sunday cannot be chosen as from date');
                if (daysEl) daysEl.value = '';
                return;
            }
        }
        if (toVal) {
            const dTo = new Date(toVal + 'T00:00:00');
            if (dTo.getDay() === 0) {
                showFieldError(toEl, 'toDate-error', 'Sunday cannot be chosen as to date');
                if (daysEl) daysEl.value = '';
                return;
            }
        }

        if (fromVal && toVal) {
            if (toVal < fromVal) {
                showFieldError(toEl, 'toDate-error', 'To date cannot be before from date');
                if (daysEl) daysEl.value = '';
                return;
            } else {
                const toErr = document.getElementById('toDate-error');
                if (toErr && toErr.textContent === 'To date cannot be before from date') {
                    clearFieldError(toEl, 'toDate-error');
                }
            }

            const d = countWorkingDays(fromVal, toVal);
            if (daysEl) {
                daysEl.value = buildDaysText(d, startTimeEl?.value, endTimeEl?.value);
            }
            // Warn if any special days (Holiday/Examination) fall in the range
            if (!_specialDayWarningAcknowledged) {
                checkAndWarnSpecialDays(fromVal, toVal, fromEl, toEl, daysEl, () => { _specialDayWarningAcknowledged = true; }, () => { _specialDayWarningAcknowledged = false; });
            }
        } else {
            if (daysEl) daysEl.value = '';
        }
    }

    // ── Special-day warning for OD date range (Solo & Group) ──
    let _specialDayWarningAcknowledged = false;
    let _groupSpecialDayWarningAcknowledged = false;

    function checkAndWarnSpecialDays(fromVal, toVal, fromInput, toInput, daysInput, onConfirm, onEdit) {
        if (!fromVal || !toVal) return;
        if (typeof CollegeWorkingDays === 'undefined' || !CollegeWorkingDays.getSpecialDaysInRange) return;
        const myDept = (localStorage.getItem('userDept') || '').trim();
        const myYear = (localStorage.getItem('userYear') || '').trim();
        const mySec  = (localStorage.getItem('userSection') || '').trim();
        const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
        const specials = CollegeWorkingDays.getSpecialDaysInRange(fromVal, toVal, myDept, myYear, mySec, myCourse);
        if (!specials || specials.length === 0) return;

        // Remove any existing warning overlay
        document.querySelectorAll('.special-day-warning-overlay').forEach(el => el.remove());

        const overlay = document.createElement('div');
        overlay.className = 'special-day-warning-overlay';
        overlay.style.zIndex = '10100';

        const isMulti = specials.length > 1;
        const headerTitle = isMulti ? 'Special Dates Detected' : 'Special Date Detected';

        let listHtml = '';
        if (isMulti) {
            listHtml = `
                <div style="margin: 12px 0 16px; display: flex; flex-direction: column; gap: 8px; text-align: left;">
                    ${specials.map(s => {
                        const [y, m, d] = s.date.split('-');
                        const formattedDate = `${d}-${m}-${y}`;
                        const typeLabel = s.dayType === 'Holiday' ? 'Holiday' : 'Examination';
                        const nameLabel = s.name || s.dayType;
                        const badgeColor = s.dayType === 'Holiday' ? '#f97316' : '#10b981';
                        return `
                            <div style="padding: 10px 14px; background: rgba(255,255,255,0.04); border-radius: 8px; border-left: 3px solid ${badgeColor};">
                                <div style="font-size: 0.92rem; font-weight: 700; color: var(--text-primary, #f8fafc);">
                                    ${formattedDate} — <span style="color:${badgeColor}">${escHtml(typeLabel)}</span> — <span>${escHtml(nameLabel)}</span>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        } else {
            const s = specials[0];
            const [y, m, d] = s.date.split('-');
            const formattedDate = `${d}-${m}-${y}`;
            const typeLabel = s.dayType === 'Holiday' ? 'Holiday' : 'Examination';
            const nameLabel = s.name || s.dayType;
            const typeColor = s.dayType === 'Holiday' ? '#f97316' : '#10b981';

            listHtml = `
                <div style="margin: 14px 0 18px; padding: 16px; background: rgba(239,68,68,0.06); border-radius: 12px; border: 1px solid rgba(239,68,68,0.2); text-align: center;">
                    <div style="font-size: 1.1rem; font-weight: 700; color: var(--text-primary, #f8fafc); margin-bottom: 4px;">
                        ${formattedDate}
                    </div>
                    <div style="font-size: 0.95rem; font-weight: 600; color: ${typeColor}; margin-bottom: 4px;">
                        ${escHtml(typeLabel)}
                    </div>
                    <div style="font-size: 1rem; font-weight: 700; color: var(--text-primary, #f8fafc);">
                        ${escHtml(nameLabel)}
                    </div>
                </div>
            `;
        }

        overlay.innerHTML = `
            <div class="special-day-warning-modal" style="max-width: 440px; text-align: center; padding: 24px; border-radius: 16px;">
                <h4 style="display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 1.15rem; font-weight: 700; margin-bottom: 12px; color: #ef4444;">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22">
                        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                        <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                    </svg>
                    ${headerTitle}
                </h4>
                ${listHtml}
                <div class="sdw-actions" style="display: flex; gap: 10px; justify-content: center; margin-top: 14px;">
                    <button type="button" class="btn-primary sdw-btn-confirm" id="sdwIncludeBtn" style="padding: 9px 18px; border-radius: 8px; font-weight: 600; cursor: pointer;">
                        Include Date(s)
                    </button>
                    <button type="button" class="btn-secondary sdw-btn-edit" id="sdwEditBtn" style="padding: 9px 18px; border-radius: 8px; font-weight: 600; cursor: pointer;">
                        Edit Dates
                    </button>
                </div>
            </div>`;

        document.body.appendChild(overlay);

        document.getElementById('sdwIncludeBtn').onclick = () => {
            overlay.remove();
            if (typeof onConfirm === 'function') onConfirm();
        };

        document.getElementById('sdwEditBtn').onclick = () => {
            overlay.remove();
            if (fromInput) fromInput.value = '';
            if (toInput) toInput.value = '';
            if (daysInput) daysInput.value = '';
            if (typeof onEdit === 'function') onEdit();
            if (fromInput) fromInput.focus();
        };
    }

    if (fromEl) {
        fromEl.addEventListener('change', () => { _specialDayWarningAcknowledged = false; guardWeekendInput(fromEl, 'fromDate-error', 'From Date', calcDays); });
        fromEl.addEventListener('input',  () => { _specialDayWarningAcknowledged = false; guardWeekendInput(fromEl, 'fromDate-error', 'From Date', calcDays); });
    }
    if (toEl) {
        toEl.addEventListener('change', () => { _specialDayWarningAcknowledged = false; guardWeekendInput(toEl, 'toDate-error', 'To Date', calcDays); });
        toEl.addEventListener('input',  () => { _specialDayWarningAcknowledged = false; guardWeekendInput(toEl, 'toDate-error', 'To Date', calcDays); });
    }
    if (startTimeEl) startTimeEl.addEventListener('change', () => { calcDays(); validateTimes(); });
    if (endTimeEl)   endTimeEl.addEventListener('change',   () => { calcDays(); validateTimes(); });

    function validateTimes() {
        const sMin = timeToMinutes(startTimeEl?.value);
        const eMin = timeToMinutes(endTimeEl?.value);
        const errEl = document.getElementById('endTime-error');
        const grp   = document.getElementById('endTime-group');
        if (sMin !== null && eMin !== null && eMin <= sMin) {
            if (errEl) errEl.textContent = 'End Time must be later than Start Time.';
            if (grp)   grp.classList.add('error');
            return false;
        }
        if (errEl) errEl.textContent = '';
        if (grp)   grp.classList.remove('error');
        return true;
    }

    // ── Auto-calculate days (group OD) ──
    const groupFromEl  = document.getElementById('groupFromDate');
    const groupToEl    = document.getElementById('groupToDate');
    const groupDaysEl  = document.getElementById('groupNumberOfDays');
    const grpStartTimeEl = document.getElementById('groupStartTime');
    const grpEndTimeEl   = document.getElementById('groupEndTime');

    function calcGroupDays() {
        if (!groupFromEl || !groupToEl) return;
        const fromVal = groupFromEl.value;
        const toVal = groupToEl.value;

        // Check Sunday on both
        if (fromVal) {
            const dFrom = new Date(fromVal + 'T00:00:00');
            if (dFrom.getDay() === 0) {
                showFieldError(groupFromEl, 'groupFromDate-error', 'Sunday cannot be chosen as from date');
                if (groupDaysEl) groupDaysEl.value = '';
                return;
            }
        }
        if (toVal) {
            const dTo = new Date(toVal + 'T00:00:00');
            if (dTo.getDay() === 0) {
                showFieldError(groupToEl, 'groupToDate-error', 'Sunday cannot be chosen as to date');
                if (groupDaysEl) groupDaysEl.value = '';
                return;
            }
        }

        if (fromVal && toVal) {
            if (toVal < fromVal) {
                showFieldError(groupToEl, 'groupToDate-error', 'To date cannot be before from date');
                if (groupDaysEl) groupDaysEl.value = '';
                return;
            } else {
                const toErr = document.getElementById('groupToDate-error');
                if (toErr && toErr.textContent === 'To date cannot be before from date') {
                    clearFieldError(groupToEl, 'groupToDate-error');
                }
            }

            const d = countWorkingDays(fromVal, toVal);
            if (groupDaysEl) {
                groupDaysEl.value = buildDaysText(d, grpStartTimeEl?.value, grpEndTimeEl?.value);
            }
            if (!_groupSpecialDayWarningAcknowledged) {
                checkAndWarnSpecialDays(fromVal, toVal, groupFromEl, groupToEl, groupDaysEl, () => { _groupSpecialDayWarningAcknowledged = true; }, () => { _groupSpecialDayWarningAcknowledged = false; });
            }
        } else {
            if (groupDaysEl) groupDaysEl.value = '';
        }
    }
    if (groupFromEl) {
        groupFromEl.addEventListener('change', () => { _groupSpecialDayWarningAcknowledged = false; guardWeekendInput(groupFromEl, 'groupFromDate-error', 'From Date', calcGroupDays); });
        groupFromEl.addEventListener('input',  () => { _groupSpecialDayWarningAcknowledged = false; guardWeekendInput(groupFromEl, 'groupFromDate-error', 'From Date', calcGroupDays); });
    }
    if (groupToEl) {
        groupToEl.addEventListener('change', () => { _groupSpecialDayWarningAcknowledged = false; guardWeekendInput(groupToEl, 'groupToDate-error', 'To Date', calcGroupDays); });
        groupToEl.addEventListener('input',  () => { _groupSpecialDayWarningAcknowledged = false; guardWeekendInput(groupToEl, 'groupToDate-error', 'To Date', calcGroupDays); });
    }
    if (grpStartTimeEl) grpStartTimeEl.addEventListener('change', () => { calcGroupDays(); validateGroupTimes(); });
    if (grpEndTimeEl)   grpEndTimeEl.addEventListener('change',   () => { calcGroupDays(); validateGroupTimes(); });

    function validateGroupTimes() {
        const sMin = timeToMinutes(grpStartTimeEl?.value);
        const eMin = timeToMinutes(grpEndTimeEl?.value);
        const errEl = document.getElementById('groupEndTime-error');
        const grp   = document.getElementById('groupEndTime-group');
        if (sMin !== null && eMin !== null && eMin <= sMin) {
            if (errEl) errEl.textContent = 'End Time must be later than Start Time.';
            if (grp)   grp.classList.add('error');
            return false;
        }
        if (errEl) errEl.textContent = '';
        if (grp)   grp.classList.remove('error');
        return true;
    }

    // ── Tab switching ──
    const tabIndicator = document.getElementById('tabIndicator');

    function switchTab(tabId) {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));

        const btn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
        if (btn) btn.classList.add('active');

        const pane = document.getElementById(tabId);
        if (pane) pane.classList.add('active');

        if (tabIndicator) {
            const positions = { 'od-apply': '0%', 'group-od-apply': '100%', 'apply-status': '200%' };
            tabIndicator.style.transform = `translateX(${positions[tabId] ?? '0%'})`;
        }

        if (tabId === 'od-apply') {
            checkSoloMissingCertificates();
        } else if (tabId === 'group-od-apply') {
            checkGroupMissingCertificates();
        } else if (tabId === 'apply-status') {
            loadODStatus();
        }
    }

    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Auto-refresh disabled — data updates via manual refresh button or tab switch

    // ── Force a fresh reload when returning to this page via browser
    //    back/forward cache (bfcache). Without this, the browser can restore
    //    the exact DOM/state from before a certificate upload, making it look
    //    like the upload never happened — the classic trigger for the
    //    "upload certificate shows again / old certificate lost" bug. ──
    window.addEventListener('pageshow', (event) => {
        if (event.persisted && document.getElementById('apply-status')?.classList.contains('active')) {
            loadODStatus();
        }
    });

    // ── Filter & Search controls ──
    function odHasStarted(od) {
        const fromDate = od.FromDate ?? od.fromDate;
        if (!fromDate) return false;
        const from = new Date(fromDate);
        if (isNaN(from.getTime())) return false;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        from.setHours(0, 0, 0, 0);
        return today >= from;
    }

    function filterCards() {
        const statusFilter = (document.getElementById('odStatusSelect')?.value || 'all').toLowerCase();
        const typeFilter   = (document.getElementById('odTypeSelect')?.value || 'all').toLowerCase();
        const q            = (document.getElementById('odSearchInput')?.value || '').trim().toLowerCase();
        const odList       = window.currentOdList || [];

        let visibleCount = 0;
        document.querySelectorAll('.od-status-card').forEach(card => {
            const odId = card.dataset.odid;
            const od = odList.find(o => String(o.OdId ?? o.odId ?? '') === String(odId));
            if (!od) {
                card.style.display = 'none';
                return;
            }

            const myFacultyStatus = getMyFacultyStatus(od);
            const hodStatus = od.HodStatus ?? od.hodStatus ?? 'Pending';
            const iAmRejected = myFacultyStatus === 'Rejected';
            const isGroup = od.IsGroupOd ?? od.isGroupOd ?? false;
            const started = odHasStarted(od);

            // 1. Status filter
            let matchStatus = false;
            if (statusFilter === 'all') {
                matchStatus = true;
            } else if (statusFilter === 'pending') {
                matchStatus = (myFacultyStatus === 'Pending' && !started);
            } else if (statusFilter === 'hod-pending') {
                matchStatus = (myFacultyStatus === 'Approved' && hodStatus === 'Pending' && !started);
            } else if (statusFilter === 'all-approved') {
                matchStatus = (myFacultyStatus === 'Approved' && hodStatus === 'Approved');
            } else if (statusFilter === 'completed') {
                const toDateStr = od.ToDate ?? od.toDate ?? od.FromDate ?? od.fromDate ?? '';
                const isCompleted = isOdCompleted(toDateStr);
                matchStatus = (myFacultyStatus === 'Approved' && hodStatus === 'Approved' && !iAmRejected && isCompleted);
            } else if (statusFilter === 'staff-approved') {
                matchStatus = (myFacultyStatus === 'Approved');
            } else if (statusFilter === 'all-rejected') {
                matchStatus = (iAmRejected || hodStatus === 'Rejected');
            } else if (statusFilter === 'staff-rejected') {
                matchStatus = iAmRejected;
            } else if (statusFilter === 'hod-rejected') {
                matchStatus = (hodStatus === 'Rejected');
            } else if (statusFilter === 'noaction') {
                // No Action: both staff and HOD are still Pending AND the OD's toDate is in the past
                const toDateStr = od.ToDate ?? od.toDate ?? od.FromDate ?? od.fromDate ?? '';
                const toDatePast = toDateStr ? (new Date(toDateStr) < new Date(new Date().toDateString())) : false;
                matchStatus = (myFacultyStatus === 'Pending' && hodStatus === 'Pending' && toDatePast);
            }

            // 2. OD Type filter
            let matchType = false;
            if (typeFilter === 'all') {
                matchType = true;
            } else if (typeFilter === 'individual') {
                matchType = !isGroup;
            } else if (typeFilter === 'group') {
                matchType = isGroup;
            }

            // 3. Search query filter
            let matchQuery = true;
            if (q) {
                const sOdId = String(od.OdId ?? od.odId ?? '').toLowerCase();
                const sEvent = (od.Event ?? od.event ?? '').toLowerCase();
                const sCollege = (od.CollegeIndustry ?? od.collegeIndustry ?? '').toLowerCase();
                const sReason = (od.Reason ?? od.reason ?? '').toLowerCase();
                const sReg = (od.registerNumber ?? od.RegisterNumber ?? '').toLowerCase();
                const sRegs = (od.RegisterNumbers ?? od.registerNumbers ?? '').toLowerCase();
                const sGroup = (od.GroupName ?? od.groupName ?? '').toLowerCase();

                matchQuery = sOdId.includes(q) ||
                    sEvent.includes(q) ||
                    sCollege.includes(q) ||
                    sReason.includes(q) ||
                    sReg.includes(q) ||
                    sRegs.includes(q) ||
                    sGroup.includes(q);
            }

            const isVisible = matchStatus && matchType && matchQuery;
            card.style.display = isVisible ? '' : 'none';
            if (isVisible) visibleCount++;
        });

        const empty = document.getElementById('emptyState');
        let filterEmptyEl = document.getElementById('filterEmptyState');
        if (!filterEmptyEl) {
            filterEmptyEl = document.createElement('div');
            filterEmptyEl.id = 'filterEmptyState';
            filterEmptyEl.style.cssText = 'padding:32px 16px;text-align:center;color:var(--surface-400,#94a3b8);font-size:0.9rem;';
            const list = document.getElementById('statusList');
            if (list && list.parentNode) {
                list.parentNode.insertBefore(filterEmptyEl, list.nextSibling);
            }
        }

        if (odList.length === 0) {
            // No ODs at all — show the "You haven't submitted any" state
            if (empty) empty.style.display = 'flex';
            if (filterEmptyEl) filterEmptyEl.style.display = 'none';
        } else if (visibleCount === 0) {
            // ODs exist but current filter gave 0 results — neutral message
            if (empty) empty.style.display = 'none';
            if (filterEmptyEl) {
                filterEmptyEl.textContent = 'No OD applications available for this filter.';
                filterEmptyEl.style.display = 'block';
            }
        } else {
            // Matching ODs exist
            if (empty) empty.style.display = 'none';
            if (filterEmptyEl) filterEmptyEl.style.display = 'none';
        }
    }

    document.getElementById('odSearchInput')?.addEventListener('input', filterCards);
    document.getElementById('odStatusSelect')?.addEventListener('change', filterCards);
    document.getElementById('odTypeSelect')?.addEventListener('change', filterCards);
    document.getElementById('refreshBtn')?.addEventListener('click', loadODStatus);


    // ── Event selection & custom manual input toggle handlers ──
    const soloEventSel   = document.getElementById('eventName');
    const soloCollegeSel = document.getElementById('collegeName');
    const customEventWrap   = document.getElementById('customEventWrap');
    const customCollegeWrap = document.getElementById('customCollegeWrap');
    const customEventInput   = document.getElementById('customEventInput');
    const customCollegeInput = document.getElementById('customCollegeInput');

    if (soloEventSel) {
        soloEventSel.addEventListener('change', () => {
            const val = soloEventSel.value;
            if (val === '__other__') {
                if (customEventWrap) customEventWrap.style.display = 'block';
                if (customEventInput) customEventInput.focus();
            } else {
                if (customEventWrap) customEventWrap.style.display = 'none';
            }
            populateCollegesForEvent(val, 'collegeName');
            applyCompetitionTypeForEvent(val, 'competitionType');
            if (customCollegeWrap) customCollegeWrap.style.display = 'none';
            if (customCollegeInput) customCollegeInput.value = '';
        });
    }

    if (soloCollegeSel) {
        soloCollegeSel.addEventListener('change', () => {
            const val = soloCollegeSel.value;
            if (val === '__other__') {
                if (customCollegeWrap) customCollegeWrap.style.display = 'block';
                if (customCollegeInput) customCollegeInput.focus();
            } else {
                if (customCollegeWrap) customCollegeWrap.style.display = 'none';
            }
        });
    }

    const grpEventSel   = document.getElementById('groupEventName');
    const grpCollegeSel = document.getElementById('groupCollegeName');
    const grpCustomEventWrap   = document.getElementById('groupCustomEventWrap');
    const grpCustomCollegeWrap = document.getElementById('groupCustomCollegeWrap');
    const grpCustomEventInput   = document.getElementById('groupCustomEventInput');
    const grpCustomCollegeInput = document.getElementById('groupCustomCollegeInput');

    if (grpEventSel) {
        grpEventSel.addEventListener('change', () => {
            const val = grpEventSel.value;
            if (val === '__other__') {
                if (grpCustomEventWrap) grpCustomEventWrap.style.display = 'block';
                if (grpCustomEventInput) grpCustomEventInput.focus();
            } else {
                if (grpCustomEventWrap) grpCustomEventWrap.style.display = 'none';
            }
            populateCollegesForEvent(val, 'groupCollegeName');
            applyCompetitionTypeForEvent(val, 'groupCompetitionType');
            if (grpCustomCollegeWrap) grpCustomCollegeWrap.style.display = 'none';
            if (grpCustomCollegeInput) grpCustomCollegeInput.value = '';
        });
    }

    if (grpCollegeSel) {
        grpCollegeSel.addEventListener('change', () => {
            const val = grpCollegeSel.value;
            if (val === '__other__') {
                if (grpCustomCollegeWrap) grpCustomCollegeWrap.style.display = 'block';
                if (grpCustomCollegeInput) grpCustomCollegeInput.focus();
            } else {
                if (grpCustomCollegeWrap) grpCustomCollegeWrap.style.display = 'none';
            }
        });
    }

    document.getElementById('resetBtn')?.addEventListener('click', () => {
        if (soloEventSel)   { soloEventSel.selectedIndex = 0; }
        if (soloCollegeSel) { populateCollegesForEvent('', 'collegeName'); }
        if (customEventWrap) customEventWrap.style.display = 'none';
        if (customCollegeWrap) customCollegeWrap.style.display = 'none';
        if (customEventInput) customEventInput.value = '';
        if (customCollegeInput) customCollegeInput.value = '';
        if (daysEl) daysEl.value = '';
    });

    document.getElementById('groupResetBtn')?.addEventListener('click', () => {
        if (grpEventSel)   { grpEventSel.selectedIndex = 0; }
        if (grpCollegeSel) { populateCollegesForEvent('', 'groupCollegeName'); }
        if (grpCustomEventWrap) grpCustomEventWrap.style.display = 'none';
        if (grpCustomCollegeWrap) grpCustomCollegeWrap.style.display = 'none';
        if (grpCustomEventInput) grpCustomEventInput.value = '';
        if (grpCustomCollegeInput) grpCustomCollegeInput.value = '';
        if (groupDaysEl) groupDaysEl.value = '';
        window.groupMemberList = [];
        renderMemberList();
    });

    // ── Solo OD Form Submit ──
    document.getElementById('odForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const fromDate = fromEl ? fromEl.value : '';
        const toDate   = toEl   ? toEl.value   : '';
        let event      = soloEventSel?.value?.trim() || '';
        if (event === '__other__') {
            event = customEventInput?.value?.trim() || '';
        }
        let college    = soloCollegeSel?.value?.trim() || '';
        if (college === '__other__') {
            college = customCollegeInput?.value?.trim() || '';
        }
        const reason   = document.getElementById('reason')?.value.trim()      || '';
        const competitionType = document.getElementById('competitionType')?.value || '';
        const startTime = startTimeEl?.value || null;
        const endTime   = endTimeEl?.value   || null;

        if (!fromDate || !toDate || !event || !college || !reason || !competitionType) {
            showToast('error', 'All fields required'); return;
        }
        const dFrom = new Date(fromDate + 'T00:00:00');
        const dTo = new Date(toDate + 'T00:00:00');
        if (dFrom.getDay() === 0) {
            showFieldError(fromEl, 'fromDate-error', 'Sunday cannot be chosen as from date');
            showToast('error', 'Sunday cannot be chosen as from date');
            return;
        }
        if (dTo.getDay() === 0) {
            showFieldError(toEl, 'toDate-error', 'Sunday cannot be chosen as to date');
            showToast('error', 'Sunday cannot be chosen as to date');
            return;
        }
        if (fromDate > toDate) {
            showFieldError(toEl, 'toDate-error', 'To date cannot be before from date');
            showToast('error', 'To date cannot be before from date');
            return;
        }
        // Final guard — check weekends at submit time
        if (isWeekend(fromDate) && !window.confirmedNonWorkingDates.has(`fromDate_${fromDate}`)) {
            guardWeekendInput(fromEl, 'fromDate-error', 'From Date', calcDays);
            return;
        }
        if (isWeekend(toDate) && !window.confirmedNonWorkingDates.has(`toDate_${toDate}`)) {
            guardWeekendInput(toEl, 'toDate-error', 'To Date', calcDays);
            return;
        }
        if (reason.length < 5) {
            showToast('error', 'Reason too short'); return;
        }
        // Validate times if provided
        if (startTime && endTime && !validateTimes()) {
            showToast('error', 'End Time must be later than Start Time.'); return;
        }
        if ((startTime && !endTime) || (!startTime && endTime)) {
            showToast('error', 'Please provide both Start Time and End Time, or leave both empty.'); return;
        }

        const myDept = (localStorage.getItem('userDept') || '').trim();
        const myYear = (localStorage.getItem('userYear') || '').trim();
        const mySec  = (localStorage.getItem('userSection') || '').trim();
        const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
        const specials = (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysInRange)
            ? CollegeWorkingDays.getSpecialDaysInRange(fromDate, toDate, myDept, myYear, mySec, myCourse)
            : [];

        if (specials.length > 0 && !_specialDayWarningAcknowledged) {
            checkAndWarnSpecialDays(fromDate, toDate, fromEl, toEl, daysEl, () => {
                _specialDayWarningAcknowledged = true;
            }, () => {
                _specialDayWarningAcknowledged = false;
            });
            return;
        }

        const days = countWorkingDays(fromDate, toDate);
        if (days <= 0) {
            showToast('error', 'Selected range contains no working days'); return;
        }

        const soloCompSel = document.getElementById('competitionType');
        const soloCompOpt = soloCompSel?.options[soloCompSel.selectedIndex];
        const soloCtIdRaw = soloCompOpt?.dataset?.ctid ? parseInt(soloCompOpt.dataset.ctid, 10) : null;
        const soloIsOtherEvent = (soloEventSel?.value === '__other__') || (!soloCtIdRaw && competitionType.toLowerCase() === 'other');

        const odData = {
            studentId:       parsedStudentId,
            studentName:     localStorage.getItem('userName')       || '',
            registerNumber:  localStorage.getItem('registerNumber') || '',
            department:      localStorage.getItem('userDept')       || '',
            Section:         localStorage.getItem('userSection')    || '',
            fromDate,
            toDate,
            numberOfDays:    days,
            event,
            competitionType,
            competitionTypeId: soloIsOtherEvent ? null : (Number.isFinite(soloCtIdRaw) ? soloCtIdRaw : null),
            isOtherEvent:    soloIsOtherEvent,
            collegeIndustry: college,
            reason,
            startTime:       startTime || null,
            endTime:         endTime   || null
        };

        console.log('Submitting OD:', odData);
        setBtnLoading(true);

        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/OD-Apply`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify(odData)
            });

            if (res.ok) {
                const created = await res.json();
                console.log('OD created successfully:', created);
                showToast('success', 'OD submitted successfully!');
                if (res.headers.get('X-EventCoord-Status') === 'unassigned') {
                    showToast('info', res.headers.get('X-EventCoord-Detail') || 'No Event Coordinator is assigned for this Competition Type in your department. Your Class Staff will review it directly.', 'Notice');
                }
                // The OD itself always saves fine even if the notification
                // email fails (e.g. no matching class teacher, SMTP error) —
                // surface that separately so the student knows to follow up.
                if (res.headers.get('X-Email-Status') === 'failed') {
                    showToast('error', `OD saved, but staff wasn't emailed — ${res.headers.get('X-Email-Detail') || 'unknown error'}. Contact your class teacher directly.`);
                }
                document.getElementById('odForm').reset();
                if (daysEl) daysEl.value = '';
                if (soloEventSel)   soloEventSel.selectedIndex = 0;
                if (soloCollegeSel) populateCollegesForEvent('', 'collegeName');
                if (customEventWrap) customEventWrap.style.display = 'none';
                if (customCollegeWrap) customCollegeWrap.style.display = 'none';
                if (customEventInput) customEventInput.value = '';
                if (customCollegeInput) customCollegeInput.value = '';
                switchTab('apply-status');
            } else {
                const errText = await res.text();
                console.error('Submit failed:', res.status, errText);
                let msg = `Failed to submit OD (${res.status})`;
                try {
                    const parsed = JSON.parse(errText);
                    if (parsed.message) msg = parsed.message;
                    else if (typeof parsed === 'string') msg = parsed;
                } catch {
                    if (errText && errText.length < 150) msg = errText;
                }
                showToast('error', msg);
            }
        } catch (err) {
            console.error('Submit network error:', err);
            showToast('error', 'Network error — check backend is running');
        } finally {
            setBtnLoading(false);
        }
    });

    // ── Group OD Form Submit ──
    document.getElementById('groupOdForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const fromDate = groupFromEl ? groupFromEl.value : '';
        const toDate   = groupToEl   ? groupToEl.value   : '';
        let event      = grpEventSel?.value?.trim() || '';
        if (event === '__other__') {
            event = document.getElementById('groupCustomEventInput')?.value?.trim() || '';
        }
        let college    = grpCollegeSel?.value?.trim() || '';
        if (college === '__other__') {
            college = document.getElementById('groupCustomCollegeInput')?.value?.trim() || '';
        }
        const reason   = document.getElementById('groupReason')?.value.trim()      || '';
        const groupName = document.getElementById('groupName')?.value.trim()       || '';
        const regNumbersRaw = document.getElementById('registerNumbers')?.value.trim() || '';
        const groupCompetitionType = document.getElementById('groupCompetitionType')?.value || '';
        const grpStartTime = grpStartTimeEl?.value || null;
        const grpEndTime   = grpEndTimeEl?.value   || null;

        if (!fromDate || !toDate || !event || !college || !reason || !groupName || !groupCompetitionType) {
            showToast('error', 'All fields required'); return;
        }
        if (!regNumbersRaw || window.groupMemberList.length < 2) {
            showToast('error', 'Add at least 2 group members'); return;
        }
        const grpDFrom = new Date(fromDate + 'T00:00:00');
        const grpDTo = new Date(toDate + 'T00:00:00');
        if (grpDFrom.getDay() === 0) {
            showFieldError(groupFromEl, 'groupFromDate-error', 'Sunday cannot be chosen as from date');
            showToast('error', 'Sunday cannot be chosen as from date');
            return;
        }
        if (grpDTo.getDay() === 0) {
            showFieldError(groupToEl, 'groupToDate-error', 'Sunday cannot be chosen as to date');
            showToast('error', 'Sunday cannot be chosen as to date');
            return;
        }
        if (fromDate > toDate) {
            showFieldError(groupToEl, 'groupToDate-error', 'To date cannot be before from date');
            showToast('error', 'To date cannot be before from date');
            return;
        }
        // Final guard — check weekends at submit time
        if (isWeekend(fromDate) && !window.confirmedNonWorkingDates.has(`groupFromDate_${fromDate}`)) {
            guardWeekendInput(groupFromEl, 'groupFromDate-error', 'From Date', calcGroupDays);
            return;
        }
        if (isWeekend(toDate) && !window.confirmedNonWorkingDates.has(`groupToDate_${toDate}`)) {
            guardWeekendInput(groupToEl, 'groupToDate-error', 'To Date', calcGroupDays);
            return;
        }
        if (reason.length < 5) {
            showToast('error', 'Reason too short'); return;
        }
        // Validate times if provided
        if (grpStartTime && grpEndTime && !validateGroupTimes()) {
            showToast('error', 'End Time must be later than Start Time.'); return;
        }
        if ((grpStartTime && !grpEndTime) || (!grpStartTime && grpEndTime)) {
            showToast('error', 'Please provide both Start Time and End Time, or leave both empty.'); return;
        }

        const regNumbers = [...window.groupMemberList];

        const myDept = (localStorage.getItem('userDept') || '').trim();
        const myYear = (localStorage.getItem('userYear') || '').trim();
        const mySec  = (localStorage.getItem('userSection') || '').trim();
        const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();
        const specials = (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.getSpecialDaysInRange)
            ? CollegeWorkingDays.getSpecialDaysInRange(fromDate, toDate, myDept, myYear, mySec, myCourse)
            : [];

        if (specials.length > 0 && !_groupSpecialDayWarningAcknowledged) {
            checkAndWarnSpecialDays(fromDate, toDate, groupFromEl, groupToEl, groupDaysEl, () => {
                _groupSpecialDayWarningAcknowledged = true;
            }, () => {
                _groupSpecialDayWarningAcknowledged = false;
            });
            return;
        }

        const days = countWorkingDays(fromDate, toDate);
        if (days <= 0) {
            showToast('error', 'Selected range contains no working days'); return;
        }

        const grpCompSel = document.getElementById('groupCompetitionType');
        const grpCompOpt = grpCompSel?.options[grpCompSel.selectedIndex];
        const grpCtIdRaw = grpCompOpt?.dataset?.ctid ? parseInt(grpCompOpt.dataset.ctid, 10) : null;
        const grpIsOtherEvent = (grpEventSel?.value === '__other__') || (!grpCtIdRaw && groupCompetitionType.toLowerCase() === 'other');

        const odData = {
            studentId:       parsedStudentId,
            studentName:     localStorage.getItem('userName')       || '',
            registerNumber:  localStorage.getItem('registerNumber') || '',
            department:      localStorage.getItem('userDept')       || '',
            Section:         localStorage.getItem('userSection')    || '',
            fromDate,
            toDate,
            numberOfDays:    days,
            event,
            collegeIndustry: college,
            reason,
            competitionType: groupCompetitionType,
            competitionTypeId: grpIsOtherEvent ? null : (Number.isFinite(grpCtIdRaw) ? grpCtIdRaw : null),
            isOtherEvent:    grpIsOtherEvent,
            isGroupOd:       true,
            groupName:       groupName,
            registerNumbers: regNumbers.join(','),
            startTime:       grpStartTime || null,
            endTime:         grpEndTime   || null
        };

        console.log('Submitting Group OD:', odData);

        const btn = document.getElementById('submitGroupOdBtn');
        const t = btn?.querySelector('.btn-text');
        const l = btn?.querySelector('.btn-loader');
        if (t) t.style.display = 'none';
        if (l) l.style.display = 'inline';
        if (btn) btn.disabled = true;

        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/OD-Apply`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify(odData)
            });

            if (res.ok) {
                showToast('success', 'Group OD submitted successfully!');
                if (res.headers.get('X-EventCoord-Status') === 'unassigned') {
                    showToast('info', res.headers.get('X-EventCoord-Detail') || 'No Event Coordinator is assigned for this Competition Type in your department. Your Class Staff will review it directly.', 'Notice');
                }
                if (res.headers.get('X-Email-Status') === 'failed') {
                    showToast('error', `OD saved, but staff wasn't emailed — ${res.headers.get('X-Email-Detail') || 'unknown error'}. Contact your class teacher directly.`);
                }
                document.getElementById('groupOdForm').reset();
                if (groupDaysEl) groupDaysEl.value = '';
                if (grpEventSel)   grpEventSel.selectedIndex = 0;
                if (grpCollegeSel) populateCollegesForEvent('', 'groupCollegeName');
                if (grpCustomEventWrap) grpCustomEventWrap.style.display = 'none';
                if (grpCustomCollegeWrap) grpCustomCollegeWrap.style.display = 'none';
                if (grpCustomEventInput) grpCustomEventInput.value = '';
                if (grpCustomCollegeInput) grpCustomCollegeInput.value = '';
                // Reset dynamic member list
                window.groupMemberList = [];
                renderMemberList();
                switchTab('apply-status');

            } else {
                const errText = await res.text();
                console.error('Group OD submit failed:', res.status, errText);
                let msg = `Failed to submit Group OD (${res.status})`;
                try {
                    const parsed = JSON.parse(errText);
                    if (parsed.message) msg = parsed.message;
                    else if (typeof parsed === 'string') msg = parsed;
                } catch {
                    if (errText && errText.length < 150) msg = errText;
                }
                showToast('error', msg);
            }
        } catch (err) {
            console.error('Group OD network error:', err);
            showToast('error', 'Network error — check backend is running');
        } finally {
            if (t) t.style.display = 'inline';
            if (l) l.style.display = 'none';
            if (btn) btn.disabled = false;
        }
    });


    // ── OD Detail Modal ──
    const odModal = document.getElementById('odDetailModal');

    document.getElementById('modalCloseBtn')?.addEventListener('click', closeOdModal);
    odModal?.addEventListener('click', (e) => {
        if (e.target === odModal) closeOdModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (odModal && odModal.style.display !== 'none') closeOdModal();
            if (certModal && certModal.style.display !== 'none') closeCertModal();
        }
    });

    function closeOdModal() {
        if (odModal) odModal.style.display = 'none';
    }

    /**
     * Finds "my own" certificate row for this OD out of the per-member
     * certificates[] array attached by the backend (one row per group
     * member, so my upload/verify state never gets mixed up with another
     * member's).
     */
    function findMyCertificate(od) {
        const myRegNo = (localStorage.getItem('registerNumber') || '').trim().toLowerCase();
        const certs = od.Certificates ?? od.certificates ?? [];
        return certs.find(c =>
            ((c.RegisterNumber ?? c.registerNumber ?? '').trim().toLowerCase()) === myRegNo
        ) || null;
    }

    /**
     * For a group OD spanning multiple class sections, the OD-level
     * FacultyStatus stays "Pending" until EVERY section's staff has decided
     * — that's correct for whether the OD is ready to move to HOD, but WRONG
     * for showing an individual student their own status: a Section-B
     * student whose own staff already approved them should see "Approved"
     * immediately, even while a Section-A member is still waiting on their
     * own staff. This resolves the CURRENT student's own faculty decision
     * from the per-member approved/rejected lists, falling back to the raw
     * OD-level FacultyStatus for solo ODs (which never populate those lists).
     */
    function getMyFacultyStatus(od) {
        const isGroup = od.IsGroupOd ?? od.isGroupOd ?? false;
        const rawStatus = od.FacultyStatus ?? od.facultyStatus ?? 'Pending';
        if (!isGroup) return rawStatus;

        const myRegNo = (localStorage.getItem('registerNumber') || '').trim().toLowerCase();
        const gmList = od.GroupMembers ?? od.groupMembers;
        if (Array.isArray(gmList) && gmList.length > 0) {
            const mine = gmList.find(m => ((m.registerNumber ?? m.RegisterNumber ?? '').trim().toLowerCase()) === myRegNo);
            if (mine && (mine.facultyStatus ?? mine.FacultyStatus)) {
                return mine.facultyStatus ?? mine.FacultyStatus;
            }
        }

        const approved = (od.FacultyApprovedRegisterNumbers ?? od.facultyApprovedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);
        const rejected = (od.FacultyRejectedRegisterNumbers ?? od.facultyRejectedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);

        if (rejected.includes(myRegNo)) return 'Rejected';
        if (approved.includes(myRegNo)) return 'Approved';
        if (approved.length === 0 && rejected.length === 0) {
            if (rawStatus === 'Approved') return 'Approved';
            if (rawStatus === 'Rejected') return 'Rejected';
        }
        return 'Pending';
    }

    function resolveGroupMemberStatusRows(od) {
        const isGroup = !!(od.IsGroupOd ?? od.isGroupOd);
        if (!isGroup) return [];

        const applicantReg = (od.AppliedByRegisterNumber ?? od.appliedByRegisterNumber ?? od.registerNumber ?? od.RegisterNumber ?? '').trim().toLowerCase();
        const rawStatus = od.FacultyStatus ?? od.facultyStatus ?? 'Pending';
        const gmList = od.GroupMembers ?? od.groupMembers;

        const approved = (od.FacultyApprovedRegisterNumbers ?? od.facultyApprovedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
        const rejected = (od.FacultyRejectedRegisterNumbers ?? od.facultyRejectedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(Boolean);

        const inferStatus = (regLower) => {
            if (rejected.includes(regLower)) return 'Rejected';
            if (approved.includes(regLower)) return 'Approved';
            if (approved.length === 0 && rejected.length === 0) {
                if (rawStatus === 'Approved') return 'Approved';
                if (rawStatus === 'Rejected') return 'Rejected';
            }
            return 'Pending';
        };

        if (Array.isArray(gmList) && gmList.length > 0) {
            return gmList.map(m => {
                const reg = (m.registerNumber ?? m.RegisterNumber ?? '').trim();
                const regLower = reg.toLowerCase();
                const name = (m.name ?? m.Name ?? '').trim() || studentNameLookup[regLower] || (window.lookupStudentName ? window.lookupStudentName(reg) : '') || 'Unknown Student';
                const dept = (m.department ?? m.Department ?? '').trim();
                const year = m.year ?? m.Year ?? '';
                const sec = (m.section ?? m.Section ?? '').trim();
                const classLabel = [dept, year ? `Yr ${year}` : '', sec ? `Sec ${sec}` : ''].filter(Boolean).join(' · ') || '-';
                const status = (m.facultyStatus ?? m.FacultyStatus ?? '').trim() || inferStatus(regLower);
                return {
                    registerNumber: reg,
                    name,
                    classLabel,
                    status,
                    isApplicant: Boolean(applicantReg && regLower === applicantReg)
                };
            });
        }

        const regNumbersRaw = od.RegisterNumbers ?? od.registerNumbers ?? '';
        const seen = new Set();
        return regNumbersRaw.split(',').map(r => r.trim()).filter(r => {
            if (!r) return false;
            const k = r.toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        }).map(reg => {
            const regLower = reg.toLowerCase();
            const isApplicant = Boolean(applicantReg && regLower === applicantReg);
            const name = studentNameLookup[regLower] || (window.lookupStudentName ? window.lookupStudentName(reg) : '') || (isApplicant ? (od.StudentName ?? od.studentName ?? '') : '') || 'Unknown Student';
            const classLabel = isApplicant
                ? [od.department ?? od.Department ?? '', (od.Year ?? od.year) ? `Yr ${od.Year ?? od.year}` : '', (od.Section ?? od.section) ? `Sec ${od.Section ?? od.section}` : ''].filter(Boolean).join(' · ') || '-'
                : '-';
            return {
                registerNumber: reg,
                name,
                classLabel,
                status: inferStatus(regLower),
                isApplicant
            };
        });
    }

    function openOdModal(od) {
        const hodStatus     = od.HodStatus     ?? od.hodStatus     ?? 'Pending';
        const eventName     = od.Event         ?? od.event         ?? '';
        const college       = od.CollegeIndustry ?? od.collegeIndustry ?? '';
        const fromDate      = od.FromDate      ?? od.fromDate      ?? '';
        const toDate        = od.ToDate        ?? od.toDate        ?? '';
        const numDays       = od.NumberOfDays  ?? od.numberOfDays  ?? '';
        const reason        = od.Reason        ?? od.reason        ?? '';
        const isGroup       = od.IsGroupOd     ?? od.isGroupOd     ?? false;
        const groupName     = od.GroupName     ?? od.groupName     ?? '';
        const regNumbersRaw = od.RegisterNumbers ?? od.registerNumbers ?? '';

        // My own faculty decision — for a group OD spanning multiple
        // sections, this reflects MY OWN class staff's decision, not the
        // shared OD-level status (which stays Pending until every section
        // has decided).
        const myFacultyStatus = getMyFacultyStatus(od);
        const iAmRejected = myFacultyStatus === 'Rejected';

        // Still needed for the group member chips further down, which show
        // EVERY member's rejection state, not just mine.
        const myRegNo = (localStorage.getItem('registerNumber') || '').trim().toLowerCase();
        const facRejected = (od.FacultyRejectedRegisterNumbers ?? od.facultyRejectedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);
        const hodOverridden = (od.HodApprovedRegisterNumbers ?? od.hodApprovedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);
        const facApproved = (od.FacultyApprovedRegisterNumbers ?? od.facultyApprovedRegisterNumbers ?? '')
            .split(',').map(r => r.trim().toLowerCase()).filter(r => r);

        // My own certificate — read from the per-member certificates[] array,
        // not the old shared CertificatePhotoUrl field, so one group member's
        // upload/verify state never bleeds into another member's view.
        const myCert         = findMyCertificate(od);
        const winningStatus  = myCert ? (myCert.WinningStatus ?? myCert.winningStatus ?? '') : '';
        const certUrl        = myCert ? (myCert.CertificatePhotoUrl ?? myCert.certificatePhotoUrl ?? '') : '';
        const certVerified   = !!(myCert && (myCert.CertificateVerified ?? myCert.certificateVerified ?? false));
        const odId           = od.OdId ?? od.odId ?? '';

        const formattedId = window.formatOdId ? window.formatOdId(odId) : (odId ? `#${odId}` : '');
        setEl('modalEventName', `${eventName || 'OD Request'}${formattedId ? ' (' + formattedId + ')' : ''}`);
        setEl('modalEventNameBody', eventName || '-');
        const compType = od.CompetitionType ?? od.competitionType ?? '';
        setEl('modalCollege', college || '-');
        const modalCompEl = document.getElementById('modalCompetitionType');
        if (modalCompEl) { modalCompEl.textContent = compType || '-'; modalCompEl.closest('.modal-row').style.display = compType ? '' : 'none'; }
        setEl('modalFromDate', fmtDate(fromDate));
        setEl('modalToDate', fmtDate(toDate));
        // Start Time / End Time
        const odStartTime = od.StartTime ?? od.startTime ?? null;
        const odEndTime   = od.EndTime   ?? od.endTime   ?? null;
        setEl('modalStartTime', odStartTime ? formatTime12h(odStartTime) : '-');
        setEl('modalEndTime',   odEndTime   ? formatTime12h(odEndTime)   : '-');
        setEl('modalDays', numDays ? `${numDays}${odDateCountdownLabel(fromDate, toDate) ? ' (' + odDateCountdownLabel(fromDate, toDate) + ')' : ''}` : '-');
        // Date & Time Edited by Staff/HOD
        const isDateEdited = !!(od.IsDateEdited ?? od.isDateEdited);
        const dateEditedBy = od.DateEditedBy ?? od.dateEditedBy ?? 'Faculty/HOD';
        const modalDateEditedRow = document.getElementById('modalDateEditedRow');
        const modalDateEditedTitle = document.getElementById('modalDateEditedTitle');
        const modalDateEditedDetail = document.getElementById('modalDateEditedDetail');

        const modalMissingBannerEl = document.getElementById('modalMissingCertBanner');
        if (modalMissingBannerEl) {
            const missingCerts = od.MissingPreviousCertificates ?? od.missingPreviousCertificates ?? [];
            const members = regNumbersRaw.split(',').map(r => r.trim()).filter(r => r.length > 0);
            const totalGroupMembersCount = isGroup ? (members.length || 1) : 1;
            modalMissingBannerEl.innerHTML = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missingCerts, isGroup, totalGroupMembersCount) : '';
        }

        if (modalDateEditedRow) {
            if (isDateEdited) {
                if (modalDateEditedTitle) modalDateEditedTitle.textContent = `Date & Time was modified by ${dateEditedBy}`;
                const timeSpan = odStartTime ? `${formatTime12h(odStartTime)}${odEndTime ? ' – ' + formatTime12h(odEndTime) : ''}` : 'Full Day';
                if (modalDateEditedDetail) modalDateEditedDetail.textContent = `Updated: ${fmtDate(fromDate)} to ${fmtDate(toDate)} | Time: ${timeSpan}`;
                modalDateEditedRow.style.display = 'block';
            } else {
                modalDateEditedRow.style.display = 'none';
            }
        }

        // overallKey/overallLabel take MY OWN faculty status, not the raw
        // shared one — so overall correctly still shows "Awaiting HOD"/
        // "Pending" until the WHOLE OD reaches HOD, while the Faculty badge
        // below shows MY approval immediately once my own staff decides.
        const overall = iAmRejected ? 'rejected' : overallKey(myFacultyStatus, hodStatus);
        const overallBadge = document.getElementById('modalOverallBadge');
        if (overallBadge) {
            overallBadge.className = `badge-${overall}`;
            overallBadge.textContent = iAmRejected ? 'Rejected (You)' : overallLabel(myFacultyStatus, hodStatus);
        }

        const reqEcAck = !!(od.RequiresEventCoordinatorAck ?? od.requiresEventCoordinatorAck);
        const modalEcRow = document.getElementById('modalEventCoordRow');
        const modalEcVal = document.getElementById('modalEventCoordValue');
        if (modalEcRow && modalEcVal) {
            if (reqEcAck) {
                const ecStatus = od.EventCoordinatorStatus ?? od.eventCoordinatorStatus ?? 'Pending';
                const ecName = od.EventCoordinatorName ?? od.eventCoordinatorName ?? '';
                const ecDate = od.EventCoordinatorActionDate ?? od.eventCoordinatorActionDate ?? '';
                const ecRemarks = od.EventCoordinatorRemarks ?? od.eventCoordinatorRemarks ?? '';
                const ecBadgeClass = ecStatus === 'Approved' ? 'approved' : ecStatus === 'Rejected' ? 'rejected' : 'pending';
                let html = `<span class="badge-${ecBadgeClass}">${escapeHtml(ecStatus)}</span>`;
                if (ecName) html += ` <span style="margin-left:8px;opacity:0.85;">(${escapeHtml(ecName)})</span>`;
                const ecRejRegs = (od.EventCoordinatorRejectedRegisterNumbers ?? od.eventCoordinatorRejectedRegisterNumbers ?? '')
                    .split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
                let ecAudit = {};
                try {
                    const rawAudit = od.EventCoordinatorMemberRemarks ?? od.eventCoordinatorMemberRemarks;
                    if (rawAudit) ecAudit = JSON.parse(rawAudit) || {};
                } catch {}
                if (ecDate) {
                    const d = new Date(ecDate);
                    html += `<div style="font-size:12px;opacity:0.75;margin-top:4px;">Action Date: ${escapeHtml(isNaN(d.getTime()) ? ecDate : d.toLocaleString())}</div>`;
                }
                if (ecRemarks) {
                    html += `<div style="font-size:12px;opacity:0.85;margin-top:4px;">Remarks: ${escapeHtml(ecRemarks)}</div>`;
                }
                if (ecRejRegs.length > 0) {
                    const rejParts = ecRejRegs.map(r => {
                        const info = ecAudit[r.toUpperCase()] || ecAudit[r] || {};
                        return `${escapeHtml(r.toUpperCase())}${info.reason ? ' (' + escapeHtml(info.reason) + ')' : ''}`;
                    });
                    html += `<div style="font-size:12px;color:#f87171;margin-top:4px;">EC Rejected Member(s): ${rejParts.join(', ')}</div>`;
                }
                modalEcVal.innerHTML = html;
                modalEcRow.style.display = '';
            } else {
                modalEcRow.style.display = 'none';
            }
        }

        const facBadge = document.getElementById('modalFacultyStatus');
        if (facBadge) {
            facBadge.className = `badge-${bdg(myFacultyStatus)}`;
            facBadge.textContent = myFacultyStatus;
        }

        const hodBadge = document.getElementById('modalHodStatus');
        if (hodBadge) {
            hodBadge.className = `badge-${bdg(hodStatus)}`;
            hodBadge.textContent = hodStatus;
        }

        // Group section — shows every member's actual name, register number,
        // Class/Year/Section, and independent Class Staff approval status
        const groupSection = document.getElementById('modalGroupSection');
        if (isGroup) {
            setEl('modalGroupName', groupName || '-');
            const membersDiv = document.getElementById('modalMembers');
            if (membersDiv) {
                const memberRows = resolveGroupMemberStatusRows(od);
                membersDiv.innerHTML = memberRows.length
                    ? memberRows.map(m => {
                        const regHtml = window.renderRegHover ? window.renderRegHover(m.registerNumber, m.name) : escapeHtml(m.registerNumber);
                        const statusLower = m.status.toLowerCase();
                        const badgeCls = statusLower === 'approved' ? 'badge-approved' : statusLower === 'rejected' ? 'badge-rejected' : 'badge-pending';
                        const rowCls = statusLower === 'approved' ? 'member-approved' : statusLower === 'rejected' ? 'member-rejected' : 'member-pending';
                        return `<div class="member-status-item ${rowCls}" data-reg="${escapeHtml(m.registerNumber)}">
                            <div class="member-status-info">
                                <span class="member-status-name">${escapeHtml(m.name)}${m.isApplicant ? ' <em class="member-applicant-tag">(Applicant)</em>' : ''}</span>
                                <span class="member-status-sub">${regHtml} &bull; ${escapeHtml(m.classLabel)}</span>
                            </div>
                            <span class="member-status-badge ${badgeCls}">${escapeHtml(m.status)}</span>
                        </div>`;
                    }).join('')
                    : '<span>No members listed</span>';
            }
            if (groupSection) groupSection.style.display = 'flex';
        } else {
            if (groupSection) groupSection.style.display = 'none';
        }

        // Certificate / winning status section
        const certSection = document.getElementById('modalCertSection');
        if (winningStatus || certUrl) {
            setEl('modalWinningStatus', (winningStatus || 'Not submitted yet') + (certVerified ? '  ✓ Verified by Staff' : ''));
            const certImg = document.getElementById('modalCertImage');
            if (certImg) {
                if (certUrl) {
                    const resolvedCertUrl = certUrl.startsWith('http') ? certUrl : `${API_BASE}${certUrl}`;
                    // Cache-bust the image itself so a re-uploaded certificate
                    // never shows the browser's cached copy of the old file.
                    certImg.src = `${resolvedCertUrl}${resolvedCertUrl.includes('?') ? '&' : '?'}_=${Date.now()}`;
                    certImg.style.display = 'block';
                } else {
                    certImg.style.display = 'none';
                    certImg.removeAttribute('src');
                }
            }
            if (certSection) certSection.style.display = 'flex';
        } else {
            if (certSection) certSection.style.display = 'none';
        }

        // Certificate upload button inside the modal — only once the OD is FULLY
        // APPROVED (both staff and HOD) AND the OD's dates have passed, AND
        // only while the certificate has not yet been verified by staff.
        // Once staff verifies it, the student can no longer replace it.
        const modalCertUploadBtn = document.getElementById('modalCertUploadBtn');
        if (modalCertUploadBtn) {
            const modalFullyApproved = overall === 'approved' && !iAmRejected;
            if (iAmRejected) {
                modalCertUploadBtn.style.display = 'none';
            } else if (certVerified) {
                modalCertUploadBtn.style.display = 'flex';
                modalCertUploadBtn.textContent = '✓ Certificate Verified — Locked';
                modalCertUploadBtn.disabled = true;
                modalCertUploadBtn.classList.add('cert-locked');
                modalCertUploadBtn.onclick = null;
            } else if (modalFullyApproved && isOdCompleted(toDate)) {
                modalCertUploadBtn.style.display = 'flex';
                modalCertUploadBtn.disabled = false;
                modalCertUploadBtn.classList.remove('cert-locked');
                modalCertUploadBtn.textContent = certUrl ? 'Update Certificate' : 'Upload Certificate';
                modalCertUploadBtn.onclick = () => openCertModal(odId, winningStatus, !!certUrl);
            } else {
                modalCertUploadBtn.style.display = 'none';
            }
        }

        // Print Report only makes sense for an OD that was actually approved for
        // you — a rejected member shouldn't be able to generate an approval report.
        const modalPrintBtn = document.getElementById('modalPrintBtn');
        if (modalPrintBtn) {
            if (iAmRejected) {
                modalPrintBtn.style.display = 'none';
            } else {
                modalPrintBtn.style.display = '';
                modalPrintBtn.onclick = () => printOdReport(od);
            }
        }

        if (odModal) odModal.style.display = 'flex';
    }


    // ══════════════════════════════════════════════════
    // GROUP MEMBER DYNAMIC LIST
    // ══════════════════════════════════════════════════
    window.groupMemberList = [];  // array of uppercase reg numbers

    function renderMemberList() {
        const myRegNo = (localStorage.getItem('registerNumber') || '').trim().toUpperCase();
        const list = document.getElementById('memberList');
        const hidden = document.getElementById('registerNumbers');
        if (!list) return;

        // Ensure own reg number is always first in the list
        if (myRegNo && !window.groupMemberList.includes(myRegNo)) {
            window.groupMemberList.unshift(myRegNo);
        }

        list.innerHTML = window.groupMemberList.map((reg, i) => {
            const isSelf = reg === myRegNo;
            return `<span class="member-chip${isSelf ? ' is-self' : ''}" data-reg="${reg}">
                <span class="chip-label">${reg}${isSelf ? ' (You)' : ''}</span>
                ${!isSelf ? `<button type="button" class="chip-remove" data-index="${i}" title="Remove">×</button>` : ''}
            </span>`;
        }).join('');

        // Sync hidden field for form submission
        if (hidden) hidden.value = window.groupMemberList.join(',');

        // Update error visibility
        const errEl = document.getElementById('registerNumbers-error');
        if (errEl && window.groupMemberList.length >= 2) errEl.textContent = '';

        // Wire remove buttons
        list.querySelectorAll('.chip-remove').forEach(btn => {
            btn.addEventListener('click', () => {
                const reg = btn.closest('.member-chip').dataset.reg;
                window.groupMemberList = window.groupMemberList.filter(r => r !== reg);
                renderMemberList();
            });
        });

        checkGroupMissingCertificates();
    }

    async function addMember() {
        const input = document.getElementById('memberRegInput');
        if (!input) return;
        const val = input.value.trim().toUpperCase();
        if (!val) { showToast('error', 'Enter a register number'); return; }
        if (window.groupMemberList.includes(val)) {
            showToast('error', `${val} is already added`);
            input.value = '';
            return;
        }

        const addBtn = document.getElementById('addMemberBtn');
        if (addBtn) addBtn.disabled = true;
        input.disabled = true;

        try {
            const res = await fetch(`${API_BASE}/api/Student/ValidateRegisterNumber/${encodeURIComponent(val)}`);

            if (res.status === 404) {
                showToast('error', 'No user found');
                return;
            }
            if (!res.ok) {
                showToast('error', 'Could not verify register number. Try again.');
                return;
            }

            window.groupMemberList.push(val);
            renderMemberList();
            input.value = '';
        } catch (err) {
            console.error('Validate register number error:', err);
            showToast('error', 'Network error — check backend is running');
        } finally {
            if (addBtn) addBtn.disabled = false;
            input.disabled = false;
            input.focus();
        }
    }

    document.getElementById('addMemberBtn')?.addEventListener('click', addMember);
    document.getElementById('memberRegInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); addMember(); }
    });

    // Initialise with own reg number on page load
    renderMemberList();

    // ══════════════════════════════════════════════════
    // EDIT GROUP OD (only while still Pending with faculty)
    // ══════════════════════════════════════════════════
    const editGroupOdModal = document.getElementById('editGroupOdModal');
    window.editMemberList = []; // array of uppercase reg numbers, for the edit modal

    function renderEditMemberList() {
        const myRegNo = (localStorage.getItem('registerNumber') || '').trim().toUpperCase();
        const list = document.getElementById('editMemberList');
        if (!list) return;

        list.innerHTML = window.editMemberList.map((reg, i) => {
            const isSelf = reg === myRegNo;
            return `<span class="member-chip${isSelf ? ' is-self' : ''}" data-reg="${reg}">
                <span class="chip-label">${reg}${isSelf ? ' (You)' : ''}</span>
                ${!isSelf ? `<button type="button" class="chip-remove" data-index="${i}" title="Remove">×</button>` : ''}
            </span>`;
        }).join('');

        const errEl = document.getElementById('editRegisterNumbers-error');
        if (errEl && window.editMemberList.length >= 2) errEl.textContent = '';

        list.querySelectorAll('.chip-remove').forEach(btn => {
            btn.addEventListener('click', () => {
                const reg = btn.closest('.member-chip').dataset.reg;
                window.editMemberList = window.editMemberList.filter(r => r !== reg);
                renderEditMemberList();
            });
        });
    }

    async function addEditMember() {
        const input = document.getElementById('editMemberRegInput');
        if (!input) return;
        const val = input.value.trim().toUpperCase();
        if (!val) { showToast('error', 'Enter a register number'); return; }
        if (window.editMemberList.includes(val)) {
            showToast('error', `${val} is already added`);
            input.value = '';
            return;
        }

        const addBtn = document.getElementById('editAddMemberBtn');
        if (addBtn) addBtn.disabled = true;
        input.disabled = true;

        try {
            const res = await fetch(`${API_BASE}/api/Student/ValidateRegisterNumber/${encodeURIComponent(val)}`);
            if (res.status === 404) {
                showFieldError(input, 'editRegisterNumbers-error', 'No user found with this register number');
                showToast('error', 'No user found');
                return;
            }
            if (!res.ok) {
                showToast('error', 'Could not verify register number. Try again.');
                return;
            }
            window.editMemberList.push(val);
            renderEditMemberList();
            input.value = '';
        } catch (err) {
            console.error('Validate register number error:', err);
            showToast('error', 'Network error — check backend is running');
        } finally {
            if (addBtn) addBtn.disabled = false;
            input.disabled = false;
            input.focus();
        }
    }

    document.getElementById('editAddMemberBtn')?.addEventListener('click', addEditMember);
    document.getElementById('editMemberRegInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); addEditMember(); }
    });

    function openEditGroupOdModal(od) {
        const rawFacultyStatus = od.FacultyStatus ?? od.facultyStatus ?? 'Pending';
        const rawHodStatus = od.HodStatus ?? od.hodStatus ?? 'Pending';
        if (rawFacultyStatus === 'Approved' && rawHodStatus === 'Approved') {
            showToast('error', 'This OD has already been approved and cannot be edited.');
            return;
        }

        const isGroup = !!(od.IsGroupOd ?? od.isGroupOd);
        const modalTitle = document.querySelector('#editGroupOdModal .modal-header h3');
        if (modalTitle) modalTitle.textContent = isGroup ? 'Edit Group OD' : 'Edit OD Application';

        const groupNameRow = document.getElementById('editGroupName')?.closest('.modal-row');
        const memberListRow = document.getElementById('editMemberList')?.closest('.modal-row');
        if (groupNameRow) groupNameRow.style.display = isGroup ? 'block' : 'none';
        if (memberListRow) memberListRow.style.display = isGroup ? 'block' : 'none';

        const odId = od.OdId ?? od.odId ?? '';
        document.getElementById('editOdId').value = odId;
        if (editGroupOdModal) editGroupOdModal.dataset.isgroup = isGroup ? 'true' : 'false';

        document.getElementById('editGroupFromDate').value = toInputDateStr(od.FromDate ?? od.fromDate);
        document.getElementById('editGroupToDate').value = toInputDateStr(od.ToDate ?? od.toDate);
        document.getElementById('editGroupCollegeName').value = od.CollegeIndustry ?? od.collegeIndustry ?? '';
        document.getElementById('editGroupEventName').value = od.Event ?? od.event ?? '';
        populateCompetitionTypeDropdown('editGroupCompetitionType', od.CompetitionType ?? od.competitionType ?? '');
        document.getElementById('editGroupName').value = od.GroupName ?? od.groupName ?? '';
        document.getElementById('editGroupReason').value = od.Reason ?? od.reason ?? '';

        const userReg = (localStorage.getItem('registerNumber') || '').trim().toUpperCase();
        const regNumbersRaw = od.RegisterNumbers ?? od.registerNumbers ?? userReg;
        window.editMemberList = regNumbersRaw
            ? regNumbersRaw.split(',').map(r => r.trim().toUpperCase()).filter(Boolean)
            : (userReg ? [userReg] : []);
        renderEditMemberList();

        if (editGroupOdModal) {
            const banner = document.getElementById('editOdErrorBanner');
            if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
            editGroupOdModal.style.display = 'flex';
        }
    }

    function toInputDateStr(raw) {
        if (!raw) return '';
        const d = new Date(raw);
        if (isNaN(d.getTime())) return raw;
        return d.toISOString().split('T')[0];
    }

    document.getElementById('editGroupFromDate')?.addEventListener('change', (e) => {
        guardWeekendInput(e.target, 'editGroupFromDate-error', 'From Date');
    });
    document.getElementById('editGroupToDate')?.addEventListener('change', (e) => {
        guardWeekendInput(e.target, 'editGroupToDate-error', 'To Date');
    });

    document.getElementById('editGroupOdCloseBtn')?.addEventListener('click', () => {
        if (editGroupOdModal) editGroupOdModal.style.display = 'none';
    });
    editGroupOdModal?.addEventListener('click', (e) => {
        if (e.target === editGroupOdModal) editGroupOdModal.style.display = 'none';
    });

    document.getElementById('editGroupOdForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();

        function showEditError(msg) {
            const banner = document.getElementById('editOdErrorBanner');
            if (banner) {
                banner.textContent = msg;
                banner.style.display = 'flex';
                banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            showToast('error', msg);
        }
        function clearEditError() {
            const banner = document.getElementById('editOdErrorBanner');
            if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
        }

        clearEditError();

        const odId = document.getElementById('editOdId').value;
        const isGroup = editGroupOdModal?.dataset.isgroup === 'true';
        const fromDate = document.getElementById('editGroupFromDate').value;
        const toDate = document.getElementById('editGroupToDate').value;
        const college = document.getElementById('editGroupCollegeName').value.trim();
        const event = document.getElementById('editGroupEventName').value.trim();
        const competitionType = document.getElementById('editGroupCompetitionType').value;
        const groupName = document.getElementById('editGroupName').value.trim();
        const reason = document.getElementById('editGroupReason').value.trim();

        if (!fromDate || !toDate || !college || !event || !competitionType || !reason || (isGroup && !groupName)) {
            showEditError('All fields are required. Please fill in every field before saving.'); return;
        }
        if (isGroup && window.editMemberList.length < 2) {
            showEditError('Add at least 2 group members.'); return;
        }
        if (fromDate > toDate) {
            showEditError('To date must be after from date.'); return;
        }
        if (isWeekend(fromDate) && !window.confirmedNonWorkingDates.has(`editGroupFromDate_${fromDate}`)) {
            guardWeekendInput(document.getElementById('editGroupFromDate'), 'editGroupFromDate-error', 'From Date');
            return;
        }
        if (isWeekend(toDate) && !window.confirmedNonWorkingDates.has(`editGroupToDate_${toDate}`)) {
            guardWeekendInput(document.getElementById('editGroupToDate'), 'editGroupToDate-error', 'To Date');
            return;
        }
        if (reason.length < 5) {
            showEditError('Reason is too short — please provide more detail.'); return;
        }

        const days = countWorkingDays(fromDate, toDate);
        if (days <= 0) {
            showEditError('The selected date range contains no college working days.'); return;
        }

        const userReg = (localStorage.getItem('registerNumber') || '').trim().toUpperCase();
        const finalMembers = isGroup ? window.editMemberList : (userReg ? [userReg] : []);

        const submitBtn = document.getElementById('editGroupOdSubmitBtn');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnLoader = submitBtn?.querySelector('.btn-loader');
        if (btnText) btnText.style.display = 'none';
        if (btnLoader) btnLoader.style.display = 'inline';
        if (submitBtn) submitBtn.disabled = true;

        const editCompSel = document.getElementById('editGroupCompetitionType');
        const editCompOpt = editCompSel?.options[editCompSel.selectedIndex];
        const editCtIdRaw = editCompOpt?.dataset?.ctid ? parseInt(editCompOpt.dataset.ctid, 10) : null;
        const editIsOtherEvent = event.trim().toLowerCase() === 'other' || (!editCtIdRaw && competitionType.toLowerCase() === 'other');

        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${odId}/EditGroupOd`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fromDate, toDate, numberOfDays: days,
                    event, collegeIndustry: college, competitionType,
                    competitionTypeId: editIsOtherEvent ? null : (Number.isFinite(editCtIdRaw) ? editCtIdRaw : null),
                    isOtherEvent: editIsOtherEvent,
                    reason, groupName: isGroup ? groupName : 'Solo OD',
                    registerNumbers: finalMembers.join(',')
                })
            });

            if (res.ok) {
                showToast('success', 'OD application updated successfully!');
                const banner = document.getElementById('editOdErrorBanner');
                if (banner) { banner.textContent = ''; banner.style.display = 'none'; }
                if (editGroupOdModal) editGroupOdModal.style.display = 'none';
                await loadODStatus();
            } else {
                const errText = await res.text();
                console.error('Edit OD failed:', res.status, errText);
                const errMsg = errText || `Failed to update OD (${res.status})`;
                showEditError(errMsg);
            }
        } catch (err) {
            console.error('Edit OD network error:', err);
            showToast('error', 'Network error — check backend is running');
        } finally {
            if (btnText) btnText.style.display = 'inline';
            if (btnLoader) btnLoader.style.display = 'none';
            if (submitBtn) submitBtn.disabled = false;
        }
    });

    function escapeCompType(t) {
        const icons = { hackathon: '⚡', cultural: '🎭', sports: '🏆', technical: '💡', 'paper presentation': '📄', workshop: '🔧', symposium: '🎓', other: '🏅' };
        const key = (t || '').toLowerCase();
        return (icons[key] || '🏅') + ' ' + t;
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ── Print Report: opens od_report.html and fills it with this OD's data ──
    function printOdReport(od) {
        if (!od) {
            showToast('error', 'No OD data available to print');
            return;
        }
        // The OD's own Section field reflects whichever student CREATED it —
        // for a group OD, a member from a different section (e.g. a
        // Section-A student included in a Section-B student's group) must
        // still see THEIR OWN class staff's name on their report, not the
        // creator's. Override with the currently logged-in viewer's own
        // section before handing the data to the report page.
        const odId = od.OdId ?? od.odId ?? '';
        const actualSection = localStorage.getItem('userSection') || od.Section || od.section || '';
        const viewerRegNo = (localStorage.getItem('registerNumber') || '').trim();
        const odForReport = { ...od, Section: actualSection, section: actualSection, ViewerRegisterNumber: viewerRegNo };

        // Save to storage so od_report.html can self-load reliably regardless of cross-window restrictions
        try {
            sessionStorage.setItem('currentOdReport', JSON.stringify(odForReport));
            localStorage.setItem('currentOdReport', JSON.stringify(odForReport));
        } catch (e) {
            console.warn('Could not save OD report to storage:', e);
        }

        const reportUrl = odId ? `od_report.html?odId=${encodeURIComponent(odId)}` : 'od_report.html';
        const reportWindow = window.open(reportUrl, '_blank');
        if (!reportWindow) {
            showToast('error', 'Please allow pop-ups to print the OD report');
            return;
        }
        const tryFill = () => {
            try {
                if (typeof reportWindow.fillOdReport === 'function') {
                    reportWindow.fillOdReport(odForReport);
                } else {
                    setTimeout(tryFill, 100);
                }
            } catch (err) {
                // Cross-window access blocked; od_report.html self-loads from storage/URL
            }
        };
        reportWindow.addEventListener('load', tryFill);
        tryFill();
    }

    // ── Certificate Upload Modal ──
    // Posts multipart/form-data to:
    //     POST {API_BASE}/api/OdApply/{odId}/UploadCertificate
    //     fields: photo (file), winningStatus (text)
    // Matches OdApplyController.UploadCertificate(int odId, [FromForm] string winningStatus, IFormFile photo)
    const certModal = document.getElementById('certUploadModal');
    let certUploadOdId = null;
    let certUploadHasExisting = false;

    document.getElementById('certModalCloseBtn')?.addEventListener('click', closeCertModal);
    certModal?.addEventListener('click', (e) => {
        if (e.target === certModal) closeCertModal();
    });

    function closeCertModal() {
        if (certModal) certModal.style.display = 'none';
        certUploadOdId = null;
        certUploadHasExisting = false;
    }

    function openCertModal(odId, existingWinningStatus, hasExisting) {
        // A certificate already exists for this OD — warn before letting the
        // student open the replace form, so the old file is never lost by accident.
        if (hasExisting) {
            const confirmed = confirm(
                'A certificate has already been uploaded for this OD.\n\n' +
                'Uploading a new file will PERMANENTLY REPLACE the existing one — it cannot be recovered.\n\n' +
                'Do you want to continue and replace it?'
            );
            if (!confirmed) return;
        }
        certUploadOdId = odId;
        certUploadHasExisting = !!hasExisting;
        const wsInput = document.getElementById('certWinningStatus');
        if (wsInput) wsInput.value = existingWinningStatus || '';
        const fileInput = document.getElementById('certFile');
        if (fileInput) fileInput.value = '';
        const fileNameLabel = document.getElementById('certFileName');
        if (fileNameLabel) fileNameLabel.textContent = 'No file chosen';
        if (certModal) certModal.style.display = 'flex';
    }

    document.getElementById('certFile')?.addEventListener('change', (e) => {
        const fileNameLabel = document.getElementById('certFileName');
        const file = e.target.files?.[0];
        if (fileNameLabel) fileNameLabel.textContent = file ? file.name : 'No file chosen';
    });

    document.getElementById('certUploadForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!certUploadOdId) return;

        const fileInput = document.getElementById('certFile');
        const file = fileInput?.files?.[0];
        const winningStatus = document.getElementById('certWinningStatus')?.value.trim() || '';

        if (!file) { showToast('error', 'Please choose a certificate file'); return; }

        const myRegNo = localStorage.getItem('registerNumber') || '';
        const formData = new FormData();
        formData.append('winningStatus', winningStatus);
        formData.append('registerNumber', myRegNo);
        formData.append('photo', file);

        const submitBtn = document.getElementById('certUploadSubmitBtn');
        const submitText = submitBtn?.querySelector('.btn-text');
        const submitLoader = submitBtn?.querySelector('.btn-loader');
        if (submitText) submitText.style.display = 'none';
        if (submitLoader) submitLoader.style.display = 'inline';
        if (submitBtn) submitBtn.disabled = true;

        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${certUploadOdId}/UploadCertificate`, {
                method: 'POST',
                body: formData
            });

            if (res.ok) {
                showToast('success', 'Certificate uploaded successfully!');
                closeCertModal();
                closeOdModal();
                loadODStatus();
            } else {
                const errText = await res.text();
                console.error('Certificate upload failed:', res.status, errText);
                showToast('error', `Failed to upload certificate (${res.status})`);
            }
        } catch (err) {
            console.error('Certificate upload network error:', err);
            showToast('error', 'Network error — check backend is running');
        } finally {
            if (submitText) submitText.style.display = 'inline';
            if (submitLoader) submitLoader.style.display = 'none';
            if (submitBtn) submitBtn.disabled = false;
        }
    });

    // ── Has the OD's date range fully passed? (used to gate certificate upload) ──
    function isOdCompleted(toDateRaw) {
        if (!toDateRaw) return false;
        const to = new Date(toDateRaw);
        if (isNaN(to.getTime())) return false;
        const todayMidnight = new Date();
        todayMidnight.setHours(0, 0, 0, 0);
        to.setHours(0, 0, 0, 0);
        return to.getTime() < todayMidnight.getTime();
    }

    // ── Human-readable "how many days until/since this OD" label ──
    // Shown on the status card so a student can see at a glance whether an
    // OD hasn't started yet, is happening today/now, or already finished —
    // based on the OD's own From/To dates, independent of approval status.
    function odDateCountdownLabel(fromDateRaw, toDateRaw) {
        const from = fromDateRaw ? new Date(fromDateRaw) : null;
        const to   = toDateRaw   ? new Date(toDateRaw)   : null;
        if (!from || isNaN(from.getTime()) || !to || isNaN(to.getTime())) return '';

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        from.setHours(0, 0, 0, 0);
        to.setHours(0, 0, 0, 0);

        const msPerDay = 24 * 60 * 60 * 1000;

        if (today < from) {
            const daysUntilStart = Math.round((from - today) / msPerDay);
            return daysUntilStart === 1 ? 'Starts tomorrow' : `Starts in ${daysUntilStart} days`;
        }
        if (today >= from && today <= to) {
            return 'Ongoing';
        }
        const daysSinceEnd = Math.round((today - to) / msPerDay);
        return daysSinceEnd === 1 ? 'Completed yesterday' : `Completed ${daysSinceEnd} days ago`;
    }

    // ── Cancel/withdraw an OD before staff has reviewed it ──
    // Only shown (see canCancel above) while FacultyStatus is still
    // "Pending". The server re-checks this too before deleting, so this
    // is not the only line of defence — just a friendlier UX gate.
    async function cancelOdApplication(odId, od) {
        const eventName = od.Event ?? od.event ?? 'this OD';
        const confirmed = window.confirm(
            `Cancel your OD request for "${eventName}"?\n\nThis cannot be undone. You can only cancel while staff has not yet reviewed it.`
        );
        if (!confirmed) return;

        try {
            const res = await authFetch(`${API_BASE}/api/OdApply/${odId}`, { method: 'DELETE' });

            if (res.ok) {
                showToast('success', 'OD request cancelled.');
                loadODStatus();
                return;
            }

            // 400 = already reviewed by staff (race condition with the poll),
            // 404 = already deleted/gone. Either way, refresh the list so
            // the card reflects reality instead of leaving a stale button.
            let message = 'Could not cancel this OD.';
            try {
                const body = await res.json();
                message = (typeof body === 'string') ? body : (body?.message || body?.title || message);
            } catch (_) { /* no JSON body */ }

            showToast('error', message);
            loadODStatus();
        } catch (err) {
            console.error('cancelOdApplication error:', err);
            showToast('error', 'Network error — could not cancel OD.');
        }
    }

    function showRejectionToast(eventName, rejectedBy, odId) {
        const title = "OD Request Rejected";
        const label = eventName ? ` (${eventName})` : (odId ? ` (OD #${odId})` : '');
        const message = `Your OD request${label} was rejected by ${rejectedBy || 'Faculty/HOD'}.`;
        showToast('error', message, title);
    }

    // ── Load OD Status (solo + group, via register number) ──
    async function loadODStatus() {
        const list  = document.getElementById('statusList');
        const empty = document.getElementById('emptyState');

        if (!list) { console.error('statusList element not found'); return; }

        list.innerHTML = '<div style="padding:24px;text-align:center;color:#94a3b8;font-size:14px">Loading your OD requests...</div>';
        if (empty) empty.style.display = 'none';

        const registerNumber = localStorage.getItem('registerNumber') || '';
        // Cache-bust: append a timestamp so browsers/proxies never serve a stale
        // cached response (this was the cause of the "certificate disappears"
        // bug — the student page would show a stale pre-upload snapshot after
        // navigating back, making it look like the upload failed).
        const url = `${API_BASE}/api/OdApply/ByRegister/${encodeURIComponent(registerNumber)}?_=${Date.now()}`;
        console.log('Fetching OD status from:', url);

        try {
            const res = await authFetch(url, {
                cache: 'no-store',
                headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
            });
            console.log('OD status response code:', res.status);

            if (!res.ok) {
                list.innerHTML = `<div style="padding:24px;text-align:center;color:#ef4444">
                    Server error ${res.status} — check backend console</div>`;
                return;
            }

            const ods = await res.json();
            console.log('ODs received from API:', ods);

            // Store the full list so card clicks can look up full details without refetching
            window.currentOdList = ods;

            if (!ods || ods.length === 0) {
                list.innerHTML = '';
                if (empty) empty.style.display = 'flex';
                return;
            }

            if (empty) empty.style.display = 'none';

            const myRegNo = (localStorage.getItem('registerNumber') || '').trim().toLowerCase();

            list.innerHTML = ods.map(od => {
                const hodStatus     = od.HodStatus     ?? od.hodStatus     ?? 'Pending';
                const eventName     = od.Event         ?? od.event         ?? '';
                const college       = od.CollegeIndustry ?? od.collegeIndustry ?? '';
                const fromDate      = od.FromDate      ?? od.fromDate      ?? '';
                const toDate        = od.ToDate        ?? od.toDate        ?? '';
                const numDays       = od.NumberOfDays  ?? od.numberOfDays  ?? '';
                const isGroup       = od.IsGroupOd     ?? od.isGroupOd     ?? false;
                const groupName     = od.GroupName     ?? od.groupName     ?? '';
                const odId          = od.OdId ?? od.odId ?? '';
                // My own certificate for this OD — per-member, from certificates[].
                const myCertRow     = findMyCertificate(od);
                const certUrl       = myCertRow ? (myCertRow.CertificatePhotoUrl ?? myCertRow.certificatePhotoUrl ?? '') : '';

                // My own faculty decision — for a group OD spanning multiple
                // sections, this is MY OWN class staff's decision, which can
                // already be "Approved" even while the OD-level FacultyStatus
                // is still "Pending" (waiting on another section's staff).
                const myFacultyStatus = getMyFacultyStatus(od);
                const iAmRejected = myFacultyStatus === 'Rejected';

                const overall = iAmRejected ? 'rejected' : overallKey(myFacultyStatus, hodStatus);

                // Can still be cancelled by the student ONLY while no staff
                // has acted on it yet at all (matches the server-side check
                // in DeleteOdApplyAsync — OD-level FacultyStatus, not just
                // "my own" status, since a group OD can have one section
                // already decided even while mine is still Pending).
                const rawFacultyStatus = od.FacultyStatus ?? od.facultyStatus ?? 'Pending';
                const canCancel = rawFacultyStatus === 'Pending';

                const myRegUpper = (localStorage.getItem('registerNumber') || '').trim().toUpperCase();
                const groupTag = isGroup
                    ? `<span class="status-program" style="margin-left:8px">Group: ${groupName}</span>`
                    : '';
                const myStatusTag = iAmRejected
                    ? `<span class="badge-rejected" style="margin-left:6px">Your OD: Rejected</span>`
                    : '';

                // One-time top-right toast notification for this student's rejection on this OD.
                // Guarded with persistent storage so it fires exactly once per rejection event.
                if (iAmRejected) {
                    const persistentKey = `od_rejection_notified_${odId}_${myRegUpper}`;
                    const alertKey = `odRejectNotice_${odId}_${myRegUpper}`;
                    const fallbackKey = `odRejectNotice_${odId}`;
                    const legacyKey = `odRejectSeen_${odId}_${myRegUpper}`;
                    const legacyFallback = `odRejectSeen_${odId}`;
                    if (!localStorage.getItem(persistentKey) &&
                        !localStorage.getItem(alertKey) && !localStorage.getItem(fallbackKey) &&
                        !localStorage.getItem(legacyKey) && !localStorage.getItem(legacyFallback)) {
                        localStorage.setItem(persistentKey, '1');
                        localStorage.setItem(alertKey, '1');
                        localStorage.setItem(fallbackKey, '1');
                        localStorage.setItem(legacyKey, '1');
                        localStorage.setItem(legacyFallback, '1');
                        setTimeout(() => showRejectionToast(eventName, 'faculty', odId), 100);
                    }
                } else if (hodStatus === 'Rejected') {
                    // Whole OD (solo or group) rejected at the HOD stage.
                    const persistentKey = `od_hod_rejection_notified_${odId}_${myRegUpper}`;
                    const alertKey = `odHodRejectNotice_${odId}_${myRegUpper}`;
                    const fallbackKey = `odHodRejectNotice_${odId}`;
                    const legacyKey = `odHodRejectSeen_${odId}_${myRegUpper}`;
                    const legacyFallback = `odHodRejectSeen_${odId}`;
                    if (!localStorage.getItem(persistentKey) &&
                        !localStorage.getItem(alertKey) && !localStorage.getItem(fallbackKey) &&
                        !localStorage.getItem(legacyKey) && !localStorage.getItem(legacyFallback)) {
                        localStorage.setItem(persistentKey, '1');
                        localStorage.setItem(alertKey, '1');
                        localStorage.setItem(fallbackKey, '1');
                        localStorage.setItem(legacyKey, '1');
                        localStorage.setItem(legacyFallback, '1');
                        setTimeout(() => showRejectionToast(eventName, 'HOD', odId), 100);
                    }
                }

                // Certificate upload is only offered once the OD is FULLY
                // APPROVED (both staff and HOD) AND the OD's own dates have
                // passed — and never once staff has verified the certificate.
                const fullyApproved = overall === 'approved' && !iAmRejected;
                const completed = isOdCompleted(toDate);
                const dateCountdownText = odDateCountdownLabel(fromDate, toDate);
                const certVerified = !!(myCertRow && (myCertRow.CertificateVerified ?? myCertRow.certificateVerified ?? false));
                const certBtnHtml = certVerified
                    ? `<span class="cert-locked-badge" title="Certificate verified by staff — can no longer be changed">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                                <polyline points="22 4 12 14.01 9 11.01"/>
                            </svg>
                            Certificate Verified
                        </span>`
                    : (fullyApproved && completed)
                    ? `<button type="button" class="upload-cert-btn ${certUrl ? 'has-cert' : ''}" data-odid="${odId}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="17 8 12 3 7 8"/>
                                <line x1="12" y1="3" x2="12" y2="15"/>
                            </svg>
                            ${certUrl ? 'Update Certificate' : 'Upload Certificate'}
                        </button>`
                    : '';

                const isDateEdited = !!(od.IsDateEdited ?? od.isDateEdited);
                const dateEditedBy = od.DateEditedBy ?? od.dateEditedBy ?? 'Faculty/HOD';
                const startTimeStr = od.StartTime ?? od.startTime ?? null;
                const endTimeStr   = od.EndTime   ?? od.endTime   ?? null;
                const timeSpanText = startTimeStr ? `${formatTime12h(startTimeStr)}${endTimeStr ? ' – ' + formatTime12h(endTimeStr) : ''}` : '';

                const dateEditedBannerHtml = isDateEdited ? `
                    <div class="date-edited-alert-banner">
                        <div class="alert-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                                <circle cx="12" cy="12" r="10"></circle>
                                <line x1="12" y1="8" x2="12" y2="12"></line>
                                <line x1="12" y1="16" x2="12.01" y2="16"></line>
                            </svg>
                        </div>
                        <div class="alert-text">
                            <strong>Date &amp; Time was modified by ${escapeHtml(dateEditedBy)}</strong>
                            <span>Updated: ${fmtDate(fromDate)} to ${fmtDate(toDate)}${timeSpanText ? ' | Time: ' + timeSpanText : ''}</span>
                        </div>
                    </div>` : '';

                const isStaffApproved = (myFacultyStatus === 'Approved');
                const isHodApproved = (hodStatus === 'Approved');
                const canEdit = !isStaffApproved && !isHodApproved;

                const missingCerts = od.MissingPreviousCertificates ?? od.missingPreviousCertificates ?? [];
                const membersList = (od.RegisterNumbers ?? od.registerNumbers ?? '').split(',').map(r => r.trim()).filter(r => r);
                const totalGroupMembersCount = isGroup ? (membersList.length || 1) : 1;
                const missingCertBannerHtml = window.renderMissingCertWarningHtml ? window.renderMissingCertWarningHtml(missingCerts, isGroup, totalGroupMembersCount) : '';

                const memberStatusRows = isGroup ? resolveGroupMemberStatusRows(od) : [];
                const groupMembersStatusCardHtml = isGroup && memberStatusRows.length > 0
                    ? `<div class="card-group-member-statuses">
                        <div class="group-member-status-heading">Group Member Class Staff Status:</div>
                        <div class="group-member-status-chips">
                            ${memberStatusRows.map(m => {
                                const sLower = m.status.toLowerCase();
                                const bCls = sLower === 'approved' ? 'badge-approved' : sLower === 'rejected' ? 'badge-rejected' : 'badge-pending';
                                return `<div class="card-member-status-row" data-reg="${escapeHtml(m.registerNumber)}">
                                    <span class="card-member-ident"><strong>${escapeHtml(m.name)}</strong> (${escapeHtml(m.registerNumber)}) &middot; <small>${escapeHtml(m.classLabel)}</small></span>
                                    <span class="${bCls} card-member-badge">${escapeHtml(m.status)}</span>
                                </div>`;
                            }).join('')}
                        </div>
                    </div>`
                    : '';

                return `
                <div class="od-status-card" data-overall="${overall}" data-odid="${odId}">
                    ${missingCertBannerHtml}
                    ${dateEditedBannerHtml}
                    <div class="card-top">
                        <div>
                            <h4>${eventName} ${groupTag} ${myStatusTag}</h4>
                            <p>${college}</p>
                        </div>
                        <span class="badge-${overall}">${iAmRejected ? 'Rejected' : overallLabel(myFacultyStatus, hodStatus)}</span>
                    </div>
                    <div class="card-meta">
                        <span><strong>OD #:</strong> ${window.formatOdId ? window.formatOdId(odId) : odId}</span>
                        <span><strong>From:</strong> ${fmtDate(fromDate)}</span>
                        <span><strong>To:</strong> ${fmtDate(toDate)}</span>
                        <span><strong>Days:</strong> ${numDays}</span>
                        ${dateCountdownText ? `<span class="od-countdown-tag">${dateCountdownText}</span>` : ''}
                    </div>
                    <div class="status-row">
                        <div class="status-item">
                            <strong>Faculty:</strong>
                            <span class="badge-${bdg(myFacultyStatus)}">${myFacultyStatus}</span>
                        </div>
                        <div class="status-item">
                            <strong>HOD:</strong>
                            <span class="badge-${bdg(hodStatus)}">${hodStatus}</span>
                        </div>
                    </div>
                    ${groupMembersStatusCardHtml}
                    <div class="card-actions">
                        <button type="button" class="view-details-btn" data-odid="${odId}">View Details</button>
                        ${iAmRejected ? '' : `
                        <button type="button" class="print-report-btn" data-odid="${odId}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                                <polyline points="6 9 6 2 18 2 18 9"/>
                                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>
                                <rect x="6" y="14" width="12" height="8"/>
                            </svg>
                            Print Report
                        </button>`}
                        ${certBtnHtml}
                        ${canEdit ? `
                        <button type="button" class="edit-group-od-btn" data-odid="${odId}" title="Edit and resubmit this OD request">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                            </svg>
                            Edit OD
                        </button>` : ''}
                        ${canCancel ? `
                        <button type="button" class="cancel-od-btn" data-odid="${odId}" title="Withdraw this OD request before staff reviews it">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                                <line x1="18" y1="6" x2="6" y2="18"/>
                                <line x1="6" y1="6" x2="18" y2="18"/>
                            </svg>
                            Cancel OD
                        </button>` : ''}
                    </div>
                </div>`;
            }).join('');

            filterCards();

        } catch (err) {
            console.error('loadODStatus error:', err);
            list.innerHTML = `<div style="padding:24px;text-align:center;color:#ef4444">
                Network error — make sure backend is running on ${API_BASE}</div>`;
        }
    }

    // ── Delegated clicks on the status list: view details + print report + upload certificate ──
    document.getElementById('statusList')?.addEventListener('click', (e) => {
        const odId = e.target.closest('[data-odid]')?.dataset.odid;
        if (odId === undefined) return;

        const od = (window.currentOdList || []).find(
            o => String(o.OdId ?? o.odId ?? '') === String(odId)
        );
        if (!od) { showToast('error', 'Could not find OD details'); return; }

        if (e.target.closest('.print-report-btn')) {
            e.stopPropagation();
            printOdReport(od);
            return;
        }

        if (e.target.closest('.cancel-od-btn')) {
            e.stopPropagation();
            cancelOdApplication(odId, od);
            return;
        }

        if (e.target.closest('.edit-group-od-btn')) {
            e.stopPropagation();
            openEditGroupOdModal(od);
            return;
        }

        if (e.target.closest('.upload-cert-btn')) {
            e.stopPropagation();
            const myCert = findMyCertificate(od);
            const winningStatus = myCert ? (myCert.WinningStatus ?? myCert.winningStatus ?? '') : '';
            const certUrl = myCert ? (myCert.CertificatePhotoUrl ?? myCert.certificatePhotoUrl ?? '') : '';
            openCertModal(odId, winningStatus, !!certUrl);
            return;
        }

        if (e.target.closest('.view-details-btn') || e.target.closest('.od-status-card')) {
            openOdModal(od);
        }
    });

    // ── Helpers ──
    function overallKey(f, h) {
        if (h === 'Approved') return 'approved';
        if (h === 'Rejected' || f === 'Rejected') return 'rejected';
        return 'pending';
    }

    function overallLabel(f, h) {
        if (h === 'Approved') return 'Fully Approved ✓';
        if (h === 'Rejected') return 'Rejected by HOD';
        if (f === 'Rejected') return 'Rejected by Faculty';
        if (f === 'Approved') return 'Awaiting HOD';
        return 'Pending';
    }

    function bdg(s) {
        return s === 'Approved' ? 'approved' : s === 'Rejected' ? 'rejected' : 'pending';
    }

    function fmtDate(d) {
        if (!d) return '';
        try {
            const dt = new Date(d);
            return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB');
        } catch { return d; }
    }

    function setEl(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val ?? '';
    }

    function setBtnLoading(on) {
        const btn = document.getElementById('submitOdBtn');
        if (!btn) return;
        const t = btn.querySelector('.btn-text');
        const l = btn.querySelector('.btn-loader');
        if (t) t.style.display = on ? 'none'   : 'inline';
        if (l) l.style.display = on ? 'inline' : 'none';
        btn.disabled = on;
    }

    function showToast(type, msg, title) {
        const c = document.getElementById('toastContainer');
        if (!c) return;
        const t = document.createElement('div');
        t.className = `toast ${type}`;

        const icons = {
            success: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px;min-width:20px;margin-top:2px;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
            error: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px;min-width:20px;margin-top:2px;"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
            info: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px;min-width:20px;margin-top:2px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`
        };

        const iconHtml = icons[type] || icons.error;
        const titleHtml = title ? `<div style="font-weight:700;font-size:0.92rem;margin-bottom:3px;line-height:1.2;">${title}</div>` : '';

        t.innerHTML = `
            ${iconHtml}
            <div style="display:flex;flex-direction:column;flex:1;">
                ${titleHtml}
                <span class="toast-message" style="font-size:0.86rem;line-height:1.4;opacity:0.9;">${msg}</span>
            </div>
            <button class="toast-close" aria-label="Close" style="background:none;border:none;cursor:pointer;opacity:0.6;padding:4px;display:flex;align-items:center;margin-left:8px;color:inherit;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
            </button>
        `;

        c.appendChild(t);

        const closeBtn = t.querySelector('.toast-close');
        if (closeBtn) {
            closeBtn.onclick = () => {
                t.classList.add('toast-exit');
                setTimeout(() => t.remove(), 300);
            };
        }

        setTimeout(() => {
            if (t.parentNode) {
                t.classList.add('toast-exit');
                setTimeout(() => t.remove(), 300);
            }
        }, 5000);
    }

    document.getElementById('logoutBtn')?.addEventListener('click', () => {
        // Preserve the "rejection alert already seen" markers across logout —
        // otherwise clearing localStorage wipes them out and the rejection
        // popup incorrectly fires again the next time this student logs in.
        const seenEntries = Object.keys(localStorage)
            .filter(k => k.startsWith('od_rejection_') || k.startsWith('od_hod_rejection_') || k.startsWith('odReject') || k.startsWith('odHodReject'))
            .map(k => [k, localStorage.getItem(k)]);

        localStorage.clear();

        seenEntries.forEach(([k, v]) => localStorage.setItem(k, v));

        window.location.href = 'index.html';
    });

    // ── Student Academic Calendar Modal ──
    function initStudentAcademicCalendar() {
        const openBtn = document.getElementById('openStudentCalendarBtn');
        const modal = document.getElementById('studentCalendarModalOverlay');
        const closeBtn = document.getElementById('closeStudentCalendarModalBtn');
        const grid = document.getElementById('studentCalendarGrid');
        const label = document.getElementById('studentCalMonthLabel');
        const prevBtn = document.getElementById('studentCalPrevBtn');
        const nextBtn = document.getElementById('studentCalNextBtn');
        const refreshBtn = document.getElementById('studentCalRefreshBtn');

        if (!openBtn || !modal) return;

        let calKeys = [];
        let calIdx = 0;

        function buildKeys() {
            // Always rebuild so we get fresh month list on each open
            if (typeof CollegeWorkingDays === 'undefined') return;
            const seen = new Set();
            CollegeWorkingDays.list.forEach(d => seen.add(d.slice(0, 7)));
            calKeys = [...seen].sort();
        }

        async function loadData() {
            // Reset keys and index on each open so current month is always shown first
            calKeys = [];
            buildKeys();
            if (!calKeys.length) {
                if (grid) grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:24px;opacity:0.6;">Calendar not available.</div>';
                return;
            }
            // Navigate to current month
            const todayKey = new Date().toISOString().slice(0, 7);
            const idx = calKeys.indexOf(todayKey);
            calIdx = idx >= 0 ? idx : 0;

            // Show loading while syncing with backend
            if (grid) grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:24px;opacity:0.7;">Loading calendar…</div>';
            if (label) label.textContent = '…';

            const myDept   = (localStorage.getItem('userDept')    || '').trim();
            const myYear   = (localStorage.getItem('userYear')     || '').trim();
            const mySec    = (localStorage.getItem('userSection')  || '').trim();
            const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();

            if (typeof CollegeWorkingDays !== 'undefined' && CollegeWorkingDays.syncWithBackend) {
                await CollegeWorkingDays.syncWithBackend(API_BASE, myDept, myYear, mySec, myCourse);
            }

            renderMonth();
        }

        function renderMonth() {
            if (!grid || !calKeys.length) return;
            const monthKey = calKeys[calIdx];
            const [yearStr, monStr] = monthKey.split('-');
            const yearNum = parseInt(yearStr, 10);
            const monthNum = parseInt(monStr, 10) - 1;

            if (label) {
                label.textContent = new Date(yearNum, monthNum, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
            }
            if (prevBtn) prevBtn.disabled = calIdx <= 0;
            if (nextBtn) nextBtn.disabled = calIdx >= calKeys.length - 1;

            const firstDow = new Date(yearNum, monthNum, 1).getDay();
            const daysInMonth = new Date(yearNum, monthNum + 1, 0).getDate();

            let html = '';
            for (let i = 0; i < firstDow; i++) html += '<div class="calendar-day empty"></div>';

            const myDept = (localStorage.getItem('userDept')   || '').trim();
            const myYear = (localStorage.getItem('userYear')   || '').trim();
            const mySec  = (localStorage.getItem('userSection')|| '').trim();
            const myCourse = (localStorage.getItem('userCategory') || localStorage.getItem('userCourse') || '').trim();

            const today = new Date();
            const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

            for (let day = 1; day <= daysInMonth; day++) {
                const dateStr = `${yearStr}-${monStr}-${String(day).padStart(2, '0')}`;
                const special = typeof CollegeWorkingDays !== 'undefined' ? CollegeWorkingDays.getSpecialDay(dateStr, myDept, myYear, mySec, myCourse) : null;
                const isWorking = typeof CollegeWorkingDays !== 'undefined' ? CollegeWorkingDays.isWorkingDay(dateStr, myDept, myYear, mySec, myCourse) : true;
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

                html += `<div class="${classNames}" title="${escHtml(tooltip)}">
                    <span>${day}</span>
                    ${specialName ? `<span class="cal-special-label">${escHtml(specialName)}</span>` : (isToday ? '<span class="cal-special-label today-tag">Today</span>' : '')}
                </div>`;
            }

            // Fixed height: pad empty cells up to total 35 or 42 cells so month height does not jump
            const totalCells = firstDow + daysInMonth;
            const targetCells = totalCells > 35 ? 42 : 35;
            for (let i = totalCells; i < targetCells; i++) {
                html += '<div class="calendar-day empty"></div>';
            }

            grid.innerHTML = html;
        }

        openBtn.addEventListener('click', () => {
            modal.style.display = 'flex';
            modal.classList.add('active');
            loadData();
        });

        function close() {
            modal.style.display = 'none';
            modal.classList.remove('active');
        }

        if (closeBtn) closeBtn.addEventListener('click', close);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) close();
        });

        if (prevBtn) prevBtn.addEventListener('click', () => {
            if (calIdx > 0) { calIdx--; renderMonth(); }
        });
        if (nextBtn) nextBtn.addEventListener('click', () => {
            if (calIdx < calKeys.length - 1) { calIdx++; renderMonth(); }
        });
        if (refreshBtn) refreshBtn.addEventListener('click', () => {
            loadData();
        });
    }


    initStudentAcademicCalendar();

    // Attach Circular Analog Clock Picker to time inputs
    if (typeof AnalogClockPicker !== 'undefined') {
        AnalogClockPicker.attach(document.getElementById('startTime'));
        AnalogClockPicker.attach(document.getElementById('endTime'));
        AnalogClockPicker.attach(document.getElementById('groupStartTime'));
        AnalogClockPicker.attach(document.getElementById('groupEndTime'));
    }
});
