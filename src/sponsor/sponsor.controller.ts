import { Body, Controller, Delete, Get, Param, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { Authenticate } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import { Roles } from 'src/auth/role.decorator';
import { Role } from 'src/auth/role.enum';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { CreateSponsorDto } from './dto/create-sponsor.dto';
import { SponsorService } from './sponsor.service';

@Controller('sponsors')
@UseGuards(AuthGuard, RolesGuard)
@Authenticate({ verifiedEmail: true })
export class SponsorController {
  constructor(private readonly sponsorService: SponsorService) {}

  @Roles(Role.Admin)
  @Get()
  getSponsors() {
    return this.sponsorService.getSponsors();
  }

  @Roles(Role.Admin)
  @Get(':id')
  getSponsor(@Param('id') id: string) {
    return this.sponsorService.getSponsorById(id);
  }

  @Roles(Role.Admin)
  @Delete(':id')
  deleteSponsor(@Param('id') id: string) {
    return this.sponsorService.deleteSponsor(id);
  }

  @Roles(Role.Admin)
  @Post()
  @UseInterceptors(FileInterceptor('logo'))
  createSponsor(
    @Body() createSponsorDto: CreateSponsorDto,
    @UploadedFile() logo?: Express.Multer.File,
  ) {
    return this.sponsorService.createSponsor(createSponsorDto, logo);
  }
}