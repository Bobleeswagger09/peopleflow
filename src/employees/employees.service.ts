import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Employee } from './employee.entity';

@Injectable()
export class EmployeesService {
  constructor(
    @InjectRepository(Employee)
    private readonly employeeRepo: Repository<Employee>,
  ) {}

  async getLeaveBalance(
    employeeId: string,
    tenantId: string,
  ): Promise<{ employeeId: string; name: string; annualLeaveBalance: number }> {
    const employee = await this.employeeRepo.findOne({
      where: { id: employeeId, tenantId },
    });

    if (!employee) {
      throw new NotFoundException(`Employee ${employeeId} not found`);
    }

    return {
      employeeId: employee.id,
      name: employee.name,
      annualLeaveBalance: employee.annualLeaveBalance,
    };
  }
}
