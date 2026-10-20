import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  EmailVerificationService,
  TokenService,
} from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { CreateUserDto } from './dto/create-user.dto';
import { In, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import * as bcrypt from 'bcrypt';
import { Role } from '../auth/role.enum';
import { PersonalDetails } from 'src/application/entities/personal_details.entity';

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(PersonalDetails)
    private personalDetailsRepository: Repository<PersonalDetails>,
    private readonly configService: ConfigService,
    private readonly emailVerificationService: EmailVerificationService,
    private readonly tokenService: TokenService,
  ) {}

  // ========== CREATE USER (DIRECT CREATION - NO OTP) ==========
  async create(createUserDto: CreateUserDto): Promise<Omit<User, 'password'>> {
    const email = createUserDto.email.trim().toLowerCase();
    const existingUser = await this.userRepository.findOneBy({
      email,
    });

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    const user = this.userRepository.create({
      ...createUserDto,
      email,
      university: 'unima',
      password: hashedPassword,
      role: Role.User,
      isEmailVerified: true, // Direct creation - already verified
    });

    const savedUser = await this.userRepository.save(user);
    const { password, ...result } = savedUser;
    return result;
  }

  // ========== REGISTER WITH EMAIL VERIFICATION ==========
  async register(
    createUser: CreateUserDto,
  ): Promise<{
    message: string;
    email: string;
    access_token: string;
    user: {
      id: string;
      email: string;
      role: string;
      firstName: string;
      lastName: string;
      emailVerified: boolean;
    };
  }> {
    const email = createUser.email.trim().toLowerCase();
    let user = await this.userRepository.findOneBy({ email });

    if (user) {
      if (
        user.isEmailVerified ||
        !(await bcrypt.compare(createUser.password, user.password))
      ) {
        throw new ConflictException('Email is already registered');
      }
    } else {
      const hashedPassword = await bcrypt.hash(createUser.password, 10);
      user = this.userRepository.create({
        ...createUser,
        email,
        university: 'unima',
        password: hashedPassword,
        role: Role.User,
        otp: null,
        otpExpiry: null,
        isEmailVerified: false,
      });
      user = await this.userRepository.save(user);
    }

    try {
      await this.emailVerificationService.send({
        id: user.id,
        email: user.email,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send registration verification email to ${user.email}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'The verification email could not be sent. Please try again shortly or contact support.',
      );
    }

    const tokens = await this.tokenService.issue(user.id, {
      method: 'password',
    });

    return {
      message:
        'Registration successful. Check your email for a verification link.',
      email: user.email,
      access_token: tokens.accessToken,
      user: this.toAuthResponseUser(user),
    };
  }

  async markEmailVerified(userId: string, email: string): Promise<boolean> {
    const result = await this.userRepository.update(
      { id: userId, email },
      { isEmailVerified: true, otp: null, otpExpiry: null },
    );
    return (result.affected ?? 0) > 0;
  }

  private toAuthResponseUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      role: user.role === Role.Admin ? 'admin' : 'student',
      firstName: user.firstName,
      lastName: user.lastName,
      emailVerified: user.isEmailVerified,
    };
  }

  // ========== FIND USER BY EMAIL ==========
  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email: email.trim().toLowerCase() },
    });
  }

  // ========== FIND USER BY ID ==========
  async findById(id: string): Promise<User | null> {
    return this.userRepository.findOne({ where: { id } });
  }

  // ========== FIND USERS BY IDS ==========
  async findByIds(ids: string[]): Promise<User[]> {
    const uniqueIds = [...new Set(ids.filter(Boolean))];

    if (!uniqueIds.length) {
      return [];
    }

    return this.userRepository.find({
      where: { id: In(uniqueIds) },
    });
  }

  // ========== FIND ALL ADMINS ==========
  async findAllAdmins(): Promise<User[]> {
    return this.userRepository.find({
      where: { role: Role.Admin },
    });
  }

  // ========== FIND ALL USERS ==========
  findAll(): Promise<User[]> {
    return this.userRepository.find();
  }

  // ========== FIND USER BY EMAIL (alias for consistency) ==========
  findOne(email: string): Promise<User | null> {
    return this.userRepository.findOneBy({ email });
  }

  // ========== FIND USER BY REGISTRATION NUMBER ==========
  async findByRegistrationNumber(
    registrationNumber: string,
  ): Promise<User | null> {
    if (!registrationNumber) return null;
    const personalDetails = await this.personalDetailsRepository.findOne({
      where: { registrationNumber },
    });
    if (!personalDetails) return null;

    return this.userRepository.findOne({
      where: { id: personalDetails.userId },
    });
  }

  // ========== CREATE ADMIN USER (FOR SEEDING) ==========
  async createAdmin() {
    const existingAdmin = await this.userRepository.findOneBy({
      email: this.configService.get<string>(
        'ADMIN_EMAIL',
        'blessings@unima.ac.mw',
      ),
    });

    if (existingAdmin) {
      this.logger.debug('Admin user already exists');
      return existingAdmin;
    }

    const hashedPassword = await bcrypt.hash(
      this.configService.get<string>('ADMIN_PASSWORD', 'bimto27'),
      10,
    );

    const user = this.userRepository.create({
      firstName: this.configService.get<string>(
        'ADMIN_FIRST_NAME',
        'blessings',
      ),
      lastName: this.configService.get<string>('ADMIN_LAST_NAME', 'network'),
      email: this.configService.get<string>(
        'ADMIN_EMAIL',
        'blessings@unima.ac.mw',
      ),
      password: hashedPassword,
      university: this.configService.get<string>('ADMIN_UNIVERSITY', 'chanco'),
      role: Role.Admin,
      isEmailVerified: true,
    });

    const savedAdmin = await this.userRepository.save(user);
    this.logger.debug('Admin user created successfully');
    return savedAdmin;
  }

  // ========== CREATE SAMPLE USER (FOR SEEDING) ==========
  async createUser(): Promise<User | undefined> {
    const firstName = this.configService.get<string>('USER_FIRST_NAME');
    const lastName = this.configService.get<string>('USER_LAST_NAME');
    const email = this.configService.get<string>('USER_EMAIL')?.trim();
    const password = this.configService.get<string>('USER_PASSWORD');
    const university = this.configService.get<string>('USER_UNIVERSITY');
    const sampleUserConfig = {
      USER_FIRST_NAME: firstName,
      USER_LAST_NAME: lastName,
      USER_EMAIL: email,
      USER_PASSWORD: password,
      USER_UNIVERSITY: university,
    };
    const missingConfig = Object.entries(sampleUserConfig)
      .filter(([, value]) => !value?.trim())
      .map(([key]) => key);

    if (missingConfig.length === Object.keys(sampleUserConfig).length) {
      this.logger.debug(
        'Sample user seed skipped because USER_* values are not configured',
      );
      return undefined;
    }

    if (
      !firstName?.trim() ||
      !lastName?.trim() ||
      !email ||
      !password?.trim() ||
      !university?.trim()
    ) {
      throw new Error(
        `Incomplete sample user seed configuration. Set all USER_* values or leave them all empty. Missing: ${missingConfig.join(', ')}.`,
      );
    }

    const existingUser = await this.userRepository.findOneBy({ email });

    if (existingUser) {
      this.logger.debug('First user already exists');
      return existingUser;
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = this.userRepository.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      university,
      role: Role.User,
      isEmailVerified: true,
    });

    const savedUser = await this.userRepository.save(user);
    this.logger.debug('User created successfully');
    return savedUser;
  }

  // ========== GET USER PROFILE (EXCLUDING PASSWORD) ==========
  async profileDetails(userId: string): Promise<Omit<User, 'password'>> {
    const user = await this.userRepository.findOneBy({ id: userId });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { password, ...profileDetails } = user;
    return profileDetails;
  }
}
