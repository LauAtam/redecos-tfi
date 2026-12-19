import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { NodesService } from './nodes.service';
import { CreateNodeDto } from './dto/create-node.dto';
import { UpdateNodeDto } from './dto/update-node.dto';
import { ConfirmDeliveryDto } from './dto/confirm-delivery.dto';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiResponse,
} from '@nestjs/swagger';

@ApiTags('nodes')
@Controller('nodes')
export class NodesController {
  constructor(private readonly nodesService: NodesService) {}

  @Get()
  @ApiOperation({ summary: 'Get all withdrawal nodes' })
  @ApiResponse({ status: 200, description: 'Return all nodes.' })
  findAll() {
    return this.nodesService.findAll();
  }

  @Get('ready-orders')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Listar clientes con pedidos listos para retirar en el nodo' })
  async getReadyOrders(@Req() req: any, @Query('nodeId') nodeId?: string) {
    let targetNodeId = nodeId;
    if (req.user.role === 'NODO') {
      const coordinatorNodeId = await this.nodesService.getCoordinatorNodeId(req.user.id);
      if (!coordinatorNodeId) {
        throw new ForbiddenException(
          'El Coordinador de Nodo no posee un nodo asignado en su perfil.',
        );
      }
      targetNodeId = coordinatorNodeId;
    }

    return this.nodesService.getReadyOrdersForNode(targetNodeId);
  }

  @Get('client-orders/:profileId')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Obtener pedidos listos para retirar de un cliente en el nodo del coordinador' })
  async getClientPendingOrders(
    @Req() req: any,
    @Param('profileId') profileId: string,
    @Query('nodeId') nodeId?: string,
  ) {
    let targetNodeId: string | undefined = nodeId;

    if (req.user.role === 'NODO') {
      const coordinatorNodeId = await this.nodesService.getCoordinatorNodeId(req.user.id);
      if (!coordinatorNodeId) {
        throw new ForbiddenException(
          'El Coordinador de Nodo no posee un nodo asignado en su perfil.',
        );
      }
      targetNodeId = coordinatorNodeId;
    }

    return this.nodesService.getClientPendingOrders(profileId, targetNodeId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single withdrawal node' })
  @ApiResponse({ status: 200, description: 'Return the node.' })
  @ApiResponse({ status: 404, description: 'Node not found.' })
  findOne(@Param('id') id: string) {
    return this.nodesService.findOne(id);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create a new withdrawal node (Admin only)' })
  @ApiResponse({
    status: 201,
    description: 'The node has been successfully created.',
  })
  create(@Body() createNodeDto: CreateNodeDto) {
    return this.nodesService.create(createNodeDto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Update a withdrawal node (Admin only)' })
  update(@Param('id') id: string, @Body() updateNodeDto: UpdateNodeDto) {
    return this.nodesService.update(id, updateNodeDto);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Delete a withdrawal node (Admin only)' })
  remove(@Param('id') id: string) {
    return this.nodesService.remove(id);
  }

  @Get(':id/dashboard-stats')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Obtener estadísticas de consolidación del nodo' })
  @ApiResponse({ status: 200, description: 'Estadísticas obtenidas correctamente.' })
  @ApiResponse({ status: 403, description: 'No autorizado.' })
  async getDashboardStats(@Req() req: any, @Param('id') id: string) {
    let targetNodeId = id;

    if (req.user.role === 'NODO') {
      const coordinatorNodeId = await this.nodesService.getCoordinatorNodeId(req.user.id);
      if (!coordinatorNodeId) {
        throw new ForbiddenException(
          'El Coordinador de Nodo no posee un nodo asignado en su perfil.',
        );
      }
      targetNodeId = coordinatorNodeId;
    }

    return this.nodesService.getDashboardStats(targetNodeId);
  }

  @Post('generate-withdrawal-otp')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'CLIENTE')
  @ApiOperation({ summary: 'Generar código OTP para el retiro de pedidos' })
  async generateWithdrawalOtp(@Req() req: any) {
    return this.nodesService.generateWithdrawalOtp(req.user.id);
  }

  @Post('confirm-delivery')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'NODO')
  @ApiOperation({ summary: 'Confirmar la entrega física de pedidos validando el OTP' })
  async confirmDelivery(@Req() req: any, @Body() confirmDeliveryDto: ConfirmDeliveryDto) {
    return this.nodesService.confirmDelivery(
      confirmDeliveryDto.profileId,
      confirmDeliveryDto.otp,
      confirmDeliveryDto.orderIds,
      req.user.id,
      req.user.role,
    );
  }
}
