import type { Role } from './role.enum';

export interface AuthenticatedUser {
  id: string;
  userId: string;
  email: string;
  role: Role;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthenticatedUser;
    refreshTokens: false;
  }
}
