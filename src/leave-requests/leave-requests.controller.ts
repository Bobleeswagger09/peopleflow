import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Req,
  Query,
  UseGuards,
  Headers,
  BadRequestException,
} from '@nestjs/common';
import { LeaveRequestsService } from './leave-requests.service';
import { CreateLeaveRequestDto } from './dto/create-leave-request.dto';
import { RejectLeaveRequestDto } from './dto/reject-leave-request.dto';
import { FilterLeaveRequestDto } from './dto/filter-leave-request.dto';
import { TenantGuard } from '../common/guards/tenant.guard';

@Controller('leave-requests')
@UseGuards(TenantGuard)
export class LeaveRequestsController {
  constructor(private readonly leaveRequestsService: LeaveRequestsService) {}

  @Post()
  submit(@Body() dto: CreateLeaveRequestDto, @Req() req: any) {
    return this.leaveRequestsService.submit(dto, req.tenantId);
  }

  @Post(':id/approve')
  approve(
    @Param('id') id: string,
    @Req() req: any,
    @Headers('x-approver-id') approverId: string,
  ) {
    if (!approverId) {
      throw new BadRequestException('Missing X-Approver-Id header');
    }
    return this.leaveRequestsService.approve(id, req.tenantId, approverId);
  }

  @Post(':id/reject')
  reject(
    @Param('id') id: string,
    @Body() dto: RejectLeaveRequestDto,
    @Req() req: any,
    @Headers('x-approver-id') approverId: string,
  ) {
    return this.leaveRequestsService.reject(
      id,
      req.tenantId,
      dto,
      approverId ?? 'unknown',
    );
  }

  @Get()
  findAll(@Query() filters: FilterLeaveRequestDto, @Req() req: any) {
    return this.leaveRequestsService.findAll(req.tenantId, filters);
  }
}
