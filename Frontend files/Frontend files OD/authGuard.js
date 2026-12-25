/* authGuard.js
   Shared authentication and authorization helper for Student, Staff/Faculty, and HOD dashboards.
*/

function getAuthToken() {
    return localStorage.getItem('userToken') || '';
}

function logoutStudent() {
    const seenEntries = Object.keys(localStorage)
        .filter(k => k.startsWith('od_rejection_') || k.startsWith('od_hod_rejection_') || k.startsWith('odReject') || k.startsWith('odHodReject'))
        .map(k => [k, localStorage.getItem(k)]);
    localStorage.clear();
    seenEntries.forEach(([k, v]) => localStorage.setItem(k, v));
    window.location.href = 'index.html';
}

function logoutFaculty() {
    const seenEntries = Object.keys(localStorage)
        .filter(k => k.startsWith('od_rejection_') || k.startsWith('odReject') || k.startsWith('odHodReject'))
        .map(k => [k, localStorage.getItem(k)]);
    localStorage.clear();
    seenEntries.forEach(([k, v]) => localStorage.setItem(k, v));
    window.location.href = 'index.html';
}

function logoutHod() {
    const seenEntries = Object.keys(localStorage)
        .filter(k => k.startsWith('od_rejection_') || k.startsWith('odReject') || k.startsWith('odHodReject'))
        .map(k => [k, localStorage.getItem(k)]);
    localStorage.clear();
    seenEntries.forEach(([k, v]) => localStorage.setItem(k, v));
    window.location.href = 'index.html';
}

function handleAuth401() {
    if (localStorage.getItem('studentId')) {
        logoutStudent();
    } else if (localStorage.getItem('facultyId')) {
        logoutFaculty();
    } else if (localStorage.getItem('hodId')) {
        logoutHod();
    } else {
        localStorage.removeItem('userToken');
        window.location.href = 'index.html';
    }
}

const SAFE_RETRY_METHODS = new Set(['GET', 'HEAD']);
const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504]);

function isAbortError(err) {
    return !!err && (err.name === 'AbortError' || err.code === 20);
}

function buildTimedSignal(callerSignal, timeoutMs) {
    const controller = new AbortController();
    let timedOut = false;
    let onCallerAbort = null;

    if (callerSignal) {
        if (callerSignal.aborted) {
            controller.abort(callerSignal.reason);
        } else {
            onCallerAbort = () => controller.abort(callerSignal.reason);
            callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }
    }

    const timerId = timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs)
        : null;

    return {
        signal: controller.signal,
        didTimeout: () => timedOut,
        cleanup: () => {
            if (timerId !== null) clearTimeout(timerId);
            if (callerSignal && onCallerAbort) {
                callerSignal.removeEventListener('abort', onCallerAbort);
            }
        }
    };
}

function sleepWithSignal(ms, callerSignal) {
    return new Promise((resolve, reject) => {
        if (callerSignal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
        }
        const id = setTimeout(() => {
            if (callerSignal && onAbort) callerSignal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(id);
            reject(new DOMException('Aborted', 'AbortError'));
        };
        callerSignal?.addEventListener('abort', onAbort, { once: true });
    });
}

async function authFetch(url, options = {}) {
    const token = getAuthToken();
    const headers = { ...options.headers };
    if (token) {
        headers['Authorization'] = 'Bearer ' + token;
    }

    const method = (options.method || 'GET').toUpperCase();
    const isSafeGet = SAFE_RETRY_METHODS.has(method);
    const maxRetries = typeof options.retries === 'number' ? Math.max(0, options.retries) : (isSafeGet ? 2 : 0);
    const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : 15000;
    const callerSignal = options.signal || null;

    const { retries: _omitRetries, timeoutMs: _omitTimeout, signal: _omitSignal, ...restOptions } = options;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (callerSignal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }

        const timed = buildTimedSignal(callerSignal, timeoutMs);
        try {
            const response = await fetch(url, { ...restOptions, headers, signal: timed.signal });
            timed.cleanup();

            if (response.status === 401) {
                console.warn('Session expired or unauthorized (401). Redirecting to login...');
                handleAuth401();
                return response;
            }

            if (isSafeGet && RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
                await sleepWithSignal(600 * (attempt + 1), callerSignal);
                continue;
            }

            return response;
        } catch (err) {
            timed.cleanup();

            if (callerSignal?.aborted) {
                throw new DOMException('Aborted', 'AbortError');
            }

            const transient = timed.didTimeout() || !isAbortError(err);
            if (isSafeGet && transient && attempt < maxRetries) {
                await sleepWithSignal(600 * (attempt + 1), callerSignal);
                continue;
            }

            if (timed.didTimeout()) {
                const timeoutErr = new Error('Request timed out while waiting for the server.');
                timeoutErr.name = 'NetworkTimeoutError';
                timeoutErr.isNetworkError = true;
                timeoutErr.isTimeout = true;
                throw timeoutErr;
            }

            if (err && !isAbortError(err)) {
                err.isNetworkError = true;
            }
            throw err;
        }
    }
}

function requireStudent() {
    if (!getAuthToken() ||
        !localStorage.getItem('studentId') ||
        !localStorage.getItem('userName') ||
        !localStorage.getItem('registerNumber')) {
        window.location.href = 'index.html';
    }
}

function requireFaculty() {
    if (!getAuthToken() ||
        !localStorage.getItem('facultyId') ||
        !localStorage.getItem('userName') ||
        !localStorage.getItem('userDept')) {
        window.location.href = 'index.html';
    }
}

function requireHod() {
    if (!getAuthToken() ||
        !localStorage.getItem('hodId') ||
        !localStorage.getItem('userName') ||
        !localStorage.getItem('userDept')) {
        window.location.href = 'index.html';
    }
}

if (typeof window !== 'undefined') {
    window.getAuthToken = getAuthToken;
    window.authFetch = authFetch;
    window.logoutStudent = logoutStudent;
    window.logoutFaculty = logoutFaculty;
    window.logoutHod = logoutHod;
    window.requireStudent = requireStudent;
    window.requireFaculty = requireFaculty;
    window.requireHod = requireHod;
}
