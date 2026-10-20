import {
  ConflictException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EmailVerificationService,
  TokenService,
} from '@nestjs/authentication';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { PersonalDetails } from '../application/entities/personal_details.entity';
import { User } from './entities/user.entity';
import { UserService } from './user.service';

describe('UserService registration', () => {
  let service: UserService;
  let userRepository: jest.Mocked<
    Pick<Repository<User>, 'findOneBy' | 'create' | 'save' | 'update'>
  >;
  let emailVerificationService: jest.Mocked<
    Pick<EmailVerificationService, 'send'>
  >;
  let tokenService: jest.Mocked<Pick<TokenService, 'issue'>>;
  const userConfig: Record<string, string> = {};

  beforeEach(async () => {
    Object.keys(userConfig).forEach((key) => delete userConfig[key]);
    userRepository = {
      findOneBy: jest.fn(),
      create: jest.fn((user) => user as User),
      save: jest.fn(),
      update: jest.fn(),
    };
    emailVerificationService = {
      send: jest.fn(),
    };
    tokenService = {
      issue: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        {
          provide: getRepositoryToken(User),
          useValue: userRepository,
        },
        {
          provide: getRepositoryToken(PersonalDetails),
          useValue: {},
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => userConfig[key]) },
        },
        {
          provide: EmailVerificationService,
          useValue: emailVerificationService,
        },
        { provide: TokenService, useValue: tokenService },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates an unverified account and sends a verification link', async () => {
    userRepository.findOneBy.mockResolvedValue(null);
    userRepository.save.mockImplementation((user) =>
      Promise.resolve(user as User),
    );
    emailVerificationService.send.mockResolvedValue({
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    tokenService.issue.mockResolvedValue({
      accessToken: 'signed-access-token',
      expiresIn: 604_800,
    });

    const result = await service.register({
      firstName: 'Student',
      lastName: 'Example',
      email: ' STUDENT@Example.com ',
      password: 'Password1!',
    });

    expect(result.email).toBe('student@example.com');
    expect(result.access_token).toBe('signed-access-token');
    expect(result.user.emailVerified).toBe(false);
    expect(emailVerificationService.send).toHaveBeenCalledWith({
      id: expect.any(String),
      email: 'student@example.com',
    });
    const savedUser = userRepository.save.mock.calls[0][0] as User;
    expect(savedUser.email).toBe('student@example.com');
    expect(savedUser.isEmailVerified).toBe(false);
    expect(savedUser.otp).toBeNull();
    expect(await bcrypt.compare('Password1!', savedUser.password)).toBe(true);
    expect(tokenService.issue).toHaveBeenCalledWith(
      savedUser.id,
      { method: 'password' },
    );
  });

  it('does not permit registration for an already verified email', async () => {
    userRepository.findOneBy.mockResolvedValue({
      email: 'student@example.com',
      isEmailVerified: true,
    } as User);

    await expect(
      service.register({
        firstName: 'Student',
        lastName: 'Example',
        email: 'STUDENT@example.com',
        password: 'Password1!',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(emailVerificationService.send).not.toHaveBeenCalled();
  });

  it('allows a pending registration retry only with its password', async () => {
    const pendingUser = {
      id: 'student-id',
      email: 'student@example.com',
      password: await bcrypt.hash('Password1!', 10),
      firstName: 'Student',
      lastName: 'Example',
      isEmailVerified: false,
    } as User;
    userRepository.findOneBy.mockResolvedValue(pendingUser);
    emailVerificationService.send.mockResolvedValue({
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    tokenService.issue.mockResolvedValue({
      accessToken: 'signed-access-token',
      expiresIn: 604_800,
    });

    const result = await service.register({
      firstName: 'Student',
      lastName: 'Example',
      email: 'STUDENT@example.com',
      password: 'Password1!',
    });

    expect(result.email).toBe('student@example.com');
    expect(userRepository.save).not.toHaveBeenCalled();
    expect(emailVerificationService.send).toHaveBeenCalledWith({
      id: 'student-id',
      email: 'student@example.com',
    });
  });

  it('logs and reports verification email delivery failures', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    userRepository.findOneBy.mockResolvedValue(null);
    userRepository.save.mockImplementation((user) =>
      Promise.resolve(user as User),
    );
    emailVerificationService.send.mockRejectedValue(
      new Error('SMTP unavailable'),
    );

    await expect(
      service.register({
        firstName: 'Student',
        lastName: 'Example',
        email: 'student@example.com',
        password: 'Password1!',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(tokenService.issue).not.toHaveBeenCalled();
  });

  it('creates the configured sample user with a normalized email and hashed password', async () => {
    Object.assign(userConfig, {
      USER_FIRST_NAME: 'Sample',
      USER_LAST_NAME: 'User',
      USER_EMAIL: ' SAMPLE@Example.com ',
      USER_PASSWORD: 'Password1!',
      USER_UNIVERSITY: 'unima',
    });
    userRepository.findOneBy.mockResolvedValue(null);
    userRepository.save.mockImplementation((user) =>
      Promise.resolve(user as User),
    );

    const createdUser = await service.createUser();

    expect(createdUser).toMatchObject({
      firstName: 'Sample',
      lastName: 'User',
      email: 'sample@example.com',
      university: 'unima',
      isEmailVerified: true,
    });
    expect(createdUser?.password).not.toBe('Password1!');
  });
});
