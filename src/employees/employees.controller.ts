import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { EmployeesService } from './employees.service';
import { TenantGuard } from '../common/guards/tenant.guard';

@Controller('employees')
@UseGuards(TenantGuard)
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Get(':employeeId/leave-balance')
  getLeaveBalance(@Param('employeeId') employeeId: string, @Req() req: any) {
    return this.employeesService.getLeaveBalance(employeeId, req.tenantId);
  }
}
