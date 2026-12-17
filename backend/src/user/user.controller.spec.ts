import { Test, TestingModule } from '@nestjs/testing';
import { UserController } from './user.controller';
import { UserService } from './user.service';

describe('UserController', () => {
  let controller: UserController;
  let userService: {
    getRegistrationConfig: jest.Mock;
    create: jest.Mock;
  };

  beforeEach(async () => {
    userService = {
      getRegistrationConfig: jest.fn().mockReturnValue({
        enabled: false,
        inviteCodeRequired: true,
      }),
      create: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [{ provide: UserService, useValue: userService }],
    }).compile();

    controller = module.get<UserController>(UserController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('returns registration config from UserService', () => {
    expect(controller.getRegistrationConfig()).toEqual({
      enabled: false,
      inviteCodeRequired: true,
    });
  });
});
