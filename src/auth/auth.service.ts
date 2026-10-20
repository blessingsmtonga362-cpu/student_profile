// src/auth/auth.service.ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { UserService } from '../user/user.service';
import { Role } from './role.enum';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly tokenService: TokenService,
  ) {}

  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await this.userService.findByEmail(normalizedEmail);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.tokenService.issue(user.id, {
      method: 'password',
    });

    return {
      access_token: tokens.accessToken,
      expires_in: tokens.expiresIn,
      user: {
        id: user.id,
        email: user.email,
        role: user.role === Role.Admin ? 'admin' : 'student',
        firstName: user.firstName,
        lastName: user.lastName,
        emailVerified: user.isEmailVerified,
      },
    };
  }
}
