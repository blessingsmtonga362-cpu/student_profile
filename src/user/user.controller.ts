import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Authenticate } from '@nestjs/authentication';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { Public } from '../auth/metadata';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/role.decorator';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';

@Controller('user')
@UseGuards(AuthGuard, RolesGuard)
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Public()
  @Post('register')
  async register(@Body() createUserDto: CreateUserDto) {
    return this.userService.register(createUserDto);
  }

  @Authenticate({ verifiedEmail: true })
  @Roles(Role.Admin)
  @Get('profile')
  findAll() {
    return this.userService.findAll();
  }
}