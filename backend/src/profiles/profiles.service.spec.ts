import { Test, TestingModule } from '@nestjs/testing';
import { ProfilesService } from './profiles.service';
import { ProfilesRepository } from './interfaces/profiles-repository.interface';
import { MercadoPagoService } from '../buy-groups/infrastructure/mercado-pago.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

describe('ProfilesService', () => {
  let service: ProfilesService;

  const mockProfilesRepository = {
    updateProfile: jest.fn(),
    updateCustomerId: jest.fn(),
    findProfileById: jest.fn(),
    findProfileInternalById: jest.fn(),
    canNodeAccessClientProfile: jest.fn(),
    addCard: jest.fn(),
    listCards: jest.fn(),
    deleteCard: jest.fn(),
    findCardById: jest.fn(),
    getSavingsStats: jest.fn(),
    requestAccountDeletion: jest.fn(),
  };

  const mockMercadoPagoService = {
    getOrCreateCustomer: jest.fn(),
    saveCard: jest.fn(),
    deleteCard: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProfilesService,
        {
          provide: ProfilesRepository,
          useValue: mockProfilesRepository,
        },
        {
          provide: MercadoPagoService,
          useValue: mockMercadoPagoService,
        },
      ],
    }).compile();

    service = module.get<ProfilesService>(ProfilesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('updateProfile', () => {
    const userId = 'user-uuid-123';

    it('should delegate to repository for CLIENTE and return updated profile', async () => {
      const dto = {
        first_name: 'Juan',
        last_name: 'Perez',
        default_node_id: 'node-uuid-456',
      };
      const updatedProfile = { id: userId, ...dto };

      mockProfilesRepository.updateProfile.mockResolvedValueOnce(updatedProfile);

      const result = await service.updateProfile(userId, dto, 'CLIENTE');
      expect(result).toEqual(updatedProfile);
      expect(mockProfilesRepository.updateProfile).toHaveBeenCalledWith(userId, dto);
    });

    it('should block NODO callers from modifying default_node_id', async () => {
      await expect(
        service.updateProfile(userId, { default_node_id: 'other-node' }, 'NODO'),
      ).rejects.toThrow(ForbiddenException);
      expect(mockProfilesRepository.updateProfile).not.toHaveBeenCalled();
    });

    it('should propagate exceptions from repository', async () => {
      const dto = {
        default_node_id: 'non-existent-node',
      };

      mockProfilesRepository.updateProfile.mockRejectedValueOnce(
        new BadRequestException('El nodo de retiro no existe.'),
      );

      await expect(service.updateProfile(userId, dto, 'CLIENTE')).rejects.toThrow(
        new BadRequestException('El nodo de retiro no existe.'),
      );
    });
  });

  describe('getProfileForCaller', () => {
    it('should deny NODO access to unrelated client profile', async () => {
      mockProfilesRepository.findProfileById.mockResolvedValueOnce({
        id: 'coord-1',
        default_node_id: 'node-a',
      });
      mockProfilesRepository.canNodeAccessClientProfile.mockResolvedValueOnce(false);

      await expect(
        service.getProfileForCaller('other-client', 'coord-1', 'NODO'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('listCards', () => {
    it('should return repository listCards', async () => {
      const userId = 'user-uuid-123';
      const mockCards = [{ id: 'card-1', brand: 'visa' }];
      mockProfilesRepository.listCards.mockResolvedValueOnce(mockCards);

      const result = await service.listCards(userId);
      expect(result).toBe(mockCards);
      expect(mockProfilesRepository.listCards).toHaveBeenCalledWith(userId);
    });
  });

  describe('addCard', () => {
    const userId = 'user-uuid-123';
    const cardToken = 'tok-123';

    it('should get customer, save card in MP and then save locally', async () => {
      const mockProfile = { id: userId, email: 'juan@example.com', customer_id: 'cust-123' };
      const mockMpCard = { id: 'mp-card-1', last_four: '1234', brand: 'visa', expiration_mo: 12, expiration_yr: 2030 };
      const mockDbCard = { id: 'db-card-1', ...mockMpCard };

      mockProfilesRepository.findProfileInternalById.mockResolvedValueOnce(mockProfile);
      mockMercadoPagoService.saveCard.mockResolvedValueOnce(mockMpCard);
      mockProfilesRepository.addCard.mockResolvedValueOnce(mockDbCard);

      const result = await service.addCard(userId, cardToken);
      expect(result).toBe(mockDbCard);
      expect(mockProfilesRepository.findProfileInternalById).toHaveBeenCalledWith(userId);
      expect(mockMercadoPagoService.saveCard).toHaveBeenCalledWith('cust-123', cardToken);
    });

    it('should create customer first if profile has no customer_id', async () => {
      const mockProfile = { id: userId, email: 'juan@example.com', customer_id: null };
      const mockMpCard = { id: 'mp-card-1', last_four: '1234', brand: 'visa', expiration_mo: 12, expiration_yr: 2030 };
      const mockDbCard = { id: 'db-card-1', ...mockMpCard };

      mockProfilesRepository.findProfileInternalById.mockResolvedValueOnce(mockProfile);
      mockMercadoPagoService.getOrCreateCustomer.mockResolvedValueOnce('cust-new-123');
      mockProfilesRepository.updateCustomerId.mockResolvedValueOnce(undefined);
      mockMercadoPagoService.saveCard.mockResolvedValueOnce(mockMpCard);
      mockProfilesRepository.addCard.mockResolvedValueOnce(mockDbCard);

      const result = await service.addCard(userId, cardToken);
      expect(result).toBe(mockDbCard);
      expect(mockMercadoPagoService.getOrCreateCustomer).toHaveBeenCalledWith('juan@example.com');
      expect(mockProfilesRepository.updateCustomerId).toHaveBeenCalledWith(userId, 'cust-new-123');
    });

    it('should map retry error via MercadoPagoErrorMapper if recreating customer fails', async () => {
      const mockProfile = { id: userId, email: 'juan@example.com', customer_id: 'stale-cust' };
      mockProfilesRepository.findProfileInternalById.mockResolvedValueOnce(mockProfile);
      mockMercadoPagoService.saveCard.mockRejectedValueOnce(new Error('customer not found'));
      mockMercadoPagoService.getOrCreateCustomer.mockRejectedValueOnce(
        new Error('Mercado Pago unreachable'),
      );

      await expect(service.addCard(userId, cardToken)).rejects.toThrow(BadRequestException);
    });
  });

  describe('deleteCard', () => {
    const userId = 'user-uuid-123';
    const cardId = 'db-card-1';

    it('should delete from MP and locally if card belongs to user', async () => {
      const mockCard = { id: cardId, profile_id: userId, card_id: 'mp-card-1' };
      const mockProfile = { id: userId, customer_id: 'cust-123' };

      mockProfilesRepository.findCardById.mockResolvedValueOnce(mockCard);
      mockProfilesRepository.findProfileInternalById.mockResolvedValueOnce(mockProfile);
      mockMercadoPagoService.deleteCard.mockResolvedValueOnce(true);
      mockProfilesRepository.deleteCard.mockResolvedValueOnce({});

      const result = await service.deleteCard(userId, cardId);
      expect(result).toBe(true);
      expect(mockMercadoPagoService.deleteCard).toHaveBeenCalledWith('cust-123', 'mp-card-1');
      expect(mockProfilesRepository.deleteCard).toHaveBeenCalledWith(userId, cardId);
    });

    it('should abort local deletion when Mercado Pago deletion fails', async () => {
      const mockCard = { id: cardId, profile_id: userId, card_id: 'mp-card-1' };
      const mockProfile = { id: userId, customer_id: 'cust-123' };

      mockProfilesRepository.findCardById.mockResolvedValueOnce(mockCard);
      mockProfilesRepository.findProfileInternalById.mockResolvedValueOnce(mockProfile);
      mockMercadoPagoService.deleteCard.mockResolvedValueOnce(false);

      await expect(service.deleteCard(userId, cardId)).rejects.toThrow(BadRequestException);
      expect(mockProfilesRepository.deleteCard).not.toHaveBeenCalled();
    });
  });
});
