import nodemailer from "nodemailer";

/**
 * Avencia Email Delivery Service
 * Supports Gmail SMTP (and any standard SMTP server) using Node.js Nodemailer.
 */

const SMTP_HOST = process.env.SMTP_HOST || "smtp.gmail.com";
const SMTP_PORT = parseInt(process.env.SMTP_PORT || "465", 10);
const SMTP_USER = (process.env.SMTP_USER || "").trim();
const SMTP_PASS = (process.env.SMTP_PASS || "").replace(/\s+/g, ""); // Clean 16-char App Password
const SMTP_FROM = process.env.SMTP_FROM || (SMTP_USER ? `Avencia Perfumes <${SMTP_USER}>` : "Avencia Perfumes <no-reply@avencialuxury.com>");

function getTransporter() {
  if (!SMTP_USER || !SMTP_PASS) {
    return null;
  }

  const isGmail = SMTP_HOST.includes("gmail") || SMTP_USER.endsWith("@gmail.com");

  if (isGmail) {
    return nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465, // true for 465 (SSL), false for 587 (STARTTLS)
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

export interface SendWorkerInvitationOptions {
  to: string;
  workerName: string;
  inviteUrl: string;
  expiresAt: Date | string;
}

export async function sendWorkerInvitationEmail(options: SendWorkerInvitationOptions): Promise<{
  sent: boolean;
  error?: string;
}> {
  const transporter = getTransporter();

  if (!transporter) {
    console.warn("[Email Service] SMTP credentials not configured in .env. Invitation email was skipped.");
    return { sent: false, error: "SMTP credentials not configured in environment" };
  }

  const expirationFormatted = new Date(options.expiresAt).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #451E2D; color: #F3EBDD; margin: 0; padding: 24px; }
          .container { max-width: 520px; margin: 0 auto; background-color: #2F131E; border: 1px solid #5A2A3D; border-radius: 16px; padding: 32px; }
          .header { text-align: center; margin-bottom: 24px; }
          .title { font-size: 20px; font-weight: 700; color: #B69A65; margin-top: 8px; margin-bottom: 4px; }
          .subtitle { font-size: 12px; color: #D8C49B; text-transform: uppercase; letter-spacing: 1px; }
          .content { font-size: 14px; line-height: 1.6; color: #F3EBDD; margin-bottom: 28px; }
          .button-wrap { text-align: center; margin: 28px 0; }
          .button { display: inline-block; background: linear-gradient(135deg, #B69A65, #D8C49B); color: #2F131E; font-weight: 700; font-size: 14px; text-decoration: none; padding: 12px 28px; border-radius: 999px; box-shadow: 0 4px 14px rgba(182, 154, 101, 0.25); }
          .footer { font-size: 11px; color: #B78A83; text-align: center; border-top: 1px solid #5A2A3D; padding-top: 20px; margin-top: 24px; }
          .link-box { word-break: break-all; font-family: monospace; font-size: 11px; background-color: #451E2D; padding: 10px; border-radius: 8px; border: 1px solid #5A2A3D; color: #F3EBDD; margin-top: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div class="title">AVENCIA PERFUMES</div>
            <div class="subtitle">Mobile Sales POS System</div>
          </div>
          <div class="content">
            <p>Hello <strong>${options.workerName}</strong>,</p>
            <p>You have been invited to join the Avencia Perfumes sales team as a mobile worker. You can now use our mobile application to record sales, register customer purchases, and collect payments.</p>
            <p>Click the secure link below to accept the invitation and choose your password:</p>
            
            <div class="button-wrap">
              <a href="${options.inviteUrl}" class="button">Activate Worker Account</a>
            </div>

            <p style="font-size: 12px; color: #888888;">This invitation is single-use and will expire on <strong>${expirationFormatted}</strong> (24 hours).</p>

            <p style="font-size: 12px; color: #888888;">If the button above does not work, copy and paste this link into your browser:</p>
            <div class="link-box">${options.inviteUrl}</div>
          </div>
          <div class="footer">
            &copy; ${new Date().getFullYear()} Avencia Perfumes. All rights reserved.<br>
            Protected by Avencia Role-Based Access Control.
          </div>
        </div>
      </body>
    </html>
  `;

  try {
    await transporter.sendMail({
      from: SMTP_FROM,
      to: options.to,
      subject: "You're invited to join Avencia Perfumes",
      html,
    });
    console.log(`[Email Service] Invitation email successfully dispatched to ${options.to}`);
    return { sent: true };
  } catch (err: any) {
    console.error(`[Email Service] Failed to send email to ${options.to}:`, err.message);
    return { sent: false, error: err.message };
  }
}

export interface SendPasswordResetOptions {
  to: string;
  resetUrl: string;
  expiresAt: Date | string;
}

export async function sendPasswordResetEmail(options: SendPasswordResetOptions): Promise<{
  sent: boolean;
  error?: string;
}> {
  const transporter = getTransporter();

  if (!transporter) {
    console.warn("[Email Service] SMTP credentials not configured in .env. Reset email was skipped.");
    return { sent: false, error: "SMTP credentials not configured" };
  }

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #451E2D; color: #F3EBDD; margin: 0; padding: 24px; }
          .container { max-width: 520px; margin: 0 auto; background-color: #2F131E; border: 1px solid #5A2A3D; border-radius: 16px; padding: 32px; }
          .header { text-align: center; margin-bottom: 24px; }
          .title { font-size: 20px; font-weight: 700; color: #B69A65; margin-top: 8px; margin-bottom: 4px; }
          .subtitle { font-size: 12px; color: #D8C49B; text-transform: uppercase; letter-spacing: 1px; }
          .content { font-size: 14px; line-height: 1.6; color: #F3EBDD; margin-bottom: 28px; }
          .button-wrap { text-align: center; margin: 28px 0; }
          .button { display: inline-block; background: linear-gradient(135deg, #B69A65, #D8C49B); color: #2F131E; font-weight: 700; font-size: 14px; text-decoration: none; padding: 12px 28px; border-radius: 999px; }
          .footer { font-size: 11px; color: #B78A83; text-align: center; border-top: 1px solid #5A2A3D; padding-top: 20px; margin-top: 24px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div class="title">AVENCIA PERFUMES</div>
            <div class="subtitle">Password Reset Request</div>
          </div>
          <div class="content">
            <p>Hello,</p>
            <p>A password reset request was received for your Avencia account. Click the button below to choose a new password:</p>
            
            <div class="button-wrap">
              <a href="${options.resetUrl}" class="button">Reset Password</a>
            </div>

            <p style="font-size: 12px; color: #888888;">If you did not make this request, you can safely ignore this email.</p>
          </div>
          <div class="footer">
            &copy; ${new Date().getFullYear()} Avencia Perfumes.
          </div>
        </div>
      </body>
    </html>
  `;

  try {
    await transporter.sendMail({
      from: SMTP_FROM,
      to: options.to,
      subject: "Reset your Avencia password",
      html,
    });
    return { sent: true };
  } catch (err: any) {
    console.error(`[Email Service] Failed to send password reset email to ${options.to}:`, err.message);
    return { sent: false, error: err.message };
  }
}

/**
 * Diagnostic utility for the owner to test production SMTP connectivity.
 */
export async function testEmailConnection(testRecipient: string): Promise<{
  success: boolean;
  error?: string;
  diagnostics?: Record<string, any>;
}> {
  if (!SMTP_USER || !SMTP_PASS) {
    return {
      success: false,
      error: "SMTP credentials are missing. Please add SMTP_USER and SMTP_PASS to your production hosting environment variables (e.g. Vercel Project Settings).",
      diagnostics: {
        hasUser: !!SMTP_USER,
        hasPass: !!SMTP_PASS,
        host: SMTP_HOST,
        port: SMTP_PORT,
      },
    };
  }

  const transporter = getTransporter();
  if (!transporter) {
    return { success: false, error: "Failed to initialize email transporter." };
  }

  try {
    await transporter.verify();

    await transporter.sendMail({
      from: SMTP_FROM,
      to: testRecipient,
      subject: "Avencia Perfumes — SMTP Test Verification",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #451E2D; color: #F3EBDD; padding: 28px; border-radius: 16px; border: 1px solid #5A2A3D; max-width: 480px;">
          <h2 style="color: #B69A65; margin-top: 0;">Avencia Email Verified</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #F3EBDD;">
            Your production email delivery system has successfully connected to Gmail SMTP and is operational!
          </p>
          <p style="font-size: 12px; color: #D8C49B; border-top: 1px solid #5A2A3D; padding-top: 12px; margin-top: 20px;">
            Sent to: ${testRecipient} &bull; ${new Date().toLocaleString()}
          </p>
        </div>
      `,
    });

    return { success: true };
  } catch (err: any) {
    console.error("[Email Service] Test connection failed:", err);
    let friendlyError = err.message || "Failed to establish SMTP connection";

    if (err.message?.includes("535") || err.message?.includes("BadCredentials") || err.message?.includes("Username and Password not accepted")) {
      friendlyError = "Gmail rejected credentials (535): Make sure 2-Step Verification is enabled on your Google account and you are using a 16-character Google App Password (not your regular account password).";
    } else if (err.code === "ETIMEDOUT" || err.code === "ESOCKETTIMEDOUT") {
      friendlyError = "Connection to smtp.gmail.com timed out. Check network firewall or hosting port restrictions.";
    }

    return {
      success: false,
      error: friendlyError,
      diagnostics: {
        code: err.code,
        command: err.command,
        response: err.response,
      },
    };
  }
}

