import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import {
  Authenticate,
  CurrentUser,
  EmailVerificationService,
  Public,
} from '@nestjs/authentication';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { AuthGuard } from './auth.guard';
import { UserService } from '../user/user.service';
import { CreateUserDto } from '../user/dto/create-user.dto';
import { SendOtpDto, VerifyOtpDto } from './dto/otp.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import type { AuthenticatedUser } from './authentication.types';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly otpService: OtpService,
    private readonly userService: UserService,
    private readonly emailVerificationService: EmailVerificationService,
  ) {}

  @Public()
  @Post('register')
  async register(@Body() createUserDto: CreateUserDto) {
    return this.userService.register(createUserDto);
  }

  @Public()
  @Post('email/verify')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    const verified = await this.emailVerificationService.verify(dto.token);
    if (!verified) {
      throw new BadRequestException('Invalid or expired verification link');
    }
    return { success: true, email: verified.email, emailVerified: true };
  }

  @Post('email/verification')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  async resendVerification(@CurrentUser() user: AuthenticatedUser) {
    if (user.emailVerified) {
      throw new ConflictException('Email address already verified');
    }
    await this.emailVerificationService.send({
      id: user.id,
      email: user.email,
    });
    return { success: true, message: 'Verification link sent if eligible.' };
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: { email: string; password: string }) {
    return this.authService.login(loginDto.email, loginDto.password);
  }

  @UseGuards(AuthGuard)
  @Authenticate({ verifiedEmail: true })
  @Get('profile')
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }

  /**
   * OTP endpoints for email verification during application submission.
   */

  @Public()
  @Post('send-email-otp')
  @HttpCode(HttpStatus.OK)
  async sendEmailOtp(@Body() dto: SendOtpDto) {
    return this.otpService.sendOtp(dto);
  }

  @Public()
  @Post('verify-email-otp')
  @HttpCode(HttpStatus.OK)
  async verifyEmailOtp(@Body() dto: VerifyOtpDto) {
    return this.otpService.verifyOtp(dto);
  }

  @Public()
  @Post('check-email-verified')
  @HttpCode(HttpStatus.OK)
  async checkEmailVerified(@Body() body: { email: string }) {
    if (!body?.email) {
      throw new BadRequestException('Email is required');
    }
    const verified = await this.otpService.isEmailVerified(body.email, 'application_submission');
    return {
      success: true,
      verified,
    };
  }
}
