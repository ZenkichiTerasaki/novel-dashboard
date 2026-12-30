import { Body, Controller, Get, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';

@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('registration-config')
  getRegistrationConfig() {
    return this.userService.getRegistrationConfig();
  }

  @Throttle({
    short: { ttl: 60_000, limit: 5 },
    long: { ttl: 900_000, limit: 15 },
  })
  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.userService.create(dto);
  }
}