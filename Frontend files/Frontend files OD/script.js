const API_BASE = 'https://od-application-backend.onrender.com';

document.addEventListener('DOMContentLoaded', () => {
    // ── Logo Reveal Intro Animation ─────────────────────────────────────
    const logoOverlay = document.getElementById('logoRevealOverlay');
    const rollNumberInput = document.getElementById('rollNumber');
    const passwordInput = document.getElementById('password');

    if (logoOverlay) {
        let isFinished = false;
        const finishIntro = () => {
            if (isFinished) return;
            isFinished = true;
            logoOverlay.style.display = 'none';
            rollNumberInput?.focus();
        };

        // Skip immediately on click or any keypress
        logoOverlay.addEventListener('click', finishIntro);
        window.addEventListener('keydown', finishIntro, { once: true });

        // Auto-cleanup after CSS animation completes
        setTimeout(finishIntro, 2020);
    }

    const loginForm = document.getElementById('loginForm');
    const togglePasswordBtn = document.getElementById('togglePassword');
    const loginButton = document.getElementById('loginButton');
    let isLoggingIn = false;

    togglePasswordBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (passwordInput.disabled || togglePasswordBtn.disabled) return;
        const isPassword = passwordInput.type === 'password';
        passwordInput.type = isPassword ? 'text' : 'password';
        const eyeOpen = togglePasswordBtn.querySelector('.eye-open');
        const eyeClosed = togglePasswordBtn.querySelector('.eye-closed');
        eyeOpen.style.display = isPassword ? 'none' : 'block';
        eyeClosed.style.display = isPassword ? 'block' : 'none';
    });

    rollNumberInput.addEventListener('input', () => clearError('rollno'));
    passwordInput.addEventListener('input', () => clearError('password'));

    // ── Contact Admin & Request Demo modal ────────────────────────────────
    const signupLink = document.getElementById('signupLink');
    const contactAdminOverlay = document.getElementById('contactAdminOverlay');
    const contactAdminClose = document.getElementById('contactAdminClose');
    const contactAdminForm = document.getElementById('contactAdminForm');
    const contactAdminSubmit = document.getElementById('contactAdminSubmit');

    const tabBtnContactIssue = document.getElementById('tabBtnContactIssue');
    const tabBtnRequestDemo = document.getElementById('tabBtnRequestDemo');
    const requestDemoForm = document.getElementById('requestDemoForm');
    const requestDemoSubmit = document.getElementById('requestDemoSubmit');
    const demoName = document.getElementById('demoName');
    const demoMobile = document.getElementById('demoMobile');
    const demoOrg = document.getElementById('demoOrg');
    const demoRecipientEmail = document.getElementById('demoRecipientEmail');
    const demoDescription = document.getElementById('demoDescription');
    const contactModalTitle = document.getElementById('contactModalTitle');

    function switchContactTab(tab) {
        if (tab === 'demo') {
            tabBtnContactIssue?.classList.remove('active');
            tabBtnRequestDemo?.classList.add('active');
            if (contactAdminForm) contactAdminForm.style.display = 'none';
            if (requestDemoForm) requestDemoForm.style.display = 'flex';
            if (contactModalTitle) contactModalTitle.textContent = 'Request a Demo';
            demoName?.focus();
        } else {
            tabBtnRequestDemo?.classList.remove('active');
            tabBtnContactIssue?.classList.add('active');
            if (requestDemoForm) requestDemoForm.style.display = 'none';
            if (contactAdminForm) contactAdminForm.style.display = 'flex';
            if (contactModalTitle) contactModalTitle.textContent = 'Contact Admin';
        }
    }

    if (tabBtnContactIssue && tabBtnRequestDemo) {
        tabBtnContactIssue.addEventListener('click', () => switchContactTab('issue'));
        tabBtnRequestDemo.addEventListener('click', () => switchContactTab('demo'));
    }

    if (signupLink && contactAdminOverlay) {
        signupLink.addEventListener('click', (e) => {
            e.preventDefault();
            contactAdminOverlay.style.display = 'flex';
            switchContactTab('issue');
        });

        contactAdminClose?.addEventListener('click', () => {
            contactAdminOverlay.style.display = 'none';
        });

        contactAdminOverlay.addEventListener('click', (e) => {
            if (e.target === contactAdminOverlay) contactAdminOverlay.style.display = 'none';
        });

        // Existing Contact Admin submission
        contactAdminForm?.addEventListener('submit', async (e) => {
            e.preventDefault();

            const registerNumber = document.getElementById('contactRegNo').value.trim();
            const dob = document.getElementById('contactDob').value;
            const password = document.getElementById('contactPassword').value.trim();
            const role = document.getElementById('contactRole').value;
            const message = document.getElementById('contactReport').value.trim();

            if (!registerNumber || !dob || !password || !message) {
                showToast('error', 'Please fill in all fields');
                return;
            }

            setContactLoading(true);

            try {
                const response = await fetch(`${API_BASE}/api/Admin/ContactAdmin`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ registerNumber, dob, password, role, message })
                });

                if (response.ok) {
                    showToast('success', 'Your request has been sent to the admin.');
                    contactAdminForm.reset();
                    contactAdminOverlay.style.display = 'none';
                } else {
                    const err = await response.json().catch(() => ({}));
                    showToast('error', err.message || 'Could not send your request.');
                }
            } catch (err) {
                console.error('Contact admin error:', err);
                showToast('error', 'Could not reach the server. Please try again.');
            } finally {
                setContactLoading(false);
            }
        });

        // Request a Demo submission (Name, Mobile Number, Organization Name, Recipient Email, Description)
        requestDemoForm?.addEventListener('submit', async (e) => {
            e.preventDefault();

            const name = (demoName?.value || '').trim();
            const mobileNumber = (demoMobile?.value || '').trim();
            const organizationName = (demoOrg?.value || '').trim();
            const recipientEmail = (demoRecipientEmail?.value || '').trim();
            const description = (demoDescription?.value || '').trim();

            if (!name) {
                showToast('error', 'Please enter your name.');
                demoName?.focus();
                return;
            }

            if (!mobileNumber) {
                showToast('error', 'Please enter your mobile number.');
                demoMobile?.focus();
                return;
            }

            const cleanDigits = mobileNumber.replace(/[\s\-\(\)\+]/g, '');
            if (!/^[0-9]{7,15}$/.test(cleanDigits)) {
                showToast('error', 'Please enter a valid mobile number (7 to 15 digits).');
                demoMobile?.focus();
                return;
            }

            if (!organizationName) {
                showToast('error', 'Please enter your organization name.');
                demoOrg?.focus();
                return;
            }

            if (!recipientEmail) {
                showToast('error', 'Please enter the recipient email address.');
                demoRecipientEmail?.focus();
                return;
            }

            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(recipientEmail)) {
                showToast('error', 'Please enter a valid recipient email address.');
                demoRecipientEmail?.focus();
                return;
            }

            if (!description) {
                showToast('error', 'Please enter a description for your demo request.');
                demoDescription?.focus();
                return;
            }

            setRequestDemoLoading(true);

            try {
                const response = await fetch(`${API_BASE}/api/Admin/RequestDemo`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name, mobileNumber, organizationName, recipientEmail, description })
                });

                if (response.ok) {
                    showToast('success', 'Demo request sent successfully.');
                    requestDemoForm.reset();
                    contactAdminOverlay.style.display = 'none';
                } else {
                    const err = await response.json().catch(() => ({}));
                    showToast('error', err.message || 'Unable to send your demo request. Please try again.');
                }
            } catch (err) {
                console.error('Request demo error:', err);
                showToast('error', 'Unable to send your demo request. Please try again.');
            } finally {
                setRequestDemoLoading(false);
            }
        });
    }

    function setContactLoading(on) {
        if (!contactAdminSubmit) return;
        const btnText = contactAdminSubmit.querySelector('.btn-text');
        const btnLoader = contactAdminSubmit.querySelector('.btn-loader');
        if (btnText) btnText.style.display = on ? 'none' : 'block';
        if (btnLoader) btnLoader.style.display = on ? 'block' : 'none';
        contactAdminSubmit.disabled = on;
    }

    function setRequestDemoLoading(on) {
        if (!requestDemoSubmit) return;
        const btnText = requestDemoSubmit.querySelector('.btn-text');
        const btnLoader = requestDemoSubmit.querySelector('.btn-loader');
        if (btnText) btnText.style.display = on ? 'none' : 'block';
        if (btnLoader) btnLoader.style.display = on ? 'block' : 'none';
        requestDemoSubmit.disabled = on;
    }

    // ── Forgot Password flow ─────────────────────────────────────────────
    const forgotPasswordLink = document.getElementById('forgotPassword');
    const forgotPasswordOverlay = document.getElementById('forgotPasswordOverlay');
    const forgotPasswordClose = document.getElementById('forgotPasswordClose');
    const forgotModalTitle = document.getElementById('forgotModalTitle');

    const forgotStep1Form = document.getElementById('forgotStep1Form');
    const forgotEmailInput = document.getElementById('forgotEmail');
    const forgotSendCodeBtn = document.getElementById('forgotSendCodeBtn');

    const forgotStep2Form = document.getElementById('forgotStep2Form');
    const forgotCodeInput = document.getElementById('forgotCode');
    const forgotEmailDisplay = document.getElementById('forgotEmailDisplay');
    const forgotVerifyCodeBtn = document.getElementById('forgotVerifyCodeBtn');
    const forgotBackToStep1Btn = document.getElementById('forgotBackToStep1Btn');
    const forgotResendLink = document.getElementById('forgotResendLink');

    const forgotStep3Form = document.getElementById('forgotStep3Form');
    const forgotNewPasswordInput = document.getElementById('forgotNewPassword');
    const forgotConfirmPasswordInput = document.getElementById('forgotConfirmPassword');
    const forgotResetSubmitBtn = document.getElementById('forgotResetSubmitBtn');
    const toggleForgotNewPasswordBtn = document.getElementById('toggleForgotNewPassword');
    const toggleForgotConfirmPasswordBtn = document.getElementById('toggleForgotConfirmPassword');

    toggleForgotNewPasswordBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        if (!forgotNewPasswordInput) return;
        const isPass = forgotNewPasswordInput.type === 'password';
        forgotNewPasswordInput.type = isPass ? 'text' : 'password';
        const eyeOpen = toggleForgotNewPasswordBtn.querySelector('.eye-open');
        const eyeClosed = toggleForgotNewPasswordBtn.querySelector('.eye-closed');
        if (eyeOpen) eyeOpen.style.display = isPass ? 'none' : 'block';
        if (eyeClosed) eyeClosed.style.display = isPass ? 'block' : 'none';
    });

    toggleForgotConfirmPasswordBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        if (!forgotConfirmPasswordInput) return;
        const isPass = forgotConfirmPasswordInput.type === 'password';
        forgotConfirmPasswordInput.type = isPass ? 'text' : 'password';
        const eyeOpen = toggleForgotConfirmPasswordBtn.querySelector('.eye-open');
        const eyeClosed = toggleForgotConfirmPasswordBtn.querySelector('.eye-closed');
        if (eyeOpen) eyeOpen.style.display = isPass ? 'none' : 'block';
        if (eyeClosed) eyeClosed.style.display = isPass ? 'block' : 'none';
    });

    const forgotStep4Success = document.getElementById('forgotStep4Success');
    const forgotSuccessLoginBtn = document.getElementById('forgotSuccessLoginBtn');

    let currentResetEmail = '';
    let verifiedResetCode = '';

    function showForgotStep(step) {
        if (forgotStep1Form) forgotStep1Form.style.display = step === 1 ? 'block' : 'none';
        if (forgotStep2Form) forgotStep2Form.style.display = step === 2 ? 'block' : 'none';
        if (forgotStep3Form) forgotStep3Form.style.display = step === 3 ? 'block' : 'none';
        if (forgotStep4Success) forgotStep4Success.style.display = step === 4 ? 'block' : 'none';

        if (forgotModalTitle) {
            if (step === 1) forgotModalTitle.textContent = 'Forgot Password';
            else if (step === 2) forgotModalTitle.textContent = 'Enter Verification Code';
            else if (step === 3) forgotModalTitle.textContent = 'Create New Password';
            else if (step === 4) forgotModalTitle.textContent = 'Password Reset';
        }
    }

    function resetForgotForms() {
        if (forgotStep1Form) forgotStep1Form.reset();
        if (forgotStep2Form) forgotStep2Form.reset();
        if (forgotStep3Form) forgotStep3Form.reset();
        if (forgotNewPasswordInput) forgotNewPasswordInput.type = 'password';
        if (forgotConfirmPasswordInput) forgotConfirmPasswordInput.type = 'password';
        if (toggleForgotNewPasswordBtn) {
            const op = toggleForgotNewPasswordBtn.querySelector('.eye-open');
            const cl = toggleForgotNewPasswordBtn.querySelector('.eye-closed');
            if (op) op.style.display = 'block';
            if (cl) cl.style.display = 'none';
        }
        if (toggleForgotConfirmPasswordBtn) {
            const op = toggleForgotConfirmPasswordBtn.querySelector('.eye-open');
            const cl = toggleForgotConfirmPasswordBtn.querySelector('.eye-closed');
            if (op) op.style.display = 'block';
            if (cl) cl.style.display = 'none';
        }
        currentResetEmail = '';
        verifiedResetCode = '';
        showForgotStep(1);
    }

    if (forgotPasswordLink && forgotPasswordOverlay) {
        forgotPasswordLink.addEventListener('click', (e) => {
            e.preventDefault();
            resetForgotForms();
            forgotPasswordOverlay.style.display = 'flex';
        });

        forgotPasswordClose?.addEventListener('click', () => {
            forgotPasswordOverlay.style.display = 'none';
        });

        forgotPasswordOverlay.addEventListener('click', (e) => {
            if (e.target === forgotPasswordOverlay) forgotPasswordOverlay.style.display = 'none';
        });

        forgotBackToStep1Btn?.addEventListener('click', () => {
            showForgotStep(1);
        });

        forgotSuccessLoginBtn?.addEventListener('click', () => {
            forgotPasswordOverlay.style.display = 'none';
            resetForgotForms();
        });

        // Step 1: Submit Email -> Send Code
        forgotStep1Form?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = forgotEmailInput.value.trim();
            if (!email) {
                showToast('error', 'Please enter your registered Gmail address.');
                return;
            }

            setBtnLoading(forgotSendCodeBtn, true, 'Sending Code...');
            try {
                const res = await fetch(API_BASE + '/api/Auth/ForgotPassword/SendCode', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });

                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    currentResetEmail = email;
                    if (forgotEmailDisplay) forgotEmailDisplay.textContent = email;
                    showToast('success', data.message || 'Verification code sent to your email.');
                    showForgotStep(2);
                    if (forgotCodeInput) forgotCodeInput.focus();
                } else {
                    showToast('error', data.message || 'Could not send verification code.');
                }
            } catch (err) {
                console.error('SendCode error:', err);
                showToast('error', 'Network error. Please try again.');
            } finally {
                setBtnLoading(forgotSendCodeBtn, false, 'Send Verification Code');
            }
        });

        // Resend code link in step 2
        forgotResendLink?.addEventListener('click', async (e) => {
            e.preventDefault();
            if (!currentResetEmail) {
                showForgotStep(1);
                return;
            }
            showToast('info', 'Resending verification code...');
            try {
                const res = await fetch(API_BASE + '/api/Auth/ForgotPassword/SendCode', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: currentResetEmail })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    showToast('success', 'A new verification code has been sent.');
                } else {
                    showToast('error', data.message || 'Could not resend code.');
                }
            } catch (err) {
                showToast('error', 'Network error. Please try again.');
            }
        });

        // Step 2: Submit Code -> Verify
        forgotStep2Form?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const code = forgotCodeInput.value.trim();
            if (!code || code.length < 4) {
                showToast('error', 'Please enter the verification code.');
                return;
            }

            setBtnLoading(forgotVerifyCodeBtn, true, 'Verifying...');
            try {
                const res = await fetch(API_BASE + '/api/Auth/ForgotPassword/VerifyCode', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: currentResetEmail, code })
                });

                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    verifiedResetCode = code;
                    showToast('success', 'Verification code confirmed.');
                    showForgotStep(3);
                    if (forgotNewPasswordInput) forgotNewPasswordInput.focus();
                } else {
                    showToast('error', data.message || 'Invalid verification code.');
                }
            } catch (err) {
                console.error('VerifyCode error:', err);
                showToast('error', 'Network error. Please try again.');
            } finally {
                setBtnLoading(forgotVerifyCodeBtn, false, 'Verify');
            }
        });

        // Step 3: Submit New Password & Confirm -> Reset Password
        forgotStep3Form?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const newPassword = forgotNewPasswordInput.value.trim();
            const confirmPassword = forgotConfirmPasswordInput.value.trim();

            if (!newPassword || !confirmPassword) {
                showToast('error', 'Please enter and confirm your new password.');
                return;
            }

            if (newPassword !== confirmPassword) {
                showToast('error', 'New Password and Confirm Password do not match.');
                return;
            }

            setBtnLoading(forgotResetSubmitBtn, true, 'Resetting Password...');
            try {
                const res = await fetch(API_BASE + '/api/Auth/ForgotPassword/ResetPassword', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: currentResetEmail,
                        code: verifiedResetCode,
                        newPassword,
                        confirmPassword
                    })
                });

                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    showToast('success', 'Password reset successfully!');
                    showForgotStep(4);
                } else {
                    showToast('error', data.message || 'Could not reset password.');
                }
            } catch (err) {
                console.error('ResetPassword error:', err);
                showToast('error', 'Network error. Please try again.');
            } finally {
                setBtnLoading(forgotResetSubmitBtn, false, 'Reset Password');
            }
        });
    }

    function setBtnLoading(btn, on, text) {
        if (!btn) return;
        const btnText = btn.querySelector('.btn-text');
        const btnLoader = btn.querySelector('.btn-loader');
        if (btnText) {
            btnText.textContent = text;
            btnText.style.display = on ? 'none' : 'block';
        }
        if (btnLoader) btnLoader.style.display = on ? 'block' : 'none';
        btn.disabled = on;
    }

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isLoggingIn) return;
        clearError('rollno');
        clearError('password');

        const rollNumber = rollNumberInput.value.trim();
        const password = passwordInput.value.trim();

        if (!rollNumber) {
            showError('rollno', 'Register / Employee number required');
            return;
        }
        if (!password) {
            showError('password', 'Password required');
            return;
        }

        isLoggingIn = true;
        setLoading(true);
        let loginSucceeded = false;
        try {
            loginSucceeded = await loginChain(rollNumber, password);
        } catch (err) {
            console.error(err);
            showToast('error', 'Network error while signing in. Please try again.');
        } finally {
            if (!loginSucceeded) {
                isLoggingIn = false;
                setLoading(false);
            }
        }
    });

    async function loginChain(identifier, password) {
        const [studentSettled, facultySettled, hodSettled] = await Promise.allSettled([
            tryLogin(`${API_BASE}/api/Student/login`, { registerNumber: identifier, password: password }),
            tryLogin(`${API_BASE}/api/Faculty/Login`, { employeeNumber: identifier, password: password }),
            tryLogin(`${API_BASE}/api/Hod/Login`, { employeeNumber: identifier, password: password })
        ]);

        const studentResult = studentSettled.status === 'fulfilled' ? studentSettled.value : { success: false };
        const facultyResult = facultySettled.status === 'fulfilled' ? facultySettled.value : { success: false };
        const hodResult = hodSettled.status === 'fulfilled' ? hodSettled.value : { success: false };

        if (studentResult.success) {
            localStorage.setItem('userType', 'student');
            if (studentResult.data.token) {
                localStorage.setItem('userToken', studentResult.data.token);
            }
            localStorage.setItem('studentId', studentResult.data.studentId);
            localStorage.setItem('userName', studentResult.data.name);
            localStorage.setItem('userDept', studentResult.data.department);
            localStorage.setItem('userSection', studentResult.data.section || '');
            localStorage.setItem('userEmail', studentResult.data.email || '');
            localStorage.setItem('userCategory', studentResult.data.category || 'UG');
            localStorage.setItem('registerNumber', studentResult.data.registerNumber);
            if (studentResult.data.year) localStorage.setItem('userYear', String(studentResult.data.year));
            if (studentResult.data.semester) localStorage.setItem('userSemester', String(studentResult.data.semester));
            if (studentResult.data.dob) localStorage.setItem('userDob', String(studentResult.data.dob));
            else localStorage.removeItem('userDob');
            showToast('success', 'Student login successful!');
            setTimeout(() => window.location.href = 'student.html', 200);
            return true;
        }

        if (studentResult.error && studentResult.status === 403) {
            showToast('error', studentResult.error);
            return false;
        }

        if (facultyResult.success) {
            localStorage.setItem('userType', 'faculty');
            if (facultyResult.data.token) {
                localStorage.setItem('userToken', facultyResult.data.token);
            }
            localStorage.setItem('facultyId', facultyResult.data.facultyId);
            localStorage.setItem('userName', facultyResult.data.name);
            localStorage.setItem('userRollNumber', facultyResult.data.rollNumber || '');
            localStorage.setItem('userDept', facultyResult.data.department);
            localStorage.setItem('userSection', facultyResult.data.section || '');
            localStorage.setItem('userYear', facultyResult.data.year || '');
            localStorage.setItem('userCategory', facultyResult.data.category || 'UG');
            localStorage.setItem('staffRole', facultyResult.data.staffRole || '');
            localStorage.setItem('staffIsClassCoordinator', facultyResult.data.isClassCoordinator ? 'true' : 'false');
            localStorage.setItem('staffIsEventCoordinator', facultyResult.data.isEventCoordinator ? 'true' : 'false');
            localStorage.setItem('staffCompetitionTypeId', facultyResult.data.competitionTypeId ? String(facultyResult.data.competitionTypeId) : '');
            localStorage.setItem('staffCompetitionTypeName', facultyResult.data.competitionTypeName || '');
            showToast('success', 'Faculty login successful!');
            setTimeout(() => window.location.href = 'teacher.html', 200);
            return true;
        }

        if (facultyResult.error && facultyResult.status === 403) {
            showToast('error', facultyResult.error);
            return false;
        }

        if (hodResult.success) {
            localStorage.setItem('userType', 'hod');
            if (hodResult.data.token) {
                localStorage.setItem('userToken', hodResult.data.token);
            }
            localStorage.setItem('hodId', hodResult.data.hodId);
            localStorage.setItem('userName', hodResult.data.name);
            localStorage.setItem('userRollNumber', hodResult.data.rollNumber || '');
            localStorage.setItem('userDept', hodResult.data.department);
            localStorage.setItem('userCategory', hodResult.data.category || 'UG');
            showToast('success', 'HOD login successful!');
            setTimeout(() => window.location.href = 'hod.html', 200);
            return true;
        }

        if (hodResult.error && hodResult.status === 403) {
            showToast('error', hodResult.error);
            return false;
        }

        if (studentResult.networkError && facultyResult.networkError && hodResult.networkError) {
            showToast('error', 'Unable to connect to server. Please try again.');
        } else {
            showToast('error', 'Invalid credentials');
        }
        return false;
    }

    async function tryLogin(url, body) {
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            if (response.ok) {
                const data = await response.json();
                return { success: true, data };
            }
            const errData = await response.json().catch(() => ({}));
            return { success: false, data: null, error: errData.message || null, status: response.status };
        } catch (err) {
            console.error('Login error:', err);
            return { success: false, data: null, error: null, status: 0, networkError: true };
        }
    }

    function showError(field, message) {
        const group = document.getElementById(`${field}-group`);
        const err = document.getElementById(`${field}-error`);
        if (group) group.classList.add('error');
        if (err) err.textContent = message;
    }

    function clearError(field) {
        const group = document.getElementById(`${field}-group`);
        const err = document.getElementById(`${field}-error`);
        if (group) group.classList.remove('error');
        if (err) err.textContent = '';
    }

    function setLoading(on) {
        const btnText = loginButton.querySelector('.btn-text');
        const btnLoader = loginButton.querySelector('.btn-loader');
        if (btnText) {
            btnText.textContent = on ? 'Signing in...' : 'Sign In';
            btnText.style.display = 'flex';
        }
        if (btnLoader) btnLoader.style.display = on ? 'flex' : 'none';
        if (rollNumberInput) rollNumberInput.disabled = on;
        if (passwordInput) passwordInput.disabled = on;
        if (togglePasswordBtn) togglePasswordBtn.disabled = on;
        loginButton.disabled = on;
        loginForm.setAttribute('aria-busy', on ? 'true' : 'false');
    }

    function showToast(type, message) {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        const icons = {
            success: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
            error: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
        };
        toast.innerHTML = `${icons[type] || icons.error}
            <span class="toast-message">${message}</span>
            <button class="toast-close" aria-label="Close">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
            </button>`;
        container.appendChild(toast);
        toast.querySelector('.toast-close').addEventListener('click', () => toast.remove());
        setTimeout(() => toast.remove(), 4000);
    }
});