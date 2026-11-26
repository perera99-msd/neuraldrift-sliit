"""Login notification email service with anti-spam headers, Colombo time & SMTP delivery."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
import html
import json
import logging
import os
from pathlib import Path
import re
import smtplib
from typing import Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

try:
    from project.config import Settings, get_settings
except ImportError:  # pragma: no cover
    from config import Settings, get_settings  # type: ignore[no-redef]

logger = logging.getLogger("zentio.email")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PLACEHOLDER_VALUES = frozenset({"", "your_key_here", "changeme", "change_me", "none", "null"})
_DEFAULT_SENDER_PLACEHOLDERS = frozenset({"", "noreply@zentio-erp.io", "billing@zentio-erp.io"})


def _get_colombo_tz() -> timezone | ZoneInfo:
    """Return Asia/Colombo timezone, falling back to fixed UTC+05:30 if tzdata is absent."""
    try:
        return ZoneInfo("Asia/Colombo")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=5, minutes=30), name="Asia/Colombo")


def get_colombo_now() -> datetime:
    """Return the current timezone-aware datetime in Asia/Colombo (UTC+05:30)."""
    return datetime.now(_get_colombo_tz())


def is_valid_email(value: Optional[str]) -> bool:
    """Return True if `value` looks like a syntactically valid email address."""
    return bool(value and _EMAIL_RE.match(value.strip()))


def _is_smtp_configured(settings: Settings) -> bool:
    if os.environ.get("DISABLE_LIVE_EMAIL", "").strip().lower() in {"1", "true", "yes"}:
        return False
    host = (settings.SMTP_HOST or "").strip().lower()
    user = (settings.SMTP_USERNAME or "").strip()
    pwd = (settings.SMTP_PASSWORD or "").strip()
    if host in _PLACEHOLDER_VALUES or user in _PLACEHOLDER_VALUES or pwd in _PLACEHOLDER_VALUES:
        return False
    return True


def _resolve_sender_email(settings: Settings) -> str:
    """Align the From address with the authenticated SMTP account to pass SPF/DMARC checks."""
    smtp_user = (settings.SMTP_USERNAME or "").strip()
    configured_from = (settings.SMTP_FROM_EMAIL or "").strip()
    if configured_from.lower() in _DEFAULT_SENDER_PLACEHOLDERS and is_valid_email(smtp_user):
        return smtp_user
    if is_valid_email(configured_from):
        return configured_from
    if is_valid_email(smtp_user):
        return smtp_user
    return "noreply@zentio-erp.io"


def _append_login_email_log(log_path: str, record: dict[str, Any]) -> None:
    try:
        path = Path(log_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, default=str) + "\n")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to append login email audit log: %s", exc)


def read_login_email_logs(
    log_path: str,
    tenant_id: str,
    username: Optional[str] = None,
    limit: int = 25,
) -> list[dict[str, Any]]:
    """Read sanitized login email dispatch records scoped by tenant (and optionally username)."""
    path = Path(log_path)
    if not path.is_file():
        return []
    entries: list[dict[str, Any]] = []
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    for raw in reversed(lines):
        if not raw.strip():
            continue
        try:
            item = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if item.get("tenant_id") != tenant_id:
            continue
        if username and item.get("username") != username:
            continue
        entries.append(item)
        if len(entries) >= limit:
            break
    return entries


def _send_smtp_sync(settings: Settings, msg: EmailMessage) -> None:
    host = settings.SMTP_HOST.strip()
    user = settings.SMTP_USERNAME.strip()
    pwd = settings.SMTP_PASSWORD
    port = int(settings.SMTP_PORT or 587)

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=15.0) as server:
            server.login(user, pwd)
            server.send_message(msg)
        return

    try:
        with smtplib.SMTP(host, port, timeout=15.0) as server:
            server.ehlo()
            if settings.SMTP_USE_TLS:
                server.starttls()
                server.ehlo()
            server.login(user, pwd)
            server.send_message(msg)
    except (TimeoutError, OSError):
        if port != 587:
            raise
        with smtplib.SMTP_SSL(host, 465, timeout=15.0) as server:
            server.login(user, pwd)
            server.send_message(msg)


async def send_login_notification_email(
    *,
    recipient_email: str,
    username: str,
    role: str,
    tenant_id: str,
    login_method: str,
    expires_minutes: int,
    ip_address: str = "unknown",
    user_agent: str = "unknown",
    settings: Optional[Settings] = None,
) -> dict[str, Any]:
    """Send a professional, spam-safe sign-in confirmation email in Asia/Colombo time."""
    s = settings or get_settings()
    cleaned_recipient = (recipient_email or "").strip()
    if not s.LOGIN_EMAIL_ENABLED:
        return {
            "status": "skipped",
            "sent": False,
            "recipient": cleaned_recipient,
            "subject": "",
            "mode": "disabled",
            "message": "Login email notifications are disabled.",
        }

    if not is_valid_email(cleaned_recipient):
        return {
            "status": "skipped",
            "sent": False,
            "recipient": cleaned_recipient,
            "subject": "",
            "mode": "no_recipient",
            "message": "No valid recipient email configured for this account.",
        }

    colombo_now = get_colombo_now()
    login_time_display = colombo_now.strftime("%d %b %Y, %I:%M:%S %p (Asia/Colombo, UTC+05:30)")
    login_time_iso = colombo_now.isoformat()
    role_display = role.replace("_", " ")
    session_hours = round(expires_minutes / 60, 1)
    session_ttl_display = (
        f"{expires_minutes} minutes ({session_hours:g} hours)"
        if expires_minutes >= 60
        else f"{expires_minutes} minutes"
    )

    sender_email = _resolve_sender_email(s)
    sender_domain = sender_email.split("@", 1)[-1] if "@" in sender_email else "zentio-erp.io"
    sender_name = (s.SMTP_FROM_NAME or s.COMPANY_NAME or "Zentio ERP").strip()
    subject = f"{s.COMPANY_NAME} — Sign-In Confirmation for {username}"

    plain_body = (
        f"Dear {username},\n\n"
        f"This is an automated security confirmation for a successful sign-in to your "
        f"{s.COMPANY_NAME} workspace.\n\n"
        f"Sign-In Details\n"
        f"--------------------------------------------------\n"
        f"Account Username : {username}\n"
        f"Registered Email : {cleaned_recipient}\n"
        f"Assigned Role    : {role_display}\n"
        f"Workspace Tenant : {tenant_id}\n"
        f"Sign-In Method   : {login_method}\n"
        f"Date & Time      : {login_time_display}\n"
        f"Session Validity : {session_ttl_display}\n"
        f"Source IP        : {ip_address}\n"
        f"Client / Browser : {user_agent[:180]}\n"
        f"--------------------------------------------------\n\n"
        f"If you authorized this sign-in, no further action is needed.\n"
        f"If you do not recognize this activity, please notify your {s.COMPANY_NAME} "
        f"Administrator immediately at {s.COMPANY_EMAIL}.\n\n"
        f"Regards,\n"
        f"{s.COMPANY_NAME}\n"
        f"{s.COMPANY_ADDRESS}\n"
        f"Tel: {s.COMPANY_PHONE} | Email: {s.COMPANY_EMAIL}\n"
    )

    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#0f172a;padding:22px 28px;border-bottom:3px solid #4f46e5;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#a5b4fc;font-weight:700;">
          {html.escape(s.COMPANY_NAME)}
        </div>
        <h1 style="margin:6px 0 0 0;font-size:20px;line-height:1.3;color:#ffffff;font-weight:700;">
          Workspace Sign-In Confirmation
        </h1>
      </td>
    </tr>
    <tr>
      <td style="padding:26px 28px;">
        <p style="margin:0 0 14px 0;font-size:15px;line-height:1.5;color:#1e293b;">
          Hello <strong>{html.escape(username)}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          Your account has successfully signed in to the <strong>{html.escape(s.COMPANY_NAME)}</strong> platform. Below is the verified session record for your reference.
        </p>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;background-color:#f8fafc;">
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;width:38%;">Account Username</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-weight:600;border-bottom:1px solid #e2e8f0;">{html.escape(username)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Registered Email</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;border-bottom:1px solid #e2e8f0;">{html.escape(cleaned_recipient)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Assigned Role</td>
            <td style="padding:10px 14px;font-size:13px;border-bottom:1px solid #e2e8f0;">
              <span style="display:inline-block;background-color:#eef2ff;color:#3730a3;border:1px solid #c7d2fe;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;">
                {html.escape(role_display)}
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Workspace Tenant</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-family:Consolas,monospace;border-bottom:1px solid #e2e8f0;">{html.escape(tenant_id)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Authentication Method</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;border-bottom:1px solid #e2e8f0;">{html.escape(login_method)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Date &amp; Time (Sri Lanka)</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-weight:600;border-bottom:1px solid #e2e8f0;">{html.escape(login_time_display)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Session Duration</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;border-bottom:1px solid #e2e8f0;">{html.escape(session_ttl_display)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Source IP Address</td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-family:Consolas,monospace;border-bottom:1px solid #e2e8f0;">{html.escape(ip_address)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;">Client / Browser</td>
            <td style="padding:10px 14px;font-size:12px;color:#334155;word-break:break-word;">{html.escape(user_agent[:180])}</td>
          </tr>
        </table>

        <div style="margin-top:20px;padding:12px 14px;background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:12px;line-height:1.5;color:#166534;">
          If this sign-in was authorized by you, no further action is required. If you do not recognize this activity, please contact your administrator immediately at <strong>{html.escape(s.COMPANY_EMAIL)}</strong>.
        </div>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:16px 28px;border-top:1px solid #e2e8f0;font-size:11px;line-height:1.6;color:#64748b;">
        <strong style="color:#334155;">{html.escape(s.COMPANY_NAME)}</strong><br />
        {html.escape(s.COMPANY_ADDRESS)}<br />
        Tel: {html.escape(s.COMPANY_PHONE)} &middot; Support: {html.escape(s.COMPANY_EMAIL)}
      </td>
    </tr>
  </table>
</body>
</html>"""

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr((sender_name, sender_email))
    msg["To"] = cleaned_recipient
    msg["Reply-To"] = formataddr((sender_name, sender_email))
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=sender_domain)
    msg["X-Entity-Ref-ID"] = f"zentio-signin-{tenant_id}-{username}"
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    audit_record: dict[str, Any] = {
        "timestamp": login_time_iso,
        "timezone": "Asia/Colombo",
        "tenant_id": tenant_id,
        "username": username,
        "role": role,
        "recipient": cleaned_recipient,
        "sender": sender_email,
        "subject": subject,
        "login_method": login_method,
        "login_time_colombo": login_time_display,
        "expires_minutes": expires_minutes,
        "ip_address": ip_address,
        "user_agent": user_agent[:180],
    }

    if not _is_smtp_configured(s):
        result = {
            "status": "logged_local",
            "sent": False,
            "recipient": cleaned_recipient,
            "subject": subject,
            "mode": "local_audit",
            "message": f"Login data prepared for {cleaned_recipient} (SMTP not configured; logged locally).",
        }
        _append_login_email_log(s.LOGIN_EMAIL_LOG_PATH, {**audit_record, **result})
        return result

    try:
        await asyncio.wait_for(asyncio.to_thread(_send_smtp_sync, s, msg), timeout=20.0)
        result = {
            "status": "sent",
            "sent": True,
            "recipient": cleaned_recipient,
            "subject": subject,
            "mode": "smtp",
            "message": f"Login data email sent to {cleaned_recipient}.",
        }
    except Exception as exc:  # noqa: BLE001
        err_msg = f"{type(exc).__name__}: {exc}"
        logger.warning("SMTP login email delivery failed for %s: %s", cleaned_recipient, err_msg)
        result = {
            "status": "failed",
            "sent": False,
            "recipient": cleaned_recipient,
            "subject": subject,
            "mode": "smtp",
            "message": f"SMTP delivery failed ({type(exc).__name__}); login data logged locally.",
        }

    _append_login_email_log(s.LOGIN_EMAIL_LOG_PATH, {**audit_record, **result})
    return result
