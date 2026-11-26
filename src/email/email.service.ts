import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

type MailjetErrorDetail = {
  ErrorCode?: unknown;
  ErrorMessage?: unknown;
  ErrorRelatedTo?: unknown;
};

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function safeDiagnostic(value: unknown): unknown {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'string') return undefined;

  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .replace(/\b(token|password|secret|authorization)=?[^\s&,;]*/gi, '$1=[redacted]')
    .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted-token]')
    .slice(0, 300);
}

function safeMailjetError(error: unknown): Record<string, unknown> {
  const detail = recordOf(error) as MailjetErrorDetail | undefined;
  if (!detail) return {};

  const relatedTo = Array.isArray(detail.ErrorRelatedTo)
    ? detail.ErrorRelatedTo.map(safeDiagnostic)
    : safeDiagnostic(detail.ErrorRelatedTo);

  return {
    ...(detail.ErrorCode !== undefined
      ? { ErrorCode: safeDiagnostic(detail.ErrorCode) }
      : {}),
    ...(detail.ErrorMessage !== undefined
      ? { ErrorMessage: safeDiagnostic(detail.ErrorMessage) }
      : {}),
    ...(relatedTo !== undefined ? { ErrorRelatedTo: relatedTo } : {}),
  };
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly apiKey: string;
  private readonly secretKey: string;
  private readonly fromEmail: string;
  private readonly fromName: string;

  constructor(private configService: ConfigService) {
    this.apiKey = this.configService.getOrThrow<string>('MAILJET_API_KEY');
    this.secretKey = this.configService.getOrThrow<string>('MAILJET_SECRET_KEY');
    this.fromEmail = this.configService.getOrThrow<string>('MAIL_FROM_EMAIL');
    this.fromName = this.configService.getOrThrow<string>('MAIL_FROM_NAME');
  }

  // Generic method to send any email
  async sendEmail(options: EmailOptions): Promise<{ success: boolean; messageId?: string }> {
    try {
      const response = await axios.post<{
        Messages?: Array<{
          Status?: string;
          Errors?: MailjetErrorDetail[];
          To?: Array<{ MessageID?: string | number }>;
        }>;
      }>(
        'https://api.mailjet.com/v3.1/send',
        {
          Messages: [
            {
              From: { Email: this.fromEmail, Name: this.fromName },
              To: [{ Email: options.to }],
              Subject: options.subject,
              HTMLPart: options.html,
              TextPart: options.text || this.stripHtml(options.html),
            },
          ],
        },
        {
          auth: { username: this.apiKey, password: this.secretKey },
          timeout: 10_000,
          headers: { 'Content-Type': 'application/json' },
        },
      );

      const message = response.data.Messages?.[0];
      if (message?.Status?.toLowerCase() !== 'success') {
        this.logMailjetResponse(response.status, response.data);
        throw new BadGatewayException('Mailjet rejected the email message.');
      }

      const messageId = message.To?.[0]?.MessageID;
      return {
        success: true,
        ...(messageId !== undefined ? { messageId: String(messageId) } : {}),
      };
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;

      if (axios.isAxiosError(error)) {
        if (error.response) {
          this.logMailjetResponse(error.response.status, error.response.data);
        } else {
          const requestError = error as typeof error & {
            syscall?: string;
            hostname?: string;
            port?: number;
            errno?: number | string;
          };
          this.logger.error(
            JSON.stringify({
              event: 'Mailjet request failed without an HTTP response',
              code: safeDiagnostic(error.code),
              message: safeDiagnostic(error.message),
              syscall: safeDiagnostic(requestError.syscall),
              hostname: safeDiagnostic(requestError.hostname),
              port: requestError.port,
              errno: safeDiagnostic(requestError.errno),
              requestCreated: Boolean(error.request),
            }),
          );
        }

        if (error.response?.status === 401 || error.response?.status === 403) {
          throw new ServiceUnavailableException(
            'Email delivery is unavailable. Check the Mailjet credentials.',
          );
        }
        if (error.response) {
          throw new BadGatewayException(
            'Mailjet could not accept the email message.',
          );
        }
        throw new ServiceUnavailableException(
          'Email delivery is temporarily unavailable.',
        );
      }

      throw new ServiceUnavailableException(
        'Email delivery failed. Please try again later.',
      );
    }
  }

  private logMailjetResponse(statusCode: number, responseData: unknown): void {
    const body = recordOf(responseData);
    const messages = Array.isArray(body?.Messages) ? body.Messages : [];
    const messageDiagnostics = messages.map((value) => {
      const message = recordOf(value);
      return {
        status: safeDiagnostic(message?.Status),
        errors: Array.isArray(message?.Errors)
          ? message.Errors.map(safeMailjetError)
          : [],
      };
    });

    const diagnostic = {
      event: 'Mailjet rejected an email request',
      httpStatus: statusCode,
      errorCode: safeDiagnostic(body?.ErrorCode),
      errorMessage: safeDiagnostic(body?.ErrorMessage),
      messages: messageDiagnostics,
    };
    this.logger.error(JSON.stringify(diagnostic));
  }

  async sendEmailVerification(
    to: string,
    name: string,
    url: string,
  ): Promise<void> {
    const safeName = this.escapeHtml(name);
    const safeUrl = this.escapeHtml(url);
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #1e3a5f; padding: 20px; text-align: center;">
          <h2 style="color: white; margin: 0;">Mthandizi Student Portal</h2>
        </div>
        <div style="padding: 30px; border: 1px solid #e0e0e0; border-top: none;">
          <h2>Welcome, ${safeName}!</h2>
          <p>Confirm your email address to finish setting up your account:</p>
          <p><a href="${safeUrl}">Verify my email address</a></p>
          <p>This link expires in 24 hours and can only be used once.</p>
          <hr style="margin: 20px 0;">
          <p style="color: #6b7280; font-size: 12px;">This is an automated message, please do not reply.</p>
        </div>
      </div>
    `;

    await this.sendEmail({
      to,
      subject: 'Verify your email - Mthandizi Student Portal',
      html,
      text: `Welcome, ${name}! Verify your email by visiting: ${url}`,
    });
  }

  /** Send an application verification code and fail when email delivery is unavailable. */
  async sendEmailOtp(to: string, otp: string, expiryMinutes: number): Promise<void> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #1e3a5f; padding: 20px; text-align: center;">
          <h2 style="color: white; margin: 0;">Mthandizi Student Portal</h2>
        </div>
        <div style="padding: 30px; border: 1px solid #e0e0e0; border-top: none;">
          <h2>Email verification</h2>
          <p>Use this code to verify your email address:</p>
          <div style="text-align: center; margin: 30px 0;">
            <div style="font-size: 32px; font-weight: bold; letter-spacing: 10px; background: #f3f4f6; padding: 15px; border-radius: 10px;">
              ${otp}
            </div>
          </div>
          <p><strong>This code expires in ${expiryMinutes} minutes.</strong></p>
          <p>If you did not request this code, you can ignore this email.</p>
          <hr style="margin: 20px 0;">
          <p style="color: #6b7280; font-size: 12px;">This is an automated message, please do not reply.</p>
        </div>
      </div>
    `;

    await this.sendEmail({
      to,
      subject: 'Your Email Verification Code - Mthandizi Student Portal',
      html,
    });
  }

  // Send application submission confirmation to student
  async sendApplicationSubmittedEmail(to: string, studentName: string, applicationReference: string): Promise<void> {
    const safeStudentName = this.escapeHtml(studentName);
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #1e3a5f; padding: 20px; text-align: center;">
          <h2 style="color: white; margin: 0;">Mthandizi Student Portal</h2>
        </div>
        <div style="padding: 30px; border: 1px solid #e0e0e0; border-top: none;">
          <div style="text-align: center; margin-bottom: 20px;">
            <div style="background-color: #4caf50; width: 60px; height: 60px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;">
              <span style="color: white; font-size: 30px;">✓</span>
            </div>
          </div>
          <h2 style="color: #1e3a5f; text-align: center;">Application Submitted Successfully!</h2>
          <p>Dear <strong>${safeStudentName}</strong>,</p>
          <p>Your application has been successfully submitted to Mthandizi Student Support Portal.</p>
          <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0;"><strong>Application Reference:</strong> ${applicationReference}</p>
            <p style="margin: 10px 0 0;"><strong>Submission Date:</strong> ${new Date().toLocaleString()}</p>
          </div>
          <p>Our team will review your application and get back to you within 5-7 business days.</p>
          <p>You can track your application status by logging into your dashboard.</p>
          <hr style="margin: 20px 0;">
          <p style="color: #6b7280; font-size: 12px;">This is an automated message, please do not reply.</p>
        </div>
      </div>
    `;

    await this.sendEmail({ 
      to, 
      subject: '✅ Application Submitted Successfully - Mthandizi', 
      html 
    });
  }

  // Send notification to admin about new application
  async sendNewApplicationAlertToAdmin(to: string, adminName: string, studentName: string, applicationReference: string): Promise<void> {
    const safeAdminName = this.escapeHtml(adminName);
    const safeStudentName = this.escapeHtml(studentName);
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #1e3a5f; padding: 20px; text-align: center;">
          <h2 style="color: white; margin: 0;">Mthandizi Admin Portal</h2>
        </div>
        <div style="padding: 30px; border: 1px solid #e0e0e0; border-top: none;">
          <div style="text-align: center; margin-bottom: 20px;">
            <div style="background-color: #ff9800; width: 60px; height: 60px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;">
              <span style="color: white; font-size: 30px;">📝</span>
            </div>
          </div>
          <h2 style="color: #1e3a5f; text-align: center;">New Application Submitted</h2>
          <p>Dear <strong>${safeAdminName}</strong>,</p>
          <p>A new application has been submitted and requires your review.</p>
          <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0;"><strong>Student Name:</strong> ${safeStudentName}</p>
            <p style="margin: 10px 0 0;"><strong>Application Reference:</strong> ${applicationReference}</p>
            <p style="margin: 10px 0 0;"><strong>Submission Date:</strong> ${new Date().toLocaleString()}</p>
          </div>
          <div style="text-align: center; margin: 25px 0;">
            <a href="${this.configService.get('FRONTEND_URL', 'http://localhost:3000')}/admin/applicants" 
               style="background-color: #1e3a5f; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block;">
              Review Application
            </a>
          </div>
          <hr style="margin: 20px 0;">
          <p style="color: #6b7280; font-size: 12px;">This is an automated message, please do not reply.</p>
        </div>
      </div>
    `;

    await this.sendEmail({ 
      to, 
      subject: '📝 New Application Submitted - Action Required', 
      html 
    });
  }

  // Send application status update email
  async sendApplicationStatusUpdateEmail(
    to: string, 
    studentName: string, 
    applicationReference: string, 
    status: string, 
    comments?: string
  ): Promise<void> {
    const statusColors: Record<string, string> = {
      approved: '#4caf50',
      rejected: '#f44336',
      under_review: '#ff9800',
      submitted: '#2196f3',
    };

    const statusMessages: Record<string, string> = {
      approved: 'Congratulations! Your application has been approved.',
      rejected: 'We regret to inform you that your application has not been approved.',
      under_review: 'Your application is currently under review by our team.',
      submitted: 'Your application has been received and is pending review.',
    };
    const safeStudentName = this.escapeHtml(studentName);
    const safeStatus = this.escapeHtml(status);
    const safeStatusLabel = this.escapeHtml(status.toUpperCase());
    const safeComments = comments ? this.escapeHtml(comments) : '';
    const statusMessage =
      statusMessages[status] ||
      `Your application status has been updated to ${safeStatus}.`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #1e3a5f; padding: 20px; text-align: center;">
          <h2 style="color: white; margin: 0;">Mthandizi Student Portal</h2>
        </div>
        <div style="padding: 30px; border: 1px solid #e0e0e0; border-top: none;">
          <div style="text-align: center; margin-bottom: 20px;">
            <div style="background-color: ${statusColors[status] || '#6b7280'}; width: 60px; height: 60px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;">
              <span style="color: white; font-size: 30px;">${status === 'approved' ? '✓' : status === 'rejected' ? '✗' : '⏳'}</span>
            </div>
          </div>
          <h2 style="color: #1e3a5f; text-align: center;">Application ${safeStatusLabel}</h2>
          <p>Dear <strong>${safeStudentName}</strong>,</p>
          <p>${statusMessage}</p>
          <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0;"><strong>Application Reference:</strong> ${applicationReference}</p>
            <p style="margin: 10px 0 0;"><strong>Status:</strong> ${safeStatusLabel}</p>
            ${comments ? `<p style="margin: 10px 0 0;"><strong>Comments:</strong> ${safeComments}</p>` : ''}
          </div>
          <p>Log in to your dashboard for more details.</p>
          <hr style="margin: 20px 0;">
          <p style="color: #6b7280; font-size: 12px;">This is an automated message, please do not reply.</p>
        </div>
      </div>
    `;

    await this.sendEmail({ 
      to, 
      subject: `Application ${status.toUpperCase()} - Mthandizi`, 
      html 
    });
  }

  // Helper method to strip HTML tags for plain text version
  private stripHtml(html: string): string {
    return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private escapeHtml(value: string): string {
    return value.replace(
      /[&<>"']/g,
      (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[character] as string,
    );
  }
}
