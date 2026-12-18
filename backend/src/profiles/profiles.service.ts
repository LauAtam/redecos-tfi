import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ProfilesRepository } from './interfaces/profiles-repository.interface';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { DeleteAccountRequestDto } from './dto/delete-account-request.dto';
import { MercadoPagoService } from '../buy-groups/infrastructure/mercado-pago.service';
import { MercadoPagoErrorMapper } from '../buy-groups/infrastructure/mercado-pago-error.mapper';

@Injectable()
export class ProfilesService {
  private readonly logger = new Logger(ProfilesService.name);

  constructor(
    private readonly profilesRepository: ProfilesRepository,
    private readonly mpService: MercadoPagoService,
  ) {}

  async updateProfile(userId: string, dto: UpdateProfileDto, callerRole?: string) {
    if (callerRole === 'NODO' && dto.default_node_id !== undefined) {
      throw new ForbiddenException(
        'Los coordinadores de nodo no pueden modificar su nodo asignado.',
      );
    }

    return await this.profilesRepository.updateProfile(userId, dto);
  }

  async requestAccountDeletion(userId: string, dto: DeleteAccountRequestDto) {
    const profile = await this.profilesRepository.findProfileById(userId);
    if (!profile) {
      throw new NotFoundException('El perfil de usuario no existe.');
    }

    const sanitizedReason = dto.reason?.trim() ? dto.reason.trim() : null;
    await this.profilesRepository.requestAccountDeletion(userId, sanitizedReason);

    this.logger.log(`[LEY 25.326] Account deletion requested for profile ${userId}.`);

    return {
      message:
        'Solicitud de eliminación de datos personales recibida. Nos contactaremos en las próximas 48hs para confirmar la supresión definitiva de su cuenta y datos asociados según la Ley 25.326.',
    };
  }

  async getProfile(userId: string) {
    const profile = await this.profilesRepository.findProfileById(userId);
    if (!profile) {
      throw new NotFoundException('El perfil de usuario no existe.');
    }
    return profile;
  }

  async getProfileForCaller(
    targetUserId: string,
    callerId: string,
    callerRole: string,
  ) {
    if (callerRole === 'NODO' && targetUserId !== callerId) {
      const coordinator = await this.profilesRepository.findProfileById(callerId);
      if (!coordinator?.default_node_id) {
        throw new ForbiddenException(
          'El Coordinador de Nodo no posee un nodo asignado en su perfil.',
        );
      }

      const canAccess = await this.profilesRepository.canNodeAccessClientProfile(
        coordinator.default_node_id,
        targetUserId,
      );
      if (!canAccess) {
        throw new ForbiddenException(
          'No tenés permisos para acceder al perfil de este usuario.',
        );
      }
    }

    return this.getProfile(targetUserId);
  }

  async listCards(userId: string): Promise<any[]> {
    return await this.profilesRepository.listCards(userId);
  }

  async addCard(userId: string, token: string): Promise<any> {
    const profile = await this.profilesRepository.findProfileInternalById(userId);
    if (!profile) {
      throw new NotFoundException('El perfil de usuario no existe.');
    }

    let customerId = profile.customer_id;
    let mpCard;

    try {
      if (!customerId) {
        customerId = await this.mpService.getOrCreateCustomer(profile.email);
        await this.profilesRepository.updateCustomerId(userId, customerId);
      }

      mpCard = await this.mpService.saveCard(customerId, token);
    } catch (error: any) {
      if (error.message && error.message.includes('customer not found')) {
        try {
          customerId = await this.mpService.getOrCreateCustomer(profile.email);
          await this.profilesRepository.updateCustomerId(userId, customerId);
          mpCard = await this.mpService.saveCard(customerId, token);
        } catch (retryError: any) {
          throw MercadoPagoErrorMapper.map(retryError.raw || retryError);
        }
      } else {
        throw MercadoPagoErrorMapper.map(error.raw || error);
      }
    }

    return await this.profilesRepository.addCard(userId, {
      card_id: mpCard.id,
      last_four: mpCard.last_four,
      brand: mpCard.brand,
      expiration_mo: mpCard.expiration_mo,
      expiration_yr: mpCard.expiration_yr,
    });
  }

  async deleteCard(userId: string, cardId: string): Promise<boolean> {
    const card = await this.profilesRepository.findCardById(cardId);
    if (!card) {
      throw new NotFoundException('La tarjeta no existe.');
    }

    if (card.profile_id !== userId) {
      throw new BadRequestException('Esta tarjeta no pertenece al usuario autenticado.');
    }

    const profile = await this.profilesRepository.findProfileInternalById(userId);
    if (!profile) {
      throw new NotFoundException('El perfil de usuario no existe.');
    }

    if (profile.customer_id) {
      const deletedInMp = await this.mpService.deleteCard(
        profile.customer_id,
        card.card_id,
      );
      if (!deletedInMp) {
        throw new BadRequestException(
          'No se pudo eliminar la tarjeta en Mercado Pago. Intentá nuevamente.',
        );
      }
    }

    await this.profilesRepository.deleteCard(userId, cardId);
    return true;
  }

  async getSavingsStats(userId: string) {
    const profile = await this.profilesRepository.findProfileById(userId);
    if (!profile) {
      throw new NotFoundException('El perfil de usuario no existe.');
    }
    return this.profilesRepository.getSavingsStats(userId);
  }
}
