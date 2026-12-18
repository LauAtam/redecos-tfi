import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Query,
  Param,
  Req,
  Headers,
  HttpCode,
  Inject,
  Optional,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { BuyGroupsService } from './buy-groups.service';
import { BuyGroupsCronService } from './buy-groups-cron.service';
import { JoinGroupDto } from './dto/join-group.dto';
import { UpdateGroupStatusDto } from './dto/update-group-status.dto';
import { ConsolidateGroupsDto } from './dto/consolidate-groups.dto';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AUTH_TOKEN_VERIFIER } from '../auth/auth-token-verifier.interface';
import type { AuthTokenVerifier } from '../auth/auth-token-verifier.interface';
import { SupabaseJwksVerifier } from '../auth/supabase-jwks.verifier';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiQuery,
} from '@nestjs/swagger';

@ApiTags('buy-groups')
@Controller('buy-groups')
export class BuyGroupsController {
  constructor(
    private readonly buyGroupsService: BuyGroupsService,
    private readonly cronService: BuyGroupsCronService,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @Inject(AUTH_TOKEN_VERIFIER)
    private readonly tokenVerifier?: AuthTokenVerifier,
  ) {}

  @Get('active')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'CLIENTE')
  @ApiOperation({ summary: 'Obtener grupos de compra activos para un nodo' })
  @ApiQuery({
    name: 'nodeId',
    type: 'string',
    required: true,
    description: 'ID del nodo de retiro',
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de grupos activos obtenida correctamente.',
  })
  @ApiResponse({ status: 400, description: 'ID del nodo ausente o inválido.' })
  @ApiResponse({ status: 401, description: 'No autorizado.' })
  async getActiveGroups(@Query('nodeId') nodeId: string) {
    if (!nodeId) {
      throw new BadRequestException('El parámetro nodeId es requerido.');
    }
    return this.buyGroupsService.getActiveGroups(nodeId);
  }

  @Post('join')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'CLIENTE')
  @ApiOperation({ summary: 'Sumarse o iniciar un grupo de compra colectiva' })
  @ApiResponse({
    status: 201,
    description: 'Pedido registrado correctamente en el grupo.',
  })
  @ApiResponse({
    status: 400,
    description: 'Payload inválido o error en la base de datos.',
  })
  @ApiResponse({ status: 401, description: 'No autorizado.' })
  async joinGroup(@Req() req: any, @Body() joinGroupDto: JoinGroupDto) {
    return this.buyGroupsService.joinOrCreateGroup(req.user.id, joinGroupDto);
  }

  @Get('my-orders')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'CLIENTE')
  @ApiOperation({ summary: 'Obtener los pedidos del usuario autenticado' })
  @ApiResponse({
    status: 200,
    description: 'Historial de compras obtenido correctamente.',
  })
  @ApiResponse({ status: 401, description: 'No autorizado.' })
  async getMyOrders(@Req() req: any) {
    return this.buyGroupsService.getMyOrders(req.user.id);
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Listar y filtrar grupos de compra dinámicamente' })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'nodeId', required: false, type: String })
  @ApiQuery({ name: 'productId', required: false, type: String })
  @ApiResponse({ status: 200, description: 'Lista de grupos obtenida correctamente.' })
  @ApiResponse({ status: 401, description: 'No autorizado.' })
  @ApiResponse({ status: 403, description: 'Permisos insuficientes.' })
  async getFilteredGroups(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('nodeId') nodeId?: string,
    @Query('productId') productId?: string,
  ) {
    const filters: { status?: string; nodeId?: string; productId?: string } = {
      status,
      nodeId,
      productId,
    };

    if (req.user.role === 'NODO') {
      const assignedNodeId = await this.buyGroupsService.getCoordinatorNodeId(req.user.id);
      if (!assignedNodeId) {
        throw new ForbiddenException('El Coordinador de Nodo no posee un nodo asignado en su perfil.');
      }
      filters.nodeId = assignedNodeId;
    }

    return this.buyGroupsService.findFiltered(filters);
  }

  @Patch(':id/status')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Actualizar estado de un grupo de compra (flujo logístico)' })
  @ApiResponse({ status: 200, description: 'Estado actualizado correctamente.' })
  @ApiResponse({ status: 400, description: 'Error al cambiar de estado.' })
  @ApiResponse({ status: 401, description: 'No autorizado.' })
  @ApiResponse({ status: 403, description: 'Permisos insuficientes.' })
  async updateStatus(
    @Req() req: any,
    @Param('id') id: string,
    @Body() updateDto: UpdateGroupStatusDto,
  ) {
    if (req.user.role === 'NODO') {
      const assignedNodeId = await this.buyGroupsService.getCoordinatorNodeId(req.user.id);
      if (!assignedNodeId) {
        throw new ForbiddenException('El Coordinador de Nodo no posee un nodo asignado en su perfil.');
      }

      const groupNodeId = await this.buyGroupsService.getGroupNodeId(id);
      if (!groupNodeId) {
        throw new BadRequestException('El grupo de compra especificado no existe.');
      }

      if (groupNodeId !== assignedNodeId) {
        throw new ForbiddenException('No tiene permisos para modificar grupos de otros nodos.');
      }

      const allowedNodoStatuses = ['READY_FOR_PICKUP', 'FINALIZED'];
      if (!allowedNodoStatuses.includes(updateDto.status)) {
        throw new ForbiddenException(
          `Un Coordinador de Nodo sólo puede actualizar estados a: ${allowedNodoStatuses.join(', ')}`,
        );
      }
    }

    return this.buyGroupsService.updateStatus(id, updateDto.status, req.user.role, req.user.id);
  }

  @Post('consolidate')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Consolidar grupos COMPLETED en un nodo y pasarlos a PROCESSING_ORDER' })
  @ApiResponse({
    status: 201,
    description: 'Grupos consolidados con éxito y pasados a PROCESSING_ORDER.',
  })
  @ApiResponse({ status: 400, description: 'Datos inválidos o sin grupos COMPLETED.' })
  @ApiResponse({ status: 401, description: 'No autorizado.' })
  @ApiResponse({ status: 403, description: 'Permisos insuficientes.' })
  async consolidateGroups(@Req() req: any, @Body() dto: ConsolidateGroupsDto) {
    return this.buyGroupsService.consolidateGroups(req.user.id, req.user.role, dto);
  }

  @Post('internal/expire')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ejecutar manualmente el proceso de expiración de grupos (Solo X-Cron-Secret o ADMIN)' })
  @ApiResponse({ status: 200, description: 'Proceso de expiración ejecutado con éxito.' })
  @ApiResponse({ status: 401, description: 'Credenciales ausentes o inválidas.' })
  @ApiResponse({ status: 403, description: 'Rol insuficiente.' })
  async triggerExpiration(
    @Headers('x-cron-secret') cronSecret?: string,
    @Headers('authorization') authHeader?: string,
  ) {
    const expectedSecret = this.configService?.get<string>('CRON_SECRET')?.trim();

    if (expectedSecret && cronSecret) {
      const expectedDigest = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
      const providedDigest = crypto.createHash('sha256').update(cronSecret, 'utf8').digest();
      if (crypto.timingSafeEqual(expectedDigest, providedDigest)) {
        await this.cronService.handleExpiration();
        return { success: true, message: 'Cron Job de expiración ejecutado con éxito.' };
      }
      throw new UnauthorizedException('Secreto de cron inválido.');
    }

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      const verifier =
        this.tokenVerifier ??
        (this.configService ? new SupabaseJwksVerifier(this.configService) : undefined);

      if (!verifier || !token) {
        throw new UnauthorizedException('No se pudo verificar el token.');
      }

      let verified;
      try {
        verified = await verifier.verify(token);
      } catch {
        throw new UnauthorizedException('Token inválido o expirado.');
      }

      if (verified.role !== 'ADMIN') {
        throw new ForbiddenException('Se requiere rol ADMIN o X-Cron-Secret válido.');
      }

      await this.cronService.handleExpiration();
      return { success: true, message: 'Cron Job de expiración ejecutado con éxito.' };
    }

    throw new UnauthorizedException('Se requiere X-Cron-Secret válido o token Bearer de ADMIN.');
  }
}
