import { Test, TestingModule } from '@nestjs/testing';
import { ProfilesController } from './profiles.controller';
import { ProfilesService } from './profiles.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';

describe('ProfilesController', () => {
  let controller: ProfilesController;
  let service: ProfilesService;

  const mockProfilesService = {
    updateProfile: jest.fn(),
    getProfile: jest.fn(),
    getProfileForCaller: jest.fn(),
  };

  const mockConfigService = {
    get: jest.fn().mockReturnValue('https://mock-supabase.url'),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProfilesController],
      providers: [
        {
          provide: ProfilesService,
          useValue: mockProfilesService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
        Reflector,
      ],
    }).compile();

    controller = module.get<ProfilesController>(ProfilesController);
    service = module.get<ProfilesService>(ProfilesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('updateProfile', () => {
    it('should call service with req.user.id, body, and req.user.role', async () => {
      const userId = 'user-uuid-123';
      const req = {
        user: { id: userId, email: 'juan@example.com', role: 'CLIENTE' },
      };
      const dto: UpdateProfileDto = {
        first_name: 'Juan',
        last_name: 'Perez',
        default_node_id: 'node-uuid-456',
      };

      const expectedResponse = { id: userId, ...dto };
      mockProfilesService.updateProfile.mockResolvedValueOnce(expectedResponse);

      const result = await controller.updateProfile(req as any, dto);
      expect(result).toBe(expectedResponse);
      expect(service.updateProfile).toHaveBeenCalledWith(userId, dto, 'CLIENTE');
    });
  });

  describe('getProfileById', () => {
    it('should delegate to getProfileForCaller with caller context', async () => {
      const req = { user: { id: 'coord-1', role: 'NODO' } };
      const expected = { id: 'client-1', email: 'c@example.com' };
      mockProfilesService.getProfileForCaller.mockResolvedValueOnce(expected);

      const result = await controller.getProfileById(req, 'client-1');
      expect(result).toBe(expected);
      expect(mockProfilesService.getProfileForCaller).toHaveBeenCalledWith(
        'client-1',
        'coord-1',
        'NODO',
      );
    });
  });
});
