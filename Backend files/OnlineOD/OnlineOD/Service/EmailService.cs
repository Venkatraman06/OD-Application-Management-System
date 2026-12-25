using Google.Apis.Auth.OAuth2;
using Google.Apis.Auth.OAuth2.Flows;
using Google.Apis.Auth.OAuth2.Responses;
using Google.Apis.Gmail.v1;
using Google.Apis.Gmail.v1.Data;
using Google.Apis.Services;
using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace OnlineOD.Services
{
    public class EmailService
    {
        private readonly IConfiguration _config;
        private static readonly HttpClient _httpClient = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };

        public EmailService(IConfiguration config)
        {
            _config = config;
        }

        // ── Token helper (HMAC-SHA256, URL-safe base64) ──────────────────────
        private string GetTokenSecret()
        {
            var secret = Environment.GetEnvironmentVariable("EmailSettings__TokenSecret")
                         ?? _config["EmailSettings:TokenSecret"];

            if (string.IsNullOrWhiteSpace(secret) || secret.Equals("YOUR_TOKEN_SECRET", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("[EmailService] Missing required configuration: 'EmailSettings:TokenSecret' (or environment variable 'EmailSettings__TokenSecret'). Email approval tokens cannot be generated or validated without a configured secret.");
            }

            return secret.Trim();
        }

        private string GenerateToken(int odId, string action)
        {
            var secret = GetTokenSecret();
            var raw = $"{odId}:{action}:{secret}";
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(raw));
            return Convert.ToBase64String(bytes)
                          .Replace("+", "-").Replace("/", "_").Replace("=", "");
        }

        public bool ValidateToken(int odId, string action, string token)
        {
            try
            {
                return token == GenerateToken(odId, action);
            }
            catch (InvalidOperationException ex)
            {
                Console.WriteLine(ex.Message);
                return false;
            }
        }

        // ── Shared send helper ────────────────────────────────────────────────
        private async Task SendAsync(string toEmail, string toName, string subject, string htmlBody, string? replyToEmail = null)
        {
            var senderName = Environment.GetEnvironmentVariable("EmailSettings__SenderName")
                          ?? _config["EmailSettings:SenderName"]
                          ?? "OD Application";

            // 1. Check for Gmail API configuration (primary provider used by OD system over HTTPS)
            var gmailClientId = Environment.GetEnvironmentVariable("Gmail__ClientId")
                             ?? _config["Gmail:ClientId"];
            var gmailClientSecret = Environment.GetEnvironmentVariable("Gmail__ClientSecret")
                                 ?? _config["Gmail:ClientSecret"];
            var gmailRefreshToken = Environment.GetEnvironmentVariable("Gmail__RefreshToken")
                                 ?? _config["Gmail:RefreshToken"];
            var gmailSenderEmail = Environment.GetEnvironmentVariable("Gmail__SenderEmail")
                                ?? _config["Gmail:SenderEmail"];

            bool hasGmailApi = !string.IsNullOrWhiteSpace(gmailClientId)
                            && !string.IsNullOrWhiteSpace(gmailClientSecret)
                            && !string.IsNullOrWhiteSpace(gmailRefreshToken)
                            && !string.IsNullOrWhiteSpace(gmailSenderEmail)
                            && !gmailClientId.Equals("YOUR_CLIENT_ID", StringComparison.OrdinalIgnoreCase);

            if (hasGmailApi)
            {
                try
                {
                    await SendViaGmailApiAsync(gmailClientId!.Trim(), gmailClientSecret!.Trim(), gmailRefreshToken!.Trim(),
                                               senderName, gmailSenderEmail!.Trim(), toEmail, toName, subject, htmlBody, replyToEmail);
                    return;
                }
                catch (Exception gEx)
                {
                    Console.WriteLine($"[EmailService] Gmail API send failed: {gEx.Message}. Attempting fallback...");
                }
            }

            // 2. Check for MailKit / SMTP configuration
            var smtpSenderEmail = Environment.GetEnvironmentVariable("EmailSettings__SenderEmail")
                               ?? _config["EmailSettings:SenderEmail"]
                               ?? gmailSenderEmail;
            var smtpSenderPassword = Environment.GetEnvironmentVariable("EmailSettings__SenderPassword")
                                  ?? _config["EmailSettings:SenderPassword"];

            bool hasSmtp = !string.IsNullOrWhiteSpace(smtpSenderEmail)
                        && !smtpSenderEmail.Equals("YOUR_EMAIL@gmail.com", StringComparison.OrdinalIgnoreCase)
                        && !string.IsNullOrWhiteSpace(smtpSenderPassword)
                        && !smtpSenderPassword.Equals("YOUR_APP_PASSWORD", StringComparison.OrdinalIgnoreCase);

            if (hasSmtp)
            {
                await SendViaSmtpAsync(senderName, smtpSenderEmail!.Trim(), toEmail, toName, subject, htmlBody, replyToEmail);
                return;
            }

            // 3. Check for Resend API configuration
            var resendApiKey = Environment.GetEnvironmentVariable("EmailSettings__ResendApiKey")
                            ?? Environment.GetEnvironmentVariable("RESEND_API_KEY")
                            ?? _config["EmailSettings:ResendApiKey"];

            if (!string.IsNullOrWhiteSpace(resendApiKey))
            {
                var resendSender = !string.IsNullOrWhiteSpace(smtpSenderEmail) ? smtpSenderEmail : "onboarding@resend.dev";
                await SendViaResendAsync(resendApiKey.Trim(), senderName, resendSender, toEmail, subject, htmlBody, replyToEmail);
                return;
            }

            throw new InvalidOperationException("[EmailService] No email provider configured. Please configure Gmail API (Gmail__ClientId, Gmail__ClientSecret, Gmail__RefreshToken, Gmail__SenderEmail) or SMTP (EmailSettings__SenderEmail, EmailSettings__SenderPassword).");
        }

        private async Task SendViaGmailApiAsync(
            string clientId, string clientSecret, string refreshToken,
            string senderName, string senderEmail,
            string toEmail, string toName,
            string subject, string htmlBody,
            string? replyToEmail = null)
        {
            Console.WriteLine($"[EmailService] [Gmail API Step 1/3] Preparing MIME message for {toEmail}...");

            var message = new MimeMessage();
            message.From.Add(new MailboxAddress(senderName, senderEmail));
            message.To.Add(new MailboxAddress(toName, toEmail));
            if (!string.IsNullOrWhiteSpace(replyToEmail))
            {
                message.ReplyTo.Add(new MailboxAddress(toName == "Admin" ? "Customer" : toName, replyToEmail.Trim()));
            }
            message.Subject = subject;
            message.Date = DateTimeOffset.UtcNow;
            message.MessageId = MimeKit.Utils.MimeUtils.GenerateMessageId();
            message.Headers.Add(HeaderId.XMailer, "OD-Application-Management-System");

            var builder = new BodyBuilder
            {
                HtmlBody = htmlBody,
                TextBody = System.Text.RegularExpressions.Regex.Replace(htmlBody, "<[^>]*>", " ").Trim()
            };
            message.Body = builder.ToMessageBody();

            byte[] rawBytes;
            using (var memoryStream = new MemoryStream())
            {
                await message.WriteToAsync(memoryStream);
                rawBytes = memoryStream.ToArray();
            }

            // URL-safe base64 encoding (standard for Gmail API raw messages)
            var rawBase64 = Convert.ToBase64String(rawBytes)
                .Replace('+', '-')
                .Replace('/', '_')
                .Replace("=", "");

            Console.WriteLine($"[EmailService] [Gmail API Step 2/3] Initializing Google OAuth2 credential & GmailService...");

            var flow = new GoogleAuthorizationCodeFlow(new GoogleAuthorizationCodeFlow.Initializer
            {
                ClientSecrets = new ClientSecrets
                {
                    ClientId = clientId,
                    ClientSecret = clientSecret
                },
                Scopes = new[] { GmailService.Scope.GmailSend }
            });

            var credential = new UserCredential(flow, "user", new TokenResponse
            {
                RefreshToken = refreshToken
            });

            using var gmailService = new GmailService(new BaseClientService.Initializer
            {
                HttpClientInitializer = credential,
                ApplicationName = "OD Application Management System"
            });

            var gmailMessage = new Message
            {
                Raw = rawBase64
            };

            Console.WriteLine($"[EmailService] [Gmail API Step 3/3] Sending email via Gmail API HTTPS endpoint to {toEmail}...");
            var sentMessage = await gmailService.Users.Messages.Send(gmailMessage, "me").ExecuteAsync();
            Console.WriteLine($"[EmailService] [Gmail API] Email sent successfully to {toEmail}. Gmail Message ID: {sentMessage.Id}");
        }

        private async Task SendViaResendAsync(string apiKey, string senderName, string senderEmail, string toEmail, string subject, string htmlBody, string? replyToEmail = null)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

            var fromAddress = !string.IsNullOrWhiteSpace(senderName)
                ? $"{senderName} <{senderEmail}>"
                : senderEmail;

            var payload = new Dictionary<string, object>
            {
                ["from"] = fromAddress,
                ["to"] = new[] { toEmail },
                ["subject"] = subject,
                ["html"] = htmlBody
            };

            if (!string.IsNullOrWhiteSpace(replyToEmail))
            {
                payload["reply_to"] = replyToEmail.Trim();
            }

            var json = JsonSerializer.Serialize(payload);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            var response = await _httpClient.SendAsync(request);
            var responseBody = await response.Content.ReadAsStringAsync();

            if (response.IsSuccessStatusCode)
            {
                Console.WriteLine($"[EmailService] Resend response: HTTP {(int)response.StatusCode} OK. Email sent successfully to {toEmail}.");
            }
            else
            {
                Console.WriteLine($"[EmailService] Resend response: HTTP {(int)response.StatusCode} ({response.ReasonPhrase})");
                Console.WriteLine($"[EmailService] Resend error details: {responseBody}");
                throw new InvalidOperationException($"[Resend API Error] HTTP {(int)response.StatusCode}: {responseBody}");
            }
        }

        private async Task SendViaSmtpAsync(string senderName, string senderEmail, string toEmail, string toName, string subject, string htmlBody, string? replyToEmail = null)
        {
            var senderPassword = Environment.GetEnvironmentVariable("EmailSettings__SenderPassword")
                              ?? _config["EmailSettings:SenderPassword"];

            var host = Environment.GetEnvironmentVariable("EmailSettings__SmtpHost")
                    ?? _config["EmailSettings:SmtpHost"]
                    ?? "smtp.gmail.com";

            var portStr = Environment.GetEnvironmentVariable("EmailSettings__SmtpPort")
                       ?? _config["EmailSettings:SmtpPort"];
            int port = int.TryParse(portStr, out var parsedPort) ? parsedPort : 587;

            var securityStr = Environment.GetEnvironmentVariable("EmailSettings__SecureSocketOptions")
                           ?? Environment.GetEnvironmentVariable("EmailSettings__SmtpSecurity")
                           ?? _config["EmailSettings:SecureSocketOptions"]
                           ?? _config["EmailSettings:SmtpSecurity"];

            SecureSocketOptions security;
            if (Enum.TryParse<SecureSocketOptions>(securityStr, true, out var parsedSecurity))
            {
                security = parsedSecurity;
            }
            else if (port == 465)
            {
                security = SecureSocketOptions.SslOnConnect;
            }
            else if (port == 587)
            {
                security = SecureSocketOptions.StartTls;
            }
            else
            {
                security = SecureSocketOptions.Auto;
            }

            var timeoutStr = Environment.GetEnvironmentVariable("EmailSettings__TimeoutSeconds")
                          ?? _config["EmailSettings:TimeoutSeconds"];
            int timeoutSeconds = int.TryParse(timeoutStr, out var parsedTimeout) ? parsedTimeout : 30;

            Console.WriteLine($"[EmailService] SMTP configuration selected -> Host: {host}, Port: {port}, Security: {security}, Timeout: {timeoutSeconds}s");

            var message = new MimeMessage();
            message.From.Add(new MailboxAddress(senderName, senderEmail));
            message.To.Add(new MailboxAddress(toName, toEmail));
            if (!string.IsNullOrWhiteSpace(replyToEmail))
            {
                message.ReplyTo.Add(new MailboxAddress(toName == "Admin" ? "Customer" : toName, replyToEmail.Trim()));
            }
            message.Subject = subject;
            message.Date = DateTimeOffset.UtcNow;
            message.MessageId = MimeKit.Utils.MimeUtils.GenerateMessageId();
            message.Headers.Add(HeaderId.XMailer, "OD-Application-Management-System");

            var builder = new BodyBuilder
            {
                HtmlBody = htmlBody,
                TextBody = System.Text.RegularExpressions.Regex.Replace(htmlBody, "<[^>]*>", " ").Trim()
            };
            message.Body = builder.ToMessageBody();

            using var smtp = new SmtpClient();
            smtp.Timeout = timeoutSeconds * 1000;
            smtp.CheckCertificateRevocation = false;

            try
            {
                Console.WriteLine($"[EmailService] [SMTP Step 1/3] Connecting to {host}:{port} using {security} (timeout: {timeoutSeconds}s)...");
                try
                {
                    await smtp.ConnectAsync(host, port, security);
                }
                catch (Exception connectEx) when (host == "smtp.gmail.com" && (port == 587 || port == 465))
                {
                    var fallbackPort = port == 587 ? 465 : 587;
                    var fallbackSec = fallbackPort == 465 ? SecureSocketOptions.SslOnConnect : SecureSocketOptions.StartTls;
                    Console.WriteLine($"[EmailService] [SMTP] Connect to port {port} failed ({connectEx.Message}). Trying fallback port {fallbackPort} ({fallbackSec})...");
                    await smtp.ConnectAsync(host, fallbackPort, fallbackSec);
                }
                Console.WriteLine($"[EmailService] [SMTP Step 1/3] Connected successfully to {host}.");

                var cleanPassword = senderPassword?.Replace(" ", "").Trim();
                if (!string.IsNullOrEmpty(senderEmail) && !string.IsNullOrEmpty(cleanPassword))
                {
                    Console.WriteLine($"[EmailService] [SMTP Step 2/3] Authenticating as {senderEmail}...");
                    await smtp.AuthenticateAsync(senderEmail.Trim(), cleanPassword);
                    Console.WriteLine($"[EmailService] [SMTP Step 2/3] Authenticated successfully as {senderEmail}.");
                }
                else
                {
                    Console.WriteLine("[EmailService] [SMTP Step 2/3] Authentication skipped (empty sender credentials).");
                }

                Console.WriteLine($"[EmailService] [SMTP Step 3/3] Sending email to {toEmail} (Subject: {subject})...");
                await smtp.SendAsync(message);
                Console.WriteLine($"[EmailService] [SMTP Step 3/3] Email sent successfully to {toEmail} via SMTP.");
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[EmailService] SMTP send failure -> Type: {ex.GetType().FullName}, Message: {ex.Message}");
                throw;
            }
            finally
            {
                if (smtp.IsConnected)
                {
                    try
                    {
                        await smtp.DisconnectAsync(true);
                    }
                    catch (Exception discEx)
                    {
                        Console.WriteLine($"[EmailService] SMTP disconnect notice: {discEx.Message}");
                    }
                }
            }
        }

        // ── Approve/Reject button block ───────────────────────────────────────
        // staffId is embedded for role=="faculty" links only — it's what lets
        // EmailApproveController know WHICH staff clicked, so it can decide
        // only that staff's own section's members on a multi-section group OD.
        private string ActionButtons(int odId, string role, int staffId = 0)
        {
            var baseUrl = Environment.GetEnvironmentVariable("EmailSettings__AppBaseUrl")
                       ?? _config["EmailSettings:AppBaseUrl"]
                       ?? "https://od-application-backend.onrender.com";

            var portalBaseUrl = Environment.GetEnvironmentVariable("EmailSettings__PortalBaseUrl")
                             ?? _config["EmailSettings:PortalBaseUrl"]
                             ?? "https://od-application-management-system.vercel.app";

            var approveToken = GenerateToken(odId, "Approved");
            var rejectToken = GenerateToken(odId, "Rejected");
            var staffIdParam = (role == "faculty" || role == "eventcoordinator") ? $"&staffId={staffId}" : "";
            var approveUrl = $"{baseUrl.TrimEnd('/')}/api/EmailApprove?odId={odId}&action=Approved&role={role}{staffIdParam}&token={approveToken}";
            var rejectUrl = $"{baseUrl.TrimEnd('/')}/api/EmailApprove?odId={odId}&action=Rejected&role={role}{staffIdParam}&token={rejectToken}";
            var portalUrl = portalBaseUrl.TrimEnd('/');

            return $@"
            <div style='text-align:center;margin:24px 0'>
                <a href='{approveUrl}'
                   style='display:inline-block;padding:12px 28px;background:#10b981;color:white;
                          border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;
                          margin-right:10px;margin-bottom:8px;letter-spacing:0.5px'>
                    ✓ Approve
                </a>
                <a href='{rejectUrl}'
                   style='display:inline-block;padding:12px 28px;background:#ef4444;color:white;
                          border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;
                          margin-right:10px;margin-bottom:8px;letter-spacing:0.5px'>
                    ✕ Reject
                </a>
                <a href='{portalUrl}'
                   style='display:inline-block;padding:12px 28px;background:#6366f1;color:white;
                          border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;
                          margin-bottom:8px;letter-spacing:0.5px'>
                    🔗 Visit Portal
                </a>
            </div>
            <p style='color:#9ca3af;font-size:12px;text-align:center'>
                Clicking Approve or Reject updates the status instantly — no login required.<br>
                Click <b>Visit Portal</b> to log in to the OD Application System.
            </p>";
        }

        private string PortalButtonOnly()
        {
            var portalBaseUrl = Environment.GetEnvironmentVariable("EmailSettings__PortalBaseUrl")
                             ?? _config["EmailSettings:PortalBaseUrl"]
                             ?? "https://od-application-management-system.vercel.app";
            var portalUrl = portalBaseUrl.TrimEnd('/');

            return $@"
            <div style='text-align:center;margin:24px 0'>
                <a href='{portalUrl}'
                   style='display:inline-block;padding:12px 28px;background:#6366f1;color:white;
                          border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;
                          margin-bottom:8px;letter-spacing:0.5px'>
                    🔗 Visit Portal
                </a>
            </div>
            <p style='color:#9ca3af;font-size:12px;text-align:center'>
                Click <b>Visit Portal</b> to log in and review this OD application.
            </p>";
        }

        // ── OD details table rows ─────────────────────────────────────────────
        private string OdRows(string studentName, string registerNumber,
                              string department, string eventName,
                              string fromDate, string toDate,
                              bool isGroup = false, string groupName = "",
                              string registerNumbers = "", string collegeIndustry = "",
                              string startTime = "", string endTime = "",
                              string competitionType = "", string yearSection = "",
                              string extraRows = "")
        {
            var membersFormatted = string.IsNullOrWhiteSpace(registerNumbers)
                ? ""
                : string.Join(", ", registerNumbers.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));

            var groupRows = isGroup
                ? (string.IsNullOrEmpty(groupName) ? "" : $"<tr><td style='padding:6px 0;color:#6b7280;width:160px'>Group Name</td><td style='color:#111827'>{groupName}</td></tr>")
                  + (string.IsNullOrEmpty(membersFormatted) ? "" : $"<tr><td style='padding:6px 0;color:#6b7280;width:160px;vertical-align:top'>Members</td><td style='color:#111827'>{membersFormatted}</td></tr>")
                : "";

            var yearSectionRow = string.IsNullOrWhiteSpace(yearSection)
                ? ""
                : $"<tr><td style='padding:6px 0;color:#6b7280;width:160px'>Year &amp; Section</td><td style='color:#111827'>{System.Net.WebUtility.HtmlEncode(yearSection)}</td></tr>";

            var competitionTypeRow = string.IsNullOrWhiteSpace(competitionType)
                ? ""
                : $"<tr><td style='padding:6px 0;color:#6b7280;width:160px'>Competition Type</td><td style='color:#111827'><b>{System.Net.WebUtility.HtmlEncode(competitionType)}</b></td></tr>";

            var collegeRow = string.IsNullOrEmpty(collegeIndustry)
                ? ""
                : $"<tr><td style='padding:6px 0;color:#6b7280;width:160px'>College / Industry</td><td style='color:#111827'>{collegeIndustry}</td></tr>";

            var startTimeRow = string.IsNullOrWhiteSpace(startTime)
                ? ""
                : $"<tr><td style='padding:6px 0;color:#6b7280'>Start Time</td><td style='color:#111827'>{startTime}</td></tr>";

            var endTimeRow = string.IsNullOrWhiteSpace(endTime)
                ? ""
                : $"<tr><td style='padding:6px 0;color:#6b7280'>End Time</td><td style='color:#111827'>{endTime}</td></tr>";

            return $@"
            <table style='width:100%;border-collapse:collapse;font-size:14px'>
                <tr><td style='padding:6px 0;color:#6b7280;width:160px'>Student Name</td><td style='color:#111827'><b>{studentName}</b></td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>Register Number</td><td style='color:#111827'>{registerNumber}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>Department</td><td style='color:#111827'>{department}</td></tr>
                {yearSectionRow}
                {collegeRow}
                {competitionTypeRow}
                <tr><td style='padding:6px 0;color:#6b7280'>Event</td><td style='color:#111827'>{eventName}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>From Date</td><td style='color:#111827'>{fromDate}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>To Date</td><td style='color:#111827'>{toDate}</td></tr>
                {startTimeRow}
                {endTimeRow}
                {groupRows}
                {extraRows}
            </table>";
        }

        // ── Email wrapper shell ───────────────────────────────────────────────
        private string Wrap(string recipientName, string intro, string tableRows,
                            string actionButtons, bool isGroup = false, string cardTitle = "OD Request Details")
        {
            var badge = isGroup
                ? "<span style='background:#6366f1;color:white;padding:2px 10px;border-radius:12px;font-size:12px;margin-left:8px'>Group OD</span>"
                : "";

            return $@"
            <div style='font-family:Arial,sans-serif;max-width:600px;margin:auto;
                        border:1px solid #e5e7eb;border-radius:12px;overflow:hidden'>
                <div style='background:linear-gradient(135deg,#6366f1,#8b5cf6);padding:24px;text-align:center'>
                    <h1 style='color:white;margin:0;font-size:22px'>OD Application {badge}</h1>
                    <p style='color:#e0e7ff;margin:6px 0 0'>On Duty Management System — Nandha Arts & Science College</p>
                </div>
                <div style='padding:28px'>
                    <p style='font-size:16px;color:#111827'>Dear <b>{recipientName}</b>,</p>
                    <p style='color:#374151'>{intro}</p>
                    <div style='background:#f9fafb;border:1px solid #e5e5eb;border-radius:10px;
                                padding:20px;margin:20px 0'>
                        <h3 style='margin:0 0 14px;color:#6366f1;font-size:15px'>{cardTitle}</h3>
                        {tableRows}
                    </div>
                    {actionButtons}
                    <p style='color:#9ca3af;font-size:13px;margin-top:24px'>
                        This is an automated notification from OD Application.
                    </p>
                </div>
            </div>";
        }

        // ── 1. Faculty / Event Coordinator notification (individual or group OD) ──
        public async Task SendOdSubmissionEmailAsync(
            string toEmail, string staffName,
            string studentName, string registerNumber,
            string eventName, string department,
            string fromDate, string toDate,
            int odId,
            int staffId = 0,
            bool isGroup = false,
            string groupName = "",
            string registerNumbers = "",
            string collegeIndustry = "",
            string startTime = "",
            string endTime = "",
            string competitionType = "",
            string yearSection = "",
            bool isEventCoordinator = false)
        {
            var subjectTag = isGroup ? "[Group OD]" : "";
            var safeCompType = System.Net.WebUtility.HtmlEncode(competitionType);
            string intro;
            string actionRole;
            string subject;

            if (isEventCoordinator)
            {
                intro = isGroup
                    ? $"A <b>Group OD</b> request for <b>{safeCompType}</b> has been submitted and requires your <b>Event Coordinator acknowledgement</b>."
                    : $"A student has submitted a competition OD request for <b>{safeCompType}</b> that requires your <b>Event Coordinator acknowledgement</b>.";
                actionRole = "eventcoordinator";
                subject = $"New {subjectTag} Competition OD Acknowledgement Required — {studentName} ({registerNumber})";
            }
            else
            {
                intro = isGroup
                    ? "A <b>Group OD</b> request has been submitted and requires your approval."
                    : "A student has submitted a new OD request that requires your approval.";
                actionRole = "faculty";
                subject = $"New {subjectTag} OD Request — {studentName} ({registerNumber})";
            }

            var rows = OdRows(studentName, registerNumber, department, eventName, fromDate, toDate, isGroup, groupName, registerNumbers, collegeIndustry, startTime, endTime, competitionType, yearSection);
            var buttons = ActionButtons(odId, actionRole, staffId);
            var body = Wrap(staffName, intro, rows, buttons, isGroup);

            await SendAsync(toEmail, staffName, subject, body);
        }

        // ── 1B. Event Coordinator Acknowledgement notification to Class Staff ──
        public async Task SendEventCoordinatorAckEmailAsync(
            string toEmail, string staffName,
            string studentName, string registerNumber,
            string department, string yearSection,
            string competitionType, string eventName,
            string fromDate, string toDate,
            int odId,
            string eventCoordinatorName,
            string ackStatus,
            string ackDateTime,
            string remarks = "",
            bool isGroup = false,
            string groupName = "",
            string registerNumbers = "",
            string collegeIndustry = "",
            string startTime = "",
            string endTime = "",
            string? memberName = null,
            string? memberRegisterNumber = null,
            bool isDateEdited = false,
            string? originalFromDate = null,
            string? originalToDate = null,
            string? originalStartTime = null,
            string? originalEndTime = null)
        {
            var safeStatus = string.Equals(ackStatus, "Rejected", StringComparison.OrdinalIgnoreCase)
                ? "Rejected"
                : (string.Equals(ackStatus, "Member Rejected", StringComparison.OrdinalIgnoreCase) ? "Member Rejected" : "Approved");
            var statusColor = safeStatus == "Approved" ? "#10b981" : "#ef4444";
            var safeCoord = System.Net.WebUtility.HtmlEncode(eventCoordinatorName);
            var safeTime = System.Net.WebUtility.HtmlEncode(ackDateTime);
            var safeRemarks = System.Net.WebUtility.HtmlEncode(remarks);

            var extraRows =
                $"<tr><td style='padding:6px 0;color:#6b7280;width:160px'>Event Coordinator</td><td style='color:#111827'><b>{safeCoord}</b></td></tr>" +
                $"<tr><td style='padding:6px 0;color:#6b7280'>Acknowledgement Status</td><td><span style='display:inline-block;padding:2px 10px;border-radius:12px;background:{statusColor};color:#ffffff;font-weight:700;font-size:12px'>{safeStatus}</span></td></tr>" +
                (string.IsNullOrWhiteSpace(memberRegisterNumber) ? "" : $"<tr><td style='padding:6px 0;color:#6b7280'>Affected Member</td><td style='color:#111827'><b>{System.Net.WebUtility.HtmlEncode(memberName ?? memberRegisterNumber)}</b> ({System.Net.WebUtility.HtmlEncode(memberRegisterNumber)})</td></tr>") +
                (isDateEdited ? $"<tr><td style='padding:6px 0;color:#6b7280'>Original OD Date / Time</td><td style='color:#6b7280;text-decoration:line-through'>{System.Net.WebUtility.HtmlEncode(originalFromDate ?? "-")} → {System.Net.WebUtility.HtmlEncode(originalToDate ?? "-")} {System.Net.WebUtility.HtmlEncode(!string.IsNullOrWhiteSpace(originalStartTime) ? $"({originalStartTime} - {originalEndTime})" : "")}</td></tr>" +
                $"<tr><td style='padding:6px 0;color:#6b7280'>Updated OD Date / Time</td><td style='color:#0f766e'><b>{System.Net.WebUtility.HtmlEncode(fromDate)} → {System.Net.WebUtility.HtmlEncode(toDate)} {System.Net.WebUtility.HtmlEncode(!string.IsNullOrWhiteSpace(startTime) ? $"({startTime} - {endTime})" : "")}</b></td></tr>" : "") +
                (string.IsNullOrWhiteSpace(safeTime) ? "" : $"<tr><td style='padding:6px 0;color:#6b7280'>Acknowledged On</td><td style='color:#111827'>{safeTime}</td></tr>") +
                (string.IsNullOrWhiteSpace(safeRemarks) ? "" : $"<tr><td style='padding:6px 0;color:#6b7280;vertical-align:top'>Remarks / Reason</td><td style='color:#111827'>{safeRemarks}</td></tr>");

            var intro = $"<b>Event Coordinator has acknowledged the OD application.</b> Result: <b style='color:{statusColor}'>{safeStatus}</b>. Please review and proceed with your Class Staff decision.";
            var rows = OdRows(studentName, registerNumber, department, eventName, fromDate, toDate, isGroup, groupName, registerNumbers, collegeIndustry, startTime, endTime, competitionType, yearSection, extraRows);
            var body = Wrap(staffName, intro, rows, PortalButtonOnly(), isGroup, "Event Coordinator Acknowledgement");

            await SendAsync(toEmail, staffName,
                $"Event Coordinator Acknowledgement ({safeStatus}) — {studentName} ({registerNumber})", body);
        }

        // ── 2. HOD notification (after faculty approves) ─────────────────────
        public async Task SendOdApprovalEmailAsync(
            string toEmail, string hodName,
            string studentName, string registerNumber,
            string eventName, string department,
            string fromDate, string toDate,
            int odId,
            bool isGroup = false,
            string groupName = "",
            string registerNumbers = "",
            string collegeIndustry = "",
            string startTime = "",
            string endTime = "",
            string competitionType = "",
            string yearSection = "",
            string? eventCoordinatorStatus = null,
            string? eventCoordinatorName = null,
            bool staffOverrideUsed = false,
            string? staffOverrideByName = null,
            string? staffOverrideReason = null)
        {
            var subjectTag = isGroup ? "[Group OD] " : "";
            var intro = isGroup
                ? "A <b>Group OD</b> request has been <b style='color:#10b981'>approved by Faculty</b> and is waiting for your final approval."
                : "A student OD request has been <b style='color:#10b981'>approved by Faculty</b> and is waiting for your final approval.";

            var extraRows = "";
            if (!string.IsNullOrWhiteSpace(eventCoordinatorStatus))
            {
                var safeEcStatus = System.Net.WebUtility.HtmlEncode(eventCoordinatorStatus);
                var safeEcName = System.Net.WebUtility.HtmlEncode(eventCoordinatorName ?? "");
                extraRows += $"<tr><td style='padding:6px 0;color:#6b7280;width:160px'>Event Coordinator Ack</td><td style='color:#111827'><b>{safeEcStatus}</b>{(string.IsNullOrWhiteSpace(safeEcName) ? "" : $" ({safeEcName})")}</td></tr>";

                if (staffOverrideUsed)
                {
                    var safeBy = System.Net.WebUtility.HtmlEncode(staffOverrideByName ?? "Class Staff");
                    var safeReason = System.Net.WebUtility.HtmlEncode(staffOverrideReason ?? "Explicitly forwarded by Class Staff");
                    extraRows += $"<tr><td style='padding:6px 0;color:#6b7280;vertical-align:top'>Staff Override</td><td style='color:#b45309'><b>Yes</b> — {safeBy} ({safeReason})</td></tr>";
                }
            }

            var rows = OdRows(studentName, registerNumber, department, eventName, fromDate, toDate, isGroup, groupName, registerNumbers, collegeIndustry, startTime, endTime, competitionType, yearSection, extraRows);
            var buttons = ActionButtons(odId, "hod");
            var body = Wrap(hodName, intro, rows, buttons, isGroup);

            await SendAsync(toEmail, hodName,
                $"{subjectTag}OD Approval Required — {studentName} ({registerNumber})", body);
        }

        private string GetAdminRecipientEmail()
        {
            var recipientEmail = Environment.GetEnvironmentVariable("Gmail__SenderEmail")
                              ?? _config["Gmail:SenderEmail"]
                              ?? Environment.GetEnvironmentVariable("EmailSettings__AdminEmail")
                              ?? _config["EmailSettings:AdminEmail"]
                              ?? Environment.GetEnvironmentVariable("EmailSettings__SenderEmail")
                              ?? _config["EmailSettings:SenderEmail"];

            if (string.IsNullOrWhiteSpace(recipientEmail)
                || recipientEmail.Equals("YOUR_EMAIL@gmail.com", StringComparison.OrdinalIgnoreCase)
                || recipientEmail.Equals("YOUR_ADMIN_EMAIL@gmail.com", StringComparison.OrdinalIgnoreCase)
                || recipientEmail.Equals("admin@example.com", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("[EmailService] Missing required email recipient configuration: 'Gmail:SenderEmail' or 'EmailSettings:AdminEmail'.");
            }

            return recipientEmail.Trim();
        }

        // ── 3. "Contact Admin" form on the login page ─────────────────────────
        public async Task SendContactAdminEmailAsync(
            string registerNumber, string dob, string password, string role, string message)
        {
            var adminEmail = GetAdminRecipientEmail();

            var rows = $@"
            <table style='width:100%;border-collapse:collapse;font-size:14px'>
                <tr><td style='padding:6px 0;color:#6b7280;width:160px'>Role</td><td style='color:#111827'><b>{role}</b></td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>Register / Staff No.</td><td style='color:#111827'>{registerNumber}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>Date of Birth</td><td style='color:#111827'>{dob}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280'>Password (as entered)</td><td style='color:#111827'>{password}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280;vertical-align:top'>Message / Report</td><td style='color:#111827;white-space:pre-wrap'>{message}</td></tr>
            </table>";

            var intro = "A user submitted the <b>Contact Admin</b> form from the login page. " +
                        "They may need account creation, a password reset, or help with the issue below.";

            var body = Wrap("Admin", intro, rows, "", false, "Contact Admin Request");

            await SendAsync(adminEmail, "Admin",
                $"Contact Admin — {role} ({registerNumber})", body);
        }

        // ── 4. Forgot Password verification code ─────────────────────────────
        public async Task SendPasswordResetCodeAsync(string toEmail, string toName, string code)
        {
            var content = $@"
            <div style='text-align:center;padding:10px 0;'>
                <p style='color:#374151;font-size:15px;margin-bottom:16px;'>
                    You recently requested to reset your password for the <b>OD Application Management System</b>.
                </p>
                <p style='color:#6b7280;font-size:14px;margin-bottom:8px;'>
                    Use the verification code below to complete your password reset:
                </p>
                <div style='display:inline-block;padding:16px 36px;background:linear-gradient(135deg,#eef2ff,#e0e7ff);border:2px dashed #6366f1;border-radius:12px;margin:16px 0;'>
                    <span style='font-family:monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#4f46e5;'>{code}</span>
                </div>
                <p style='color:#ef4444;font-size:13px;font-weight:600;margin-top:12px;'>
                    ⏳ This code expires in 10 minutes.
                </p>
                <p style='color:#9ca3af;font-size:12px;margin-top:20px;border-top:1px solid #f3f4f6;padding-top:14px;'>
                    If you did not request a password reset, please ignore this email or contact the administrator immediately.
                </p>
            </div>";

            var body = Wrap(toName, "Password Reset Request", content, "", false, "Password Reset Request");

            await SendAsync(toEmail, toName, "Your Password Reset Verification Code — OD Application", body);
        }

        // ── 5. "Request a Demo" form from Contact Admin page ──────────────────
        public async Task SendDemoRequestEmailAsync(string name, string mobileNumber, string organizationName, string customerEmail, string description)
        {
            if (string.IsNullOrWhiteSpace(customerEmail))
            {
                throw new ArgumentException("Customer email address cannot be empty.", nameof(customerEmail));
            }

            var adminEmail = GetAdminRecipientEmail();

            var safeName = System.Net.WebUtility.HtmlEncode(name);
            var safeMobile = System.Net.WebUtility.HtmlEncode(mobileNumber);
            var safeOrg = System.Net.WebUtility.HtmlEncode(organizationName);
            var safeCustomerEmail = System.Net.WebUtility.HtmlEncode(customerEmail);
            var safeDescription = System.Net.WebUtility.HtmlEncode(description);

            var rows = $@"
            <table style='width:100%;border-collapse:collapse;font-size:14px'>
                <tr><td style='padding:6px 0;color:#6b7280;width:150px;vertical-align:top'>Name</td><td style='color:#111827'><b>{safeName}</b></td></tr>
                <tr><td style='padding:6px 0;color:#6b7280;width:150px;vertical-align:top'>Mobile Number</td><td style='color:#111827'>{safeMobile}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280;width:150px;vertical-align:top'>Organization Name</td><td style='color:#111827'>{safeOrg}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280;width:150px;vertical-align:top'>Customer Email</td><td style='color:#111827'>{safeCustomerEmail}</td></tr>
                <tr><td style='padding:6px 0;color:#6b7280;width:150px;vertical-align:top'>Description</td><td style='color:#111827;white-space:pre-wrap'>{safeDescription}</td></tr>
            </table>";

            var intro = "A customer submitted a <b>New Demo Request</b> for the Online OD Application Management System. " +
                        "Details are provided below:";

            var body = Wrap("Admin", intro, rows, "", false, "Demo Request Details");

            await SendAsync(adminEmail, "Admin", "New Demo Request - Online OD Application Management System", body, replyToEmail: customerEmail.Trim());
        }
    }
}