import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { OtpService } from './otp.service';
import { UserModule } from '../user/user.module';
import { EmailModule } from '../email/email.module';
import { OtpEntity } from './entities/otp.entity';
import { AuthenticationEmailToken } from './entities/authentication-email-token.entity';
import { AuthenticationEmailTokenStore } from './authentication-email-token.store';
import { JwtAuthProvider } from './jwt-auth.provider';
import { RegistrationEmailVerificationHandler } from './email-verification.handler';

@Module({
  imports: [
    TypeOrmModule.forFeature([OtpEntity, AuthenticationEmailToken]),
    UserModule,
    EmailModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    JwtAuthProvider,
    AuthenticationEmailTokenStore,
    RegistrationEmailVerificationHandler,
  ],
  exports: [AuthService, OtpService],
})
export class AuthModule {}
