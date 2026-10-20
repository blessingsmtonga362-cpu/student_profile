import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AuthenticationRegistry,
  EmailVerificationHandler,
  type EmailVerificationLink,
} from '@nestjs/authentication';
import { EmailService } from '../email/email.service';
import { UserService } from '../user/user.service';

@Injectable()
export class RegistrationEmailVerificationHandler extends EmailVerificationHandler {
  constructor(
    private readonly userService: UserService,
    private readonly emailService: EmailService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  async send(link: EmailVerificationLink): Promise<void> {
    const user = await this.userService.findById(link.userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.emailService.sendEmailVerification(
      link.email,
      user.firstName || 'User',
      link.url,
    );
  }

  markVerified(userId: string, email: string): Promise<boolean> {
    return this.userService.markEmailVerified(userId, email);
  }

  isVerified(user: unknown): boolean {
    return (
      typeof user === 'object' &&
      user !== null &&
      'emailVerified' in user &&
      user.emailVerified === true
    );
  }
}
