import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { UserService } from '../user/user.service';
import type { AuthenticatedUser } from './authentication.types';

@Injectable()
export class JwtAuthProvider extends JwtBearerProvider<AuthenticatedUser> {
  constructor(
    private readonly userService: UserService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  override async authenticate(context: ExecutionContext) {
    const result = await super.authenticate(context);
    if (result && context.getType() === 'http') {
      const request = context
        .switchToHttp()
        .getRequest<Request & { user?: AuthenticatedUser }>();
      request.user = result.user;
    }
    return result;
  }

  protected async validate(
    claims: JwtClaims,
  ): Promise<AuthenticatedUser | null> {
    if (!claims.sub) {
      return null;
    }

    const user = await this.userService.findById(claims.sub);
    if (!user) {
      return null;
    }

    return {
      id: user.id,
      userId: user.id,
      email: user.email,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
      emailVerified: user.isEmailVerified,
      isAdmin: user.role === 'admin',
    };
  }
}
